-- App del productor.
--
-- Idea central: todo lo que se anota es un evento en la línea de tiempo de una máquina, y nada se borra:
-- se anula. Las horas de la máquina, los vencimientos y qué fallas siguen abiertas se calculan a partir de
-- esos eventos, así deshacer o corregir algo siempre deja las cuentas bien.
--
-- Los identificadores los genera el teléfono: así se puede anotar sin señal y reenviar sin duplicar.
-- El módulo de taller queda en pausa: sus tablas (repair_orders, failure_reports, report_comments,
-- documents) no se tocan.

-- ---------- Establecimientos de la persona, para los permisos ----------
create or replace function private.my_orgs() returns setof uuid
language sql stable security definer set search_path to ''
as $$ select org_id from public.memberships where user_id = (select auth.uid()) $$;
revoke execute on function private.my_orgs() from public;
grant execute on function private.my_orgs() to authenticated;

-- ---------- Autoría y fecha de cambio ----------
-- updated_at es lo que usa cada teléfono para pedir solo lo que cambió.
create or replace function private.stamp() returns trigger
language plpgsql set search_path to ''
as $$
begin
  new.updated_at := clock_timestamp();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

create or replace function private.stamp_author() returns trigger
language plpgsql set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
    new.org_id := old.org_id;
  end if;
  return new;
end $$;

-- ---------- Máquinas ----------
alter table public.machines
  add column if not exists nickname text,
  add column if not exists updated_at timestamptz not null default clock_timestamp();

alter table public.machines
  add constraint machines_texts_check check (
    length(category) <= 60 and length(brand) <= 80 and length(model) <= 80
    and coalesce(length(nickname), 0) <= 60 and coalesce(length(serial), 0) <= 80 and coalesce(length(internal_code), 0) <= 40
  ),
  add constraint machines_base_hours_check check (base_hours >= 0 and base_hours < 1000000),
  add constraint machines_org_id_id_key unique (org_id, id);

create index if not exists machines_org_updated_idx on public.machines (org_id, updated_at);

-- ---------- Mantenimientos programados ----------
-- Cada fila es un plan («Service cada 250 h»). El próximo vencimiento sale del último evento que lo cumplió;
-- due_hours y due_date son el primer vencimiento.
alter table public.maintenance_tasks
  add column if not exists every_hours numeric check (every_hours > 0),
  add column if not exists every_days int check (every_days > 0),
  add column if not exists voided_at timestamptz,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default clock_timestamp();

alter table public.maintenance_tasks
  add constraint maintenance_tasks_title_check check (length(trim(title)) between 1 and 160),
  add constraint maintenance_tasks_machine_id_id_key unique (machine_id, id);

create index if not exists maintenance_tasks_machine_updated_idx on public.maintenance_tasks (machine_id, updated_at);

-- ---------- Lo que la persona dijo, tal cual ----------
create table public.entries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  text text not null default '' check (length(text) <= 2000),
  source text not null check (source in ('voz', 'texto', 'toque', 'foto', 'compartido')),
  photos text[] not null default '{}' check (cardinality(photos) <= 6),
  occurred_at timestamptz not null default now(),
  voided_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (org_id, id)
);
create index entries_org_updated_idx on public.entries (org_id, updated_at);

-- ---------- Línea de tiempo ----------
create table public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  entry_id uuid,
  machine_id uuid,                                   -- null: falta decir de qué máquina es
  type text not null check (type in ('falla', 'mant', 'comb', 'horas', 'nota', 'pend', 'registro', 'orden', 'diag', 'rep')),
  title text not null check (length(trim(title)) between 1 and 300),
  severity int check (severity between 0 and 3),     -- solo fallas: baja, media, alta, crítica
  reading numeric check (reading >= 0 and reading < 1000000),  -- lectura del horómetro
  reading_ok boolean not null default true,          -- false: se anotó pero no se aplicó (parece un error)
  worked numeric check (worked > 0 and worked <= 1000),        -- horas trabajadas que se suman
  liters numeric check (liters > 0 and liters <= 1000000),
  cost numeric check (cost >= 0 and cost <= 1000000000000),
  currency text not null default 'USD' check (currency in ('USD', 'ARS')),
  task_id uuid,                                      -- mantenimiento programado que cumple
  resolves_id uuid,                                  -- falla o pendiente que resuelve
  doubt boolean not null default false,              -- falta confirmar qué fue
  reader text not null default 'reglas' check (reader in ('reglas', 'ia', 'persona')),  -- quién lo interpretó
  occurred_at timestamptz not null default now(),
  voided_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (org_id, id),
  -- Las referencias llevan el establecimiento: nadie puede colgar un evento de la máquina de otro.
  foreign key (org_id, entry_id) references public.entries (org_id, id),
  foreign key (org_id, machine_id) references public.machines (org_id, id),
  foreign key (machine_id, task_id) references public.maintenance_tasks (machine_id, id),
  foreign key (org_id, resolves_id) references public.events (org_id, id),
  check (task_id is null or machine_id is not null),
  check (resolves_id is distinct from id)
);
create index events_org_updated_idx on public.events (org_id, updated_at);
create index events_machine_occurred_idx on public.events (machine_id, occurred_at desc);
create index events_entry_idx on public.events (org_id, entry_id);
create index events_resolves_idx on public.events (org_id, resolves_id) where resolves_id is not null;
create index events_task_idx on public.events (machine_id, task_id) where task_id is not null;

-- ---------- El historial anterior pasa a la línea de tiempo ----------
-- Antes de crear los disparadores, para conservar quién y cuándo lo anotó.
insert into public.events (org_id, machine_id, type, title, cost, reader, occurred_at, created_at, created_by)
select m.org_id, h.machine_id,
       case when h.type in ('falla', 'mant', 'comb', 'horas', 'nota', 'pend', 'registro', 'orden', 'diag', 'rep') then h.type else 'nota' end,
       left(coalesce(nullif(trim(h.detail), ''), 'Sin detalle'), 300), h.cost, 'persona', h.created_at, h.created_at, h.created_by
  from public.history_events h join public.machines m on m.id = h.machine_id
 order by h.id;
comment on table public.history_events is 'En desuso desde el 22/12/2026: su contenido se copió a public.events.';

create trigger a_author before insert or update on public.entries for each row execute function private.stamp_author();
create trigger b_stamp before insert or update on public.entries for each row execute function private.stamp();
create trigger a_author before insert or update on public.events for each row execute function private.stamp_author();
create trigger b_stamp before insert or update on public.events for each row execute function private.stamp();
create trigger b_stamp before insert or update on public.machines for each row execute function private.stamp();
create trigger b_stamp before insert or update on public.maintenance_tasks for each row execute function private.stamp();

-- ---------- Horas de la máquina ----------
-- La última lectura aplicada (o las horas de alta) más las horas trabajadas que se anotaron después.
-- src/lib/derive.ts hace la misma cuenta en el teléfono; tests/base la compara contra esta.
create or replace function private.machine_hours(p_machine uuid) returns numeric
language sql stable security definer set search_path to ''
as $$
  with base as (
    select m.base_hours as h, m.created_at as t from public.machines m where m.id = p_machine
  ), last as (
    select e.reading as h, e.occurred_at as t
      from public.events e, base b
     where e.machine_id = p_machine and e.voided_at is null and e.reading is not null and e.reading_ok and e.occurred_at >= b.t
     order by e.occurred_at desc, e.created_at desc, e.id desc
     limit 1
  ), start as (
    select coalesce((select h from last), (select h from base)) as h, coalesce((select t from last), (select t from base)) as t
  )
  select s.h + coalesce((
    select sum(e.worked) from public.events e
     where e.machine_id = p_machine and e.voided_at is null and e.reading is null and e.worked is not null and e.occurred_at > s.t
  ), 0)
  from start s
$$;
revoke execute on function private.machine_hours(uuid) from public;

create or replace function private.refresh_hours() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare m uuid;
begin
  foreach m in array array_remove(array[new.machine_id, case when tg_op = 'UPDATE' then old.machine_id end], null) loop
    update public.machines set hours = private.machine_hours(m) where id = m and hours is distinct from private.machine_hours(m);
  end loop;
  return null;
end $$;

create trigger refresh_hours_insert after insert on public.events
  for each row when (new.reading is not null or new.worked is not null)
  execute function private.refresh_hours();
create trigger refresh_hours_update after update on public.events
  for each row when ((new.machine_id, new.reading, new.reading_ok, new.worked, new.voided_at, new.occurred_at)
    is distinct from (old.machine_id, old.reading, old.reading_ok, old.worked, old.voided_at, old.occurred_at))
  execute function private.refresh_hours();

-- Si se corrigen las horas de alta, se rehace la cuenta.
create or replace function private.rebase_hours() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  update public.machines set hours = private.machine_hours(new.id) where id = new.id and hours is distinct from private.machine_hours(new.id);
  return null;
end $$;
create trigger rebase_hours after update of base_hours on public.machines
  for each row when (new.base_hours is distinct from old.base_hours) execute function private.rebase_hours();

-- Lo que antes escribía history_events ahora escribe la línea de tiempo. Se conservan los casos del módulo
-- de taller y de la versión anterior de la web.
create or replace function private.log_event() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare
  o uuid;
  n text;
begin
  if tg_table_name = 'machines' then
    if tg_op = 'INSERT' then
      insert into public.events (org_id, machine_id, type, title, reader, occurred_at)
      values (new.org_id, new.id, 'registro', 'Cargada en AgroMind', 'persona', new.created_at);
    elsif new.hours is distinct from old.hours and pg_trigger_depth() = 1 then
      -- Cambio directo de horas (versión anterior de la web): se anota como lectura.
      insert into public.events (org_id, machine_id, type, title, reading, reader, occurred_at)
      values (new.org_id, new.id, 'horas', 'Lectura de horas', new.hours, 'persona', clock_timestamp());
    end if;
    return null;
  end if;

  select org_id into o from public.machines where id = new.machine_id;
  if tg_table_name = 'failure_reports' then
    insert into public.events (org_id, machine_id, type, title, severity, reader)
    values (o, new.machine_id, 'falla', left(new.title, 300), new.severity, 'persona');
  elsif tg_table_name = 'maintenance_tasks' then
    if new.done_at is not null and old.done_at is null then
      insert into public.events (org_id, machine_id, type, title, cost, task_id, reader)
      values (o, new.machine_id, 'mant', left(new.title, 300), new.cost, new.id, 'persona');
    end if;
  else
    n := 'OR-' || lpad(new.number::text, 4, '0');
    if tg_op = 'INSERT' then
      insert into public.events (org_id, machine_id, type, title, reader) values (o, new.machine_id, 'orden', n || ': solicitud enviada al taller', 'persona');
    elsif new.stage = 6 then
      insert into public.events (org_id, machine_id, type, title, reader) values (o, new.machine_id, 'diag', left('Causa confirmada por el taller: ' || new.confirmed_cause, 300), 'persona');
      insert into public.events (org_id, machine_id, type, title, cost, reader) values (o, new.machine_id, 'rep', left(n || ' completada. Repuestos: ' || coalesce(new.parts, 'sin dato'), 300), new.final_cost, 'persona');
    else
      insert into public.events (org_id, machine_id, type, title, reader) values (o, new.machine_id, 'orden', n || ': ' || (array['Recibida','Inspección','Diagnóstico','Presupuesto','Aprobada','En reparación'])[new.stage + 1], 'persona');
    end if;
    if new.report_id is not null and new.stage >= 4 then
      update public.failure_reports set status = new.stage - 1 where id = new.report_id;
    end if;
  end if;
  return null;
end $$;

-- ---------- Permisos ----------
alter table public.entries enable row level security;
alter table public.events enable row level security;
revoke all on public.entries, public.events from anon, authenticated;
-- Sin borrar: lo que se anotó se anula, no desaparece.
grant select, insert, update on public.entries, public.events to authenticated;

create policy entries_own on public.entries for all to authenticated
  using (org_id in (select private.my_orgs())) with check (org_id in (select private.my_orgs()));
create policy events_own on public.events for all to authenticated
  using (org_id in (select private.my_orgs())) with check (org_id in (select private.my_orgs()));

-- Fotos del registro rápido: fotos/<establecimiento>/<registro>/<n>.jpg. Conviven con las de antes (por máquina).
create policy "fotos: subir (establecimiento)" on storage.objects for insert to authenticated with check (
  bucket_id = 'fotos' and (storage.foldername(name))[1] in (select o::text from private.my_orgs() o)
);
create policy "fotos: ver (establecimiento)" on storage.objects for select to authenticated using (
  bucket_id = 'fotos' and (storage.foldername(name))[1] in (select o::text from private.my_orgs() o)
);

-- ---------- Alta del establecimiento ----------
-- Si la respuesta se pierde por la señal y la persona reintenta, no se crea dos veces.
create or replace function public.create_organization(org_name text, org_type text) returns uuid
language plpgsql security definer set search_path to ''
as $$
declare
  me uuid := auth.uid();
  o uuid;
begin
  if me is null then raise exception 'Hay que iniciar sesión'; end if;
  if length(trim(coalesce(org_name, ''))) = 0 then raise exception 'Falta el nombre'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  select z.id into o from public.organizations z join public.memberships m on m.org_id = z.id
   where m.user_id = me and m.role = 'owner' and z.type = org_type order by z.created_at limit 1;
  if o is not null then return o; end if;
  insert into public.organizations (name, type) values (left(trim(org_name), 120), org_type) returning id into o;
  insert into public.memberships (org_id, user_id) values (o, me);
  return o;
end $$;

create or replace function public.rename_organization(p_org uuid, p_name text) returns void
language plpgsql security definer set search_path to ''
as $$
begin
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid() and role in ('owner', 'manager')) then
    raise exception 'No podés cambiar este establecimiento' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'Falta el nombre'; end if;
  update public.organizations set name = left(trim(p_name), 120) where id = p_org;
end $$;
revoke execute on function public.rename_organization(uuid, text) from public, anon;
grant execute on function public.rename_organization(uuid, text) to authenticated;

-- ---------- Sincronización ----------
-- Todo lo que cambió en el establecimiento desde una fecha, en un solo pedido. Si hay más de p_limit filas
-- por tabla, more = true y se vuelve a llamar con next. Las filas pueden repetirse entre llamadas: el
-- teléfono las pisa por id. El minuto de margen cubre lo que se estaba guardando durante la llamada anterior.
create or replace function public.changes(p_org uuid, p_since timestamptz default null, p_limit int default 1000) returns jsonb
language plpgsql stable security invoker set search_path to ''
as $$
declare
  since timestamptz := coalesce(p_since, '-infinity');
  lim int := least(greatest(p_limit, 1), 2000);
  started timestamptz := transaction_timestamp() - interval '1 minute';
  m jsonb; t jsonb; n jsonb; e jsonb;
  cut timestamptz;
begin
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = (select auth.uid())) then
    raise exception 'No tenés acceso a este establecimiento' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at), '[]') into m from (
    select * from public.machines where org_id = p_org and updated_at >= since order by updated_at limit lim) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at), '[]') into t from (
    select k.* from public.maintenance_tasks k join public.machines z on z.id = k.machine_id
     where z.org_id = p_org and k.updated_at >= since order by k.updated_at limit lim) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at), '[]') into n from (
    select * from public.entries where org_id = p_org and updated_at >= since order by updated_at limit lim) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at), '[]') into e from (
    select * from public.events where org_id = p_org and updated_at >= since order by updated_at limit lim) x;
  -- Si alguna tabla llegó al tope, se sigue desde la última fila de la más atrasada.
  select min((a -> -1 ->> 'updated_at')::timestamptz) into cut
    from unnest(array[m, t, n, e]) a where jsonb_array_length(a) = lim;
  return jsonb_build_object('machines', m, 'tasks', t, 'entries', n, 'events', e,
    'more', cut is not null, 'next', coalesce(cut, greatest(started, p_since)));
end $$;
revoke execute on function public.changes(uuid, timestamptz, int) from public, anon;
grant execute on function public.changes(uuid, timestamptz, int) to authenticated;

-- ---------- Uso de la IA ----------
-- El registro es abierto, así que el gasto se limita por establecimiento y en total.
create table private.ai_usage (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null,
  kind text not null check (kind in ('texto', 'foto')),
  model text,
  input_tokens int,
  output_tokens int,
  ok boolean,
  created_at timestamptz not null default now()
);
create index ai_usage_created_idx on private.ai_usage (created_at);
create index ai_usage_org_created_idx on private.ai_usage (org_id, created_at);
alter table private.ai_usage enable row level security;

-- Devuelve null si se llegó al tope del día. Solo la llama la función «interpretar», con su clave de servicio.
create or replace function public.ai_start(p_user uuid, p_org uuid, p_kind text, p_org_limit int, p_total_limit int) returns uuid
language plpgsql security definer set search_path to ''
as $$
declare r uuid;
begin
  if not exists (select 1 from public.memberships where org_id = p_org and user_id = p_user) then
    raise exception 'No tenés acceso a este establecimiento' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_usage', 0));
  if (select count(*) from private.ai_usage where org_id = p_org and created_at > now() - interval '1 day') >= p_org_limit
     or (select count(*) from private.ai_usage where created_at > now() - interval '1 day') >= p_total_limit then
    return null;
  end if;
  insert into private.ai_usage (org_id, user_id, kind) values (p_org, p_user, p_kind) returning id into r;
  return r;
end $$;

create or replace function public.ai_finish(p_id uuid, p_model text, p_input int, p_output int, p_ok boolean) returns void
language sql security definer set search_path to ''
as $$ update private.ai_usage set model = p_model, input_tokens = p_input, output_tokens = p_output, ok = p_ok where id = p_id $$;

revoke execute on function public.ai_start(uuid, uuid, text, int, int), public.ai_finish(uuid, text, int, int, boolean) from public, anon, authenticated;
grant execute on function public.ai_start(uuid, uuid, text, int, int), public.ai_finish(uuid, text, int, int, boolean) to service_role;

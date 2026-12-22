-- Estado de la base tal como estaba el 22/12/2026, antes de la app del productor.
-- Está escrita para poder correr sobre una base que ya tiene todo esto sin cambiar nada.

create schema if not exists private;
grant usage on schema private to authenticated;

-- ---------- Tablas ----------
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  type text not null check (type in ('producer', 'workshop')),
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'manager', 'operator', 'technician')),
  primary key (org_id, user_id)
);
create index if not exists memberships_user_id_idx on public.memberships (user_id);

create table if not exists public.machines (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  category text not null,
  brand text not null,
  model text not null,
  year int,
  serial text,
  internal_code text,
  hours numeric not null default 0 check (hours >= 0),
  base_hours numeric not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists machines_org_id_idx on public.machines (org_id);

create table if not exists public.failure_reports (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines (id),
  title text not null,
  symptoms text not null,
  conditions text,
  severity int not null default 1 check (severity between 0 and 3),
  status int not null default 0 check (status between 0 and 6),
  hours numeric,
  reported_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  photos text[] not null default '{}'
);
create index if not exists failure_reports_machine_id_idx on public.failure_reports (machine_id);

create table if not exists public.report_comments (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.failure_reports (id),
  author uuid not null default auth.uid(),
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.repair_orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  machine_id uuid not null references public.machines (id),
  report_id uuid references public.failure_reports (id),
  workshop_id uuid not null references public.organizations (id),
  stage int not null default 0 check (stage between 0 and 6),
  description text not null,
  technician text,
  inspection text,
  preliminary_diagnosis text,
  estimate numeric check (estimate >= 0),
  confirmed_cause text,
  parts text,
  labor_hours numeric check (labor_hours >= 0),
  final_cost numeric check (final_cost >= 0),
  created_at timestamptz not null default now()
);
create index if not exists repair_orders_machine_id_idx on public.repair_orders (machine_id);
create index if not exists repair_orders_workshop_id_idx on public.repair_orders (workshop_id);

create table if not exists public.maintenance_tasks (
  id uuid primary key default gen_random_uuid(),
  machine_id uuid not null references public.machines (id),
  title text not null,
  due_hours numeric,
  due_date date,
  done_at date,
  cost numeric check (cost >= 0),
  constraint maintenance_tasks_check check (due_hours is not null or due_date is not null)
);
create index if not exists maintenance_tasks_machine_id_idx on public.maintenance_tasks (machine_id);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  title text not null,
  brand_model text,
  category text,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.history_events (
  id bigint primary key generated always as identity,
  machine_id uuid not null references public.machines (id),
  type text not null,
  detail text not null,
  cost numeric,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists history_events_machine_id_idx on public.history_events (machine_id);

-- ---------- Funciones internas ----------
create or replace function private.is_member(o uuid) returns boolean
language sql stable security definer set search_path to ''
as $$ select exists (select 1 from public.memberships where org_id = o and user_id = auth.uid()) $$;

create or replace function private.owns_machine(m uuid) returns boolean
language sql stable security definer set search_path to ''
as $$ select exists (select 1 from public.machines where id = m and private.is_member(org_id)) $$;

create or replace function private.shared_machine(m uuid) returns boolean
language sql stable security definer set search_path to ''
as $$ select exists (select 1 from public.repair_orders where machine_id = m and private.is_member(workshop_id)) $$;

create or replace function private.check_order() returns trigger
language plpgsql security definer set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.organizations where id = new.workshop_id and type = 'workshop') then
      raise exception 'El destinatario no es un taller';
    end if;
    if new.report_id is not null and not exists (select 1 from public.failure_reports where id = new.report_id and machine_id = new.machine_id) then
      raise exception 'La falla no corresponde a esa máquina';
    end if;
    new.technician := null; new.inspection := null; new.preliminary_diagnosis := null; new.estimate := null;
    new.confirmed_cause := null; new.parts := null; new.labor_hours := null; new.final_cost := null;
    return new;
  end if;
  if old.stage = 6 then raise exception 'La orden ya está cerrada'; end if;
  if (new.machine_id, new.workshop_id, new.report_id, new.created_at) is distinct from (old.machine_id, old.workshop_id, old.report_id, old.created_at) then
    raise exception 'Ese dato de la orden no se puede cambiar';
  end if;
  if old.stage = 3 then
    if not (private.owns_machine(old.machine_id) and new.stage = 4 and to_jsonb(new) - 'stage' = to_jsonb(old) - 'stage') then
      raise exception 'Solo el productor puede aprobar el presupuesto';
    end if;
  elsif not (private.is_member(old.workshop_id) and new.stage = old.stage + 1) then
    raise exception 'Cambio de etapa no permitido';
  end if;
  if old.stage >= 3 and new.estimate is distinct from old.estimate then raise exception 'El presupuesto enviado no se puede cambiar'; end if;
  if new.stage = 3 and new.estimate is null then raise exception 'Falta el presupuesto'; end if;
  if new.stage = 6 and (coalesce(trim(new.confirmed_cause), '') = '' or new.final_cost is null) then
    raise exception 'Falta la causa confirmada o el costo final';
  end if;
  return new;
end $$;

create or replace function private.log_event() returns trigger
language plpgsql security definer set search_path to ''
as $$
declare n text;
begin
  if tg_table_name = 'machines' then
    if tg_op = 'INSERT' then
      insert into public.history_events (machine_id, type, detail) values (new.id, 'registro', 'Máquina registrada');
    elsif new.hours is distinct from old.hours then
      insert into public.history_events (machine_id, type, detail) values (new.id, 'horas', 'Lectura de horas: ' || new.hours || ' h');
    end if;
  elsif tg_table_name = 'failure_reports' then
    insert into public.history_events (machine_id, type, detail) values (new.machine_id, 'falla', 'Falla reportada: ' || new.title);
  elsif tg_table_name = 'maintenance_tasks' then
    if new.done_at is not null and old.done_at is null then
      insert into public.history_events (machine_id, type, detail, cost) values (new.machine_id, 'mant', 'Mantenimiento completado: ' || new.title, new.cost);
    end if;
  else
    n := 'OR-' || lpad(new.number::text, 4, '0');
    if tg_op = 'INSERT' then
      insert into public.history_events (machine_id, type, detail) values (new.machine_id, 'orden', n || ': solicitud enviada al taller');
    elsif new.stage = 6 then
      insert into public.history_events (machine_id, type, detail) values (new.machine_id, 'diag', 'Causa confirmada por el taller: ' || new.confirmed_cause);
      insert into public.history_events (machine_id, type, detail, cost) values (new.machine_id, 'rep', n || ' completada. Repuestos: ' || coalesce(new.parts, 'sin dato'), new.final_cost);
    else
      insert into public.history_events (machine_id, type, detail) values (new.machine_id, 'orden', n || ': ' || (array['Recibida','Inspección','Diagnóstico','Presupuesto','Aprobada','En reparación'])[new.stage + 1]);
    end if;
    if new.report_id is not null and new.stage >= 4 then
      update public.failure_reports set status = new.stage - 1 where id = new.report_id;
    end if;
  end if;
  return null;
end $$;

grant execute on all functions in schema private to authenticated;

create or replace function public.create_organization(org_name text, org_type text) returns uuid
language plpgsql security definer set search_path to ''
as $$
declare o uuid;
begin
  if auth.uid() is null then raise exception 'Hay que iniciar sesión'; end if;
  insert into public.organizations (name, type) values (org_name, org_type) returning id into o;
  insert into public.memberships (org_id, user_id) values (o, auth.uid());
  return o;
end $$;
revoke execute on function public.create_organization(text, text) from public, anon;
grant execute on function public.create_organization(text, text) to authenticated;

-- ---------- Disparadores ----------
create or replace trigger log_machine after insert or update on public.machines for each row execute function private.log_event();
create or replace trigger log_report after insert on public.failure_reports for each row execute function private.log_event();
create or replace trigger log_order after insert or update on public.repair_orders for each row execute function private.log_event();
create or replace trigger log_task after update on public.maintenance_tasks for each row execute function private.log_event();
create or replace trigger check_order before insert or update on public.repair_orders for each row execute function private.check_order();

-- ---------- Permisos por fila ----------
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.machines enable row level security;
alter table public.failure_reports enable row level security;
alter table public.report_comments enable row level security;
alter table public.repair_orders enable row level security;
alter table public.maintenance_tasks enable row level security;
alter table public.documents enable row level security;
alter table public.history_events enable row level security;

revoke all on public.organizations, public.memberships, public.machines, public.failure_reports, public.report_comments,
  public.repair_orders, public.maintenance_tasks, public.documents, public.history_events from anon, authenticated;
grant select on public.organizations, public.memberships, public.history_events to authenticated;
grant select, insert on public.report_comments to authenticated;
grant select, insert, update on public.machines, public.failure_reports, public.repair_orders, public.maintenance_tasks, public.documents to authenticated;

drop policy if exists p_own on public.documents;
create policy p_own on public.documents for all to authenticated using (private.is_member(org_id)) with check (private.is_member(org_id));

drop policy if exists p_add on public.failure_reports;
create policy p_add on public.failure_reports for insert to authenticated with check (private.owns_machine(machine_id) and reported_by = auth.uid());
drop policy if exists p_edit on public.failure_reports;
create policy p_edit on public.failure_reports for update to authenticated using (private.owns_machine(machine_id)) with check (private.owns_machine(machine_id));
drop policy if exists p_read on public.failure_reports;
create policy p_read on public.failure_reports for select to authenticated using (private.owns_machine(machine_id) or private.shared_machine(machine_id));

drop policy if exists p_read on public.history_events;
create policy p_read on public.history_events for select to authenticated using (private.owns_machine(machine_id) or private.shared_machine(machine_id));

drop policy if exists p_own on public.machines;
create policy p_own on public.machines for all to authenticated using (private.is_member(org_id)) with check (private.is_member(org_id));
drop policy if exists p_shared on public.machines;
create policy p_shared on public.machines for select to authenticated using (private.shared_machine(id));

drop policy if exists p_own on public.maintenance_tasks;
create policy p_own on public.maintenance_tasks for all to authenticated using (private.owns_machine(machine_id)) with check (private.owns_machine(machine_id));
drop policy if exists p_shared on public.maintenance_tasks;
create policy p_shared on public.maintenance_tasks for select to authenticated using (private.shared_machine(machine_id));

drop policy if exists p_read on public.memberships;
create policy p_read on public.memberships for select to authenticated using (user_id = auth.uid());

drop policy if exists p_read on public.organizations;
create policy p_read on public.organizations for select to authenticated using (
  type = 'workshop' or private.is_member(id)
  or exists (select 1 from public.machines m where m.org_id = organizations.id and private.shared_machine(m.id))
);

drop policy if exists p_add on public.repair_orders;
create policy p_add on public.repair_orders for insert to authenticated with check (private.owns_machine(machine_id) and stage = 0);
drop policy if exists p_edit on public.repair_orders;
create policy p_edit on public.repair_orders for update to authenticated using (private.owns_machine(machine_id) or private.is_member(workshop_id));
drop policy if exists p_read on public.repair_orders;
create policy p_read on public.repair_orders for select to authenticated using (private.owns_machine(machine_id) or private.is_member(workshop_id));

drop policy if exists p_add on public.report_comments;
create policy p_add on public.report_comments for insert to authenticated with check (
  author = auth.uid() and exists (select 1 from public.failure_reports r where r.id = report_comments.report_id)
);
drop policy if exists p_read on public.report_comments;
create policy p_read on public.report_comments for select to authenticated using (
  exists (select 1 from public.failure_reports r where r.id = report_comments.report_id)
);

-- ---------- Fotos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "fotos: subir" on storage.objects;
create policy "fotos: subir" on storage.objects for insert to authenticated with check (
  case when bucket_id = 'fotos' then private.owns_machine(((storage.foldername(name))[1])::uuid) else false end
);
drop policy if exists "fotos: ver" on storage.objects;
create policy "fotos: ver" on storage.objects for select to authenticated using (
  case when bucket_id = 'fotos' then private.owns_machine(((storage.foldername(name))[1])::uuid) or private.shared_machine(((storage.foldername(name))[1])::uuid) else false end
);

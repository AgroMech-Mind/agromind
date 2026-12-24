-- La app pasa a llamarse Mechagro. Lo único de la base que se ve con el nombre es el primer registro de cada máquina.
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
      values (new.org_id, new.id, 'registro', 'Cargada en Mechagro', 'persona', new.created_at);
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

update public.events set title = 'Cargada en Mechagro' where type = 'registro' and title = 'Cargada en AgroMind';

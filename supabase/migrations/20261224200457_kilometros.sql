-- Una camioneta se mide en kilómetros y usa las mismas columnas que las horas (hours, base_hours, reading, worked, due_hours, every_hours):
-- la unidad sale del tipo de máquina. Un viaje pasa los 1.000 más fácil que un día de trabajo.
alter table public.events
  drop constraint events_worked_check,
  add constraint events_worked_check check (worked > 0 and worked <= 5000);

comment on column public.events.reading is 'Lo que marca: horas del horómetro o, en una Camioneta, kilómetros';
comment on column public.events.worked is 'Lo que se suma: horas trabajadas o, en una Camioneta, kilómetros recorridos';
comment on column public.machines.hours is 'Horas o, en una Camioneta, kilómetros. Se calcula de los registros';

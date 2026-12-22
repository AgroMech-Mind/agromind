/** Lo que muestran las pantallas, calculado una sola vez por cada cambio en los datos. */
import type { Data } from '../data/store';
import { byNewest, dailyUse, machineHours, machineState, openIssues, taskStatus, type MachineState, type TaskStatus } from './derive';
import type { LogEvent, Machine } from './types';

export interface View {
  data: Data;
  now: Date;
  /** Máquinas en uso, primero las que se usaron último. */
  machines: Machine[];
  archived: Machine[];
  /** Todo lo que no está anulado, de lo más nuevo a lo más viejo. */
  events: LogEvent[];
  byMachine: ReadonlyMap<string, LogEvent[]>;
  hours: ReadonlyMap<string, number>;
  use: ReadonlyMap<string, number | null>;
  /** Fallas y pendientes abiertos, por gravedad. */
  issues: LogEvent[];
  /** Mantenimientos programados sin terminar, por urgencia. */
  tasks: TaskStatus[];
  state: ReadonlyMap<string, MachineState>;
  /** Falta decir de qué máquina es, o qué fue. */
  incomplete: LogEvent[];
}

const URGENCY = { vencido: 0, pronto: 1, 'al-dia': 2, hecho: 3 };

export function buildView(data: Data, now: Date): View {
  const events = [...data.events.values()].filter((e) => !e.voided_at).sort(byNewest);
  const byMachine = new Map<string, LogEvent[]>();
  for (const e of events) if (e.machine_id) { const l = byMachine.get(e.machine_id); if (l) l.push(e); else byMachine.set(e.machine_id, [e]); }
  const own = (m: Machine) => byMachine.get(m.id) ?? [];

  const lastUse = (m: Machine) => own(m).find((e) => e.type !== 'registro')?.created_at ?? '';
  const all = [...data.machines.values()].sort((a, b) => lastUse(b).localeCompare(lastUse(a)) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const machines = all.filter((m) => !m.archived), active = new Set(machines.map((m) => m.id));
  const hours = new Map(all.map((m) => [m.id, machineHours(m, own(m))]));
  const use = new Map(all.map((m) => [m.id, dailyUse(m, own(m), +now)]));

  const issues = openIssues(events).filter((e) => !e.machine_id || active.has(e.machine_id));
  const tasks = [...data.tasks.values()]
    .filter((t) => !t.voided_at && active.has(t.machine_id))
    .map((t) => { const m = data.machines.get(t.machine_id)!; return taskStatus(t, m, own(m), now, use.get(m.id) ?? null); })
    .filter((t) => t.state !== 'hecho')
    .sort((a, b) => URGENCY[a.state] - URGENCY[b.state] || nearness(a) - nearness(b));
  return {
    data, now, machines, archived: all.filter((m) => m.archived), events, byMachine, hours, use, issues, tasks,
    state: new Map(all.map((m) => [m.id, machineState(m.id, issues, tasks)])),
    incomplete: events.filter((e) => (e.doubt || !e.machine_id) && (!e.machine_id || active.has(e.machine_id))),
  };
}

/** Días que faltan, para ordenar juntos los de horas y los de fecha. */
const nearness = (t: TaskStatus): number => Math.min(t.daysLeft ?? Infinity, t.estimate ?? (t.hoursLeft == null ? Infinity : t.hoursLeft / 6));

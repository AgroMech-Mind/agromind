/**
 * Todo lo que se calcula a partir de la línea de tiempo: horas, vencimientos, qué sigue abierto y costos.
 * machineHours hace la misma cuenta que private.machine_hours en la base; tests/base compara las dos.
 * Donde dice horas, en una camioneta son kilómetros: la cuenta es la misma y lo que cambia está en meter.ts.
 */
import { METER, unitOf, type Unit } from './meter';
import type { Currency, LogEvent, Machine, Task } from './types';

const ms = (s: string): number => Date.parse(s);
const DAY = 864e5;

/** Del más nuevo al más viejo, con el mismo desempate que la base. */
export const byNewest = (a: LogEvent, b: LogEvent): number =>
  ms(b.occurred_at) - ms(a.occurred_at) || ms(b.created_at) - ms(a.created_at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

const round = (n: number): number => Math.round(n * 100) / 100;

/** Horas de la máquina en un momento: la última lectura aplicada más las horas trabajadas que se anotaron después. */
export function machineHours(m: Machine, events: readonly LogEvent[], until = Infinity): number {
  const born = ms(m.created_at);
  let last: LogEvent | null = null;
  for (const e of events) {
    if (e.machine_id !== m.id || e.voided_at || e.reading == null || !e.reading_ok) continue;
    const t = ms(e.occurred_at);
    if (t >= born && t <= until && (!last || byNewest(e, last) < 0)) last = e;
  }
  const from = last ? ms(last.occurred_at) : born;
  let hours = Number(last?.reading ?? m.base_hours);
  for (const e of events) {
    if (e.machine_id !== m.id || e.voided_at || e.reading != null || e.worked == null) continue;
    const t = ms(e.occurred_at);
    if (t > from && t <= until) hours += Number(e.worked);
  }
  return round(hours);
}

/** ¿Tiene sentido esta lectura? Una menor que la anterior o un salto enorme se anotan, pero no se aplican solos. */
export function plausibleReading(reading: number, current: number, u: Unit): boolean {
  return current === 0 || (reading >= current && reading <= current + METER[u].jump);
}

/**
 * ¿Entra esta lectura entre las otras de la máquina, en su fecha? Al cargar historial viejo, lo que marcaba en marzo
 * se compara con lo de marzo: tiene que ser más que la lectura de antes y menos que la de después.
 */
export function readingFits(m: Machine, events: readonly LogEvent[], e: Pick<LogEvent, 'id' | 'occurred_at'> & { reading: number }): boolean {
  const at = ms(e.occurred_at), born = ms(m.created_at), base = Number(m.base_hours);
  const others = events.filter((x) => x.machine_id === m.id && x.id !== e.id && !x.voided_at && x.reading != null && x.reading_ok).sort(byNewest);
  const before = others.find((x) => ms(x.occurred_at) <= at), after = others.filter((x) => ms(x.occurred_at) > at).at(-1);
  // Lo que marcaba al cargarla vale como una lectura de ese día.
  const next = after && (at >= born || base === 0 || ms(after.occurred_at) < born) ? Number(after.reading) : at < born && base > 0 ? base : Infinity;
  if (e.reading > next) return false;
  if (at < born) return !before || e.reading >= Number(before.reading);
  return plausibleReading(e.reading, machineHours(m, events.filter((x) => x.id !== e.id), at), unitOf(m));
}

/** Horas por día al ritmo de los últimos meses, o null si todavía no hay con qué calcularlo. */
export function dailyUse(m: Machine, events: readonly LogEvent[], now: number): number | null {
  const own = events.filter((e) => e.machine_id === m.id && !e.voided_at && ((e.reading != null && e.reading_ok) || e.worked != null));
  const since = now - 90 * DAY;
  const start = Math.max(ms(m.created_at), since);
  const first = m.base_hours > 0 || start > ms(m.created_at) ? start : Math.min(...own.map((e) => ms(e.occurred_at)));
  const days = (now - first) / DAY;
  if (!own.length || !(days >= 7)) return null;
  const used = machineHours(m, own, now) - machineHours(m, own, first);
  return used > 0 ? used / days : null;
}

/** 'AAAA-MM-DD' en la hora local. */
export const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromKey = (k: string): Date => { const [y, m, d] = k.split('-').map(Number); return new Date(y!, m! - 1, d); };
export const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysUntil = (key: string, now: Date): number => Math.round((+fromKey(key) - +fromKey(dateKey(now))) / DAY);

export interface TaskStatus {
  task: Task;
  unit: Unit;
  /** Última vez que se hizo. */
  last: LogEvent | null;
  dueHours: number | null;
  dueDate: string | null;
  hoursLeft: number | null;
  daysLeft: number | null;
  /** Días que faltan para llegar a las horas, al ritmo actual. */
  estimate: number | null;
  state: (typeof STATES)[number];
  /** Qué manda cuando vence por horas y por fecha: lo que está más apurado. */
  by: 'horas' | 'fecha';
}
const STATES = ['vencido', 'pronto', 'al-dia', 'hecho'] as const;

export function taskStatus(task: Task, m: Machine, events: readonly LogEvent[], now: Date, use = dailyUse(m, events, +now)): TaskStatus {
  const done = events.filter((e) => e.task_id === task.id && !e.voided_at).sort(byNewest);
  const last = done[0] ?? null;
  let dueHours = task.due_hours, dueDate = task.due_date;
  if (last) {
    dueHours = task.every_hours ? round(machineHours(m, events, ms(last.occurred_at)) + Number(task.every_hours)) : null;
    dueDate = task.every_days ? dateKey(addDays(new Date(last.occurred_at), task.every_days)) : null;
  } else if (task.done_at && !task.every_hours && !task.every_days) {
    dueHours = dueDate = null; // cumplido en la versión anterior de la app
  }
  const hoursLeft = dueHours == null ? null : round(Number(dueHours) - machineHours(m, events));
  const daysLeft = dueDate == null ? null : daysUntil(dueDate, now);
  const unit = unitOf(m), { soon } = METER[unit], soonHours = Math.min(soon, task.every_hours ? Number(task.every_hours) * 0.2 : soon);
  const soonDays = Math.min(15, task.every_days ? task.every_days * 0.25 : 15);
  const byHours = hoursLeft == null ? 3 : hoursLeft <= 0 ? 0 : hoursLeft <= soonHours ? 1 : 2;
  const byDate = daysLeft == null ? 3 : daysLeft < 0 ? 0 : daysLeft <= soonDays ? 1 : 2;
  return {
    task, unit, last, dueHours, dueDate, hoursLeft, daysLeft, state: STATES[Math.min(byHours, byDate)]!, by: byDate < byHours ? 'fecha' : 'horas',
    estimate: hoursLeft != null && hoursLeft > 0 && use ? Math.round(hoursLeft / use) : null,
  };
}

/** Fallas y pendientes que nadie resolvió todavía: primero lo más grave y, a igual gravedad, lo más viejo. */
export function openIssues(events: readonly LogEvent[]): LogEvent[] {
  const resolved = new Set(events.filter((e) => !e.voided_at && e.resolves_id).map((e) => e.resolves_id));
  return events
    .filter((e) => (e.type === 'falla' || e.type === 'pend') && !e.voided_at && !resolved.has(e.id))
    .sort((a, b) => (b.severity ?? -1) - (a.severity ?? -1) || ms(a.occurred_at) - ms(b.occurred_at));
}

export type MachineState = 'critica' | 'revisar' | 'operativa';
export function machineState(machineId: string, issues: readonly LogEvent[], tasks: readonly TaskStatus[]): MachineState {
  const own = issues.filter((e) => e.machine_id === machineId && e.type === 'falla');
  if (own.some((e) => (e.severity ?? 0) >= 3)) return 'critica';
  return own.length || tasks.some((t) => t.task.machine_id === machineId && t.state === 'vencido') ? 'revisar' : 'operativa';
}

// ---------- Números ----------

export interface Period { from: number; to: number }
export interface Sums { cost: Record<Currency, number>; liters: number; failures: number; maintenance: number }
export interface MachineTotals extends Sums {
  machine: Machine;
  unit: Unit;
  /** Horas trabajadas en el período. */
  hours: number;
}

/** Horas que trabajó en el período. Si se cargó sin horas, se cuenta desde la primera lectura. */
export function workedHours(m: Machine, events: readonly LogEvent[], p: Period): number {
  let start = machineHours(m, events, p.from);
  if (start === 0) {
    const first = events.filter((e) => e.machine_id === m.id && !e.voided_at && e.reading != null && e.reading_ok && ms(e.occurred_at) >= ms(m.created_at)).sort(byNewest).at(-1);
    if (first && ms(first.occurred_at) > p.from) start = Number(first.reading);
  }
  return Math.max(0, round(machineHours(m, events, p.to) - start));
}

/** Lo que se gastó. El monto de algo pendiente es un presupuesto: cuenta recién cuando se hace. */
export const spent = (e: Pick<LogEvent, 'type' | 'cost'>): number => (e.type === 'pend' ? 0 : Number(e.cost ?? 0));

/** Lo que suman los registros de un período, tengan máquina o todavía no. */
export function sums(events: readonly LogEvent[], p: Period): Sums {
  const sum: Sums = { cost: { USD: 0, ARS: 0 }, liters: 0, failures: 0, maintenance: 0 };
  for (const e of events) {
    const t = ms(e.occurred_at);
    if (e.voided_at || t < p.from || t > p.to) continue;
    sum.cost[e.currency] = round(sum.cost[e.currency] + spent(e));
    if (e.type === 'comb' && e.liters) sum.liters = round(sum.liters + Number(e.liters));
    if (e.type === 'falla') sum.failures++;
    if (e.type === 'mant') sum.maintenance++;
  }
  return sum;
}

export const totals = (machines: readonly Machine[], events: readonly LogEvent[], p: Period): MachineTotals[] => machines.map((machine) => {
  const own = events.filter((e) => e.machine_id === machine.id && !e.voided_at);
  return { machine, unit: unitOf(machine), ...sums(own, p), hours: workedHours(machine, own, p) };
});

/** Litros por hora o cada 100 kilómetros. Con poco uso anotado no dice nada, y no se muestra. */
export const consumption = (r: MachineTotals): number | null => (r.liters > 0 && r.hours >= METER[r.unit].enough ? (r.liters / r.hours) * METER[r.unit].per : null);

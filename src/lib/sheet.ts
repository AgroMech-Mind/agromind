/**
 * Las planillas: qué va en cada renglón de la hoja de una máquina, y en la de todas.
 * Son cuentas, sin pantalla: cómo se ven está en app/parts/grid.tsx, y cómo se bajan a Excel, en workbook.ts.
 */
import { addDays, byNewest, dateKey, spent, sums, type MachineState, type Sums, type TaskStatus } from './derive';
import { date, daysBetween, machineDetail, machineName, monthName } from './format';
import { METER, typeLabel, unitOf, type Unit } from './meter';
import { plain } from './text';
import type { Currency, EventType, LogEvent, Machine } from './types';
import type { View } from './view';

/** Las hojas del historial. En «uso» entra todo lo que diga horas o kilómetros, sea lo que sea. */
export type SheetKind = 'todo' | 'roturas' | 'trabajos' | 'combustible' | 'uso' | 'notas';
const TYPES: Record<Exclude<SheetKind, 'todo' | 'uso'>, EventType[]> = {
  roturas: ['falla', 'diag'], trabajos: ['mant', 'rep', 'orden'], combustible: ['comb'], notas: ['nota', 'pend'],
};

export interface Row {
  e: LogEvent;
  /** Con qué se arregló, si es algo que se rompió o quedó pendiente. */
  by: LogEvent | null;
  /** Lo que arregla, si es un arreglo. */
  of: LogEvent | null;
  /** Los días que estuvo así o, si sigue abierto, los que lleva. */
  days: number | null;
  /** Lo que marcaba después de esto, y cuánto sumó. */
  at: number | null;
  grew: number | null;
  /** Lo que costó y, si es una rotura, también su arreglo. */
  cost: Record<Currency, number>;
}

/** El color de cada cosa: bien, pronto, vencido, falla, o nada que mirar. Son los de base.css. */
export type Tone = 'ok' | 'wn' | 'av' | 'er' | 'mu';
export const severityTone = (s: number | null): Tone => ((s ?? 0) >= 2 ? 'er' : s === 1 ? 'wn' : 'mu');
export const typeTone = (e: Pick<LogEvent, 'type' | 'severity'>): Tone => (e.type === 'falla' ? severityTone(e.severity) : e.type === 'mant' || e.type === 'rep' ? 'ok' : e.type === 'pend' ? 'wn' : 'mu');
/** Cómo está una máquina: su color, cómo se dice y cómo se dice de varias. */
export const STATE = { critica: ['er', 'Falla crítica', 'Con falla crítica'], revisar: ['wn', 'Para revisar', 'Para revisar'], operativa: ['ok', 'Operativa', 'Operativas'] } as const satisfies Record<MachineState, readonly [Tone, string, string]>;

export const titleOf = (e: LogEvent, u: Unit): string => (e.type === 'horas' && e.title === METER[u].worked && e.reading != null ? METER[u].reading : e.title);
export const photosOf = (v: View, e: LogEvent): number => (e.entry_id ? v.data.entries.get(e.entry_id)?.photos.length ?? 0 : 0);
/** Lo que falta decir de un registro para que la planilla esté completa. */
export const missing = (v: View, e: LogEvent, u: Unit): string | null =>
  e.doubt || !e.machine_id || v.unclear.has(e.id) ? 'Falta completar' : e.reading_ok ? null : `Revisar ${u === 'km' ? 'los kilómetros' : 'las horas'}`;

const EVER = { from: -Infinity, to: Infinity };
const none = (): Record<Currency, number> => ({ USD: 0, ARS: 0 });
const round = (n: number): number => Math.round(n * 100) / 100;

/** Con qué se cerró cada falla y cada pendiente. Si se anotó dos veces, vale la primera. */
export function repairs(events: readonly LogEvent[]): Map<string, LogEvent> {
  const out = new Map<string, LogEvent>();
  for (const e of [...events].sort(byNewest)) if (e.resolves_id && !e.voided_at) out.set(e.resolves_id, e);
  return out;
}

/** El historial de una máquina, de lo más nuevo a lo más viejo, con lo que cada renglón necesita del resto. Sin máquina, lo que todavía no se sabe de cuál es. */
export function historyOf(v: View, m: Machine | null): Row[] {
  const own = m ? v.byMachine.get(m.id) ?? [] : v.events.filter((e) => !e.machine_id), closed = repairs(own), born = m ? Date.parse(m.created_at) : Infinity, base = Number(m?.base_hours ?? 0);
  // Se recorre de lo más viejo a lo más nuevo, llevando lo que iba marcando.
  let at: number | null = null, started = false;
  const rows = [...own].reverse().map((e): Row => {
    if (!started && Date.parse(e.occurred_at) >= born) { started = true; if (base > 0) at = base; }
    const before: number | null = m ? at : null, reading = e.reading != null && e.reading_ok ? Number(e.reading) : null;
    if (reading != null) at = reading; else if (e.worked != null && e.reading == null) at = at == null ? null : round(at + Number(e.worked));
    const by = closed.get(e.id) ?? null, of = e.resolves_id ? v.data.events.get(e.resolves_id) ?? null : null, cost = none();
    cost[e.currency] += spent(e);
    if (by && e.type === 'falla') cost[by.currency] = round(cost[by.currency] + spent(by));
    return {
      e, by, of, cost, days: e.type === 'falla' || e.type === 'pend' ? Math.max(0, daysBetween(e.occurred_at, by?.occurred_at ?? v.now)) : null,
      at: reading ?? (m && e.worked != null ? at : null), grew: reading != null ? (before == null ? null : round(reading - before)) : e.worked != null ? Number(e.worked) : null,
    };
  });
  return rows.reverse();
}

export const inSheet = (r: Row, kind: SheetKind): boolean =>
  kind === 'todo' || (kind === 'uso' ? r.e.reading != null || r.e.worked != null || r.e.type === 'horas' : TYPES[kind].includes(r.e.type));

/** Busca en lo que dice el renglón, y también en su fecha: «correa», «12/2025», «marzo 2025». */
export function finds(v: View, r: Row, query: string): boolean {
  const day = date(r.e.occurred_at), key = dateKey(new Date(r.e.occurred_at)), u = unitOf(v.data.machines.get(r.e.machine_id ?? ''));
  const text = plain([r.e.title, r.e.entry_id && v.data.entries.get(r.e.entry_id)?.text, typeLabel(r.e.type, u), day, monthName(key.slice(0, 7)), r.by && `${r.by.title} ${date(r.by.occurred_at)}`, r.of?.title].filter(Boolean).join(' · '));
  return plain(query).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** Renglones juntos y lo que suman. `repairs` es el costo de lo que se rompió con sus arreglos; `grew`, lo que sumó en horas o kilómetros. */
export interface Block { key: string; name: string; rows: Row[]; sum: Sums; repairs: Record<Currency, number>; grew: number; open: number }

export function block(key: string, name: string, rows: Row[]): Block {
  // Un arreglo que cerró dos roturas se pagó una sola vez.
  const paid = new Set(rows.flatMap((r) => (r.e.type === 'falla' ? [r.e, ...(r.by ? [r.by] : [])] : [])));
  return {
    key, name, rows, sum: sums(rows.map((r) => r.e), EVER), repairs: sums([...paid], EVER).cost,
    // Una corrección para atrás no resta.
    grew: round(rows.reduce((a, r) => a + Math.max(0, r.grew ?? 0), 0)), open: rows.filter((r) => r.days != null && !r.by).length,
  };
}
/** Renglones agrupados por mes, cada uno con su subtotal. Si hay pocos por mes, por año: un título por renglón no ordena nada. */
export function blocks(rows: readonly Row[]): Block[] {
  const month = (r: Row) => dateKey(new Date(r.e.occurred_at)).slice(0, 7), months = new Set(rows.map(month)).size;
  const cut = rows.length < months * 2 ? 4 : 7, out: { key: string; rows: Row[] }[] = [];
  for (const r of rows) { const key = month(r).slice(0, cut), last = out.at(-1); if (last?.key === key) last.rows.push(r); else out.push({ key, rows: [r] }); }
  return out.map((b) => block(b.key, monthName(b.key), b.rows));
}

// ---------- Todas las máquinas ----------

export interface FleetRow {
  m: Machine;
  state: MachineState;
  /** Por qué está así: la falla más grave o, si no hay, el mantenimiento vencido. */
  issue: LogEvent | null;
  overdue: TaskStatus | null;
  /** Fallas y pendientes sin cerrar. */
  failures: number;
  chores: number;
  hours: number;
  /** De cuándo es la última lectura. Null si nunca se cargó. */
  read: string | null;
  /** El mantenimiento que viene primero. */
  next: TaskStatus | null;
  /** Lo último que se anotó. */
  last: LogEvent | null;
  /** Lo gastado en los últimos doce meses. */
  cost: Record<Currency, number>;
}

/** Las máquinas en el orden en que se cargaron: en una planilla, cada una tiene su lugar. */
export const inOrder = (machines: readonly Machine[]): Machine[] => [...machines].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));

export function fleet(v: View, machines: readonly Machine[] = v.machines): FleetRow[] {
  const from = +addDays(v.now, -365);
  return inOrder(machines).map((m) => {
    const own = v.byMachine.get(m.id) ?? [], issues = v.issues.filter((i) => i.machine_id === m.id), tasks = v.tasks.filter((t) => t.task.machine_id === m.id);
    const failures = issues.filter((i) => i.type === 'falla'), hours = v.hours.get(m.id) ?? 0;
    const reading = own.find((e) => (e.reading != null && e.reading_ok && Date.parse(e.occurred_at) >= Date.parse(m.created_at)) || (e.reading == null && e.worked != null));
    return {
      m, state: v.state.get(m.id) ?? 'operativa', issue: failures[0] ?? null, overdue: tasks.find((t) => t.state === 'vencido') ?? null,
      failures: failures.length, chores: issues.length - failures.length, hours, read: reading?.occurred_at ?? (hours > 0 ? m.created_at : null), next: tasks[0] ?? null,
      last: own.find((e) => e.type !== 'registro') ?? null, cost: sums(own, { from, to: Infinity }).cost,
    };
  });
}

const RANK: Record<MachineState, number> = { critica: 0, revisar: 1, operativa: 2 };
export type FleetSort = 'estado' | 'nombre' | 'horas' | 'proximo' | 'ultimo' | 'gasto';
/** Ordena como al tocar el título de una columna. A igualdad, quedan en su lugar de siempre. */
export function sorted(rows: readonly FleetRow[], by: FleetSort): FleetRow[] {
  const next = (r: FleetRow) => (!r.next ? Infinity : r.next.state === 'vencido' ? -1 : Math.min(r.next.daysLeft ?? Infinity, r.next.estimate ?? 9e4));
  const keys: Record<FleetSort, (a: FleetRow, b: FleetRow) => number> = {
    estado: (a, b) => RANK[a.state] - RANK[b.state],
    nombre: (a, b) => machineName(a.m).localeCompare(machineName(b.m), 'es', { numeric: true }),
    horas: (a, b) => b.hours - a.hours,
    proximo: (a, b) => next(a) - next(b) || 0,
    ultimo: (a, b) => (b.last?.occurred_at ?? '').localeCompare(a.last?.occurred_at ?? ''),
    gasto: (a, b) => b.cost.USD - a.cost.USD || b.cost.ARS - a.cost.ARS,
  };
  return [...rows].sort((a, b) => keys[by](a, b) || 0);
}

export const fleetFinds = (r: FleetRow, query: string): boolean => plain([r.m.nickname, r.m.brand, r.m.model, r.m.category, r.m.internal_code, machineDetail(r.m)].join(' ')).includes(plain(query.trim()));

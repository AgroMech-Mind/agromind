import type { Entry, LogEvent, Machine, Task } from '../../src/lib/types';
import { buildView, type View } from '../../src/lib/view';

let n = 0;
export const id = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

export const maquina = (x: Partial<Machine> = {}): Machine => ({
  id: id(), org_id: 'o1', category: 'Tractor', brand: 'John Deere', model: '6155M', nickname: null, internal_code: null, serial: null,
  year: null, hours: 0, base_hours: 1000, archived: false, created_at: '2026-01-01T12:00:00.000Z', ...x,
});
export const evento = (m: Machine | null, cuando: string, x: Partial<LogEvent> = {}): LogEvent => ({
  id: id(), org_id: 'o1', entry_id: null, machine_id: m?.id ?? null, type: 'nota', title: 'Algo', severity: null, reading: null, reading_ok: true,
  worked: null, liters: null, cost: null, currency: 'USD', task_id: null, resolves_id: null, doubt: false, reader: 'reglas',
  occurred_at: cuando.length === 10 ? `${cuando}T12:00:00.000Z` : cuando, voided_at: null, created_at: cuando.length === 10 ? `${cuando}T12:00:00.000Z` : cuando, ...x,
});
export const plan = (m: Machine, x: Partial<Task> = {}): Task => ({
  id: id(), machine_id: m.id, title: 'Service', due_hours: null, due_date: null, every_hours: null, every_days: null, done_at: null,
  voided_at: null, created_at: '2026-01-01T12:00:00.000Z', ...x,
});

/** Lo que verían las pantallas con esos datos. */
export function vista(ahora: Date, events: LogEvent[], machines: Machine[], x: { tasks?: Task[]; entries?: Entry[] } = {}): View {
  const idx = <T extends { id: string }>(l: T[] = []) => new Map(l.map((r) => [r.id, r]));
  return buildView({ machines: idx(machines), tasks: idx(x.tasks), entries: idx(x.entries), events: idx(events), outbox: [], synced: 'x' }, ahora);
}

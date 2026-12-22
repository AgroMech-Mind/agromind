import { describe, expect, it } from 'vitest';
import type { Change, Data } from '../../src/data/store';
import { applyInterpretation, capture, correct, resolve, shortcuts, suggestions, tap, voidEntry } from '../../src/lib/log';
import type { Entry, LogEvent, Machine, Task } from '../../src/lib/types';
import { buildView, type View } from '../../src/lib/view';
import { evento, maquina, plan } from './hechos';

const ahora = new Date(2026, 11, 22, 10, 0);
const jd = maquina({ brand: 'John Deere', model: '6155M', base_hours: 4800 }), puma = maquina({ brand: 'Case IH', model: 'Puma 185', base_hours: 6100 });

function mundo(x: { machines?: Machine[]; tasks?: Task[]; events?: LogEvent[]; entries?: Entry[] } = {}): View {
  const idx = <T extends { id: string }>(l: T[] = []) => new Map(l.map((r) => [r.id, r]));
  const d: Data = { machines: idx(x.machines ?? [jd, puma]), tasks: idx(x.tasks), entries: idx(x.entries), events: idx(x.events), outbox: [], synced: 'x' };
  return buildView(d, ahora);
}
/** Aplica los cambios y vuelve a calcular todo. */
function despues(v: View, cambios: Change[]): View {
  const d = { machines: new Map(v.data.machines), tasks: new Map(v.data.tasks), entries: new Map(v.data.entries), events: new Map(v.data.events) } as Record<string, Map<string, any>>;
  for (const c of cambios) {
    if (c.kind === 'insert') d[c.table]!.set(c.row.id, c.row);
    if (c.kind === 'update') d[c.table]!.set(c.id, { ...d[c.table]!.get(c.id), ...c.patch });
  }
  return buildView({ ...(d as unknown as Data), outbox: [], synced: 'x' }, ahora);
}
const anota = (v: View, text: string, x: object = {}) => capture(v, 'o1', { text, source: 'texto', now: ahora, ...x });

describe('anotar', () => {
  it('una frase queda como registro y evento, y mueve las horas', () => {
    const v = mundo(), c = anota(v, 'El 6155 pierde aceite por el cárter, 4830 horas');
    expect(c.entry.text).toBe('El 6155 pierde aceite por el cárter, 4830 horas');
    expect(c.events).toMatchObject([{ machine_id: jd.id, type: 'falla', severity: 2, reading: 4830, reading_ok: true, entry_id: c.entry.id }]);
    const d = despues(v, c.changes);
    expect(d.hours.get(jd.id)).toBe(4830);
    expect(d.issues).toHaveLength(1);
    expect(d.state.get(jd.id)).toBe('revisar');
    expect(d.machines[0]!.id).toBe(jd.id); // la que se usó último va primero
  });

  it('una lectura rara se anota pero no cambia las horas; «usar igual» la aplica', () => {
    const v = mundo(), c = anota(v, 'El 6155 tiene 4380 horas');
    expect(c.events[0]).toMatchObject({ reading: 4380, reading_ok: false });
    const d = despues(v, c.changes);
    expect(d.hours.get(jd.id)).toBe(4800);
    expect(despues(d, correct(d, c.events[0]!, { reading_ok: true })).hours.get(jd.id)).toBe(4380);
  });

  it('«ayer» queda con fecha de ayer', () => {
    const c = anota(mundo(), 'Ayer engrasé el Puma');
    expect(new Date(c.events[0]!.occurred_at).getDate()).toBe(21);
  });

  it('una foto sola queda para completar', () => {
    const c = anota(mundo(), '', { photos: [new Blob(['x'])], source: 'foto', machine: puma.id });
    expect(c.events).toMatchObject([{ machine_id: puma.id, doubt: true, title: 'Foto sin detalle' }]);
    expect(c.entry.photos).toEqual([`o1/${c.entry.id}/0.jpg`]);
    expect(c.changes.map((x) => x.kind)).toEqual(['insert', 'insert', 'photo']);
    expect(c.clear).toBe(false);
  });

  it('si falta la máquina queda para completar, y al elegirla se acomoda todo', () => {
    const v = mundo(), c = anota(v, 'pierde aceite, 4830 horas'), d = despues(v, c.changes);
    expect(d.incomplete).toHaveLength(1);
    const f = despues(d, correct(d, c.events[0]!, { machine_id: jd.id }));
    expect(f.incomplete).toEqual([]);
    expect(f.hours.get(jd.id)).toBe(4830);
  });

  it('deshacer anula todo y se puede recuperar', () => {
    const v = mundo(), c = anota(v, 'Engrasé el 6155 y el Puma'), d = despues(v, c.changes);
    expect(d.events).toHaveLength(2);
    const u = despues(d, voidEntry(d.data, c.entry.id, false, ahora));
    expect(u.events).toHaveLength(0);
    expect(despues(u, voidEntry(u.data, c.entry.id, true)).events).toHaveLength(2);
  });
});

describe('lo que se resuelve solo', () => {
  const service = plan(jd, { title: 'Service', due_hours: 4850, every_hours: 250 });
  const rota = evento(jd, '2026-12-10', { type: 'falla', title: 'Se rompió la manguera del hidráulico', severity: 3 });

  it('el service cumple el plan y programa el próximo', () => {
    const v = mundo({ tasks: [service] });
    expect(v.tasks[0]!.state).toBe('pronto');
    const c = anota(v, 'Le hice el service al 6155, 4845 horas, 420 dólares');
    expect(c.events[0]).toMatchObject({ task_id: service.id, cost: 420 });
    expect(despues(v, c.changes).tasks[0]).toMatchObject({ dueHours: 5095, state: 'al-dia' });
  });

  it('el arreglo cierra la falla; si se anula, vuelve a quedar abierta', () => {
    const v = mundo({ events: [rota] });
    expect(v.state.get(jd.id)).toBe('critica');
    const c = anota(v, 'Le cambié la manguera al 6155'), d = despues(v, c.changes);
    expect(c.events[0]!.resolves_id).toBe(rota.id);
    expect(d.state.get(jd.id)).toBe('operativa');
    expect(despues(d, voidEntry(d.data, c.entry.id)).issues).toHaveLength(1);
  });

  it('la manguera de otra máquina no la cierra', () => {
    expect(anota(mundo({ events: [rota] }), 'Le cambié la manguera al Puma').events[0]!.resolves_id).toBeNull();
  });

  it('si no es seguro, lo propone', () => {
    const v = mundo({ events: [rota] }), c = anota(v, 'Revisé la manguera del 6155');
    expect(c.events[0]!.resolves_id).toBeNull();
    expect(suggestions(despues(v, c.changes), c.events[0]!).issue?.id).toBe(rota.id);
  });

  it('con un toque: falla resuelta, service hecho', () => {
    const v = mundo({ events: [rota], tasks: [service] });
    expect(despues(v, resolve(v, 'o1', { issue: rota })!.changes).issues).toEqual([]);
    const d = despues(v, resolve(v, 'o1', { task: service }, { cost: 90000, currency: 'ARS' })!.changes);
    expect(d.tasks[0]!.dueHours).toBe(5050);
    expect(d.events[0]).toMatchObject({ title: 'Service', cost: 90000, currency: 'ARS', type: 'mant' });
  });
});

describe('corregir', () => {
  it('cambiar el tipo ajusta la gravedad y suelta lo que ya no corresponde', () => {
    const service = plan(jd, { title: 'Service', due_hours: 4850, every_hours: 250 }), v = mundo({ tasks: [service] });
    const c = anota(v, 'Service del 6155'), d = despues(v, c.changes);
    expect(correct(d, c.events[0]!, { type: 'falla' })).toMatchObject([{ patch: { type: 'falla', severity: 1, task_id: null, reader: 'persona' } }]);
    expect(correct(d, c.events[0]!, { machine_id: puma.id })).toMatchObject([{ patch: { machine_id: puma.id, task_id: null } }]);
  });
  it('lo que no cambió no se manda', () => {
    const v = mundo(), t = tap(v, 'o1', { type: 'mant', title: 'Engrase', machine_id: jd.id }, ahora), d = despues(v, t.changes);
    expect(correct(d, t.event, { title: 'Engrase' })).toEqual([]);
  });
});

describe('IA', () => {
  const lee = [{ machine_id: jd.id, type: 'mant' as const, title: 'Rebobinado del alternador', severity: null, reading: null, worked: null, liters: null, cost: null, currency: 'USD' as const }];
  it('reemplaza la lectura básica', () => {
    const v = mundo(), c = anota(v, 'le mandé el alternador del 6155 a rebobinar'), d = despues(v, c.changes);
    const f = despues(d, applyInterpretation(d, c.entry.id, lee));
    expect(f.events).toMatchObject([{ title: 'Rebobinado del alternador', reader: 'ia', doubt: false, entry_id: c.entry.id }]);
  });
  it('no pisa lo que ya corrigió la persona ni revive lo anulado', () => {
    const v = mundo(), c = anota(v, 'le mandé el alternador del 6155 a rebobinar'), d = despues(v, c.changes);
    const tocado = despues(d, correct(d, c.events[0]!, { type: 'falla' }));
    expect(applyInterpretation(tocado, c.entry.id, lee)).toEqual([]);
    expect(applyInterpretation(despues(d, voidEntry(d.data, c.entry.id)), c.entry.id, lee)).toEqual([]);
  });
  it('una máquina que no es del campo queda para preguntar', () => {
    const v = mundo(), c = anota(v, 'algo raro'), d = despues(v, c.changes);
    const f = despues(d, applyInterpretation(d, c.entry.id, [{ ...lee[0]!, machine_id: 'otra' }]));
    expect(f.incomplete).toHaveLength(1);
  });
});

it('los botones aprenden: primero lo que vence, después lo que se anota seguido', () => {
  const usual = [1, 2, 3].map((d) => evento(jd, `2026-12-0${d}`, { type: 'falla', title: 'Se traba la puerta', severity: 0 }));
  const v = mundo({ events: usual, tasks: [plan(jd, { title: 'Engrase general', due_date: '2026-12-22', every_days: 7 })] });
  expect(shortcuts(v, jd).slice(0, 3).map((s) => s.label)).toEqual(['Hice: Engrase general', 'Se traba la puerta', 'No arranca']);
  expect(shortcuts(v, maquina({ category: 'Tolva' }))[0]!.label).toBe('No arranca');
});

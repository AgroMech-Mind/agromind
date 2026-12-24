import { describe, expect, it } from 'vitest';
import type { Change, Data } from '../../src/data/store';
import { date } from '../../src/lib/format';
import { applyInterpretation, capture, correct, links, resolve, shortcuts, suggestions, tap, voidEntry } from '../../src/lib/log';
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

describe('cada cosa en su día', () => {
  const dias = (e: readonly LogEvent[]) => e.map((x) => `${date(x.occurred_at)} ${x.type} ${x.title}`);

  it('la rotura y su arreglo, contados juntos: dos registros, cada uno con su fecha', () => {
    const v = mundo(), c = anota(v, 'Al Puma se le rompió la correa el 15/12 y la cambiamos el 18/12, 95 mil pesos');
    expect(dias(c.events)).toEqual(['15/12/2026 falla Se le rompió la correa', '18/12/2026 mant La cambiamos']);
    expect(c.events[1]).toMatchObject({ resolves_id: c.events[0]!.id, cost: 95_000, machine_id: puma.id });
    expect([date(c.entry.occurred_at), date(c.entry.created_at), date(c.said!), c.clear]).toEqual(['15/12/2026', '22/12/2026', '15/12/2026', true]);
    const d = despues(v, c.changes);
    expect([d.issues, d.state.get(puma.id)]).toEqual([[], 'operativa']);
  });
  it('sin fecha, los dos son de hoy y el arreglo va después', () => {
    const [a, b] = anota(mundo(), 'Se rompió la correa del Puma y la cambié').events;
    expect(dias([a!, b!])).toEqual(['22/12/2026 falla Se rompió la correa', '22/12/2026 mant La cambié']);
    expect(Date.parse(b!.occurred_at)).toBeGreaterThan(Date.parse(a!.occurred_at));
  });
  it('si la rotura ya estaba anotada, no se anota otra: se cierra esa', () => {
    const rota = evento(puma, '2026-12-15', { type: 'falla', title: 'Se cortó la correa', severity: 3 }), v = mundo({ events: [rota] }), c = anota(v, 'Se rompió la correa del Puma y ayer la cambié');
    expect(c.events).toHaveLength(1);
    expect(c.events[0]).toMatchObject({ type: 'mant', resolves_id: rota.id });
    expect(date(c.events[0]!.occurred_at)).toBe('21/12/2026');
    expect(despues(v, c.changes).issues).toEqual([]);
  });
  it('si no se sabe si el trabajo fue por eso, lo pregunta', () => {
    const v = mundo(), c = anota(v, 'El 6155 perdía aceite el lunes y ayer le cambiamos el retén'), d = despues(v, c.changes), [falla, trabajo] = c.events;
    expect([d.issues.map((e) => e.id), trabajo!.resolves_id, suggestions(d, trabajo!).issue?.id]).toEqual([[falla!.id], null, falla!.id]);
    const si = despues(d, correct(d, trabajo!, { resolves_id: falla!.id }));
    expect([si.issues, suggestions(si, si.data.events.get(trabajo!.id)!).issue]).toEqual([[], null]);
    // Lo que se contó otro día no se pregunta.
    const otra = anota(d, 'Le cambié los filtros al 6155');
    expect(suggestions(despues(d, otra.changes), otra.events[0]!).issue).toBeNull();
  });
  it('dos cosas rotas y un arreglo: la otra sigue rota', () => {
    const v = mundo(), c = anota(v, 'Se rompió la correa del Puma y se arregló el asiento');
    expect(despues(v, c.changes).issues.map((e) => e.title)).toEqual(['Se rompió la correa']);
  });
  it('un arreglo de marzo no cierra lo que se rompió después', () => {
    const rota = evento(puma, '2026-12-10', { type: 'falla', title: 'Se rompió la correa', severity: 3 }), v = mundo({ events: [rota] });
    expect(anota(v, 'El 12/03/2026 cambié la correa del Puma').events[0]!.resolves_id).toBeNull();
    expect(anota(v, 'El 12/12 cambié la correa del Puma').events[0]!.resolves_id).toBe(rota.id);
    // Y el del mismo día, sí, aunque la rotura se haya anotado más tarde.
    expect(anota(v, 'El 10/12 cambié la correa del Puma').events[0]!.resolves_id).toBe(rota.id);
  });
  it('la fecha elegida a mano manda sobre la que diga el texto', () => {
    const c = anota(mundo(), 'Ayer engrasé el Puma', { when: new Date(2026, 10, 3, 12) });
    expect([date(c.events[0]!.occurred_at), date(c.entry.occurred_at), date(c.said!)]).toEqual(['03/11/2026', '03/11/2026', '21/12/2026']);
  });
  it('si la fecha es aproximada, avisa', () => {
    expect([anota(mundo(), 'El mes pasado engrasé el Puma').rough, anota(mundo(), 'Ayer engrasé el Puma').rough, anota(mundo(), 'Engrasé el Puma').said]).toEqual([true, false, null]);
  });
  it('un service viejo queda en su fecha y no cambia las horas de hoy', () => {
    const v = mundo({ events: [evento(puma, '2026-12-01', { reading: 6300 })] }), c = anota(v, '12/03/2025 service del Puma 5800 horas, 420 dólares');
    expect(c.events[0]).toMatchObject({ reading: 5800, reading_ok: true, cost: 420 });
    expect(despues(v, c.changes).hours.get(puma.id)).toBe(6300);
    // Más horas que las que tenía después: algo está mal.
    expect(anota(v, '12/03/2025 service del Puma 6200 horas').events[0]!.reading_ok).toBe(false);
  });
  it('un service cargado con su fecha programa el próximo desde ese día', () => {
    const vtv = plan(puma, { title: 'Service', due_date: '2026-12-01', every_days: 180 }), v = mundo({ tasks: [vtv] });
    expect(despues(v, anota(v, 'El 10/12 le hice el service al Puma').changes).tasks[0]).toMatchObject({ dueDate: '2027-06-08', state: 'al-dia' });
  });
  it('«Arreglada» y «Hecho» guardan el día elegido', () => {
    const rota = evento(puma, '2026-12-15', { type: 'falla', title: 'Se cortó la correa', severity: 3 }), service = plan(puma, { title: 'Service', due_date: '2026-12-01', every_days: 180 }), v = mundo({ events: [rota], tasks: [service] });
    const r = resolve(v, 'o1', { issue: rota }, { title: 'Correa nueva', cost: 40_000, currency: 'ARS' }, ahora, new Date(2026, 11, 18, 12))!;
    expect([dias([r.event])[0], r.event.resolves_id, date(r.entry.created_at)]).toEqual(['18/12/2026 mant Correa nueva', rota.id, '22/12/2026']);
    expect(date(resolve(v, 'o1', { task: service }, {}, ahora, new Date(2026, 11, 20, 12))!.event.occurred_at)).toBe('20/12/2026');
  });
  it('al cambiarle la fecha a una lectura, se compara con las de ese otro día', () => {
    const e = evento(puma, '2026-12-20', { type: 'horas', title: 'Lectura de horas', reading: 6200 }), v = mundo({ events: [evento(puma, '2026-12-01', { reading: 6150 }), e] });
    expect(correct(v, e, { occurred_at: '2026-11-01T12:00:00.000Z' })).toMatchObject([{ patch: { occurred_at: '2026-11-01T12:00:00.000Z', reading_ok: false } }]);
    expect(correct(v, e, { occurred_at: '2026-12-10T12:00:00.000Z' })[0]).not.toHaveProperty('patch.reading_ok');
  });
  it('lo que se carga a mano dice de antemano qué arregla', () => {
    const rota = evento(puma, '2026-12-15', { type: 'falla', title: 'Se cortó la correa', severity: 3 }), service = plan(puma, { title: 'Service', due_date: '2026-12-01' }), v = mundo({ events: [rota], tasks: [service] });
    const de = (title: string, cuando = '2026-12-18') => links(v, evento(puma, cuando, { type: 'mant', title }));
    expect([de('Cambié la correa'), de('Le hice el service'), de('Cambié la correa', '2026-12-01'), de('Lavado')])
      .toEqual([{ task_id: null, resolves_id: rota.id }, { task_id: service.id, resolves_id: null }, { task_id: null, resolves_id: null }, { task_id: null, resolves_id: null }]);
  });
});

describe('de qué máquina se habla', () => {
  const pauny = maquina({ brand: 'Pauny', model: 'EVO 280' }), fendt = maquina({ brand: 'Fendt', model: '818' }), tolva = maquina({ brand: 'Akron', model: '', category: 'Tolva' });
  const rota = evento(pauny, '2026-12-20', { type: 'falla', title: 'Se rompió el embrague', severity: 3 }), machines = [fendt, pauny, tolva];
  const de = (text: string, events: LogEvent[] = [rota], x: object = {}) => anota(mundo({ machines, events }), text, x).events.map((e) => ({ machine: e.machine_id, type: e.type, title: e.title, resuelve: e.resolves_id }));
  const arreglo = (title: string) => [{ machine: pauny.id, type: 'mant', title, resuelve: rota.id }];

  it('hay dos tractores, pero uno solo tenía roto el embrague', () => {
    expect(de('cambio de embrague del tractor')).toEqual(arreglo('Cambio de embrague'));
    expect(de('se arregló el embrague')).toEqual(arreglo('Se arregló el embrague'));
    expect(de('ya anda el tractor')).toEqual(arreglo('Ya anda'));
  });
  it('lo que oyó mal el dictado queda como se dijo, y se lee bien', () => {
    const c = anota(mundo({ machines, events: [rota] }), 'Le cambié el embrague al Pawn', { source: 'voz' });
    expect(c.entry.text).toBe('Le cambié el embrague al Pawn');
    expect(c.events).toMatchObject([{ machine_id: pauny.id, title: 'Le cambié el embrague', resolves_id: rota.id }]);
  });
  it('si puede ser cualquiera, pregunta', () => {
    const otra = evento(fendt, '2026-12-19', { type: 'falla', title: 'Vibra el embrague', severity: 2 });
    expect(de('cambio de embrague del tractor', [rota, otra])).toMatchObject([{ machine: null, resuelve: null }]);
    expect(de('cambio de correa del tractor')).toMatchObject([{ machine: null }]);
    expect(de('cambio de embrague de la tolva')).toMatchObject([{ machine: tolva.id, resuelve: null }]);
    expect(de('se rompió el embrague del tractor')).toMatchObject([{ machine: null, type: 'falla' }]);
  });
  it('sin nombrar nada, una falla vieja no alcanza', () => {
    const vieja = { ...rota, occurred_at: '2026-09-01T12:00:00.000Z' };
    expect(de('se arregló el embrague', [vieja])).toMatchObject([{ machine: null }]);
    expect(de('se arregló el embrague del tractor', [vieja])).toMatchObject([{ machine: pauny.id, resuelve: vieja.id }]);
  });
  it('la máquina elegida en pantalla manda', () => {
    expect(de('se arregló el embrague', [rota], { machine: fendt.id })).toMatchObject([{ machine: fendt.id, resuelve: null }]);
  });
  it('«ya anda» con algo leve abierto se anota, y pregunta', () => {
    const leve = evento(pauny, '2026-12-20', { type: 'falla', title: 'Pierde aceite', severity: 2 }), v = mundo({ machines, events: [leve] }), c = anota(v, 'ya anda el pauny');
    expect(c.events).toMatchObject([{ type: 'nota', title: 'Ya anda', resolves_id: null }]);
    expect(suggestions(despues(v, c.changes), c.events[0]!).issue?.id).toBe(leve.id);
  });
  it('al elegirla, el título no la repite', () => {
    const v = mundo({ machines }), c = anota(v, 'cambio de correa del tractor'), d = despues(v, c.changes), e = c.events[0]!;
    expect(e).toMatchObject({ machine_id: null, title: 'Cambio de correa del tractor' });
    expect(correct(d, e, { machine_id: fendt.id })).toMatchObject([{ patch: { machine_id: fendt.id, title: 'Cambio de correa' } }]);
    // Lo que escribió la persona no se toca.
    expect(correct(d, { ...e, reader: 'persona' }, { machine_id: fendt.id })[0]).not.toHaveProperty('patch.title');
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
  it('las fechas que ya se habían leído se quedan', () => {
    const v = mundo(), c = anota(v, 'El 6155 perdía fuerza el 15/12 y ayer le cambiaron la turbina'), d = despues(v, c.changes);
    const [falla, mant] = [{ ...lee[0]!, type: 'falla' as const, title: 'Perdía fuerza', severity: 1 }, { ...lee[0]!, title: 'Cambio de turbina' }];
    const f = despues(d, applyInterpretation(d, c.entry.id, [falla, mant], ahora));
    expect(f.events.map((e) => `${date(e.occurred_at)} ${e.title}`)).toEqual(['21/12/2026 Cambio de turbina', '15/12/2026 Perdía fuerza']);
    // Si la IA encuentra una sola cosa donde se habían leído dos, vale la fecha de lo mismo.
    expect(despues(d, applyInterpretation(d, c.entry.id, [mant], ahora)).events.map((e) => date(e.occurred_at))).toEqual(['21/12/2026']);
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

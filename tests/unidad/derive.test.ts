import { describe, expect, it } from 'vitest';
import { dailyUse, machineHours, machineState, openIssues, plausibleReading, readingFits, sums, taskStatus, totals, workedHours } from '../../src/lib/derive';
import { evento, maquina, plan } from './hechos';

const ahora = new Date('2026-12-22T15:00:00.000Z');

describe('horas', () => {
  const m = maquina();
  it('sin lecturas, las de alta', () => expect(machineHours(m, [])).toBe(1000));
  it('última lectura más lo trabajado después', () => {
    const e = [evento(m, '2026-02-01', { reading: 1100 }), evento(m, '2026-02-02', { worked: 8 }), evento(m, '2026-01-20', { worked: 50 }), evento(m, '2026-02-03', { worked: 2.5 })];
    expect(machineHours(m, e)).toBe(1110.5);
    expect(machineHours(m, e, Date.parse('2026-02-02T13:00:00Z'))).toBe(1108);
    expect(machineHours(m, e, Date.parse('2026-01-25T00:00:00Z'))).toBe(1050);
  });
  it('lo anulado, lo no aplicado y lo de otra máquina no cuentan', () => {
    const e = [evento(m, '2026-02-01', { reading: 1100 }), evento(m, '2026-02-02', { reading: 5000, reading_ok: false }),
      evento(m, '2026-02-03', { reading: 1200, voided_at: '2026-02-03T13:00:00Z' }), evento(maquina(), '2026-02-04', { reading: 1300 })];
    expect(machineHours(m, e)).toBe(1100);
  });
  it('una lectura anterior al alta queda en el historial, pero no cambia las horas', () => {
    expect(machineHours(m, [evento(m, '2025-06-01', { reading: 700 })])).toBe(1000);
  });
  it('lecturas creíbles', () => {
    expect([plausibleReading(1010, 1000, 'h'), plausibleReading(990, 1000, 'h'), plausibleReading(2500, 1000, 'h'), plausibleReading(4800, 0, 'h')]).toEqual([true, false, false, true]);
  });
  it('una lectura se compara con las de su fecha, no con la de hoy', () => {
    // Se cargó en enero con 1.000 horas; en febrero marcaba 1.100 y en diciembre, 1.900.
    const e = [evento(m, '2026-02-01', { reading: 1100 }), evento(m, '2026-12-01', { reading: 1900 })];
    const entra = (cuando: string, reading: number, x = m, otros = e) => readingFits(x, otros, { id: 'nueva', occurred_at: `${cuando}T12:00:00.000Z`, reading });
    expect([entra('2026-06-01', 1500), entra('2026-06-01', 1050), entra('2026-06-01', 1950)]).toEqual([true, false, false]);
    expect([entra('2026-12-10', 1950), entra('2026-12-10', 1850), entra('2026-12-10', 4000)]).toEqual([true, false, false]);
    // De antes de cargarla: menos que lo que marcaba ese día, y sin volver atrás.
    expect([entra('2025-05-01', 700), entra('2025-05-01', 1200)]).toEqual([true, false]);
    expect(entra('2025-08-01', 600, m, [...e, evento(m, '2025-05-01', { reading: 700 })])).toBe(false);
    // Si se cargó sin horas, lo primero que se anote vale, sea de cuando sea.
    const sin = maquina({ base_hours: 0 });
    expect([entra('2025-05-01', 4800, sin, []), entra('2026-12-10', 4800, sin, [])]).toEqual([true, true]);
  });
  it('corregir una lectura no la compara con ella misma', () => {
    const e = evento(m, '2026-02-01', { reading: 1100 });
    expect(readingFits(m, [e], { ...e, reading: 1080 })).toBe(true);
  });
  it('ritmo de uso', () => {
    expect(dailyUse(m, [], +ahora)).toBeNull();
    const corto = maquina({ created_at: '2026-12-20T12:00:00Z' });
    expect(dailyUse(corto, [evento(corto, '2026-12-21', { worked: 8 })], +ahora)).toBeNull();
    const e = [evento(m, '2026-09-01', { reading: 1500 }), evento(m, '2026-12-20', { reading: 1950 })];
    expect(dailyUse(m, e, +ahora)).toBeCloseTo(5, 5);
  });
});

describe('mantenimiento programado', () => {
  const m = maquina({ base_hours: 1000 });
  const e = [evento(m, '2026-10-01', { reading: 1200 }), evento(m, '2026-12-20', { reading: 1430 })];
  const de = (t: ReturnType<typeof plan>, ev = e) => { const s = taskStatus(t, m, ev, ahora); return [s.state, s.dueHours, s.dueDate, s.hoursLeft, s.daysLeft]; };

  it('primer vencimiento por horas', () => {
    expect(de(plan(m, { due_hours: 1450, every_hours: 250 }))).toEqual(['pronto', 1450, null, 20, null]);
    expect(de(plan(m, { due_hours: 1430 }))).toEqual(['vencido', 1430, null, 0, null]);
    expect(de(plan(m, { due_hours: 1700 }))).toEqual(['al-dia', 1700, null, 270, null]);
  });
  it('por fecha', () => {
    expect(de(plan(m, { due_date: '2026-12-22' }))).toEqual(['pronto', null, '2026-12-22', null, 0]);
    expect(de(plan(m, { due_date: '2026-12-21' }))).toEqual(['vencido', null, '2026-12-21', null, -1]);
    expect(de(plan(m, { due_date: '2027-03-01' }))[0]).toBe('al-dia');
  });
  it('por horas y por fecha a la vez, manda lo que está más apurado', () => {
    const manda = (due_hours: number, due_date: string) => { const s = taskStatus(plan(m, { due_hours, due_date }), m, e, ahora); return [s.state, s.by]; };
    expect(manda(1400, '2027-03-01')).toEqual(['vencido', 'horas']);
    expect(manda(1700, '2026-12-10')).toEqual(['vencido', 'fecha']);
    expect(manda(1450, '2026-12-10')).toEqual(['vencido', 'fecha']);
    expect(manda(1450, '2027-03-01')).toEqual(['pronto', 'horas']);
    expect(manda(1700, '2026-12-30')).toEqual(['pronto', 'fecha']);
    expect(manda(1700, '2027-03-01')).toEqual(['al-dia', 'horas']);
  });
  it('al hacerlo, el siguiente se cuenta desde las horas de ese día', () => {
    const t = plan(m, { due_hours: 1200, every_hours: 250 });
    const hecho = evento(m, '2026-10-05', { type: 'mant', task_id: t.id });
    expect(de(t, [...e, hecho])).toEqual(['pronto', 1450, null, 20, null]);
    expect(de(t, [...e, { ...hecho, voided_at: '2026-10-06T00:00:00Z' }])[0]).toBe('vencido');
  });
  it('una sola vez: hecho y listo', () => {
    const t = plan(m, { due_hours: 1200 });
    expect(de(t, [...e, evento(m, '2026-10-05', { type: 'mant', task_id: t.id })])[0]).toBe('hecho');
    expect(de(plan(m, { due_date: '2026-01-01', done_at: '2026-01-05T00:00:00Z' }))[0]).toBe('hecho');
  });
  it('intervalos cortos no avisan siempre', () => {
    expect(de(plan(m, { due_hours: 1465, every_hours: 50 }))[0]).toBe('al-dia');
    expect(de(plan(m, { due_hours: 1438, every_hours: 50 }))[0]).toBe('pronto');
  });
});

describe('qué sigue abierto', () => {
  const m = maquina(), leve = evento(m, '2026-12-01', { type: 'falla', severity: 1 }), grave = evento(m, '2026-12-10', { type: 'falla', severity: 3 });
  const pend = evento(m, '2026-12-05', { type: 'pend' });
  it('ordena por gravedad y saca lo resuelto', () => {
    expect(openIssues([leve, pend, grave]).map((x) => x.id)).toEqual([grave.id, leve.id, pend.id]);
    const arreglo = evento(m, '2026-12-11', { type: 'mant', resolves_id: grave.id });
    expect(openIssues([leve, pend, grave, arreglo]).map((x) => x.id)).toEqual([leve.id, pend.id]);
    expect(openIssues([grave, { ...arreglo, voided_at: '2026-12-12T00:00:00Z' }])).toHaveLength(1);
  });
  it('estado de la máquina', () => {
    expect(machineState(m.id, [leve, grave], [])).toBe('critica');
    expect(machineState(m.id, [leve], [])).toBe('revisar');
    expect(machineState(m.id, [pend], [])).toBe('operativa');
    expect(machineState(m.id, [], [taskStatus(plan(m, { due_hours: 1 }), m, [], ahora)])).toBe('revisar');
  });
});

describe('números', () => {
  const m = maquina({ base_hours: 1000 });
  const e = [evento(m, '2026-11-20', { reading: 1100 }), evento(m, '2026-12-02', { type: 'mant', cost: 100 }), evento(m, '2026-12-03', { type: 'mant', cost: 50000, currency: 'ARS' }),
    evento(m, '2026-12-05', { type: 'comb', liters: 200, cost: 260000, currency: 'ARS' }), evento(m, '2026-12-06', { type: 'mant', liters: 20 }),
    evento(m, '2026-12-10', { type: 'falla', severity: 1 }), evento(m, '2026-12-15', { reading: 1180 }), evento(m, '2026-12-16', { type: 'mant', cost: 999, voided_at: '2026-12-16T00:00:00Z' })];
  const mes = { from: Date.parse('2026-12-01T00:00:00Z'), to: +ahora };
  it('suma cada moneda por separado', () => {
    expect(totals([m], e, mes)[0]).toMatchObject({ cost: { USD: 100, ARS: 310000 }, liters: 200, failures: 1, maintenance: 3, hours: 80 });
  });
  it('lo pendiente todavía no es un gasto', () => {
    const bateria = evento(m, '2026-12-11', { type: 'pend', cost: 200000, currency: 'ARS' });
    expect(totals([m], [...e, bateria], mes)[0]!.cost).toEqual({ USD: 100, ARS: 310000 });
    expect(totals([m], [...e, bateria, evento(m, '2026-12-12', { type: 'mant', cost: 215000, currency: 'ARS', resolves_id: bateria.id })], mes)[0]!.cost.ARS).toBe(525000);
  });
  it('lo que todavía no tiene máquina también se gastó', () => {
    const tanque = evento(m, '2026-12-09', { machine_id: null, type: 'comb', liters: 5000, cost: 6500000, currency: 'ARS' }), todo = [...e, tanque], [propio] = totals([m], todo, mes);
    expect(sums(todo, mes)).toEqual({ cost: { USD: 100, ARS: 6810000 }, liters: 5200, failures: 1, maintenance: 3 });
    expect(propio!.cost.ARS + sums([tanque], mes).cost.ARS).toBe(6810000);
    expect(sums(todo, { from: 0, to: mes.from })).toMatchObject({ cost: { USD: 0, ARS: 0 }, liters: 0 });
  });
  it('sin horas de alta, cuenta desde la primera lectura', () => {
    const s = maquina({ base_hours: 0 });
    expect(workedHours(s, [evento(s, '2026-12-03', { reading: 4800 }), evento(s, '2026-12-10', { reading: 4860 })], mes)).toBe(60);
  });
});

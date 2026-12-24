/** Las planillas: el historial de una máquina, renglón por renglón, y la de todas las máquinas. */
import { describe, expect, it } from 'vitest';
import type { Data } from '../../src/data/store';
import { fileName, historyCsv } from '../../src/lib/csv';
import { date } from '../../src/lib/format';
import { blocks, block, finds, fleet, fleetFinds, historyOf, inOrder, inSheet, repairs, sorted, type SheetKind } from '../../src/lib/sheet';
import type { Entry, LogEvent, Machine, Task } from '../../src/lib/types';
import { buildView, type View } from '../../src/lib/view';
import { evento, maquina, plan } from './hechos';

const ahora = new Date(2026, 11, 24, 10, 0);
const puma = maquina({ brand: 'Case IH', model: 'Puma 185', nickname: 'El Rojo', base_hours: 1000, created_at: '2026-01-10T12:00:00.000Z' });
const jd = maquina({ base_hours: 4800, created_at: '2026-01-05T12:00:00.000Z' }), tolva = maquina({ category: 'Tolva', brand: 'Cestari', model: '', base_hours: 0, created_at: '2026-01-20T12:00:00.000Z' });
function mundo(events: LogEvent[], x: { machines?: Machine[]; tasks?: Task[]; entries?: Entry[] } = {}): View {
  const idx = <T extends { id: string }>(l: T[] = []) => new Map(l.map((r) => [r.id, r]));
  const d: Data = { machines: idx(x.machines ?? [puma, jd, tolva]), tasks: idx(x.tasks), entries: idx(x.entries), events: idx(events), outbox: [], synced: 'x' };
  return buildView(d, ahora);
}

describe('el historial de una máquina', () => {
  const rota = evento(puma, '2026-11-14', { type: 'falla', title: 'Se rompió la correa', severity: 2, cost: 0 }), cambio = evento(puma, '2026-11-16', { type: 'mant', title: 'Correa nueva', resolves_id: rota.id, cost: 35_000, currency: 'ARS' });
  const abierta = evento(puma, '2026-12-21', { type: 'falla', title: 'Hace ruido la caja', severity: 1 });
  const carga = evento(puma, '2026-11-20', { type: 'comb', title: 'Carga de gasoil', reading: 1240, liters: 200, cost: 300_000, currency: 'ARS' }), jornada = evento(puma, '2026-12-02', { type: 'horas', title: 'Horas trabajadas', worked: 8 });
  const vieja = evento(puma, '2025-08-01', { type: 'mant', title: 'Service', reading: 700, cost: 420 });
  const v = mundo([rota, cambio, abierta, carga, jornada, vieja]), filas = historyOf(v, puma), de = (e: LogEvent) => filas.find((r) => r.e.id === e.id)!;

  it('va de lo más nuevo a lo más viejo', () => expect(filas.map((r) => date(r.e.occurred_at))).toEqual(['21/12/2026', '02/12/2026', '20/11/2026', '16/11/2026', '14/11/2026', '01/08/2025']));
  it('una rotura dice cuándo y con qué se arregló, cuántos días llevó y lo que costó', () => {
    expect(de(rota)).toMatchObject({ days: 2, cost: { ARS: 35_000, USD: 0 }, by: { title: 'Correa nueva' } });
    expect(de(cambio)).toMatchObject({ days: null, of: { title: 'Se rompió la correa' }, by: null });
    expect(de(abierta)).toMatchObject({ days: 3, by: null });
  });
  it('lo que marcaba y lo que sumó cada vez', () => {
    // La cargó en enero con 1.000: lo de antes no se compara con eso.
    expect([vieja, carga, jornada, rota].map((e) => [de(e).at, de(e).grew])).toEqual([[700, null], [1240, 240], [1248, 8], [null, null]]);
  });
  it('una lectura que no se aplicó no cuenta', () => {
    const rara = evento(puma, '2026-12-10', { reading: 9999, reading_ok: false }), r = historyOf(mundo([carga, rara, { ...jornada, occurred_at: '2026-12-12T12:00:00.000Z' }]), puma);
    expect(r.map((x) => [x.at, x.grew])).toEqual([[1248, 8], [null, null], [1240, 240]]);
  });
  it('cada hoja con lo suyo; en «uso», todo lo que diga horas', () => {
    const en = (k: SheetKind) => filas.filter((r) => inSheet(r, k)).map((r) => r.e.title);
    expect(en('roturas')).toEqual(['Hace ruido la caja', 'Se rompió la correa']);
    expect(en('trabajos')).toEqual(['Correa nueva', 'Service']);
    expect(en('combustible')).toEqual(['Carga de gasoil']);
    expect(en('uso')).toEqual(['Horas trabajadas', 'Carga de gasoil', 'Service']);
    expect(en('notas')).toEqual([]);
    expect(en('todo')).toHaveLength(6);
  });
  it('se busca por lo que dice, por la fecha o por el mes', () => {
    const busca = (q: string) => filas.filter((r) => finds(v, r, q)).map((r) => r.e.title);
    expect(busca('correa')).toEqual(['Correa nueva', 'Se rompió la correa']);
    expect(busca('CORREA nueva')).toEqual(['Correa nueva', 'Se rompió la correa']); // la rotura, por su arreglo
    expect(busca('14/11/2026')).toEqual(['Se rompió la correa']);
    expect(busca('11/2026')).toEqual(['Carga de gasoil', 'Correa nueva', 'Se rompió la correa']);
    expect(busca('noviembre gasoil')).toEqual(['Carga de gasoil']);
    expect(busca('agosto 2025')).toEqual(['Service']);
    expect(busca('embrague')).toEqual([]);
  });
  it('si se anotaron dos arreglos, vale el primero', () => {
    const otro = evento(puma, '2026-11-18', { type: 'mant', title: 'La ajusté', resolves_id: rota.id });
    expect(repairs([otro, cambio, rota]).get(rota.id)?.title).toBe('Correa nueva');
    expect(repairs([otro, { ...cambio, voided_at: 'x' }, rota]).get(rota.id)?.title).toBe('La ajusté');
  });
});

describe('juntos por mes', () => {
  const rota = evento(puma, '2026-11-14', { type: 'falla', title: 'Se cortó la correa' }), otra = evento(puma, '2026-11-15', { type: 'falla', title: 'Pierde agua' });
  const arreglo = evento(puma, '2026-12-01', { type: 'mant', title: 'Correa', resolves_id: rota.id, cost: 50_000, currency: 'ARS' });
  const cargas = ['2026-12-03', '2026-12-10', '2026-12-17', '2026-11-03'].map((d, i) => evento(puma, d, { type: 'comb', title: 'Carga', liters: 100, cost: 1000, currency: 'ARS', reading: [1100, 1150, 1180, 1050][i]! }));
  const v = mundo([rota, otra, arreglo, ...cargas]), filas = historyOf(v, puma);
  it('cada mes con lo que suma', () => {
    const [dic, nov] = blocks(filas);
    expect(dic).toMatchObject({ key: '2026-12', name: 'Diciembre 2026', grew: 130, open: 0, sum: { liters: 300, cost: { ARS: 53_000, USD: 0 } } });
    expect(nov).toMatchObject({ key: '2026-11', name: 'Noviembre 2026', grew: 50, open: 1, repairs: { ARS: 50_000, USD: 0 } });
    expect([dic!.rows.length, nov!.rows.length]).toEqual([4, 3]);
  });
  it('si hay uno por mes, se juntan por año', () => {
    const sueltos = ['2026-12-01', '2026-05-01', '2026-02-01', '2025-03-01'].map((d) => evento(puma, d, { type: 'mant', title: 'Engrase' }));
    expect(blocks(historyOf(mundo(sueltos), puma)).map((b) => [b.name, b.rows.length])).toEqual([['2026', 3], ['2025', 1]]);
  });
  it('un arreglo que cerró dos roturas se pagó una sola vez', () => {
    // La segunda quedó unida al mismo trabajo: en la suma, el trabajo cuenta una vez.
    const filas2 = historyOf(v, puma).filter((r) => r.e.type === 'falla').map((r) => ({ ...r, by: arreglo }));
    expect(block('x', 'x', filas2).repairs).toEqual({ ARS: 50_000, USD: 0 });
  });
  it('un horómetro corregido para atrás no resta', () => {
    const e = [evento(puma, '2026-12-01', { reading: 1200 }), evento(puma, '2026-12-05', { reading: 1190 }), evento(puma, '2026-12-08', { reading: 1220 })];
    expect(block('x', 'x', historyOf(mundo(e), puma)).grew).toBe(230);
  });
});

describe('todas las máquinas', () => {
  const service = plan(jd, { title: 'Service', due_hours: 4700, every_hours: 250 }), correas = plan(puma, { title: 'Correas', due_date: '2027-01-02', every_days: 180 });
  const leve = evento(puma, '2026-12-20', { type: 'falla', title: 'Pierde aceite', severity: 1 }), grave = evento(puma, '2026-12-22', { type: 'falla', title: 'Se paró', severity: 3 });
  const pendiente = evento(puma, '2026-12-01', { type: 'pend', title: 'Pedir la correa' }), gasto = evento(jd, '2026-06-01', { type: 'mant', title: 'Batería', cost: 240_000, currency: 'ARS', reading: 4850 }), viejo = evento(jd, '2025-10-01', { type: 'mant', title: 'Cubiertas', cost: 900 });
  const v = mundo([leve, grave, pendiente, gasto, viejo], { tasks: [service, correas] }), filas = fleet(v), de = (m: Machine) => filas.find((r) => r.m.id === m.id)!;

  it('siempre en el orden en que se cargaron', () => {
    expect(filas.map((r) => r.m.id)).toEqual([jd.id, puma.id, tolva.id]);
    expect(inOrder(v.machines).map((m) => m.id)).toEqual([jd.id, puma.id, tolva.id]); // y no en el de uso, que es el de los botones
  });
  it('el estado, por qué está así y desde cuándo', () => {
    expect(de(puma)).toMatchObject({ state: 'critica', failures: 2, chores: 1, issue: { title: 'Se paró', occurred_at: grave.occurred_at } });
    expect(de(jd)).toMatchObject({ state: 'revisar', issue: null, overdue: { task: { title: 'Service' } } });
    expect(de(tolva)).toMatchObject({ state: 'operativa', issue: null, overdue: null, failures: 0, next: null, last: null, read: null });
  });
  it('de cuándo es la lectura, lo próximo, lo último y lo gastado en doce meses', () => {
    expect(de(jd)).toMatchObject({ hours: 4850, read: gasto.occurred_at, last: { title: 'Batería' }, cost: { ARS: 240_000, USD: 0 } });
    expect(de(puma)).toMatchObject({ hours: 1000, read: puma.created_at, next: { task: { title: 'Correas' } }, last: { title: 'Se paró' } });
  });
  it('se ordena como al tocar una columna', () => {
    const orden = (by: Parameters<typeof sorted>[1]) => sorted(filas, by).map((r) => ({ [jd.id]: 'jd', [puma.id]: 'puma', [tolva.id]: 'tolva' })[r.m.id]);
    expect([orden('estado'), orden('nombre'), orden('horas'), orden('proximo'), orden('ultimo'), orden('gasto')])
      .toEqual([['puma', 'jd', 'tolva'], ['tolva', 'puma', 'jd'], ['jd', 'puma', 'tolva'], ['jd', 'puma', 'tolva'], ['puma', 'jd', 'tolva'], ['jd', 'puma', 'tolva']]);
  });
  it('se encuentra por apodo, marca, modelo, tipo o interno', () => {
    const busca = (q: string) => filas.filter((r) => fleetFinds(r, q)).map((r) => r.m.id);
    expect([busca('rojo'), busca('PUMA'), busca('tolva'), busca('tractor'), busca('nada')]).toEqual([[puma.id], [puma.id], [tolva.id], [jd.id, puma.id], []]);
  });
});

describe('para Excel', () => {
  const rota = evento(puma, '2026-11-14', { type: 'falla', title: 'Se rompió la correa', severity: 2 }), service = plan(puma, { title: 'Service 250 h' });
  const cambio = evento(puma, '2026-11-16', { type: 'mant', title: 'Correa nueva', resolves_id: rota.id, task_id: service.id, cost: 35_000.5, currency: 'ARS' });
  const v = mundo([rota, cambio], { tasks: [service] }), [titulos, ...filas] = historyCsv(v).replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  const ver = (f: string[]) => Object.fromEntries(['Fecha', 'Máquina', 'Tipo', 'Detalle', 'Costo', 'Se arregló o se hizo', 'Días que llevó', 'Con qué', 'Cumple', 'Arregla'].map((k) => [k, f[titulos!.indexOf(k)]]));
  it('la fecha completa, cuándo se arregló, los días que llevó y con qué', () => {
    expect(filas.map(ver)).toEqual([
      { Fecha: '14/11/2026', Máquina: 'El Rojo', Tipo: 'Falla', Detalle: 'Se rompió la correa', Costo: '', 'Se arregló o se hizo': '16/11/2026', 'Días que llevó': '2', 'Con qué': 'Correa nueva', Cumple: '', Arregla: '' },
      { Fecha: '16/11/2026', Máquina: 'El Rojo', Tipo: 'Mantenimiento', Detalle: 'Correa nueva', Costo: '35000,5', 'Se arregló o se hizo': '', 'Días que llevó': '', 'Con qué': '', Cumple: 'Service 250 h', Arregla: 'Se rompió la correa' },
    ]);
    for (const f of filas) expect(f).toHaveLength(titulos!.length);
  });
  it('bajando solo algunos renglones, igual se sabe con qué se arregló', () => expect(historyCsv(v, [rota])).toContain('16/11/2026;2;Correa nueva'));
  it('el archivo dice de qué campo es, de qué máquina y de qué día', () => {
    expect(fileName('La Esperanza', 'El Rojo', ahora)).toBe('mechagro-la-esperanza-el-rojo-24-12-2026.csv');
    expect(fileName('Don Ñato & Hijos', '', ahora)).toBe('mechagro-don-nato-hijos-24-12-2026.csv');
  });
});

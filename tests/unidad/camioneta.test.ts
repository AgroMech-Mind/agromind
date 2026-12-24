/** Una camioneta se mide en kilómetros: se carga, se dicta, vence, suma y se baja a la planilla en kilómetros. */
import { describe, expect, it } from 'vitest';
import type { Change, Data } from '../../src/data/store';
import { historyCsv } from '../../src/lib/csv';
import { consumption, plausibleReading, taskStatus, totals } from '../../src/lib/derive';
import { readMachine } from '../../src/lib/fleet';
import { amountsOf, dueText, meter, unitIn } from '../../src/lib/format';
import { matchTask } from '../../src/lib/link';
import { capture, correct, shortcuts, tap } from '../../src/lib/log';
import { typeLabel, unitOf } from '../../src/lib/meter';
import { candidatesFor, readPhrase, tellsMore, type ReaderMachine } from '../../src/lib/reader';
import { CATEGORIES, type LogEvent, type Machine, type Task } from '../../src/lib/types';
import { buildView, type View } from '../../src/lib/view';
import { enKm } from '../../supabase/functions/interpretar/lectura.ts';
import { evento, maquina, plan } from './hechos';

const liso = (s: string) => s.replace(/\u00a0/g, ' ');
const M = (id: string, category: string, brand: string, model: string, hours: number): ReaderMachine => ({ id, category, brand, model, internal_code: null, nickname: null, hours });
const campo = [M('jd', 'Tractor', 'John Deere', '6155M', 4820), M('puma', 'Tractor', 'Case IH', 'Puma 185', 6120), M('tolva', 'Tolva', 'Cestari', '', 0), M('cam', 'Camioneta', 'Toyota', 'Hilux', 84900)];

/** «máquina|tipo|título|cantidades»: k lectura en km, h lectura en horas, + lo que se suma, l litros, p pesos, u dólares. */
const lee = (frase: string, elegida: string | null = null, maquinas = campo) => readPhrase(frase, maquinas, elegida).events.map((e) => {
  const u = maquinas.find((m) => m.id === e.machine_id)?.category === 'Camioneta' ? 'k' : 'h';
  return [e.machine_id ?? '?', `${e.type}${e.doubt ? '?' : ''}`, e.title, [e.reading != null && `${u}${e.reading}`, e.worked != null && `+${e.worked}`, e.liters != null && `l${e.liters}`,
    e.cost != null && `${e.currency === 'USD' ? 'u' : 'p'}${e.cost}`].filter(Boolean).join(' ')].join('|');
});

it('solo la camioneta va en kilómetros, y la función de IA usa la misma lista', () => {
  expect(CATEGORIES.filter((category) => unitOf({ category }) === 'km')).toEqual(['Camioneta']);
  for (const category of CATEGORIES) expect(enKm({ category }), category).toBe(unitOf({ category }) === 'km');
});

describe('al cargarla', () => {
  const carga = (l: string) => { const m = readMachine(l); return m && [m.category, m.brand, m.model, m.year, m.base_hours || null, m.internal_code, m.nickname].map((x) => x ?? '-').join('|'); };
  it.each([
    ['Toyota Hilux 2019, 85.000 km', 'Camioneta|Toyota|Hilux|2019|85000|-|-'],
    ['hilux 85 mil km', 'Camioneta|Toyota|Hilux|-|85000|-|-'],
    ['Ranger 2021 AB 123 CD 60.000 km', 'Camioneta|Ford|Ranger|2021|60000|AB 123 CD|-'],
    ['F-100 patente HBC 123', 'Camioneta|Ford|F-100|-|-|HBC 123|-'],
    ['VW Amarok V6 2022', 'Camioneta|Volkswagen|Amarok V6|2022|-|-|-'],
    ['Chevrolet S-10 2012, km 195.000', 'Camioneta|Chevrolet|S-10|2012|195000|-|-'],
    ['Dodge Ram 2500 2018, 90.000 km', 'Camioneta|RAM|2500|2018|90000|-|-'],
    ['Hilux "La Blanca" AB123CD', 'Camioneta|Toyota|Hilux|-|-|AB 123 CD|La Blanca'],
    ['Fiat Strada 2020 40.000 km', 'Camioneta|Fiat|Strada|2020|40000|-|-'],
    // Las mismas marcas hacen tractores, camiones y otras cosas.
    ['Ford 6600 1980', 'Tractor|Ford|6600|1980|-|-|-'],
    ['Fiat 700', 'Tractor|Fiat|700|-|-|-|-'],
    ['VW 17220', 'Otra|Volkswagen|17220|-|-|-|-'],
    ['Polaris Ranger 2018 1200 horas', 'Otra||Polaris Ranger|2018|1200|-|-'],
    ['El Toro, tractor Zanello 220', 'Tractor|Zanello|220|-|-|-|El Toro'],
    // La unidad que no es la suya no se anota.
    ['Hilux 3000 horas', 'Camioneta|Toyota|Hilux|-|-|-|-'],
    ['Pulverizadora Pla MAP 3250, 85.000 km', 'Pulverizadora|Pla|MAP 3250|-|-|-|-'],
  ])('«%s»', (linea, esperado) => expect(carga(linea)).toBe(esperado));
});

describe('al anotar', () => {
  it.each([
    // Lo que marca
    ['La Hilux tiene 85.200 km', 'cam|horas|La Hilux|k85200'],
    ['la camioneta tiene 85 mil kilómetros', 'cam|horas|La camioneta|k85000'],
    ['camioneta 85200', 'cam|horas|Camioneta|k85200'],
    ['Cambié el aceite a la Hilux a los 85 mil km, 180 mil pesos', 'cam|mant|Cambié el aceite|k85000 p180000'],
    ['Le hice el service a la camioneta a los 86 mil', 'cam|mant|Le hice el service|k86000'],
    ['Service de la Hilux a los 86.300, 210 mil', 'cam|mant|Service de la Hilux|k86300 p210000'],
    ['Cargué 60 litros de gasoil a la Hilux, 85.340 km', 'cam|comb|Cargué 60 litros de gasoil|k85340 l60'],
    // Lo que anduvo
    ['Hice 320 km con la camioneta', 'cam|horas|Hice 320 km|+320'],
    ['Fuimos a Rosario con la camioneta, 640 km', 'cam|horas|Fuimos a Rosario|+640'],
    ['Hicimos un viaje a Rosario de 640 km con la Hilux', 'cam|horas|Hicimos un viaje a Rosario|+640'],
    // Sin nombrarla: en el campo, los kilómetros son suyos
    ['Cambié el aceite a los 86 mil km', 'cam|mant|Cambié el aceite|k86000'],
    // Lo que costó
    ['Le cambié aceite y filtros a la Hilux, 180 mil', 'cam|mant|Le cambié aceite y filtros|p180000'],
    ['Le puse 40 mil de nafta a la camioneta', 'cam|comb|Le puse 40 mil de nafta|p40000'],
    ['Le puse 40 mil a la camioneta', 'cam|comb|Carga de combustible|p40000'],
    ['Le cambié la batería a la camioneta, me salió 95 mil', 'cam|mant|Le cambié la batería|p95000'],
    ['Pagué el seguro de la camioneta, 90 mil', 'cam|nota|Pagué el seguro|p90000'],
    // Lo que le pasa
    ['Pinchó la camioneta', 'cam|falla|Pinchó la camioneta|'],
    ['La chata no arranca', 'cam|falla|No arranca|'],
    ['la pick up pierde aceite', 'cam|falla|Pierde aceite|'],
    ['A la Hilux se le prendió la luz del motor', 'cam|falla|Se le prendió la luz del motor|'],
    ['Se venció el elástico de la camioneta', 'cam|falla|Se venció el elástico|'],
    // Una distancia o una velocidad no es lo que marca
    ['La Toyota quedó tirada a 20 km de Pergamino', 'cam|falla|Quedó tirada a 20 km de Pergamino|'],
    ['La camioneta vibra a 120 km por hora', 'cam|falla|Vibra a 120 km por hora|'],
    // Lo que falta hacer
    ['Hay que hacerle el service a la camioneta a los 90 mil km', 'cam|pend|Hay que hacerle el service a la camioneta a los 90 mil km|'],
    ['Faltan 1500 km para el service de la camioneta', 'cam|pend|Faltan 1500 km para el service|'],
    ['La VTV de la camioneta vence en marzo', 'cam|pend|La VTV de la camioneta vence en marzo|'],
    ['Se venció el seguro de la Hilux', 'cam|pend|Se venció el seguro|'],
    ['Hice la VTV de la camioneta', 'cam|mant|Hice la VTV|'],
    // Cada una en lo suyo: las horas de la camioneta y los kilómetros del tractor se cuentan, pero no se suman
    ['Trabajamos 5 horas con la camioneta', 'cam|nota|Trabajamos 5 horas|'],
    ['El 6155 hizo 20 km por la ruta', 'jd|nota|Hizo 20 km por la ruta|'],
    // Ante la duda, pregunta
    ['Hilux 60', 'cam|comb?|Hilux 60|l60'],
    ['Hilux 320', 'cam|horas?|Hilux 320|+320'],
    ['Le cambié la batería a la camioneta, 95 mil', 'cam|mant|Le cambié la batería a la camioneta, 95 mil|'],
  ])('«%s»', (frase, esperado) => expect(lee(frase)).toEqual([esperado]));

  it('junto con otra máquina, a cada una lo suyo', () => {
    expect(lee('Cargué 200 litros al 6155 y 60 a la camioneta')).toEqual(['jd|comb|Cargué 200 litros|l200', 'cam|comb|Carga de combustible|l60']);
    expect(lee('El 6155 no arranca y le cambié el aceite a la camioneta a los 86 mil km')).toEqual(['jd|falla|No arranca|', 'cam|mant|Le cambié el aceite|k86000']);
  });
  it('tener una camioneta no cambia cómo se leen las demás', () => {
    for (const f of ['Le cambié aceite al Puma, 95 mil', 'El 6155 pierde aceite, 4830 horas', 'Cargué 200 litros al Puma', 'Puma 6130', 'Trabajamos 8 horas con el Puma', 'Pierde aceite', 'Compré 5000 litros de gasoil, 6 millones'])
      expect(lee(f), f).toEqual(lee(f, null, campo.slice(0, 3)));
  });
  it('sin saber de cuál habla, el precio de un repuesto es un precio', () => expect(lee('Cambié la batería, 95 mil')).toEqual(['?|mant|Cambié la batería, 95 mil|p95000']));
  it('el dictado la escribe como le suena', () => {
    const una = (brand: string, model: string) => [M('x', 'Camioneta', brand, model, 0), M('y', 'Tractor', 'Pauny', '', 0)];
    for (const [brand, model, frase] of [['Toyota', 'Hilux', 'la jilux no arranca'], ['Toyota', 'Hilux', 'pinchó la hi lux'], ['Volkswagen', 'Amarok', 'la bolsvaguen no anda'], ['Chevrolet', 'S10', 'la chevro no anda'], ['Ford', 'Ranger', 'pinchó la renger'], ['Renault', 'Kangoo', 'pinchó la cangu']] as const)
      expect(candidatesFor(frase, una(brand, model)), frase).toEqual(['x']);
  });
  it('un viaje se llama por adonde fue; una lectura, siempre igual', () => {
    const cam = campo[3]!;
    expect(['Fuimos a Rosario', 'Sembramos el lote 4', 'el pum'].map((t) => tellsMore(t, cam))).toEqual([true, true, true]);
    expect(['La Hilux', 'Hice 320 km', 'Hoy hicimos trescientos veinte kilómetros', 'Ayer la camioneta anduvo 150 km', 'Lectura de kilómetros'].map((t) => tellsMore(t, cam))).toEqual([false, false, false, false, false]);
  });
});

const ahora = new Date(2026, 11, 22, 10, 0);
const hilux = maquina({ category: 'Camioneta', brand: 'Toyota', model: 'Hilux', base_hours: 84_900 }), jd = maquina({ base_hours: 4800 });
function mundo(x: { machines?: Machine[]; tasks?: Task[]; events?: LogEvent[] } = {}): View {
  const idx = <T extends { id: string }>(l: T[] = []) => new Map(l.map((r) => [r.id, r]));
  const d: Data = { machines: idx(x.machines ?? [hilux, jd]), tasks: idx(x.tasks), entries: new Map(), events: idx(x.events), outbox: [], synced: 'x' };
  return buildView(d, ahora);
}
const con = (v: View, cambios: Change[]): View => {
  const events = new Map(v.data.events);
  for (const c of cambios) { if (c.kind === 'insert' && c.table === 'events') events.set(c.row.id, c.row as LogEvent); if (c.kind === 'update' && c.table === 'events') events.set(c.id, { ...events.get(c.id)!, ...c.patch } as LogEvent); }
  return buildView({ ...v.data, events }, ahora);
};
const anota = (v: View, text: string) => capture(v, 'o1', { text, source: 'texto', now: ahora });

describe('¿pesos o kilómetros?', () => {
  const v = mundo(), c = anota(v, 'Le cambié la batería a la Hilux, 95 mil'), d = con(v, c.changes), e = c.events[0]!;
  it('no se elige: queda para completar, con la cifra a la vista', () => {
    expect(e).toMatchObject({ cost: null, reading: null, doubt: false });
    expect(d.unclear.get(e.id)).toEqual({ value: 95_000, title: 'Le cambié la batería' });
    expect(d.incomplete.map((x) => x.id)).toEqual([e.id]);
  });
  it('la respuesta va a su lugar y no se vuelve a preguntar', () => {
    const { value, title } = d.unclear.get(e.id)!;
    const pesos = con(d, correct(d, e, { cost: value, currency: 'ARS', title })), km = con(d, correct(d, e, { reading: value, title }));
    expect([pesos.incomplete.length, pesos.hours.get(hilux.id), pesos.events[0]!.cost, pesos.events[0]!.title]).toEqual([0, 84_900, 95_000, 'Le cambié la batería']);
    expect([km.incomplete.length, km.hours.get(hilux.id), km.events[0]!.cost]).toEqual([0, 95_000, null]);
  });
  it('solo cuando de verdad puede ser cualquiera de los dos', () => {
    for (const f of ['Le cambié aceite y filtros a la Hilux, 180 mil', 'Le cambié la batería a la Hilux, 45 mil', 'Le cambié la batería a la Hilux, 95 mil pesos', 'Le cambié la batería a la Hilux a los 95 mil km', 'Le cambié la batería al 6155, 95 mil', 'Le hice el service de los 90 mil a la Hilux'])
      { const x = anota(v, f); expect(con(v, x.changes).unclear.size, f).toBe(0); }
  });
  it('se compara con lo que marcaba ese día, no con lo que marca hoy', () => {
    const despues = evento(hilux, '2026-12-20', { type: 'horas', title: 'La Hilux', reading: 97_000 }), antes = evento(hilux, '2026-06-01', { type: 'mant', title: 'Le cambié la batería, 95 mil' });
    expect(mundo({ events: [despues, antes] }).unclear.size).toBe(1);
    expect(mundo({ events: [despues, { ...antes, occurred_at: '2026-12-21T12:00:00.000Z' }] }).unclear.size).toBe(0);
  });
});

describe('«Hilux 60»', () => {
  const v = mundo();
  const elige = (frase: string, type: 'comb' | 'horas') => { const c = anota(v, frase), d = con(v, c.changes), { doubt, liters, worked, reading } = con(d, correct(d, c.events[0]!, { type })).events[0]!; return { doubt, liters, worked, reading }; };
  it('litros o kilómetros: al decir cuál, la cifra va a su lugar', () => {
    expect(elige('Hilux 60', 'comb')).toEqual({ doubt: false, liters: 60, worked: null, reading: null });
    expect(elige('Hilux 60', 'horas')).toEqual({ doubt: false, liters: null, worked: 60, reading: null });
    expect(elige('Hilux 320', 'comb')).toEqual({ doubt: false, liters: 320, worked: null, reading: null });
  });
});

describe('al corregir', () => {
  const v = mundo();
  const corrige = (frase: string, patch: Partial<LogEvent>, vista = v) => { const c = anota(vista, frase), d = con(vista, c.changes), { type, reading, worked, liters, reading_ok } = con(d, correct(d, c.events[0]!, patch)).data.events.get(c.events[0]!.id)!; return { type, reading, worked, liters, reading_ok }; };
  it('lo que escribe la persona no se pisa', () => {
    expect(corrige('Hilux 60', { type: 'horas', reading: 84_960, liters: null })).toEqual({ type: 'horas', reading: 84_960, worked: null, liters: null, reading_ok: true });
  });
  it('un viaje no son horas de un tractor, ni una jornada kilómetros de una camioneta', () => {
    const nota = { type: 'nota', reading: null, worked: null, liters: null, reading_ok: true };
    expect(corrige('Hicimos 320 km con la Hilux', { machine_id: jd.id })).toEqual(nota);
    expect(corrige('Trabajamos 8 horas con el 6155', { machine_id: hilux.id })).toEqual(nota);
    expect(corrige('Hicimos 320 km con la Hilux', { machine_id: jd.id, worked: 6 })).toMatchObject({ type: 'horas', worked: 6 });
  });
  it('lo mismo cuando faltaba la máquina, pero si no se sabe en qué se midió no se borra', () => {
    const ranger = maquina({ category: 'Camioneta', brand: 'Ford', model: 'Ranger', base_hours: 60_000 }), dos = mundo({ machines: [hilux, ranger, jd] });
    expect(corrige('Fuimos a Rosario con la camioneta, 640 km', { machine_id: hilux.id }, dos)).toMatchObject({ type: 'horas', worked: 640 });
    expect(corrige('Trabajamos 8 horas', { machine_id: hilux.id }, dos)).toMatchObject({ type: 'nota', worked: null });
    expect(corrige('Trabajamos 8 horas', { machine_id: jd.id }, dos)).toMatchObject({ type: 'horas', worked: 8 });
    const suelto = evento(null, '2026-12-21', { type: 'horas', title: 'Fuimos a Rosario', worked: 640 }), w = mundo({ events: [suelto] });
    expect(con(w, correct(w, suelto, { machine_id: hilux.id })).data.events.get(suelto.id)!.worked).toBe(640);
  });
  it('una lectura pasa si es creíble en la otra máquina; si no hay con qué comparar, se pregunta', () => {
    const nueva = maquina({ base_hours: 0 }), w = mundo({ machines: [hilux, jd, nueva] });
    expect(corrige('La Hilux tiene 85.200 km', { machine_id: jd.id }, w)).toMatchObject({ reading: 85_200, reading_ok: false });
    expect(corrige('La Hilux tiene 85.200 km', { machine_id: nueva.id }, w)).toMatchObject({ reading: 85_200, reading_ok: false });
    expect(corrige('El 6155 tiene 4810 horas', { machine_id: nueva.id }, w)).toMatchObject({ reading: 4810, reading_ok: true });
  });
});

describe('lo programado', () => {
  const tarea = (x: Partial<Task>) => plan(hilux, { title: 'Service (aceite y filtros)', every_hours: 10_000, ...x });
  const estado = (x: Partial<Task>, reading = 85_000) => taskStatus(tarea(x), hilux, [evento(hilux, '2026-12-20', { reading })], ahora);
  it('avisa con mil kilómetros de anticipación', () => {
    expect([90_000, 86_000, 85_000].map((due_hours) => estado({ due_hours }).state)).toEqual(['al-dia', 'pronto', 'vencido']);
    expect(liso(dueText(estado({ due_hours: 85_900 }), ahora).main)).toBe('Faltan 900 km');
    expect(liso(dueText(estado({ due_hours: 84_600 }), ahora).main)).toBe('Pasado por 400 km');
  });
  it('al hacerlo, el próximo se cuenta desde esos kilómetros', () => {
    const t = tarea({ due_hours: 85_000 }), v = mundo({ tasks: [t] }), c = anota(v, 'Le hice el service a la Hilux a los 85.300 km, 210 mil');
    expect(c.events[0]).toMatchObject({ task_id: t.id, reading: 85_300, reading_ok: true, cost: 210_000 });
    expect(con(v, c.changes).tasks[0]).toMatchObject({ dueHours: 95_300, unit: 'km' });
  });
  it('la VTV no es un service cualquiera', () => {
    const planes = [plan(hilux, { title: 'Service (aceite y filtros)' }), plan(hilux, { title: 'VTV' })];
    expect(matchTask('Hice la VTV', planes)?.target.title).toBe('VTV');
    expect(matchTask('Pasó la revisión técnica', planes)?.target.title).toBe('VTV');
    expect(matchTask('Le hice el service', planes)?.target.title).toBe('Service (aceite y filtros)');
  });
});

describe('las cuentas', () => {
  it('un viaje largo es creíble; un cero de más, no', () => {
    expect([plausibleReading(110_000, 84_900, 'km'), plausibleReading(850_000, 84_900, 'km'), plausibleReading(84_000, 84_900, 'km'), plausibleReading(110_000, 84_900, 'h')]).toEqual([true, false, false, false]);
  });
  const mes = { from: Date.parse('2026-12-01T00:00:00Z'), to: +ahora };
  const cargas = [evento(hilux, '2026-12-05', { type: 'comb', reading: 85_400, liters: 52 }), evento(hilux, '2026-12-15', { type: 'comb', reading: 85_900, liters: 50 })];
  it('el consumo es cada 100 kilómetros, y recién con 500 andados', () => {
    expect(consumption(totals([hilux], cargas, mes)[0]!)).toBeCloseTo(10.2, 5);
    expect(consumption(totals([hilux], cargas.slice(0, 1).map((e) => ({ ...e, reading: 85_300 })), mes)[0]!)).toBeNull();
    expect(consumption(totals([jd], [evento(jd, '2026-12-05', { type: 'comb', reading: 4820, liters: 200 })], mes)[0]!)).toBe(10);
  });
  it('en pantalla dice km', () => {
    expect(liso(meter(84_900, unitOf(hilux)))).toBe('84.900 km');
    expect(amountsOf(evento(hilux, '2026-12-05', { reading: 85_400, liters: 52 }), 'km').map(liso)).toEqual(['85.400 km', '52 L']);
    expect([typeLabel('horas', 'km'), typeLabel('horas', 'h'), typeLabel('mant', 'km')]).toEqual(['Kilómetros', 'Horas', 'Mantenimiento']);
    // Mientras falte saber de qué máquina es, vale lo que se dijo.
    expect([unitIn({ title: 'Cambié el aceite a los 86 mil km' }, undefined), unitIn({ title: 'Pierde aceite' }, undefined), unitIn({ title: 'Hizo 20 km' }, jd)]).toEqual(['km', 'h', 'h']);
  });
});

describe('la planilla', () => {
  const filas = (events: LogEvent[]) => historyCsv(mundo({ events })).replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  const tractor = evento(jd, '2026-12-04', { type: 'horas', title: 'El 6155', reading: 4820 }), viaje = evento(hilux, '2026-12-05', { type: 'horas', title: 'Fuimos a Rosario', worked: 640 }), carga = evento(hilux, '2026-12-06', { type: 'comb', title: 'Carga de combustible', reading: 85_900, liters: 50 });
  it('las horas y los kilómetros van en columnas aparte', () => {
    const [titulos, ...resto] = filas([tractor, viaje, carga]), ver = (f: string[]) => Object.fromEntries(['Tipo', 'Horómetro', 'Horas trabajadas', 'Cuentakilómetros', 'Km recorridos', 'Litros'].map((k) => [k, f[titulos!.indexOf(k)]]));
    expect(resto.map(ver)).toEqual([
      { Tipo: 'Horas', Horómetro: '4820', 'Horas trabajadas': '', Cuentakilómetros: '', 'Km recorridos': '', Litros: '' },
      { Tipo: 'Kilómetros', Horómetro: '', 'Horas trabajadas': '', Cuentakilómetros: '', 'Km recorridos': '640', Litros: '' },
      { Tipo: 'Combustible', Horómetro: '', 'Horas trabajadas': '', Cuentakilómetros: '85900', 'Km recorridos': '', Litros: '50' },
    ]);
    for (const f of resto) expect(f).toHaveLength(titulos!.length);
  });
  it('sin camionetas, la planilla es la de siempre', () => expect(filas([tractor])[0]).not.toContain('Cuentakilómetros'));
});

it('los botones son los de una camioneta', () => {
  const v = mundo(), nombres = (m: Machine) => shortcuts(v, m).map((s) => s.label);
  expect(nombres(hilux)).toEqual(expect.arrayContaining(['Pinchó', 'Luz en el tablero', 'Alineación y balanceo']));
  expect(nombres(hilux)).not.toContain('Engrasé');
  expect(nombres(jd)).toContain('Engrasé');
  expect(nombres(hilux)).toHaveLength(nombres(jd).length);
  expect(tap(v, 'o1', { type: 'horas', title: 'Lectura de kilómetros', machine_id: hilux.id, reading: 85_100 }, ahora).event.reading_ok).toBe(true);
});

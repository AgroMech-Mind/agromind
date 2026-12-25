/** El Excel que se baja: qué hojas trae y qué dice cada renglón. */
import { describe, expect, it } from 'vitest';
import { block, historyOf } from '../../src/lib/sheet';
import { fileName, workbook } from '../../src/lib/workbook';
import { abrir } from './excel';
import { evento, id, maquina, plan, vista } from './hechos';
import type { Entry } from '../../src/lib/types';

const ahora = new Date(2026, 11, 24, 10, 0);
const jd = maquina({ base_hours: 4800, internal_code: 'TR-01', year: 2019, created_at: '2026-01-05T12:00:00.000Z' });
const rojo = maquina({ brand: 'Case IH', model: 'Puma 185', nickname: 'El Rojo', created_at: '2026-01-10T12:00:00.000Z' });
const tolva = maquina({ category: 'Tolva', brand: 'Cestari', model: '', base_hours: 0, created_at: '2026-01-20T12:00:00.000Z' });
const hilux = maquina({ category: 'Camioneta', brand: 'Toyota', model: 'Hilux', internal_code: 'AE 456 FG', base_hours: 85_000, created_at: '2026-01-25T12:00:00.000Z' });
const vieja = maquina({ category: 'Cosechadora', brand: 'Vassalli', model: '1550', archived: true, created_at: '2026-01-01T12:00:00.000Z' });

const service = plan(rojo, { title: 'Service', every_hours: 250, due_hours: 1490 }), vtv = plan(hilux, { title: 'VTV', every_days: 365, due_date: '2026-12-20' }), noria = plan(tolva, { title: 'Revisar la noria', due_date: '2027-03-01' });
const mensaje = { id: id(), org_id: 'o1', text: 'Al Rojo se le rompió la correa', source: 'texto', photos: ['a.jpg'], occurred_at: '2026-11-14T12:00:00.000Z', created_at: '2026-11-14T12:00:00.000Z' } as Partial<Entry> as Entry;
const rota = evento(rojo, '2026-11-14', { type: 'falla', title: 'Se rompió la correa', severity: 2, entry_id: mensaje.id });
const hechos = [rota,
  evento(rojo, '2026-11-16', { type: 'mant', title: 'Correa nueva', resolves_id: rota.id, cost: 35_000.5, currency: 'ARS' }),
  evento(rojo, '2026-11-20', { type: 'comb', title: 'Carga de gasoil', reading: 1240, liters: 200, cost: 300_000, currency: 'ARS' }),
  evento(rojo, '2026-12-02', { type: 'horas', title: 'Jornada', worked: 7.5 }),
  evento(rojo, '2026-12-10', { type: 'mant', title: 'Service', task_id: service.id, cost: 420, currency: 'USD' }),
  evento(rojo, '2026-12-12', { type: 'pend', title: 'Cambiar las cubiertas', cost: 900_000, currency: 'ARS' }),
  evento(rojo, '2026-12-21', { type: 'falla', title: 'Hace ruido la caja', severity: 1 }),
  evento(jd, '2026-12-23', { type: 'falla', title: 'Levanta temperatura', severity: 3 }),
  evento(hilux, '2026-12-06', { type: 'comb', title: 'Carga de combustible', reading: 85_900, liters: 50, cost: 85_000, currency: 'ARS' }),
  evento(null, '2026-12-05', { type: 'falla', title: 'Pierde aceite', severity: 1, doubt: true }),
  evento(vieja, '2026-03-01', { title: 'Se vendió' }),
];
const v = vista(ahora, hechos, [rojo, jd, tolva, hilux, vieja], { tasks: [service, vtv, noria], entries: [mensaje] });

const hojas = async (x = v, solo?: typeof rojo) => { const l = abrir(await workbook(x, 'La Esperanza', solo)); return Object.assign((nombre: string) => l.find((h) => h.nombre === nombre)!, { l }); };
const campo = await hojas(), sola = await hojas(v, rojo);

describe('el Excel de todo el campo', () => {
  it('trae primero todas las máquinas, después una hoja para cada una, y al final lo que es de todas', () => {
    expect(campo.l.map((h) => h.nombre)).toEqual(['Máquinas', 'John Deere 6155M', 'El Rojo', 'Cestari', 'Toyota Hilux', 'Vassalli 1550', 'Sin máquina', 'Mantenimiento', 'Todos los registros']);
  });
  it('cada solapa lleva el color de cómo está su máquina', () => {
    expect(['John Deere 6155M', 'El Rojo', 'Toyota Hilux', 'Cestari', 'Vassalli 1550'].map((n) => campo(n).color)).toEqual(['B3222B', 'F28C0C', 'F28C0C', '1B7046', undefined]);
  });

  it('la portada dice cómo está cada máquina, por qué y desde cuándo, y primero las que necesitan algo', () => {
    const { filas, celdas } = campo('Máquinas'), ver = (k: string[]) => filas.map((f) => k.map((x) => f[x]));
    expect(celdas.slice(0, 4).map((f) => f[0]!.v)).toEqual(['La Esperanza', 'Toda la maquinaria al 24/12/2026', '1 falla crítica · 2 para revisar · 1 operativa', '1 registro sin máquina: falta decir de cuál es']);
    expect(ver(['Máquina', 'Estado', 'Por qué', 'Desde'])).toEqual([
      ['John Deere 6155M', 'Falla crítica', 'Levanta temperatura', '23/12/2026'],
      ['El Rojo', 'Para revisar', 'Hace ruido la caja · 1 pendiente', '21/12/2026'],
      ['Toyota Hilux', 'Para revisar', 'VTV, venció el 20/12/2026', '20/12/2026'],
      ['Cestari', 'Operativa', undefined, undefined],
      ['Vassalli 1550', 'Archivada', undefined, undefined],
    ]);
    expect(ver(['Próximo mantenimiento', 'Toca', 'Falta'])).toEqual([['Sin programar', undefined, undefined], ['Service', '25/03/2027 aprox.', '250 h'], ['VTV', '20/12/2026', 'Pasado por 4 días'], ['Revisar la noria', '01/03/2027', '67 días'], [undefined, undefined, undefined]]);
    expect(ver(['Horas', 'Kilómetros', 'Leído el', 'Último registro'])).toEqual([[4800, undefined, '05/01/2026', '23/12/2026'], [1247.5, undefined, '02/12/2026', '21/12/2026'], [undefined, 85_900, '06/12/2026', '06/12/2026'], [undefined, undefined, undefined, undefined], [1000, undefined, '01/01/2026', '01/03/2026']]);
    expect(ver(['Tipo', 'Marca y modelo', 'Interno o patente', 'Año']).slice(0, 3)).toEqual([['Tractor', 'John Deere 6155M', 'TR-01', 2019], ['Tractor', 'Case IH Puma 185', undefined, undefined], ['Camioneta', 'Toyota Hilux', 'AE 456 FG', undefined]]);
  });
  it('de la portada se entra a la hoja de cada máquina, y desde ahí se vuelve', () => {
    expect(campo('Máquinas').celdas.slice(6).map((f) => f[0]!.a)).toEqual(['John Deere 6155M', 'El Rojo', 'Toyota Hilux', 'Cestari', 'Vassalli 1550']);
    expect(campo('Máquinas').celdas[3]![0]!.a).toBe('Sin máquina');
    expect(campo('El Rojo').celdas[0]![0]).toMatchObject({ v: '← Todas las máquinas', a: 'Máquinas' });
    expect(campo('Mantenimiento').celdas.slice(4).map((f) => f[1]!.a)).toEqual(['Toyota Hilux', 'Cestari', 'El Rojo']);
  });
  it('lo que no dice de qué máquina es está aparte, para completarlo', () => {
    expect(campo('Sin máquina').filas).toEqual([{ Fecha: '05/12/2026', Tipo: 'Falla', 'Qué pasó': 'Pierde aceite', Gravedad: 'Media', 'Se arregló o se hizo': 'Sin arreglar', Días: 19, Detalle: 'Falta completar' }]);
  });
  it('el mantenimiento va por urgencia, con su fecha y cada cuánto se repite', () => {
    expect(campo('Mantenimiento').filas).toEqual([
      { Toca: '20/12/2026', Máquina: 'Toyota Hilux', 'Qué hay que hacer': 'VTV', Estado: 'Vencido', Falta: 'Pasado por 4 días', 'Se repite': 'Cada 365 días' },
      { Toca: '01/03/2027', Máquina: 'Cestari', 'Qué hay que hacer': 'Revisar la noria', Estado: 'Al día', Falta: '67 días', 'Se repite': 'Una sola vez' },
      { Toca: '25/03/2027 aprox.', Máquina: 'El Rojo', 'Qué hay que hacer': 'Service', Estado: 'Al día', Falta: '250 h', 'Se repite': 'Cada 250 h', 'Se hizo por última vez': '10/12/2026' },
    ]);
  });
  it('la última hoja tiene todos los registros, también los que no tienen máquina y los de una archivada', () => {
    const { filas, totales, titulos } = campo('Todos los registros');
    expect(filas.map((f) => f['Qué pasó'])).toEqual(v.events.map((e) => e.title));
    expect(filas.map((f) => f.Máquina)).toEqual(expect.arrayContaining(['Vassalli 1550', 'Falta la máquina']));
    // Las horas y los kilómetros van en columnas aparte, igual que los pesos y los dólares: sumados no dicen nada.
    expect(titulos).toEqual(expect.arrayContaining(['Marcaba (h)', 'Sumó (h)', 'Marcaba (km)', 'Sumó (km)']));
    expect(totales).toEqual({ Fecha: 'Total', 'Qué pasó': 11, 'Sumó (h)': 247.5, 'Sumó (km)': 900, Litros: 250, 'Costo en pesos': 420_000.5, 'Costo en dólares': 420 });
  });
});

describe('la hoja de una máquina', () => {
  const { celdas, filas, totales, titulos } = campo('El Rojo');
  it('arriba dice cuál es, cómo está y qué le toca', () => {
    expect(celdas.slice(1, 5).map((f) => f[0]!.v)).toEqual(['El Rojo', 'Tractor · Case IH Puma 185 · 1.247,5 h al 02/12/2026 · 2,8 h/día', 'Para revisar desde el 21/12/2026: Hace ruido la caja · 1 pendiente', 'Próximo mantenimiento: Service · Faltan 250 h · cerca del 25/03/2027']);
    expect(campo('Vassalli 1550').celdas.slice(1, 4).map((f) => f[0]!.v)).toEqual(['Vassalli 1550', 'Cosechadora · 1.000 h al 01/01/2026', 'Archivada']);
  });
  it('va de lo más nuevo a lo más viejo, y cada rotura dice cuándo y con qué se arregló', () => {
    expect(filas).toEqual([
      { Fecha: '21/12/2026', Tipo: 'Falla', 'Qué pasó': 'Hace ruido la caja', Gravedad: 'Media', 'Se arregló o se hizo': 'Sin arreglar', Días: 3 },
      { Fecha: '12/12/2026', Tipo: 'Pendiente', 'Qué pasó': 'Cambiar las cubiertas', 'Se arregló o se hizo': 'Pendiente', Días: 12, Detalle: 'Presupuesto: $ 900.000' },
      { Fecha: '10/12/2026', Tipo: 'Mantenimiento', 'Qué pasó': 'Service', Detalle: 'Programado', 'Costo en dólares': 420 },
      { Fecha: '02/12/2026', Tipo: 'Horas', 'Qué pasó': 'Jornada', 'Sumó (h)': 7.5 },
      { Fecha: '20/11/2026', Tipo: 'Combustible', 'Qué pasó': 'Carga de gasoil', 'Marcaba (h)': 1240, 'Sumó (h)': 240, Litros: 200, 'Costo en pesos': 300_000 },
      { Fecha: '16/11/2026', Tipo: 'Mantenimiento', 'Qué pasó': 'Correa nueva', Detalle: 'Arregla: Se rompió la correa (14/11/2026)', 'Costo en pesos': 35_000.5 },
      { Fecha: '14/11/2026', Tipo: 'Falla', 'Qué pasó': 'Se rompió la correa', Gravedad: 'Alta', 'Se arregló o se hizo': '16/11/2026', Días: 2, Detalle: 'Correa nueva · 1 foto en la app', 'Mensaje original': 'Al Rojo se le rompió la correa' },
    ]);
  });
  it('los totales son los de la app, y son cuentas: al filtrar, suman lo que queda a la vista', () => {
    const app = block('', '', historyOf(v, rojo));
    expect(totales).toEqual({ Fecha: 'Total', 'Qué pasó': app.rows.length, 'Sumó (h)': app.grew, Litros: app.sum.liters, 'Costo en pesos': app.sum.cost.ARS, 'Costo en dólares': app.sum.cost.USD });
    expect(celdas[5]!.filter((c) => c.f).map((c) => c.f)).toEqual(['SUBTOTAL(103,A8:A14)', 'SUBTOTAL(109,I8:I14)', 'SUBTOTAL(109,J8:J14)', 'SUBTOTAL(109,K8:K14)', 'SUBTOTAL(109,L8:L14)']);
    // Un presupuesto todavía no se gastó, y los centavos y las medias horas se ven también en el total.
    expect(celdas[5]!.map((c) => c.formato).filter(Boolean)).toEqual(['[=1]0" registro";#,##0" registros"', '#,##0.0', '#,##0', '"$ "#,##0.00', '"US$ "#,##0']);
  });
  it('resalta lo que se rompió, se hizo o falta', () => {
    const de = (que: string) => celdas.find((f) => f[2]?.v === que)!;
    expect(['Hace ruido la caja', 'Correa nueva', 'Cambiar las cubiertas', 'Carga de gasoil', 'Jornada'].map((q) => de(q)[2]!.negrita)).toEqual([true, true, true, false, false]);
    expect(de('Hace ruido la caja').slice(3, 5)).toMatchObject([{ v: 'Media', tinta: '865000', fondo: 'FCF1D8' }, { v: 'Sin arreglar', negrita: true, fondo: 'FCF1D8' }]);
    expect(de('Se rompió la correa')[3]).toMatchObject({ v: 'Alta', tinta: 'B3222B', fondo: 'FCE9EA' });
  });
  it('las columnas que no dicen nada no están, y una camioneta va en kilómetros', () => {
    expect(titulos).not.toContain('Marcaba (km)');
    expect(campo('Toyota Hilux').titulos).toEqual(['Fecha', 'Tipo', 'Qué pasó', 'Marcaba (km)', 'Sumó (km)', 'Litros', 'Costo en pesos']);
    expect(campo('Toyota Hilux').celdas[2]![0]!.v).toBe('Camioneta · Patente AE 456 FG · 85.900 km al 06/12/2026 · 10 km/día');
    expect(campo('Cestari').filas).toEqual([]);
  });
  it('sola trae lo mismo y su mantenimiento, sin enlaces a hojas que no están', () => {
    expect(sola.l.map((h) => h.nombre)).toEqual(['El Rojo', 'Mantenimiento']);
    expect(sola('El Rojo').filas).toEqual(filas);
    expect(sola('Mantenimiento').filas).toEqual([{ Toca: '25/03/2027 aprox.', 'Qué hay que hacer': 'Service', Estado: 'Al día', Falta: '250 h', 'Se repite': 'Cada 250 h', 'Se hizo por última vez': '10/12/2026' }]);
    expect(sola.l.flatMap((h) => h.celdas.flat()).filter((c) => c?.a)).toEqual([]);
  });
});

it('un campo sin nada cargado también se abre', async () => {
  const nada = await hojas(vista(ahora, [], []));
  expect(nada.l.map((h) => [h.nombre, h.filas])).toEqual([['Máquinas', []], ['Todos los registros', []]]);
});
it('dos máquinas que se llaman igual, o como una de las hojas, tienen cada una la suya', async () => {
  const x = await hojas(vista(ahora, [], ['El Rojo', 'el rojo', 'Máquinas', 'Mantenimiento', 'History', 'Pala 1/2'].map((nickname, i) => maquina({ nickname, created_at: `2026-01-0${i + 1}T12:00:00.000Z` }))));
  expect(x.l.map((h) => h.nombre)).toEqual(['Máquinas', 'El Rojo', 'el rojo (2)', 'Máquinas (2)', 'Mantenimiento (2)', 'History (2)', 'Pala 1 2', 'Todos los registros']);
  expect(x('Máquinas').celdas.slice(-6).map((f) => f[0]!.a).sort()).toEqual(['El Rojo', 'History (2)', 'Mantenimiento (2)', 'Máquinas (2)', 'Pala 1 2', 'el rojo (2)']);
});
it('el archivo dice de qué campo es, de qué máquina y de qué día', () => {
  expect(fileName('La Esperanza', 'El Rojo', ahora)).toBe('mechagro-la-esperanza-el-rojo-24-12-2026.xlsx');
  expect(fileName('Don Ñato & Hijos', '', ahora)).toBe('mechagro-don-nato-hijos-24-12-2026.xlsx');
});

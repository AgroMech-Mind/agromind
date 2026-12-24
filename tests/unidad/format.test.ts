import { describe, expect, it } from 'vitest';
import { taskStatus } from '../../src/lib/derive';
import { ago, date, dateTime, daysBetween, dueCell, dueText, dueWide, machineDetail, machineName, money, monthName } from '../../src/lib/format';
import { evento, maquina, plan } from './hechos';

it('un interno de relleno no se muestra', () => {
  const m = { category: 'Tractor', brand: 'Valtra', model: 'S 394', nickname: null, internal_code: '-' };
  expect([machineName(m), machineDetail(m)]).toEqual(['Valtra S 394', 'Tractor']);
  expect(machineDetail({ ...m, internal_code: 'TR-01' })).toBe('Tractor · TR-01');
  expect(machineName({ ...m, brand: '', model: '', internal_code: '—' })).toBe('Tractor');
});

it('los centavos van solo si los hay, y siempre los dos', () => {
  expect([money(380000, 'ARS'), money(4380.5, 'USD'), money(1.19, 'USD'), money(0, 'ARS'), money(99.999, 'USD')].map((s) => s.replace(/\u00a0/g, ' '))).toEqual(['$ 380.000', 'US$ 4.380,50', 'US$ 1,19', '$ 0', 'US$ 100']);
});

describe('la fecha', () => {
  const ahora = new Date(2026, 11, 24, 9, 0);
  it('siempre día, mes y año, con dos cifras y cuatro en el año', () => {
    expect([date('2026-12-24'), date('2026-03-05'), date(new Date(2025, 0, 9, 23, 59))]).toEqual(['24/12/2026', '05/03/2026', '09/01/2025']);
    expect(dateTime(new Date(2026, 11, 24, 7, 5))).toBe('24/12/2026, 07:05');
    expect([monthName('2026-12'), monthName('2026-01'), monthName('2025')]).toEqual(['Diciembre 2026', 'Enero 2026', '2025']);
  });
  it('hace cuánto se cuenta en días de calendario', () => {
    expect(daysBetween(new Date(2026, 11, 23, 23, 50), ahora)).toBe(1);
    const hace = (n: number) => ago(new Date(2026, 11, 24 - n, 12, 0), ahora);
    expect([0, 1, 3, 59, 61, 400, 800].map(hace)).toEqual(['hoy', 'ayer', 'hace 3 días', 'hace 59 días', 'hace 2 meses', 'hace 13 meses', 'hace 2 años']);
  });
});

describe('cómo viene un mantenimiento', () => {
  const ahora = new Date('2026-12-22T15:00:00Z'), m = maquina({ base_hours: 1000 });
  // Cinco horas por día en los últimos meses, y hoy marca 1.950.
  const e = [evento(m, '2026-09-01', { reading: 1500 }), evento(m, '2026-12-20', { reading: 1950 })];
  const liso = (s: string) => s.replace(/\u00a0/g, ' '), estado = (x: Parameters<typeof plan>[1]) => taskStatus(plan(m, x), m, e, ahora);
  const leer = (x: Parameters<typeof plan>[1]) => { const { main, rest } = dueText(estado(x), ahora); return [main, rest].map(liso); };
  const celda = (x: Parameters<typeof plan>[1]) => dueCell(estado(x), ahora).map(liso);
  const ancha = (x: Parameters<typeof plan>[1]) => { const { when, note, left, also } = dueWide(estado(x), ahora); return [when, note, left, also].map(liso); };

  it('por horas, con el día en que se llega a este ritmo', () => {
    expect(leer({ due_hours: 1100 })).toEqual(['Pasado por 850 h', '']);
    expect(leer({ due_hours: 1950 })).toEqual(['Toca ahora', '']);
    expect(leer({ due_hours: 1951 })).toEqual(['Falta 1 h', '']);
    expect(leer({ due_hours: 1955 })).toEqual(['Faltan 5 h', 'cerca del 23/12/2026']);
    expect(leer({ due_hours: 1990 })).toEqual(['Faltan 40 h', 'cerca del 30/12/2026']);
  });
  it('por fecha', () => {
    expect(leer({ due_date: '2026-12-10' })).toEqual(['Venció el 10/12/2026', 'hace 12 días']);
    expect(leer({ due_date: '2026-12-21' })).toEqual(['Venció el 21/12/2026', 'ayer']);
    expect(leer({ due_date: '2026-12-22' })).toEqual(['Vence hoy', '22/12/2026']);
    expect(leer({ due_date: '2026-12-23' })).toEqual(['Vence mañana', '23/12/2026']);
    expect(leer({ due_date: '2026-12-31' })).toEqual(['Vence el 31/12/2026', 'en 9 días']);
  });
  it('con los dos, primero va lo que apura y al lado lo otro', () => {
    expect(leer({ due_hours: 1925, due_date: '2027-01-31' })).toEqual(['Pasado por 25 h', 'Vence el 31/01/2027 (en 40 días)']);
    expect(leer({ due_hours: 2100, due_date: '2026-12-10' })).toEqual(['Venció el 10/12/2026', 'hace 12 días · Faltan 150 h (cerca del 21/01/2027)']);
    expect(leer({ due_hours: 1990, due_date: '2027-03-01' })).toEqual(['Faltan 40 h', 'cerca del 30/12/2026 · Vence el 01/03/2027 (en 69 días)']);
  });
  it('en una celda angosta, la fecha y una aclaración', () => {
    expect([{ due_hours: 1100 }, { due_hours: 1950 }, { due_hours: 1990 }, { due_date: '2026-12-10' }, { due_date: '2026-12-22' }, { due_date: '2026-12-23' }, { due_date: '2026-12-31' }].map(celda))
      .toEqual([['Pasado', 'por 850 h'], ['Toca ahora', ''], ['30/12/2026', 'aproximado'], ['10/12/2026', 'vencido'], ['22/12/2026', 'hoy'], ['23/12/2026', 'mañana'], ['31/12/2026', 'en 9 días']]);
  });
  it('con dos columnas, cuándo toca y cuánto falta', () => {
    expect(ancha({ due_hours: 1100 })).toEqual(['Vencido', '', 'Pasado por 850 h', '']);
    expect(ancha({ due_hours: 1950 })).toEqual(['Ahora', '', 'Toca ahora', '']);
    expect(ancha({ due_hours: 1990, due_date: '2027-03-01' })).toEqual(['30/12/2026', 'aproximado', '40 h', 'o 69 días']);
    expect(ancha({ due_date: '2026-12-10' })).toEqual(['10/12/2026', '', 'Pasado por 12 días', '']);
    expect(ancha({ due_date: '2026-12-31', due_hours: 3000 })).toEqual(['31/12/2026', '', '9 días', 'o 1.050 h']);
  });
  it('sin uso anotado no se inventa una fecha', () => {
    const t = taskStatus(plan(m, { due_hours: 1250 }), m, [], ahora);
    expect(dueCell(t, ahora)).toEqual(['Sin fecha', 'depende del uso']);
    expect(dueWide(t, ahora)).toMatchObject({ when: 'Sin fecha', note: 'depende del uso' });
    expect(liso(dueText(t, ahora).main)).toBe('Faltan 250 h');
  });
});

import { describe, expect, it } from 'vitest';
import { taskStatus } from '../../src/lib/derive';
import { day, dueText, machineDetail, machineName, money } from '../../src/lib/format';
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

it('la fecha lleva el año sólo si es otro y queda lejos', () => {
  const nochebuena = new Date('2026-12-24T15:00:00Z');
  expect(['2026-12-24', '2026-12-23', '2026-12-20', '2026-03-05', '2027-01-02', '2027-02-02', '2027-03-15', '2025-12-24'].map((d) => day(d, nochebuena)))
    .toEqual(['Hoy', 'Ayer', 'dom 20 dic', '5 mar', '2 ene', '2 feb', '15 mar 2027', '24 dic 2025']);
});

describe('cómo viene un mantenimiento', () => {
  const ahora = new Date('2026-12-22T15:00:00Z'), m = maquina({ base_hours: 1000 });
  // Cinco horas por día en los últimos meses, y hoy marca 1.950.
  const e = [evento(m, '2026-09-01', { reading: 1500 }), evento(m, '2026-12-20', { reading: 1950 })];
  const leer = (x: Parameters<typeof plan>[1]) => { const { main, rest } = dueText(taskStatus(plan(m, x), m, e, ahora), ahora); return [main, rest].map((s) => s.replace(/\u00a0/g, ' ')); };

  it('por horas', () => {
    expect(leer({ due_hours: 1100 })).toEqual(['Pasado por 850 h', '']);
    expect(leer({ due_hours: 1950 })).toEqual(['Toca ahora', '']);
    expect(leer({ due_hours: 1951 })).toEqual(['Falta 1 h', '']);
    expect(leer({ due_hours: 1955 })).toEqual(['Faltan 5 h', 'un día a este ritmo']);
    expect(leer({ due_hours: 1990 })).toEqual(['Faltan 40 h', 'unos 8 días a este ritmo']);
  });
  it('por fecha', () => {
    expect(leer({ due_date: '2026-12-10' })).toEqual(['Venció hace 12 días', '']);
    expect(leer({ due_date: '2026-12-21' })).toEqual(['Venció ayer', '']);
    expect(leer({ due_date: '2026-12-22' })).toEqual(['Vence hoy', '']);
    expect(leer({ due_date: '2026-12-23' })).toEqual(['Vence mañana', '']);
    expect(leer({ due_date: '2026-12-31' })).toEqual(['Vence en 9 días', '31 dic']);
  });
  it('con los dos, primero va lo que apura y al lado lo otro', () => {
    expect(leer({ due_hours: 1925, due_date: '2027-01-31' })).toEqual(['Pasado por 25 h', 'Vence en 40 días (31 ene)']);
    expect(leer({ due_hours: 2100, due_date: '2026-12-10' })).toEqual(['Venció hace 12 días', 'Faltan 150 h (unos 30 días a este ritmo)']);
    expect(leer({ due_hours: 1990, due_date: '2027-03-01' })).toEqual(['Faltan 40 h', 'unos 8 días a este ritmo · Vence en 69 días (1 mar 2027)']);
  });
});

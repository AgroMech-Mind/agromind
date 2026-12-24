import { describe, expect, it } from 'vitest';
import { fixesIt, matchIssue, matchTask } from '../../src/lib/link';
import { plain } from '../../src/lib/text';
import { evento, maquina, plan } from './hechos';

const m = maquina();
const tareas = [plan(m, { title: 'Service (aceite y filtros)' }), plan(m, { title: 'Engrase general' }), plan(m, { title: 'Filtro de aire' }), plan(m, { title: 'Cambio de correas' })];
const t = (frase: string) => { const l = matchTask(frase, tareas); return l && `${l.target.title}${l.sure ? '' : '?'}`; };

describe('mantenimiento programado que se cumple', () => {
  it.each([
    ['Le hice el service al 6155', 'Service (aceite y filtros)'],
    ['Service de las 250 horas', 'Service (aceite y filtros)'],
    ['Engrasé el Puma', 'Engrase general'],
    ['Cambié el filtro de aire', 'Filtro de aire'],
    ['Cambié las correas', 'Cambio de correas'],
    ['Cambié aceite y filtros', 'Service (aceite y filtros)'],
    ['Cambié el aceite', 'Service (aceite y filtros)?'],
    ['Limpié el filtro de aire', 'Filtro de aire?'],
    ['Lavé la cabina', null],
    ['Cambié la batería', null],
  ])('%s', (frase, esperado) => expect(t(frase)).toBe(esperado));

  it('aceite y filtros puede ser el service: lo propone', () => {
    const l = matchTask('Cambio de aceite y filtros', [plan(m, { title: 'Service 250 h' })]);
    expect(l?.sure).toBe(false);
  });

  it('si dos planes encajan igual, pregunta', () => {
    const dos = [plan(m, { title: 'Service 250 h' }), plan(m, { title: 'Service 500 h' })];
    expect(matchTask('Le hice el service', dos)!.sure).toBe(false);
  });
});

const fallas = ['Pierde aceite por el cárter', 'Se rompió la manguera del hidráulico', 'Ruido en la caja'].map((title) => evento(m, '2026-12-01', { type: 'falla', title }));
const f = (frase: string, abiertas = fallas) => { const l = matchIssue(frase, abiertas); return l && `${l.target.title}${l.sure ? '' : '?'}`; };

describe('falla que se resuelve', () => {
  it.each([
    ['Cambié la manguera del 6155', 'Se rompió la manguera del hidráulico'],
    ['Reparé la pérdida del cárter', 'Pierde aceite por el cárter'],
    ['Arreglé la caja', 'Ruido en la caja'],
    ['Cambié aceite y filtros', null], // un cambio de aceite no arregla una pérdida
    ['Revisé la caja', 'Ruido en la caja?'],
    ['Engrasé', null],
    ['Ya lo arreglé', null], // hay tres abiertas: no se sabe cuál
  ])('%s', (frase, esperado) => expect(f(frase)).toBe(esperado));

  it('con una sola abierta, «ya lo arreglé» alcanza', () => {
    expect(f('Ya lo arreglé', fallas.slice(0, 1))).toBe('Pierde aceite por el cárter');
    expect(f('Ya anda de nuevo', fallas.slice(0, 1))).toBe('Pierde aceite por el cárter?');
    expect(f('Arreglé el asiento', fallas.slice(0, 1))).toBeNull();
  });
});

describe('volvió a andar', () => {
  const parada = evento(m, '2026-12-01', { type: 'falla', title: 'Se rompió el embrague', severity: 3 }), leve = evento(m, '2026-12-02', { type: 'falla', title: 'Pierde aceite', severity: 2 });
  it('a secas, cierra lo que la tenía parada; una pérdida puede seguir ahí', () => {
    for (const x of ['Ya anda', 'Quedó listo', 'Volvió a arrancar', 'Ya funciona', 'Vino el mecánico y ya anda']) expect(f(x, [parada, leve]), x).toBe('Se rompió el embrague');
    expect(f('Ya anda', [leve])).toBe('Pierde aceite?');
    expect(f('Ya anda', [parada, { ...parada, id: 'otra', title: 'Se paró' }])).toBeNull();
  });
  it('si dice qué parte, es la de esa parte', () => {
    const aire = evento(m, '2026-12-03', { type: 'falla', title: 'No le anda el aire acondicionado', severity: 1 });
    expect(f('Ya anda el aire', [parada, aire])).toBe('No le anda el aire acondicionado');
    expect(f('El asiento quedó listo', [parada])).toBe('Se rompió el embrague?');
  });
  it('lo que todavía no anda no cierra nada', () => {
    for (const x of ['No quedó listo', 'Todavía no quedó bien', 'Casi listo', 'Falta poco, cuando quede listo aviso']) expect(f(x, [parada]), x).toBeNull();
  });
  it('un cambio dicho como título también arregla', () => {
    expect(f('Cambio de embrague', [parada, leve])).toBe('Se rompió el embrague');
    expect(f('Recambio del embrague', [parada, leve])).toBe('Se rompió el embrague');
    expect(f('Reparación del embrague', [parada, leve])).toBe('Se rompió el embrague');
  });
});

describe('el arreglo de lo que se acaba de contar', () => {
  const es = (trabajo: string, falla = 'se rompio la correa', dudoso = false) => fixesIt(plain(trabajo), plain(falla), dudoso);
  it('«la cambié», «ya se arregló», «arreglada»: se habla de lo mismo', () => {
    for (const x of ['La cambié', 'y ya la cambiamos', 'lo arregló el mecánico', 'se arregló', 'Se arregló con un parche', 'arreglada', 'ya quedó reparada', 'la mandé a soldar']) expect(es(x), x).toBe(true);
  });
  it('un trabajo en otra parte no la arregla', () => {
    for (const x of ['Arreglé la rueda', 'Engrasé', 'Cambié el aceite', 'Se arregló el asiento', 'Lo engrasé', 'Cargué 200 litros']) expect(es(x), x).toBe(false);
    expect(es('Arreglé la correa')).toBe(true);
    expect(es('Reparé la pérdida', 'pierde aceite por el carter')).toBe(true);
  });
  it('si no se sabe si es un trabajo, hace falta que lo diga', () => {
    expect([es('arreglada', undefined, true), es('la cambio', undefined, true), es('la cambié', undefined, true)]).toEqual([true, false, false]);
  });
});

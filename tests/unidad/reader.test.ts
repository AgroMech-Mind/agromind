import { describe, expect, it } from 'vitest';
import { readPhrase, readWhen, type ReaderMachine } from '../../src/lib/reader';
import { parseNumber, plain, spokenNumbers } from '../../src/lib/text';
import { flota } from './flota';

/** «máquina|tipo|cantidades»: h lectura, r horas trabajadas, l litros, u dólares, p pesos, s gravedad. */
function resumen(frase: string, elegida: string | null = null, maquinas: ReaderMachine[] = flota) {
  return readPhrase(frase, maquinas, elegida).events.map((v) => {
    const q = [v.reading != null && `h${v.reading}`, v.worked != null && `r${v.worked}`, v.liters != null && `l${v.liters}`,
      v.cost != null && `${v.currency === 'USD' ? 'u' : 'p'}${v.cost}`, v.severity != null && `s${v.severity}`].filter(Boolean).join(' ');
    return `${v.machine_id ?? `?${v.candidates.length || ''}`}|${v.type}|${q}`;
  });
}

const FRASES: [string, string | null, string[]][] = [
  ['El 6155 pierde aceite por el cárter, 4830 horas', null, ['m1|falla|h4830 s2']],
  ['el john deere pierde aceite por el cárter tiene 4830 horas', null, ['m1|falla|h4830 s2']],
  ['Pierde aceite', null, ['?|falla|s2']],
  ['Pierde aceite', 'm4', ['m4|falla|s2']],
  ['El Puma no arranca', null, ['m3|falla|s3']],
  ['El 185 no arranca', null, ['m3|falla|s3']],
  ['cargué 200 litros de gasoil al T7', null, ['m2|comb|l200']],
  ['le puse 185 litros a la pulverizadora', null, ['m6|comb|l185']],
  ['le puse 20 litros de aceite al Puma', null, ['m3|mant|l20']],
  ['Cambié aceite y filtros al 6155, 4830 hs, 420 dólares', null, ['m1|mant|h4830 u420']],
  ['engrasé la sembradora', null, ['m5|mant|']],
  ['Engrasé el 6155 y el Puma', null, ['m1|mant|', 'm3|mant|']],
  ['El 6155 y el Puma, engrasé los dos', null, ['m1|mant|', 'm3|mant|']],
  ['El 6155 y el Puma pierden aceite', null, ['m1|falla|s2', 'm3|falla|s2']],
  ['puma 6130', null, ['m3|horas|h6130']],
  ['6155 4830', null, ['m1|horas|h4830']],
  ['el 6155 4830 horas, el puma 6130 horas', null, ['m1|horas|h4830', 'm3|horas|h6130']],
  ['El tractor hace ruido al cambiar de marcha', null, ['?4|falla|s1']],
  ['tractor 2 levanta temperatura', null, ['m2|falla|s3']],
  ['TR 03 pinchó una rueda', null, ['m3|falla|s1']],
  ['tr04 se rompió la correa y la cambié', null, ['m4|mant|']],
  ['El Massey trabajó 8 horas', null, ['m4|horas|r8']],
  ['a las 14 hs se paró el New Holland', null, ['m2|falla|s3']],
  ['hace 2 horas que el Puma pierde agua', null, ['m3|falla|s2']],
  ['Hay que cambiar el aceite del 6155', null, ['m1|pend|']],
  ['Cargué gasoil al Puma y no arranca', null, ['m3|comb|', 'm3|falla|s3']],
  ['No arranca, necesita batería, es el 6713', null, ['m4|falla|s3']],
  ['Pierde un poco de aceite el 6155', null, ['m1|falla|s1']],
  ['El 6.155 tiene 4.830 horas', null, ['m1|horas|h4830']],
  ['horómetro 4832 el john deere', null, ['m1|horas|h4832']],
  ['El Case estuvo parado por la lluvia', null, ['m3|nota|']],
  ['cambié el filtro de combustible del T7 190', null, ['m2|mant|']],
  ['El 6155 anduvo bien, el Puma pierde aceite', null, ['m1|nota|', 'm3|falla|s2']],
  ['se prendió la luz de aceite en el new holland', null, ['m2|falla|s2']],
  ['el puma consume 20 litros por hora', null, ['m3|nota|l20']],
  ['cambio de aceite tractor 1 US$ 420,50', null, ['m1|mant|u420.5']],
  ['La cosechadora se paró', null, ['?|falla|s3']],
  ['4830 horas', 'm1', ['m1|horas|h4830']],
  ['Llené el tanque del massey', null, ['m4|comb|']],
  ['service de las 250 horas al 6155', null, ['m1|mant|']],
  ['Cambié la correa rota del Puma', null, ['m3|mant|']],
  ['El 6155 hizo 40 hectáreas', null, ['m1|nota|']],
  ['reparé la manguera del 6713 porque perdía aceite', null, ['m4|mant|']],
  ['Se cortó una manguera en la pulve', null, ['m6|falla|s1']],
  ['puse en marcha el Puma y hace un ruido raro', null, ['m3|falla|s1']],
  ['<img src=x onerror=alert(1)> no arranca el puma', null, ['m3|falla|s3']],
  ['', null, []], ['...', null, []],
  ['Le quedan 20 horas para el service al Puma', null, ['m3|pend|']],
  ['Le erré al combustible en el T7, le puse nafta', null, ['m2|falla|s1', 'm2|comb|']],
  // Pesos y dólares
  ['Le hice el service al Massey, 380 dólares', null, ['m4|mant|u380']],
  ['Cambié la batería del Puma, $ 245.000', null, ['m3|mant|p245000']],
  ['Cambio de batería al Puma 180 mil pesos', null, ['m3|mant|p180000']],
  ['arreglé la dirección del T7, 90 lucas', null, ['m2|mant|p90000']],
  ['cambié las cubiertas del Massey, 1,2 millones', null, ['m4|mant|p1200000']],
  ['le hicimos el embrague al 6713, salió 2 palos', null, ['m4|mant|p2000000']],
  ['reparé el Case y me cobraron 150 mil', null, ['m3|mant|p150000']],
  ['cargué 50 mil de gasoil al T7', null, ['m2|comb|p50000']],
  ['cargué 200 litros de gasoil al T7 por $ 260.000', null, ['m2|comb|l200 p260000']],
  ['bomba nueva para el Puma u$s 1.250', null, ['m3|mant|u1250']],
  // Números dichos en palabras
  ['cargué doscientos litros al T7', null, ['m2|comb|l200']],
  ['el 6155 tiene cuatro mil ochocientas treinta horas', null, ['m1|horas|h4830']],
  ['le metí trescientos de gasoil al Massey', null, ['m4|comb|l300']],
  ['trabajó ocho horas el Puma', null, ['m3|horas|r8']],
];

describe('frases', () => {
  it.each(FRASES)('«%s»', (frase, elegida, esperado) => {
    expect(resumen(frase, elegida)).toEqual(esperado);
  });

  it('apodos: gana el que se nombra', () => {
    const con = [{ ...flota[0]!, nickname: 'El Colorado' }, { ...flota[1]!, nickname: 'la vieja' }, ...flota.slice(2)];
    expect(resumen('el colorado no arranca', null, con)).toEqual(['m1|falla|s3']);
    expect(resumen('Engrasé la vieja', null, con)).toEqual(['m2|mant|']);
    expect(resumen('colorado y puma, engrasados', null, con)).toEqual(['m1|mant|', 'm3|mant|']);
  });

  it('con una sola máquina no hace falta nombrarla', () => {
    expect(resumen('pierde aceite', null, [flota[0]!])).toEqual(['m1|falla|s2']);
  });

  it('cuando no lo sabe, propone y pide confirmar', () => {
    const v = (f: string) => { const e = readPhrase(f, flota).events[0]!; return [e.type, e.doubt]; };
    expect(v('El 185 cabecea')).toEqual(['falla', true]);
    expect(v('Le reapreté las tuercas al Massey')).toEqual(['mant', true]);
    expect(v('El 6155 pierde aceite')).toEqual(['falla', false]);
    expect(v('Anda perfecto el John Deere')).toEqual(['nota', false]);
  });

  it('sin máquinas cargadas no explota', () => {
    expect(resumen('pierde aceite', null, [])).toEqual(['?|falla|s2']);
  });

  it('lo que se carga a varias máquinas no se reparte a ojo', () => {
    expect(resumen('Cargamos 500 litros entre el Puma y el Massey')).toEqual(['m3|comb|', 'm4|comb|']);
  });
});

/** Frases que sirvieron para medir el lector y después para ajustarlo. Que quede dudosa es aceptable: la app pregunta. */
const MEDIDA: [string, string][] = [
  ['El Puma está largando aceite por una junta', 'm3 falla'], ['Hoy el John Deere no quiso arrancar a la mañana', 'm1 falla'],
  ['Cargado el Massey con 180 litros', 'm4 comb'], ['Le hice engrase completo a la sembradora', 'm5 mant'],
  ['El New Holland marca 5325 horas', 'm2 horas'], ['Se le aflojó una rueda al 6713', 'm4 falla'],
  ['Cambio de batería al Puma, 210 dólares', 'm3 mant'], ['Anda fallando el embrague del 6155', 'm1 falla'],
  ['La dirección del T7 está dura', 'm2 falla'], ['Vino el mecánico y le arregló la bomba al Case', 'm3 mant'],
  ['Se dobló un disco de la sembradora', 'm5 falla'], ['La pulverizadora no larga producto', 'm6 falla'],
  ['Le puse agua al radiador del Massey', 'm4 mant'], ['Hoy trabajó 10 horas el Puma', 'm3 horas'],
  ['Se me quedó el John Deere en la ruta', 'm1 falla'], ['Mañana llevar el 6713 al taller', 'm4 pend'],
  ['El Case tiene la luz del motor prendida', 'm3 falla'], ['Llené el Puma', 'm3 comb'],
  ['Hace falta cambiar el filtro de aire del T7', 'm2 pend'], ['El tractor 1 quedó sin freno', 'm1 falla'],
  ['Le regulé los embragues al 6155', 'm1 mant'], ['Hay un chirrido en la rueda del Massey', 'm4 falla'],
  ['Arranqué el día con el 6155 en 4822', 'm1 horas'], ['Service hecho al New Holland a las 5320', 'm2 mant'],
  ['Tiene juego la barra del Puma', 'm3 falla'], ['Che el Puma quedó clavado en el lote, no da arranque', 'm3 falla'],
  ['Se me tapó el radiador del John Deere y volaba de temperatura', 'm1 falla'], ['Anda como ahogado el New Holland cuando sube la loma', 'm2 falla'],
  ['Se le salió la cadena a la sembradora', 'm5 falla'], ['Reventó una cubierta del 6155', 'm1 falla'],
  ['Al Case le puse correa nueva y lo dejé andando', 'm3 mant'], ['Terminamos con el T7 en 5342 horas', 'm2 horas'],
  ['La pulverizadora tiene un pico tapado', 'm6 falla'], ['Se fundió el Puma', 'm3 falla'], ['Está tirando humo negro el massey', 'm4 falla'],
  ['El 6155 está para hacerle el service', 'm1 pend'], ['Cambiamos las cuchillas de la sembradora ayer', 'm5 mant'],
  ['No le anda el aire acondicionado al John Deere', 'm1 falla'], ['Saltó la alarma en el new holland, código 3251', 'm2 falla'],
  ['Se quedó sin embrague el 6713', 'm4 falla'], ['Agua en el aceite del John Deere', 'm1 falla'],
  ['La autopropulsada está perdiendo presión', 'm6 falla'], ['Rompió la toma de fuerza el Case', 'm3 falla'], ['Le falta grasa a la sembradora', 'm5 pend'],
];
it('ninguna frase de referencia se guarda mal sin avisar', () => {
  const mal: string[] = [];
  let maquina = 0, tipo = 0;
  for (const [frase, esperado] of MEDIDA) {
    const r = readPhrase(frase, flota), v = r.events[0]!, obtuvo = `${v.machine_id} ${v.type}`;
    if (v.machine_id === esperado.split(' ')[0]) maquina++;
    if (obtuvo === esperado && r.events.length === 1) tipo++;
    else if (!v.doubt && r.clear) mal.push(`${frase} → ${obtuvo}, esperado ${esperado}`);
  }
  expect(mal).toEqual([]);
  expect(maquina).toBe(MEDIDA.length);
  expect(tipo).toBeGreaterThanOrEqual(38);
});

describe('cuándo pasó', () => {
  const ahora = new Date(2026, 11, 22, 10, 30); // martes
  const dia = (t: string) => { const d = readWhen(t, ahora); return d && `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };
  it.each([
    ['ayer se rompió la correa', '21/12/2026'], ['anteayer cambié el aceite', '20/12/2026'], ['hace 3 días que pierde', '19/12/2026'],
    ['hace una semana', '15/12/2026'], ['el lunes le hice el service', '21/12/2026'], ['el martes pasado', '15/12/2026'],
    ['el 15/12 cargué gasoil', '15/12/2026'], ['el 28 de diciembre', '28/12/2025'], ['el 6155 pierde aceite', null], ['hace 2 horas que pierde', null], ['el 31/2', null],
  ])('%s', (t, esperado) => expect(dia(t)).toBe(esperado));

  it('lo pendiente no tiene fecha pasada', () => {
    expect(readPhrase('el lunes hay que llevar el Puma al taller', flota, null, ahora).when).toBeNull();
  });
});

describe('texto', () => {
  it('números', () => {
    expect(['4.830', '1.250,5', '10,5', '4830', '1.000.000', '6,5'].map(parseNumber)).toEqual([4830, 1250.5, 10.5, 4830, 1e6, 6.5]);
  });
  it('números en palabras, sin mover el resto', () => {
    const t = plain('puse treinta y cinco litros y mil doscientos pesos');
    expect(spokenNumbers(t).replace(/\s+/g, ' ')).toBe('puse 35 litros y 1200 pesos');
    expect(spokenNumbers(t)).toHaveLength(t.length);
    expect(spokenNumbers('una rueda y dos correas')).toBe('una rueda y dos correas');
  });
});

describe('el título', () => {
  const casos: [string, string][] = [
    ['El 6155 pierde aceite por el cárter, 4830 horas', 'Pierde aceite por el cárter'],
    ['El Puma no arranca', 'No arranca'],
    ['Cargué 200 litros de gasoil al Puma', 'Cargué 200 litros de gasoil'],
    ['Le hice el service al 6155 a las 4830 horas, 180 mil pesos', 'Le hice el service'],
    ['Se rompió la manguera del Puma', 'Se rompió la manguera'],
    ['6155 4830 hs cambio de aceite', 'Cambio de aceite'],
    ['Le cambié la batería al Puma, me salió 180 mil pesos', 'Le cambié la batería'],
    // Lo que hace falta para entenderlo se queda.
    ['El motor del Puma se recalienta', 'El motor del Puma se recalienta'],
    ['No arranca hace 3 horas', 'No arranca hace 3 horas'],
    ['Lavé el Puma', 'Lavé el Puma'],
    ['Service de 500 horas al Puma', 'Service de 500 horas'],
    ['El Puma tiene prendido el testigo rojo', 'Tiene prendido el testigo rojo'],
  ];
  it.each(casos)('%s', (frase, titulo) => {
    expect(readPhrase(frase, flota, flota[0]!.id).events[0]!.title).toBe(titulo);
  });
});

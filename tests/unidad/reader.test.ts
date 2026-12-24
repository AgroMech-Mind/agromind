import { describe, expect, it } from 'vitest';
import { date } from '../../src/lib/format';
import { readPhrase, type ReaderMachine } from '../../src/lib/reader';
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
  ['tr04 se rompió la correa y la cambié', null, ['m4|falla|s3', 'm4|mant|']],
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
  // Varias máquinas en la misma frase
  ['cargué 180 litros al 6155, 200 al Puma y 150 al T7', null, ['m1|comb|l180', 'm3|comb|l200', 'm2|comb|l150']],
  ['gasoil: 180 al 6155, 200 al Puma', null, ['m1|comb|l180', 'm3|comb|l200']],
  ['cargué gasoil al 6155 180 y al Puma 200', null, ['m1|comb|l180', 'm3|comb|l200']],
  ['cargué cien litros en la pulverizadora y ciento veinte en el Puma', null, ['m6|comb|l100', 'm3|comb|l120']],
  ['al 6155 le puse 180 litros y al Puma 200, 6130 horas', null, ['m1|comb|l180', 'm3|comb|h6130 l200']],
  ['cargué 200 litros al 6155 y el Puma 6130', null, ['m1|comb|l200', 'm3|horas|h6130']],
  ['cargué 180 litros al 6155, el Puma no arranca', null, ['m1|comb|l180', 'm3|falla|s3']],
  ['el 6155 trabajó 8 horas, el Puma 10 y el T7 6', null, ['m1|horas|r8', 'm3|horas|r10', 'm2|horas|r6']],
  ['el 6155 trabajó 8 horas y el Puma 10 horas', null, ['m1|horas|r8', 'm3|horas|r10']],
  ['cambié aceite al 6155 a las 4830 y al Puma a las 6130', null, ['m1|mant|h4830', 'm3|mant|h6130']],
  ['cambié filtros al 6155 180 mil y al Puma 200 mil', null, ['m1|mant|p180000', 'm3|mant|p200000']],
  ['el 6155 pierde aceite y el Puma 6130', null, ['m1|falla|s2', 'm3|horas|h6130']],
  ['el Puma terminó el lote 12', null, ['m3|nota|']],
  // Trabajos dichos como título
  ['cambio de palier del 6155', null, ['m1|mant|']],
  ['cambio palier del Puma', null, ['m3|mant|']],
  ['cambio filtros y aceite al Puma 180 mil', null, ['m3|mant|p180000']],
  ['hice el cambio de embrague del T7', null, ['m2|mant|']],
  ['reparación del diferencial del 6155', null, ['m1|mant|']],
  ['colocación de la bomba del Massey', null, ['m4|mant|']],
  ['revisión general del T7', null, ['m2|mant|']],
  ['le pusieron batería nueva al Puma', null, ['m3|mant|']],
  // …y lo que se le parece pero no es un trabajo
  ['el cambio del Puma no entra', null, ['m3|falla|s1']],
  ['no entra el cambio del Puma', null, ['m3|falla|s1']],
  ['la caja de cambios del Puma hace ruido', null, ['m3|falla|s1']],
  ['el cambio de marchas del Puma está duro', null, ['m3|falla|s1']],
  ['el cambio sexta del Puma no entra', null, ['m3|falla|s1']],
  ['cambio de primera a segunda y el Puma hace ruido', null, ['m3|falla|s1']],
  ['cambio de lote con el Puma', null, ['m3|nota|']],
  ['se quemó la instalación eléctrica del Puma', null, ['m3|falla|s1']],
  ['le falta el cambio de aceite al Puma', null, ['m3|pend|']],
  ['recordame cambiar el aceite del Puma', null, ['m3|pend|']],
  // Volvió a andar: es lo contrario de una falla
  ['ya anda el Puma', null, ['m3|nota|']],
  ['quedó listo el Puma', null, ['m3|nota|']],
  ['el Puma volvió a arrancar', null, ['m3|nota|']],
  ['arrancó el Puma', null, ['m3|nota|']],
  ['el Puma ya no anda', null, ['m3|falla|s3']],
  ['el Puma todavía no anda', null, ['m3|falla|s3']],
  ['el Puma no quedó bien', null, ['m3|falla|s1']],
  ['no quedó listo el Puma', null, ['m3|falla|s1']],
  ['el Puma quedó andando mal', null, ['m3|falla|s1']],
  ['se me apagó el Puma en el medio del lote', null, ['m3|falla|s3']],
  // Dictado: sin comas
  ['cargué 180 litros al 6155 200 al puma y 150 al t7', null, ['m1|comb|l180', 'm3|comb|l200', 'm2|comb|l150']],
  ['180 litros al 6155 200 litros al puma', null, ['m1|comb|l180', 'm3|comb|l200']],
  ['cargué gasoil al 6155 180 al puma 200', null, ['m1|comb|l180', 'm3|comb|l200']],
  ['cambié aceite al 6155 a las 4830 al puma a las 6130', null, ['m1|mant|h4830', 'm3|mant|h6130']],
  ['el puma pierde aceite el massey no arranca', null, ['m3|falla|s2', 'm4|falla|s3']],
  ['el massey no arranca el puma pierde aceite', null, ['m4|falla|s3', 'm3|falla|s2']],
  ['el 6155 trabajó 8 horas el puma 10', null, ['m1|horas|r8', 'm3|horas|r10']],
  ['el 6155 trabajó 8 horas el puma trabajó 10', null, ['m1|horas|r8', 'm3|horas|r10']],
  ['6155 4830 puma 6130', null, ['m1|horas|h4830', 'm3|horas|h6130']],
  ['engrasé el 6155 cambié el aceite del puma', null, ['m1|mant|', 'm3|mant|']],
  ['engrasé el 6155 el puma y el massey', null, ['m1|mant|', 'm3|mant|', 'm4|mant|']],
  ['cambié aceite y filtros del puma 180 mil 6130 horas', null, ['m3|mant|h6130 p180000']],
  ['le hice el service al 6155 a las 4830 le cambié los filtros gasté 180 mil', null, ['m1|mant|h4830 p180000']],
  ['el puma hace ruido a las 2000 vueltas', null, ['m3|falla|s1']],
  ['cambié aceite y filtros al 6155 se rompió la correa al T7', null, ['m1|mant|', 'm2|falla|s3']],
  ['cambié aceite y filtros al 6155, cambié aceite y filtros al T7', null, ['m1|mant|', 'm2|mant|']],
  ['cambié aceite y filtros al 6155 cambié aceite y filtros al T7', null, ['m1|mant|', 'm2|mant|']],
  ['cargué 180 litros al 6155 y cambié aceite y filtros al T7', null, ['m1|comb|l180', 'm2|mant|']],
  ['engrasé el 6155 y revisé el nivel y el puma no arranca', null, ['m1|mant|', 'm3|falla|s3']],
  ['engrasé el 6155 y revisé el nivel del puma', null, ['m1|mant|', 'm3|mant|']],
  // Una cifra suelta es de lo que se venía contando, no de la máquina que se nombra después
  ['el Puma pierde aceite por el retén, 6130 horas y al 6155 le cargué 180 litros', null, ['m3|falla|h6130 s2', 'm1|comb|l180']],
  ['cargué gasoil al 6155, 200 litros y al T7 le cargué 150 litros', null, ['m1|comb|l200', 'm2|comb|l150']],
  ['cargué gasoil al 6155, 200 litros y 150 al T7', null, ['m1|comb|l200', 'm2|comb|l150']],
  ['le cambié el aceite al 6155, 180 mil pesos y engrasé el T7', null, ['m1|mant|p180000', 'm2|mant|']],
  ['le cambié el aceite al 6155 180 mil pesos cargué 150 litros al T7', null, ['m1|mant|p180000', 'm2|comb|l150']],
  ['le cambié el aceite al 6155, 180 mil pesos en repuestos y engrasé el T7', null, ['m1|mant|p180000', 'm2|mant|']],
  ['al Puma le hice el service, 6125 horas, 250 mil pesos y engrasé la pulverizadora', null, ['m3|mant|h6125 p250000', 'm6|mant|']],
  ['el 6155 se paró, 4824 y la pulverizadora pierde caldo, 1853', null, ['m1|falla|h4824 s3', 'm6|falla|h1853 s2']],
  ['el Puma pierde aceite, lo lleva Juan al taller y al 6155 le cargué 180 litros', null, ['m3|falla|s2', 'm1|comb|l180']],
  ['cargué gasoil al 6155, 200', null, ['m1|comb|l200']],
  // …salvo que por el horómetro solo pueda ser de la otra, o que no complete nada
  ['el Puma no arranca, 5315 horas y al T7 le cargué 150 litros', null, ['m3|falla|s3', 'm2|comb|h5315 l150']],
  ['engrasé el Puma, 200 litros y filtros al 6155', null, ['m3|mant|', 'm1|comb|l200']],
  // Con una máquina elegida, lo que se dice antes de nombrar a otra es de la elegida
  ['pierde aceite y al 6155 le cargué 180 litros', 'm3', ['m3|falla|s2', 'm1|comb|l180']],
  ['pierde aceite, 6130 horas, al 6155 le cargué 180 litros', 'm3', ['m3|falla|h6130 s2', 'm1|comb|l180']],
  ['cambié el aceite y los filtros al 6155', 'm3', ['m1|mant|']],
  // Arreglar una pérdida no es una falla nueva
  ['arreglé la pérdida de aceite del Puma', null, ['m3|mant|']],
  ['el Puma quedó arreglado de la pérdida', null, ['m3|mant|']],
  ['arreglé la manguera del Puma sigue perdiendo aceite', null, ['m3|falla|s2']],
  ['no pude arreglar la pérdida del Puma', null, ['m3|falla|s2']],
  // Dos máquinas en una sola acción: no se elige una por la persona
  ['le cambié la rueda al massey con la del puma', null, ['?2|mant|']],
  ['le puse la batería del massey al puma', null, ['?2|mant|']],
  // Una cifra sin unidad
  ['el Puma tira 3 códigos', null, ['m3|falla|s2']],
  ['cargué 180 al 6155', null, ['m1|comb|l180']],
  ['gasoil 180', 'm3', ['m3|comb|l180']],
  ['cargué gasoil en el lote 12 al Puma', null, ['m3|comb|']],
  ['cargué 180 rollos con el Puma', null, ['m3|comb|']],
  ['Puma 6800', null, ['m3|horas|h6800']],
  ['Puma 200', null, ['m3|comb|l200']],
  ['el Massey 8', null, ['m4|horas|r8']],
  ['service al Puma a las 6800', null, ['m3|mant|h6800']],
  // La plata, dicha a secas
  ['cambié filtros 180 mil al 6155', null, ['m1|mant|p180000']],
  ['Cambié los filtros del Puma, 180 mil', null, ['m3|mant|p180000']],
  ['Cambié los filtros del Puma 180.000', null, ['m3|mant|p180000']],
  ['cambié los filtros del Puma ciento ochenta mil', null, ['m3|mant|p180000']],
  ['Le cambié la batería al Puma, 187.450', null, ['m3|mant|p187450']],
  ['El Puma, cambié aceite a las 6130 horas, 95 mil', null, ['m3|mant|h6130 p95000']],
  ['service de 500 horas al Massey, 180 mil los filtros y 90 mil la mano de obra', null, ['m4|mant|p270000']],
  ['cargué gasoil al T7 80 mil', null, ['m2|comb|p80000']],
  ['Le cambié una lámpara al Puma, me salió 15.000', null, ['m3|mant|p15000']],
  ['me cobraron 45000 por emparchar la rueda del 6155', null, ['m1|mant|p45000']],
  ['cambié filtros 180 mil Puma', null, ['m3|mant|p180000']],
  ['cambié filtros 180k al 6155', null, ['m1|mant|p180000']],
  ['cambié la bomba del Puma, total 180 mil', null, ['m3|mant|p180000']],
  ['service del Puma, un gasto de 180 mil', null, ['m3|mant|p180000']],
  ['cargué 200 litros al Puma a $1.450 el litro', null, ['m3|comb|l200 p290000']],
  ['cargué 200 litros al Puma a 1.450 el litro', null, ['m3|comb|l200 p290000']],
  ['le puse 4 cubiertas al Massey a 850 mil cada una, total 3.400.000', null, ['m4|mant|p3400000']],
  // …y lo que parece plata y no es, o no es el total
  ['le puse 4 cubiertas al Massey a 850 mil cada una', null, ['m4|mant|']],
  ['le puse 4 cubiertas al Massey a 850 lucas cada una', null, ['m4|mant|']],
  ['le puse 4 cubiertas al Massey, $850.000 c/u', null, ['m4|mant|']],
  ['Cambié el aceite del 6155 a las 20 mil', null, ['m1|mant|']],
  ['cambié el rodamiento 30210 del 6155', null, ['m1|mant|']],
  ['cambié el filtro 84587430 del Puma', null, ['m3|mant|']],
  ['cambié la bomba del Puma, número 45000', null, ['m3|mant|']],
  // Las horas, sin decir «horas»
  ['cambié aceite al Puma, 6.130', null, ['m3|mant|h6130']],
  ['Service hecho al New Holland a las 5320', null, ['m2|mant|h5320']],
  ['service de 250 horas al Puma 6130', null, ['m3|mant|h6130']],
  ['El Puma pierde aceite, 6135', null, ['m3|falla|h6135 s2']],
  ['cambié aceite 6130', 'm3', ['m3|mant|h6130']],
  ['service 6130', 'm3', ['m3|mant|h6130']],
  ['cargué 200 litros 6130', 'm3', ['m3|comb|h6130 l200']],
  ['cambié filtros al Puma 180 mil, 6130', null, ['m3|mant|h6130 p180000']],
  ['le cambié la manguera a la pulverizadora, 22/12/2026', null, ['m6|mant|']], // una fecha, no 2026 horas
  ['cambié el pico de la pulverizadora el 22-12-2026', null, ['m6|mant|']],
  ['cambié el rodamiento 6205 del Puma', null, ['m3|mant|']],
  ['cambié el rodamiento 6205', 'm3', ['m3|mant|']],
  ['cambié rodamientos 6205 y 6305 al Puma', null, ['m3|mant|']],
  ['Hay que hacerle el service al Puma a las 6250', null, ['m3|pend|']],
  ['Fertilicé 20 mil hectáreas con el 6155 y cambié el filtro', null, ['m1|nota|', 'm1|mant|']],
  ['Hay que cambiarle la batería al Puma, 200 mil', null, ['m3|pend|']],
  // Millones
  ['compré dos cubiertas nuevas para el Massey, 1 millón y medio', null, ['m4|nota|p1500000']],
  ['le hicimos el embrague al 6713, un palo y medio', null, ['m4|mant|p1500000']],
  ['le hicimos el embrague al 6713, dos millones trescientos mil', null, ['m4|mant|p2300000']],
  ['arreglé el motor del Case, me salió un millón doscientos mil pesos', null, ['m3|mant|p1200000']],
  ['reparé la bomba del T7, medio palo', null, ['m2|mant|p500000']],
  ['saqué un palo que trababa la sembradora', null, ['m5|mant|']], // no es un millón
  ['le puse cubiertas nuevas al 6155, un palo doscientos', null, ['m1|mant|p1200000']],
  ['le puse cubiertas nuevas al 6155, un palo doscientos mil', null, ['m1|mant|p1200000']],
  ['le hicimos el embrague al Puma, dos palos trescientos', null, ['m3|mant|p2300000']],
  ['le hicimos el embrague al Puma, me salió dos palos', null, ['m3|mant|p2000000']],
  ['se clavaron dos palos en el Puma', null, ['m3|falla|s1']],
  // Dos máquinas en una frase: cada cosa es de una sola
  ['El 6155 no arranca y le cambié el aceite al Puma a las 6200 horas', null, ['m1|falla|s3', 'm3|mant|h6200']],
  ['El 6155 no arranca y le cambié el aceite al Puma, 95 mil', null, ['m1|falla|s3', 'm3|mant|p95000']],
  // Para cuándo toca no es lo que marca hoy
  ['Le toca el service al 6155 a las 5000 horas', null, ['m1|pend|']],
  // Vender una máquina no es un gasto
  ['Vendí el Puma en 45 mil dólares', null, ['m3|nota|']],
  // Números dichos en palabras
  ['cargué doscientos litros al T7', null, ['m2|comb|l200']],
  ['el 6155 tiene cuatro mil ochocientas treinta horas', null, ['m1|horas|h4830']],
  ['le metí trescientos de gasoil al Massey', null, ['m4|comb|l300']],
  ['trabajó ocho horas el Puma', null, ['m3|horas|r8']],
  ['cargué treinta y cinco litros al T7', null, ['m2|comb|l35']],
  ['el Puma tiene seis mil ciento cuarenta y dos horas', null, ['m3|horas|h6142']],
  ['le cambié la batería al Puma, noventa y cinco mil', null, ['m3|mant|p95000']],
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

  it('en una camioneta, «180 mil» pueden ser kilómetros', () => {
    const hilux: ReaderMachine = { id: 'm7', category: 'Otra', brand: 'Toyota', model: 'Hilux', internal_code: '-', hours: 0, nickname: 'la blanca' };
    expect(resumen('le cambié la correa a la Hilux, 180 mil', null, [...flota, hilux])).toEqual(['m7|mant|']);
    expect(resumen('cambié la correa a la blanca, 180 mil', null, [...flota, hilux])).toEqual(['m7|mant|']);
    expect(resumen('cambié la correa, 180 mil', 'm7', [...flota, hilux])).toEqual(['m7|mant|']);
    expect(resumen('le cambié la correa a la Hilux, me salió 180 mil', null, [...flota, hilux])).toEqual(['m7|mant|p180000']);
  });

  it('el número del modelo no es una lectura', () => {
    const jd: ReaderMachine = { id: 'm9', category: 'Tractor', brand: 'John Deere', model: '5090E', internal_code: null, hours: 4900, nickname: null };
    expect(resumen('el 5090 pierde aceite', null, [jd])).toEqual(['m9|falla|s2']);
    expect(resumen('5090 4950', null, [jd])).toEqual(['m9|horas|h4950']);
    expect(resumen('le cambié el aceite al 5090', null, [jd])).toEqual(['m9|mant|']);
  });

  it('pasadas las 20.000 horas, el horómetro no es un precio', () => {
    const deutz: ReaderMachine = { id: 'm10', category: 'Tractor', brand: 'Deutz', model: 'AX 120', internal_code: null, hours: 21300, nickname: null };
    const con = [...flota, deutz];
    expect(resumen('cambié aceite al Deutz, 21.450', null, con)).toEqual(['m10|mant|h21450']);
    expect(resumen('cambié aceite al Deutz, 180 mil', null, con)).toEqual(['m10|mant|p180000']);
    expect(resumen('cambié aceite al Deutz, me salió 21.400', null, con)).toEqual(['m10|mant|p21400']);
    expect(resumen('cambié aceite al Deutz, $ 21.400', null, con)).toEqual(['m10|mant|p21400']);
    expect(resumen('cambié aceite al Puma, 21.450', null, con)).toEqual(['m3|mant|p21450']);
  });

  it('un apodo que también es una palabra común', () => {
    const rojo: ReaderMachine = { id: 'm11', category: 'Tractor', brand: 'Massey Ferguson', model: '290', internal_code: null, hours: 9000, nickname: 'El Rojo' };
    const con = [...flota.filter((m) => m.id !== 'm4'), rojo];
    expect(resumen('el 6155 tiene prendido el testigo rojo', null, con)).toEqual(['m1|falla|s2']);
    expect(resumen('el Rojo pierde aceite', null, con)).toEqual(['m11|falla|s2']);
    expect(resumen('rojo 9050', null, con)).toEqual(['m11|horas|h9050']);
    expect(resumen('cargué 200 al rojo 180 al puma', null, con)).toEqual(['m11|comb|l200', 'm3|comb|l180']);
  });

  it('una fecha no nombra a una máquina', () => {
    const cr: ReaderMachine = { id: 'm12', category: 'Cosechadora', brand: 'New Holland', model: 'CR 7.90', internal_code: null, hours: 2000, nickname: null };
    expect(resumen('el 7 de enero cambié el aceite al 6155', null, [...flota, cr])).toEqual(['m1|mant|']);
    for (const f of ['la 790 no arranca', 'la CR 7.90 no arranca', 'la cr 7 90 no arranca', 'la CR790 no arranca']) expect(resumen(f, null, [...flota, cr])).toEqual(['m12|falla|s3']);
    expect(resumen('el T7 190 no arranca', null, [...flota, cr])).toEqual(['m2|falla|s3']);
    expect(resumen('la CR 7.90 pierde aceite el 6155 trabajó 8 horas', null, [...flota, cr])).toEqual(['m12|falla|s2', 'm1|horas|r8']);
  });

  it('una máquina que todavía no tiene horas', () => {
    const nueva: ReaderMachine = { id: 'm8', category: 'Tractor', brand: 'Valtra', model: 'S 394', internal_code: '-', hours: 0, nickname: null };
    expect(resumen('valtra 2350', null, [...flota, nueva])).toEqual(['m8|horas|h2350']);
    expect(resumen('Valtra S 394 2350', null, [nueva])).toEqual(['m8|horas|h2350']);
    expect(resumen('cambié aceite a la valtra a las 2350', null, [...flota, nueva])).toEqual(['m8|mant|h2350']);
    expect(readPhrase('valtra 2350', [nueva]).events[0]!.doubt).toBe(false);
    expect(readPhrase('valtra 200', [nueva]).events[0]).toMatchObject({ type: 'horas', doubt: true });
  });

  it('un interno «-» no confunde a nadie', () => {
    const valtra: ReaderMachine = { id: 'm8', category: 'Tractor', brand: 'Valtra', model: 'S 394', internal_code: '-', hours: 0, nickname: null };
    expect(resumen('El Puma no arranca - revisar batería', null, [...flota, valtra])).toEqual(['m3|falla|s3']);
    expect(resumen('la valtra pierde aceite', null, [...flota, valtra])).toEqual(['m8|falla|s2']);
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

describe('la rotura un día y el arreglo otro', () => {
  const ahora = new Date(2026, 11, 24, 15, 0), hilux: ReaderMachine = { id: 'cam', category: 'Camioneta', brand: 'Toyota', model: 'Hilux', internal_code: null, hours: 85000, nickname: null }; // jueves
  /** «máquina|tipo|título|día|cantidades», con «+» si es el arreglo de lo que se contó antes. */
  const lee = (frase: string) => readPhrase(frase, [...flota, hilux], null, ahora).events.map((e) => [e.machine_id ?? '?', `${e.type}${e.fixes ? '+' : ''}`, e.title, e.when ? date(e.when) : '',
    [e.reading != null && `h${e.reading}`, e.worked != null && `r${e.worked}`, e.liters != null && `l${e.liters}`, e.cost != null && `${e.currency === 'USD' ? 'u' : 'p'}${e.cost}`].filter(Boolean).join(' ')].join('|'));
  it.each([
    ['El Puma se rompió la correa el lunes y ayer la cambié', ['m3|falla|Se rompió la correa|21/12/2026|', 'm3|mant+|La cambié|23/12/2026|']],
    ['Al Puma se le rompió la correa el 15/12 y la cambiamos el 18/12, 95 mil pesos', ['m3|falla|Se le rompió la correa|15/12/2026|', 'm3|mant+|La cambiamos|18/12/2026|p95000']],
    ['se rompió el lunes la manguera del 6155 la cambiamos ayer', ['m1|falla|Se rompió la manguera|21/12/2026|', 'm1|mant+|La cambiamos|23/12/2026|']],
    ['El 6155 se paró el 3 de noviembre. Lo arregló el mecánico el 7 de noviembre, 350 dólares', ['m1|falla|Se paró|03/11/2026|', 'm1|mant+|Lo arregló el mecánico|07/11/2026|u350']],
    ['rotura de manguera 6155 1/12/2026, arreglada 3/12/2026', ['m1|falla|Rotura de manguera 6155|01/12/2026|', 'm1|mant+|Arreglada|03/12/2026|']],
    ['La Hilux pinchó ayer, la arreglé hoy', ['cam|falla|Pinchó|23/12/2026|', 'cam|mant+|La arreglé|24/12/2026|']],
    ['El Puma se quedó sin batería el 20 y la cambiamos el 21', ['m3|falla|Se quedó sin batería|20/12/2026|', 'm3|mant+|La cambiamos|21/12/2026|']],
    // Lo que se cuenta en la frase de un trabajo no es otra rotura.
    ['Cambié ayer la correa que se rompió el lunes en el Puma', ['m3|mant|Cambié la correa que se rompió el lunes|23/12/2026|']],
    // Cada máquina con lo suyo, y cada cosa en su día.
    ['Ayer engrasé el Puma y hoy el 6155', ['m3|mant|Engrasé el Puma|23/12/2026|', 'm1|mant|Engrasé|24/12/2026|']],
    ['Le puse 200 litros al Puma el 20 y al 6155 180 el 21', ['m3|comb|Le puse 200 litros|20/12/2026|l200', 'm1|comb|Carga de gasoil|21/12/2026|l180']],
    ['Cargué 200 litros al Puma ayer y hoy 180', ['m3|comb|Cargué 200 litros|23/12/2026|l200', 'm3|comb|Carga de gasoil|24/12/2026|l180']],
    ['El 6155 trabajó 8 horas ayer y hoy 10', ['m1|horas|Trabajó 8 horas|23/12/2026|r8', 'm1|horas|Horas trabajadas|24/12/2026|r10']],
    ['El 6155 pierde aceite por el cárter, y ayer engrasé la sembradora', ['m1|falla|Pierde aceite por el cárter||', 'm5|mant|Engrasé la sembradora|23/12/2026|']],
  ])('%s', (frase, esperado) => expect(lee(frase)).toEqual(esperado));

  it.each([
    ['Se paró el Puma el lunes y ayer vino el mecánico y lo arregló', ['m3|falla|Se paró|21/12/2026|', 'm3|mant+|Vino el mecánico y lo arregló|23/12/2026|']],
    ['el lunes se rompió la correa del puma, el martes vino el mecánico y la cambió, 85 mil', ['m3|falla|Se rompió la correa|21/12/2026|', 'm3|mant+|Vino el mecánico y la cambió|22/12/2026|p85000']],
    ['El Puma se rompió el lunes, lo llevé al taller y lo arreglaron ayer', ['m3|falla|Se rompió|21/12/2026|', 'm3|mant+|Lo llevé al taller y lo arreglaron|23/12/2026|']],
    ['El Puma no arrancaba, llamé al mecánico y le cambió la batería, 120 mil', ['m3|falla|No arrancaba||', 'm3|mant|Llamé al mecánico y le cambió la batería||p120000']],
    ['Vino el mecánico y cambió la correa del Puma, 85 mil', ['m3|mant|Vino el mecánico y cambió la correa||p85000']],
    // Si solo se dice que vino, no se sabe si quedó.
    ['Se rompió la correa del Puma y vino el mecánico, 50 mil', ['m3|falla|Se rompió la correa del Puma y vino el mecánico||p50000']],
    // Lo que venía pasando y el trabajo son dos cosas, aunque no se sepa si fue por eso.
    ['El 6155 perdía aceite el lunes y ayer le cambiamos el retén', ['m1|falla|Perdía aceite|21/12/2026|', 'm1|mant|Le cambiamos el retén|23/12/2026|']],
    ['El 6155 no tenía fuerza el 15/12 y ayer le cambiaron la turbina', ['m1|falla|No tenía fuerza|15/12/2026|', 'm1|mant|Le cambiaron la turbina|23/12/2026|']],
    ['Le cambiamos la manguera que perdía aceite al Puma', ['m3|mant|Le cambiamos la manguera que perdía aceite||']],
    ['Cambié la bomba del Puma y no se arregló', ['m3|mant|Cambié la bomba||', 'm3|pend|No se arregló||']],
    ['Todavía no arreglaron el Puma', ['m3|pend|Todavía no arreglaron||']],
  ])('quién lo hizo va con el trabajo: %s', (frase, esperado) => expect(lee(frase)).toEqual(esperado));

  it('lo anotado en un cuaderno, con sus fechas', () => {
    expect(lee('Puma: 10/11 service, 20/11 cambio de correa, 1/12 engrase')).toEqual(['m3|mant|Service|10/11/2026|', 'm3|mant|Cambio de correa|20/11/2026|', 'm3|mant|Engrase|01/12/2026|']);
    expect(lee('12/03/2025 service del Puma 5800 horas, 420 dólares')).toEqual(['m3|mant|Service del Puma|12/03/2025|h5800 u420']);
    expect(lee('12/03/2025 service del Puma\n15/06/2025 se rompió la bomba del Puma\n20/06/2025 arreglada, 300 dólares'))
      .toEqual(['m3|mant|Service del Puma|12/03/2025|', 'm3|falla|Se rompió la bomba|15/06/2025|', 'm3|mant+|Arreglada|20/06/2025|u300']);
  });
  it('un mensaje reenviado: la fecha es la del mensaje, y el nombre de quien lo mandó no queda', () => {
    for (const f of ['[20/12/2026, 15:30] José: se rompió la manguera del 6155', '[20/12, 15:30] José: se rompió la manguera del 6155', '[15:30, 20/12/2026] José: se rompió la manguera del 6155', '20/12/26 15:30 - José: se rompió la manguera del 6155'])
      expect(lee(f), f).toEqual(['m1|falla|Se rompió la manguera|20/12/2026|']);
  });
  it('la fecha no queda repetida en el título, salvo si es aproximada', () => {
    const uno = (t: string) => { const r = readPhrase(t, flota, null, ahora); return [r.events[0]!.title, r.when && date(r.when), r.rough]; };
    expect(uno('Service del 6155 el 5 de octubre de 2025 a las 4300 horas')).toEqual(['Service del 6155', '05/10/2025', false]);
    expect(uno('El mes pasado le cambié la batería al Puma')).toEqual(['El mes pasado le cambié la batería', '24/11/2026', true]);
  });
  it('un plan guarda la fecha en lo que hay que hacer, no en cuándo pasó', () => {
    expect(lee('El lunes hay que llevar el Puma al taller')).toEqual(['m3|pend|El lunes hay que llevar el Puma al taller||']);
    expect(lee('hay que cambiarle el aceite al Puma el 15/1')).toEqual(['m3|pend|Hay que cambiarle el aceite al Puma el 15/1||']);
    expect(lee('Hoy se rompió la correa del Puma, el lunes la cambio')).toEqual(['m3|falla|Se rompió la correa del Puma, el lunes la cambio|24/12/2026|']);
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
    expect(['ciento ochenta mil', 'cuarenta mil quinientos', 'mil gracias', 'dos millones'].map((x) => spokenNumbers(x).trim())).toEqual(['180000', '40500', 'mil gracias', '2 millones']);
  });
});

it('dos máquinas en una frase: cada cosa va a la suya, haya o no comas', () => {
  const maquinas = [['el 6155', 'm1'], ['el Puma', 'm3'], ['la sembradora', 'm5'], ['el T7', 'm2']] as const;
  const pasa = [['pierde aceite por el cárter', 'falla'], ['no arranca', 'falla'], ['trabajó 8 horas', 'horas'], ['anda bien', 'nota'], ['necesita cambio de aceite', 'pend']] as const;
  const hice = [['cambié aceite y filtros', 'mant'], ['cargué 180 litros', 'comb'], ['se rompió la correa', 'falla'], ['hay que cambiar la batería', 'pend'], ['arreglé la pérdida', 'mant']] as const;
  const al = (c: string) => c.replace(/^el /, 'al ').replace(/^la /, 'a la ');
  const mal: string[] = [];
  const leer = (frase: string, bien: string) => {
    const sale = readPhrase(frase, flota).events.map((e) => `${e.machine_id}:${e.type}`).join(' ');
    if (sale !== bien) mal.push(`${frase} → ${sale}`);
  };
  for (const [c, i] of maquinas) for (const [d, j] of maquinas) if (i !== j) for (const sep of [' ', ', ', ' y ']) {
    for (const [q, t] of pasa) for (const [r, u] of pasa) leer(`${c} ${q}${sep}${d} ${r}`, `${i}:${t} ${j}:${u}`);
    for (const [q, t] of hice) for (const [r, u] of hice) leer(`${q} ${al(c)}${sep}${r} ${al(d)}`, `${i}:${t} ${j}:${u}`);
    for (const [q, t] of hice) for (const [r, u] of pasa) leer(`${q} ${al(c)}${sep}${d} ${r}`, `${i}:${t} ${j}:${u}`);
  }
  expect(mal).toEqual([]);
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
    ['Cambié los filtros del Puma, 180 mil', 'Cambié los filtros'],
    ['Cambié los filtros del Puma, me salió 180.000', 'Cambié los filtros'],
    ['Le cambié la batería al Puma, noventa y cinco mil', 'Le cambié la batería'],
    ['Arreglamos la dirección del Puma en 250 mil', 'Arreglamos la dirección'],
    ['Cambié la bomba del Puma, total 180 mil', 'Cambié la bomba'],
    ['Doscientos litros de gasoil al Puma', 'Doscientos litros de gasoil'],
    ['Le puse al Puma treinta y cinco litros y mil doscientos pesos', 'Le puse al Puma treinta y cinco litros'],
    ['Seis mil ciento treinta horas, cambié aceite al Puma', 'Cambié aceite'],
    ['Arranqué el día con el Puma en 6130', 'Arranqué el día'],
    ['Service del Puma, un gasto de 180 mil', 'Service del Puma'],
    ['Service hecho al Puma a las 6130', 'Service hecho'],
    // Los saludos no son parte de lo que pasó.
    ['Hola le cambiamos la correa al Puma', 'Le cambiamos la correa'],
    ['Hola, buen día, el Puma no arranca. Gracias', 'No arranca'],
    ['Bueno che, al Puma le cambié el filtro', 'Le cambié el filtro'],
    ['Anotá que el Puma pierde aceite', 'Pierde aceite'],
    ['Hola', 'Hola'],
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

  it('lo que se repite en otra máquina', () => {
    const titulos = (f: string) => readPhrase(f, flota).events.map((e) => e.title);
    expect(titulos('cargué 180 litros al 6155, 200 al Puma')).toEqual(['Cargué 180 litros', 'Carga de gasoil']);
    expect(titulos('cambié aceite al 6155 a las 4830 y al Puma a las 6130')).toEqual(['Cambié aceite', 'Cambié aceite']);
  });
});

it('las horas, la plata y los litros quedan en la máquina de la que se hablaba', () => {
  const al = (c: string) => c.replace(/^el /, 'al ').replace(/^la /, 'a la ');
  const maquinas = [['el 6155', 'm1', 4824], ['el Puma', 'm3', 6124], ['la pulverizadora', 'm6', 1854]] as const, mal: string[] = [];
  for (const [c, i, h] of maquinas) for (const [d, j] of maquinas) if (i !== j) {
    const antes = [[`${c} pierde aceite por el retén`, `${h} horas`, 'h'], [`le cambié el aceite ${al(c)}`, 'gasté 180 mil', 'p'], [`${al(c)} le hice el service`, `${h} horas, 180 mil pesos`, 'hp'], [`cargué gasoil ${al(c)}`, '200 litros', 'l']] as const;
    const despues = [`${al(d)} le cargué 150 litros`, `le cargué 150 litros ${al(d)}`, `${d} no arranca`, `cambié los filtros ${al(d)}`];
    for (const [q, cifra, que] of antes) for (const r of despues) for (const coma of [', ', ' ']) for (const s of [' y ', ', ', ' además ', '. ', ' ']) {
      const t = `${q}${coma}${cifra}${s}${r}`, e = readPhrase(t, flota).events, [a, b] = e;
      const bien = e.length === 2 && a!.machine_id === i && b!.machine_id === j && b!.reading == null && b!.cost == null && (b!.liters ?? 150) === 150
        && a!.reading === (que.includes('h') ? h : null) && a!.cost === (que.includes('p') ? 180000 : null) && a!.liters === (que.includes('l') ? 200 : null);
      if (!bien) mal.push(t);
    }
  }
  expect(mal).toEqual([]);
});

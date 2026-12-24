/** Las fechas como se dicen y como se escriben: qué día es, dónde está en el texto y cuándo no es una fecha. */
import { describe, expect, it } from 'vitest';
import { datesIn, moveTo, onDay } from '../../src/lib/dates';
import { date } from '../../src/lib/format';
import { plain, spokenNumbers } from '../../src/lib/text';

const ahora = new Date(2026, 11, 24, 15, 0); // jueves
/** «lo que se dijo = día/mes/año», con ~ si es aproximada. */
const lee = (t: string) => datesIn(spokenNumbers(plain(t)), ahora, new Set(['1', '6155', '6'])).map((x) => `${t.slice(x.from, x.to)} = ${x.date ? date(x.date) : 'todavía no llegó'}${x.rough ? ' ~' : ''}`);

describe('una fecha escrita', () => {
  it.each([
    ['el 12/03/2025 cambio de embrague', 'el 12/03/2025 = 12/03/2025'],
    ['12-3-2025 cambio de embrague', '12-3-2025 = 12/03/2025'],
    ['12.03.2025 cambio de embrague', '12.03.2025 = 12/03/2025'],
    ['12/3/25 cambio de embrague', '12/3/25 = 12/03/2025'],
    ['2025-03-12 cambio de aceite', '2025-03-12 = 12/03/2025'],
    ['Service 20/12/2026 86.000 km $210.000', '20/12/2026 = 20/12/2026'],
    ['fecha: 20/12/2026', 'fecha: 20/12/2026 = 20/12/2026'],
    ['el 20/12/2026 a las 15:30 se paró', 'el 20/12/2026 a las 15:30 = 20/12/2026'],
    // Sin el año, la última vez que fue ese día.
    ['el 15/12 cargué gasoil', 'el 15/12 = 15/12/2026'],
    ['el 28/12 cargué gasoil', 'el 28/12 = 28/12/2025'],
    ['15/12 cambio de correa', '15/12 = 15/12/2026'],
  ])('%s', (frase, esperado) => expect(lee(frase)).toEqual([esperado]));
});

describe('una fecha dicha', () => {
  it.each([
    ['Ayer engrasé el Puma', 'Ayer = 23/12/2026'],
    ['anteayer cambié el aceite', 'anteayer = 22/12/2026'],
    ['antes de ayer a la tarde pinchó', 'antes de ayer a la tarde = 22/12/2026'],
    ['anoche se paró', 'anoche = 23/12/2026'],
    ['esta mañana no arrancó', 'esta mañana = 24/12/2026'],
    ['el lunes se rompió', 'el lunes = 21/12/2026'],
    ['desde el lunes no arranca', 'desde el lunes = 21/12/2026'],
    ['el viernes pasado', 'el viernes pasado = 18/12/2026'],
    ['el jueves se rompió', 'el jueves = 17/12/2026'], // hoy es jueves: si fuera hoy, diría «hoy»
    ['el lunes de la semana pasada se rompió', 'el lunes de la semana pasada = 14/12/2026'],
    ['se rompió el sábado a la noche', 'el sábado a la noche = 19/12/2026'],
    ['el lunes veintiuno se rompió', 'el lunes veintiuno = 21/12/2026'],
    ['el día 28 se paró', 'el día 28 = 28/11/2026'],
    ['el 15 le cambié el aceite al Puma', 'el 15 = 15/12/2026'],
    ['el 5 del mes pasado', 'el 5 del mes pasado = 05/11/2026'],
    ['el 12 de marzo cambié la correa', 'el 12 de marzo = 12/03/2026'],
    ['el 28 de diciembre se rompió', 'el 28 de diciembre = 28/12/2025'],
    ['3 de octubre de 2024: cambio de aceite', '3 de octubre de 2024 = 03/10/2024'],
    ['el 12 de marzo del año pasado', 'el 12 de marzo del año pasado = 12/03/2025'],
    ['el doce del tres del 2025', 'el doce del tres del 2025 = 12/03/2025'],
    ['hace 45 días', 'hace 45 días = 09/11/2026'],
    ['hace un par de semanas que pierde aceite', 'hace un par de semanas que = 10/12/2026'],
    ['hace un mes se rompió', 'hace un mes = 24/11/2026'],
    ['hace dos años que no se le cambia', 'hace dos años que = 24/12/2024'],
  ])('%s', (frase, esperado) => expect(lee(frase)).toEqual([esperado]));

  it('si es por ahí, lo dice', () => {
    expect(['la semana pasada', 'el mes pasado', 'en marzo', 'a fines de marzo del año pasado', 'en 2024 se le hizo el motor'].flatMap(lee))
      .toEqual(['la semana pasada = 17/12/2026 ~', 'el mes pasado = 24/11/2026 ~', 'en marzo = 01/03/2026 ~', 'a fines de marzo del año pasado = 25/03/2025 ~', 'en 2024 = 01/01/2024 ~']);
  });
  it('una que no llegó no es cuándo pasó', () => expect(lee('el 15/03/2027 vence el seguro')).toEqual(['el 15/03/2027 = todavía no llegó']));
  it('todas las de la frase, en orden', () => {
    expect(lee('El lunes se rompió la manguera del Puma y ayer la cambié')).toEqual(['El lunes = 21/12/2026', 'ayer = 23/12/2026']);
    expect(lee('Lunes 8 horas, martes 10 horas y miércoles 9')).toEqual(['Lunes = 21/12/2026', 'martes = 22/12/2026', 'miércoles = 23/12/2026']);
    expect(lee('le puse 60 el 20/12 y 45 el 22/12')).toEqual(['el 20/12 = 20/12/2026', 'el 22/12 = 22/12/2026']);
  });
});

describe('lo que no es una fecha', () => {
  it.each([
    'fertilicé con 15-15-15', 'usé la llave 5/8', '5/8 llave', 'el Puma tiene 3/4 de tanque', // medidas
    'fuimos a 25 de Mayo con la Hilux', 'en la 9 de Julio chocó', // lugares
    'todos los lunes engraso', 'el lunes que viene llevarlo', 'el lunes llevar el Puma al taller', 'para el 15/12 tiene que estar', 'estuvo parado hasta ayer', // planes y plazos
    'el 1 no arranca', 'el 6155 pierde aceite', 'el 6 cilindros', // máquinas
    'hace 2 horas que pierde', 'a las 2000 horas', 'en 2000 metros', 'en 2000 vueltas hace ruido', 'el 31/2', 'el 31 del mes pasado',
  ])('%s', (frase) => expect(lee(frase)).toEqual([]));
});

describe('el día elegido a mano', () => {
  it('hoy es ahora; otro día, el mediodía', () => {
    expect(onDay('2026-12-24', ahora)).toEqual(ahora);
    expect(onDay('2026-12-21', ahora)).toEqual(new Date(2026, 11, 21, 12, 0));
    expect(onDay('2024-02-29', ahora)).toEqual(new Date(2024, 1, 29, 12, 0));
  });
  it('un arreglo del mismo día va después de la rotura', () => {
    const rota = new Date(2026, 11, 21, 18, 30);
    expect(+onDay('2026-12-21', ahora, rota.toISOString())).toBe(+rota + 1);
    expect(onDay('2026-12-22', ahora, rota.toISOString())).toEqual(new Date(2026, 11, 22, 12, 0));
  });
  it('mover un registro de día no le cambia la hora, y nunca queda en el futuro', () => {
    const e = new Date(2026, 11, 20, 18, 30).toISOString();
    expect(moveTo(e, '2026-11-03', ahora)).toEqual(new Date(2026, 10, 3, 18, 30));
    expect(moveTo(e, '2026-12-24', ahora)).toEqual(ahora);
  });
});

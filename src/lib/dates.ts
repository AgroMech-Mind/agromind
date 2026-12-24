/**
 * Cuándo pasó, dicho como se dice: «ayer», «el lunes 21», «hace dos semanas», «el 12 de marzo», «12/03/2025».
 * Se busca en el texto sin acentos (plain). De cada fecha se dice también dónde está: así no queda repetida en el título
 * y sus números no se confunden con horas ni con plata.
 */
import { smallNumber } from './text';

export interface DateSaid {
  from: number;
  to: number;
  /** null: nombra una fecha que todavía no llegó. */
  date: Date | null;
  /** Dijo «el mes pasado» o «en marzo»: es por ahí, no ese día. */
  rough: boolean;
}

const WEEK = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const month = (w: string): number => MONTHS.indexOf(w.slice(0, 3).replace('set', 'sep'));

const FULL = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|setiembre|octubre|noviembre|diciembre';
const SHORT = 'ene|feb|mar|abr|may|jun|jul|ago|sept?|set|oct|nov|dic';
const SMALL = '\\d{1,2}|primero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieciseis|diecisiete|dieciocho|diecinueve';
const YEAR = '(?:19[89]|20\\d)\\d';
const DAYS = WEEK.join('|');

const BEFORE = '(^|[^\\w/.,$-])', SINCE = '(?:(?:desde|a partir de)\\s+)?';
/** «desde el lunes 21/12», «la factura del día 12 de marzo». */
const LEAD = `${SINCE}(?:(?:con\\s+)?fecha:?\\s+)?(?:(?:el|del|al|este)\\s+)?(?:dia\\s+)?(?:(?:${DAYS}),?\\s+)?`;
/** Lo mismo, pero dicho sí o sí: sin eso, «12/3» puede ser una medida. */
const SAID = `(?:${SINCE}(?:(?:el|del|al)\\s+(?:dia\\s+)?|dia\\s+|(?:con\\s+)?fecha:?\\s+)(?:(?:${DAYS}),?\\s+)?|(?:${DAYS}),?\\s+)`;
/** A qué hora: no hace falta, pero es parte de la fecha. */
const PART = '(?:\\s+(?:a|por|de|en)\\s+la\\s+(?:manana|mananita|tarde|tardecita|noche|madrugada|siesta)(?![a-z])|\\s+al\\s+mediodia(?![a-z])|\\s+temprano(?![a-z])|,?\\s+(?:a\\s+las\\s+)?\\d{1,2}:\\d\\d(?:\\s*(?:hs?|horas))?(?![\\w:]))?';
/** Detrás de un número, algo que no es una fecha: «el lunes 10 horas», «12 de marzo 2010 hs». */
const NOT_DAY = '(?![\\d%]|[.,:/-]\\d|\\s*(?:mil|horas?|hrs?|hs?|kms?|kilometros?|litros?|lts?|l|pesos|dolares|lucas|palos?|grados|pulgadas?|cm|mm)(?![a-z])|\\s*["\'])';

/** Ese día, a la misma hora que ahora. Null si no existe, como el 31/2. */
function on(now: Date, year: number, m: number, d: number): Date | null {
  const x = new Date(now);
  x.setFullYear(year, m, d);
  return m >= 0 && m < 12 && x.getMonth() === m && x.getDate() === d ? x : null;
}
const back = (now: Date, days: number): Date => { const x = new Date(now); x.setDate(x.getDate() - days); return x; };
/** Tantos meses atrás. El 31, un mes antes, es el último día del mes. */
function monthsBack(now: Date, n: number): Date {
  const last = new Date(now.getFullYear(), now.getMonth() - n + 1, 0);
  return on(now, last.getFullYear(), last.getMonth(), Math.min(now.getDate(), last.getDate()))!;
}
/** Sin decir el año es la última vez que fue ese día. */
function latest(now: Date, m: number, d: number): Date | null {
  const x = on(now, now.getFullYear(), m, d);
  return x && x <= now ? x : on(now, now.getFullYear() - 1, m, d);
}
/** «El lunes 21»: el último 21 que cayó lunes. */
function latestOn(now: Date, weekday: number, d: number): Date | null {
  for (let k = 0; k < 8; k++) {
    const m = new Date(now.getFullYear(), now.getMonth() - k, 1), x = on(now, m.getFullYear(), m.getMonth(), d);
    if (x && x <= now && x.getDay() === weekday) return x;
  }
  return null;
}

/** La fecha, `null` si no era una, o `'falta'` si todavía no llegó. */
type Found = Date | null | 'falta';
const past = (d: Date | null, now: Date): Found => (d && d > now ? 'falta' : d);
/** `before` es lo que se dijo antes y `names`, los números que nombran máquinas: a veces deciden si es una fecha. */
type Rule = [re: string, read: (g: (string | undefined)[], now: Date, before: string, names: ReadonlySet<string>) => Found, rough?: 'rough'];
/** «Fuimos a 25 de Mayo», «en la 9 de Julio»: es un lugar. */
const PLACE = /\b(?:a|en|de|la|por|calle|ruta|barrio)\s+$/;
/** Acá empieza a contarse algo. */
const START = /(?:^|[\n,;.(]|\by)\s*$/;

/** Las de arriba mandan: «el lunes 21 de diciembre» es una sola fecha. */
const RULES: Rule[] = [
  // 12/03/2025, 12-3-2025, 12.03.2025 y 12/3/25. Con dos cifras en el año, solo con barras: «15-15-15» es un fertilizante.
  [`${LEAD}(\\d{1,2})(?:\\s?/\\s?(\\d{1,2})\\s?/\\s?(${YEAR}|\\d\\d)|[.-](\\d{1,2})[.-](${YEAR}))(?![\\d/-]|[.,]\\d)${PART}`,
    ([d, m, y, m2, y2], now) => { const year = Number(y ?? y2); return past(on(now, year < 100 ? 2000 + year : year, Number(m ?? m2) - 1, Number(d)), now); }],
  [`${LEAD}(${YEAR})-(\\d\\d)-(\\d\\d)(?![\\d-])${PART}`, ([y, m, d], now) => past(on(now, Number(y), Number(m) - 1, Number(d)), now)],
  // El 12 de marzo, 12 de marzo de 2025, 12 mar 2025.
  [`(${LEAD})(${SMALL})(\\s+de\\s+|\\s+)(${FULL}|${SHORT})(?![a-z])(?:,?\\s+(?:del?\\s+)?(?:ano\\s+)?(${YEAR})${NOT_DAY}|\\s+del?\\s+(?:ano\\s+)?(\\d\\d)${NOT_DAY}|\\s+(del\\s+ano\\s+pasado)|\\s+de\\s+este\\s+ano)?${PART}`,
    ([lead, d, joint, name, y, short, last], now, before) => {
      const year = y ? Number(y) : short ? 2000 + Number(short) : last ? now.getFullYear() - 1 : null, day = smallNumber(d!);
      if (!/[a-z]/.test(lead!) && (PLACE.test(before) || (year == null && (!/de/.test(joint!) || !new RegExp(`^(${FULL})$`).test(name!))))) return null;
      return year == null ? latest(now, month(name!), day) : past(on(now, year, month(name!), day), now);
    }],
  [`${SAID}(\\d{1,2})/(\\d{1,2})(?![\\d/]|[.,-]\\d|\\s*(?:"|''|pulg))${PART}`, ([d, m], now) => latest(now, Number(m) - 1, Number(d))],
  // «El 12 del 3», «el doce del tres del 2025».
  [`${SAID}(${SMALL})\\s+del\\s+(${SMALL})(?:\\s+del?\\s+(?:ano\\s+)?(${YEAR}|\\d\\d))?(?![a-z])${NOT_DAY}`, ([d, m, y], now) => {
    const n = smallNumber(m!) - 1, day = smallNumber(d!);
    return y ? past(on(now, Number(y) < 100 ? 2000 + Number(y) : Number(y), n, day), now) : latest(now, n, day);
  }],
  // Hace tres días, hace un mes, hace un par de semanas.
  [`(?:desde\\s+)?hace\\s+(?:(?:como|casi|unos|unas|mas\\s+o\\s+menos)\\s+)*(\\d{1,3}|un\\s+par\\s+de|una?|${SMALL})\\s+(dias?|semanas?|mes(?:es)?|anos?)(?![a-z])(?:\\s+(?:atras|que)(?![a-z]))?`,
    ([n, unit], now) => {
      const k = /par/.test(n!) ? 2 : smallNumber(n!);
      return unit![0] === 'd' ? back(now, k) : unit![0] === 's' ? back(now, k * 7) : monthsBack(now, unit![0] === 'm' ? k : k * 12);
    }],
  [`(?:desde\\s+)?(?:anteayer|antes\\s+de\\s+ayer|antier|antenoche|anteanoche)(?![a-z])${PART}`, (_, now) => back(now, 2)],
  [`(?:desde\\s+)?(?:ayer|anoche)(?![a-z])${PART}`, (_, now) => back(now, 1)],
  [`(?:desde\\s+)?(?:hoy(?![a-z])${PART}|esta\\s+(?:manana|mananita|tarde|tardecita|noche|madrugada)(?![a-z]))`, (_, now) => now],
  // «El lunes 21», si ese día fue lunes. Sin artículo solo al empezar un renglón: en «martes 10, miércoles 9» puede ser cuánto se trabajó.
  [`(${SINCE}(?:(?:el|del|este)\\s+(?:dia\\s+)?)?)(${DAYS})\\s+(\\d{1,2})${NOT_DAY}${PART}`, ([lead, name, d], now, before) => {
    const x = latestOn(now, WEEK.indexOf(name!), Number(d));
    return x && (lead || (/(?:^|\n)\s*$/.test(before) && +now - +x < 31 * 864e5)) ? x : null;
  }],
  // El lunes, el lunes de la semana pasada, y «Lunes 8 horas, martes 10». «Todos los lunes» no es uno en particular, y lo que viene no es cuándo pasó.
  [`(${SINCE}(?:(?:el|del|este)\\s+(?:dia\\s+)?)?)(${DAYS})(?![a-z])(?!\\s+(?:que\\s+viene|proximo|siguiente))(\\s+(?:pasado|que\\s+paso|de\\s+la\\s+semana\\s+pasada)(?![a-z]))?${PART}`,
    ([lead, name, which], now, before) => {
      const i = WEEK.indexOf(name!), monday = (now.getDay() + 6) % 7;
      return !lead && !START.test(before) ? null : back(now, /semana/.test(which ?? '') ? monday + 7 - ((i + 6) % 7) : (now.getDay() - i + 7) % 7 || 7);
    }],
  // El día 5, el 5 de este mes, el 5 del mes pasado.
  [`(?:desde\\s+)?(?:(?:el|del)\\s+)?dia\\s+(\\d{1,2})${NOT_DAY}(?!\\s+de\\s+[a-z])`, ([d], now) => {
    const m = new Date(now.getFullYear(), now.getMonth() - (Number(d) > now.getDate() ? 1 : 0), 1);
    return on(now, m.getFullYear(), m.getMonth(), Number(d));
  }],
  [`(?:desde\\s+)?(?:el|del)\\s+(${SMALL})\\s+(?:de\\s+este\\s+mes|del\\s+corriente|(del\\s+mes\\s+pasado))(?![a-z])`, ([d, last], now) => {
    const m = monthsBack(now, last ? 1 : 0);
    return past(on(now, m.getFullYear(), m.getMonth(), smallNumber(d!)), now);
  }],
  // «El 15 le cambié el aceite», si no es una máquina.
  [`(?:desde\\s+)?el\\s+(\\d{1,2})(?=\\s+(?:(?:se|les?|l[ao]s?|me|nos|no)\\s|[a-z]{3,}(?:e|o|amos|imos|aron|ieron)(?![a-z])))`, ([d], now, _, names) => {
    const m = new Date(now.getFullYear(), now.getMonth() - (Number(d) > now.getDate() ? 1 : 0), 1);
    return names.has(String(Number(d))) ? null : on(now, m.getFullYear(), m.getMonth(), Number(d));
  }],
  // «… el 20 y la cambiamos el 21»: al final de lo que se cuenta, si no es una máquina ni un lugar.
  ['el\\s+(\\d{1,2})(?=\\s*(?:$|[,;.)\\n]|y\\s))', ([d], now, before, names) => {
    // «Arreglé el 20» es una máquina que no está cargada.
    if (names.has(String(Number(d))) || !/[a-z]{3}[^.\n]*\s$/.test(before) || /(?:^|[.,;\n])\s*(?!service)[a-z]+(?:e|mos)\s+$/.test(before) || /\b(?:en|con|por|de|sobre|a|entre|y|o|contra)\s+$/.test(before)) return null;
    const m = new Date(now.getFullYear(), now.getMonth() - (Number(d) > now.getDate() ? 1 : 0), 1);
    return on(now, m.getFullYear(), m.getMonth(), Number(d));
  }],
  // Más o menos: se toma, y la app pide mirarla.
  ['(?:desde\\s+)?la\\s+semana\\s+pasada(?![a-z])', (_, now) => back(now, 7), 'rough'],
  ['(?:desde\\s+)?el\\s+mes\\s+pasado(?![a-z])', (_, now) => monthsBack(now, 1), 'rough'],
  ['(?:desde\\s+)?el\\s+ano\\s+pasado(?![a-z])', (_, now) => monthsBack(now, 12), 'rough'],
  [`(?:en|desde)\\s+(?:el\\s+mes\\s+de\\s+)?(${FULL})(?![a-z])(?:\\s+(?:del?\\s+)?(?:ano\\s+)?(${YEAR})${NOT_DAY}|\\s+(del\\s+ano\\s+pasado))?`, ([name, y, last], now) => {
    const m = month(name!);
    return y ? past(on(now, Number(y), m, 1), now) : last ? on(now, now.getFullYear() - 1, m, 1) : latest(now, m, 1);
  }, 'rough'],
  [`a\\s+(principios|comienzos|mediados|fines|finales)\\s+de\\s+(${FULL})(?![a-z])(?:\\s+(?:del?\\s+)?(?:ano\\s+)?(${YEAR})${NOT_DAY}|\\s+(del\\s+ano\\s+pasado))?`, ([part, name, y, last], now) => {
    const m = month(name!), d = part![0] === 'm' ? 15 : part![0] === 'f' ? 25 : 5;
    return y ? past(on(now, Number(y), m, d), now) : last ? on(now, now.getFullYear() - 1, m, d) : latest(now, m, d);
  }, 'rough'],
  // «En 2024 se le hizo el motor». «En 2000 metros» no es un año.
  [`(?:en|desde)\\s+(?:el\\s+)?(?:ano\\s+)?(20\\d\\d)(?=\\s*(?:$|[,;.:)\\n]|(?:se|les?|l[ao]s?|me|nos|que|y)\\s|[a-z]{3,}(?:e|o|amos|imos|aron|ieron)(?![a-z])))`, ([y], now) => past(on(now, Number(y), 0, 1), now), 'rough'],
];
const COMPILED = RULES.map(([re, read, rough]) => ({ re: new RegExp(BEFORE + re, 'g'), read, rough: !!rough }));

/** Al empezar un renglón o cada cosa de una lista, como en un cuaderno: «15/12 cambio de correa, 18/12 engrase». Si puede ser una medida, «5/8», no. */
const NOTEBOOK = /(^|[\n,;:.])[ \t]*(\d{1,2})\/(\d{1,2})(?=\s*(?:[-:,)]|\s))(?!\s*(?:"|''|pulg|de\s+(?:pulg|tanque|vuelta)))/g;
/** Antes de una fecha: es un plazo, o hasta cuándo duró. No es cuándo pasó. */
const LIMIT = /\b(?:para|antes|despues|hasta)\s+$/;
/** Detrás de una fecha: es un plan. «El lunes llevarlo al taller». */
const PLAN = /^\s+[a-z]+(?:ar|er|ir)(?:l[eao]s?)?(?![a-z])/;

/** El momento que queda anotado al elegir un día, 'AAAA-MM-DD': hoy es ahora; otro día, el mediodía. Si es el arreglo de algo de ese mismo día, va después. */
export function onDay(key: string, now = new Date(), after?: string): Date {
  const [y, m, d] = key.split('-').map(Number), noon = new Date(y!, m! - 1, d, 12), at = noon.toDateString() === now.toDateString() ? now : noon, before = after ? new Date(after) : null;
  return before && before >= at && before.toDateString() === at.toDateString() ? new Date(+before + 1) : at;
}
/** La misma hora, otro día. Nunca en el futuro. */
export function moveTo(value: string, key: string, now = new Date()): Date {
  const [y, m, d] = key.split('-').map(Number), at = new Date(value);
  at.setFullYear(y!, m! - 1, d);
  return at > now ? now : at;
}

/** Todas las fechas que nombra un texto, en orden. `t` va sin acentos y en minúsculas. */
export function datesIn(t: string, now: Date, names: ReadonlySet<string> = new Set()): DateSaid[] {
  const out: DateSaid[] = [];
  const add = (from: number, to: number, date: Found, rough: boolean) => {
    if (date && !out.some((x) => from < x.to && to > x.from)) out.push({ from, to, date: date === 'falta' ? null : date, rough });
  };
  for (const { re, read, rough } of COMPILED) {
    for (const g of t.matchAll(re)) {
      const from = g.index + g[1]!.length, to = g.index + g[0].length, before = t.slice(0, from);
      if (!LIMIT.test(before) && !PLAN.test(t.slice(to))) add(from, to, read(g.slice(2), now, before, names), rough);
    }
  }
  for (const g of t.matchAll(NOTEBOOK)) {
    const d = Number(g[2]), m = Number(g[3]), from = g.index + g[0].length - g[2]!.length - g[3]!.length - 1;
    if (d > m || m === 7 || m > 8 || g[2]!.startsWith('0') || g[3]!.startsWith('0')) add(from, g.index + g[0].length, latest(now, m - 1, d), false);
  }
  return out.sort((a, b) => a.from - b.from);
}

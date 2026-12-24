/**
 * Lector de frases: convierte lo que alguien dice o escribe en eventos.
 * No usa IA ni conexión: corre en el teléfono, sin señal.
 *
 * Prefiere preguntar antes que adivinar: si no reconoce qué pasó propone lo más probable y marca `doubt`,
 * y si no sabe de qué máquina se habla deja `machine_id` en null con las candidatas.
 */
import { datesIn, type DateSaid } from './dates';
import { dateKey } from './derive';
import { BRAND_ALIAS, mend } from './hearing';
import { METER, unitOf } from './meter';
import { WITHOUT_METER, type Currency, type LogType, type Machine } from './types';
import { fixesIt, visits } from './link';
import { capitalize, parseNumber, plain, spokenNumbers, words } from './text';

export type ReaderMachine = Pick<Machine, 'id' | 'category' | 'brand' | 'model' | 'nickname' | 'internal_code' | 'hours'>;

export interface ReadEvent {
  machine_id: string | null;
  /** Si no se sabe la máquina, cuáles podrían ser (vacío: cualquiera). */
  candidates: string[];
  type: LogType;
  title: string;
  severity: number | null;
  /** Lo que marca: horas o, en una camioneta, kilómetros. */
  reading: number | null;
  /** Lo que se suma: horas trabajadas o kilómetros recorridos. */
  worked: number | null;
  liters: number | null;
  cost: number | null;
  currency: Currency;
  /** El tipo es una suposición: hay que confirmarlo. */
  doubt: boolean;
  /** Cuándo pasó, si lo dice: «ayer», «el lunes 21», «12/03/2025». */
  when: Date | null;
  /** Es el arreglo de la falla que se contó justo antes: «se rompió la correa y la cambié». Las dos cosas juntas, por si la falla ya estaba anotada. */
  fixes: string | null;
}
export interface ReadResult {
  events: ReadEvent[];
  /** El resultado es claro: no hace falta la IA ni preguntar nada. */
  clear: boolean;
  /** Cuándo pasó lo primero que tiene fecha. */
  when: Date | null;
  /** La fecha es aproximada: «el mes pasado», «en marzo». */
  rough: boolean;
}

// ---------- Qué máquina ----------

const CATEGORY_WORDS: Record<string, string[]> = {
  Tractor: ['tractor'],
  Cosechadora: ['cosechadora', 'trilladora'],
  Sembradora: ['sembradora'],
  Pulverizadora: ['pulverizadora', 'pulve', 'fumigadora', 'mosquito'],
  Fertilizadora: ['fertilizadora'],
  Tolva: ['tolva', 'monotolva', 'autodescargable'],
  Mixer: ['mixer'],
  Enfardadora: ['enfardadora', 'rotoenfardadora', 'rollera'],
  Embolsadora: ['embolsadora'],
  'Pala cargadora': ['pala', 'cargadora'],
  Camioneta: ['camioneta', 'chata', 'pickup', 'pick', 'up'],
  Acoplado: ['acoplado'],
};
const ALL_CATEGORY_WORDS = Object.values(CATEGORY_WORDS).flat();

const BRAND_NOISE = new Set(['generica', 'new', 'don', 'super', 'sin', 'marca']);

/** Las partes de un modelo con punto: «CR 7.90» → cr, 7, 90. */
const dotted = (model: string): string[][] => [...plain(model).matchAll(/([a-z]*)\s?(\d+)\.(\d{2,3})(?!\d)/g)].map((g) => g.slice(1));

/** Apodos que también son palabras comunes: «el Rojo» es una máquina, «el testigo rojo» no. */
const COMMON = /^(roj|colorad|amarill|blanc|negr|viej|nuev|chic|gord|flac)[oa]$|^(verde|azul|gris|naranja|celeste|grande)$/;
const ARTICLE = '(?:el|la|los|las|al|del)';
const NOT_DATE = '(?!\\s*(?:/|de (?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)))';

interface Matcher {
  score(t: string): number;
  /** Todas las formas de nombrarla, para saber en qué parte de la frase aparece. */
  name: RegExp;
}
const matchers = new WeakMap<ReaderMachine, Matcher>();

function matcher(m: ReaderMachine): Matcher {
  const cached = matchers.get(m);
  if (cached) return cached;
  const forms: string[] = [];
  const rx = (re: string) => new RegExp(`(?:^|[^a-z0-9])(?:${re})(?![a-z0-9])`);
  const name = (re: string) => { forms.push(re); return rx(re); };
  const category = (CATEGORY_WORDS[m.category] ?? []).join('|');
  const strong: [RegExp, number][] = [], weak: RegExp[] = [], short: [RegExp, RegExp][] = [];

  const nick = words(m.nickname ?? '').filter((w) => !['el', 'la', 'los', 'las'].includes(w));
  if (nick.length === 1 && COMMON.test(nick[0]!)) strong.push([name(`${ARTICLE}\\s+${nick[0]}|^\\s*${nick[0]}`), 7]);
  else if (nick.join('').length > 2) strong.push([name(nick.join('[\\s-]+')), 7]);

  const code = plain(m.internal_code ?? '').match(/[a-z]+|\d+/g) ?? [];
  const codeNumber = code.filter((x) => /\d/.test(x)).pop();
  if (code.length > 1) strong.push([name(code.map((x) => (/\d/.test(x) ? `0*${Number(x)}` : x)).join('[\\s-]*')), 6]);
  else if (code.length === 1 && !codeNumber && code[0]!.length > 2) strong.push([name(code[0]!), 6]);
  if (codeNumber) strong.push([name(`(?:${category ? `${category}|` : ''}interno|maquina)\\s+(?:numero |nro\\.? |n )?0*${Number(codeNumber)}`), 5]);

  const brandWords = words(m.brand).filter((w) => w.length > 2 && !BRAND_NOISE.has(w));
  const brand = brandWords.length ? name(brandWords.map((w) => BRAND_ALIAS[w] ?? w).join('|')) : null;

  // «CR 7.90» se dice «la 790», «T7.190» se dicta «T7 190».
  for (const [letters, a, b] of dotted(m.model)) weak.push(name(`(?:${letters ? `${letters}\\s?|` : ''}${ARTICLE}\\s+)${a}[.\\s]?${b}`));
  // «F-100» se dice «la F100», y «S 394», «la S394».
  for (const [, letters, digits] of plain(m.model).matchAll(/\b([a-z]{1,3})[\s-](\d{2,4})\b/g)) if (!LINKERS.has(letters!)) weak.push(name(`${letters}[\\s-]?${digits}`));
  for (const w of words(m.model)) {
    if (ALL_CATEGORY_WORDS.includes(w)) continue;
    const digitsFirst = /^(\d{3,})([a-z]+)$/.exec(w), lettersFirst = /^([a-z]+)(\d+)$/.exec(w);
    if (digitsFirst) weak.push(name(`${digitsFirst[1]}(?:\\s?${digitsFirst[2]})?`));
    else if (lettersFirst) weak.push(name(`${lettersFirst[1]}\\s?${lettersFirst[2]}`));
    else if (/^\d{1,3}$/.test(w)) short.push([name(`${ARTICLE}\\s+${w}${NOT_DATE}`), rx(w)]);
    else if (w.length > 3) weak.push(name(w));
  }
  const cat = category ? name(category) : null;

  const result: Matcher = {
    score(t) {
      let points = 0, model = 0, loose = 0;
      for (const [re, p] of strong) if (re.test(t)) points += p;
      for (const re of weak) if (re.test(t)) model += 3;
      for (const [withArticle, bare] of short) if (withArticle.test(t)) model += 3; else if (bare.test(t)) loose++;
      const named = brand?.test(t) ?? false;
      return points + model + (named ? 2 : 0) + (model || named ? loose : 0) + (cat?.test(t) ? 1 : 0);
    },
    name: new RegExp(`(^|[^a-z0-9])(?:${forms.join('|') || '(?!)'})(?![a-z0-9])`, 'g'),
  };
  matchers.set(m, result);
  return result;
}

interface Mention { from: number; to: number; ids: string[] }

/** En qué partes de un texto se nombra cada máquina. Lo que va pegado, «el tractor John Deere 6155», es una sola mención. */
function mentionsIn(t: string, machines: ReaderMachine[]): Mention[] {
  const at = new Map<string, Mention>();
  for (const m of machines) {
    for (const g of t.matchAll(matcher(m).name)) {
      const from = g.index + g[1]!.length, to = g.index + g[0].length, key = `${from}-${to}`, same = at.get(key);
      if (same) same.ids.push(m.id); else at.set(key, { from, to, ids: [m.id] });
    }
  }
  const out: Mention[] = [];
  for (const x of [...at.values()].sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = out.at(-1), common = last ? last.ids.filter((id) => x.ids.includes(id)) : [];
    if (last && common.length && /^[\s.-]*$/.test(t.slice(last.to, x.from))) Object.assign(last, { to: Math.max(last.to, x.to), ids: common });
    else if (last && x.from < last.to) Object.assign(last, { to: Math.max(last.to, x.to), ids: [...new Set([...last.ids, ...x.ids])] });
    else out.push({ ...x });
  }
  for (const x of out) { // «Puma 185», «S 394»: el resto del modelo también es parte del nombre
    const own = machines.filter((m) => x.ids.includes(m.id)).map(nameWords);
    for (let w = /^[\s.-]*([a-z0-9]+)/.exec(t.slice(x.to)); w && own.some((n) => n.has(w![1]!)); w = /^[\s.-]*([a-z0-9]+)/.exec(t.slice(x.to))) x.to += w[0].length;
  }
  return out;
}
const apart = (a: Mention, b: Mention): boolean => !a.ids.some((id) => b.ids.includes(id));
const twoMachines = (all: Mention[]): boolean => all.some((a, i) => all.slice(i + 1).some((b) => apart(a, b)));

/** Máquinas que nombra un texto: las de mayor puntaje. Si nombra dos distintas, las dos: no se elige por la persona. */
function mentioned(text: string, machines: ReaderMachine[]): string[] {
  const t = text.replace(/(^|[^a-z0-9])(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2$3');
  const all = mentionsIn(t, machines);
  if (twoMachines(all)) return machines.filter((m) => all.some((x) => x.ids.includes(m.id))).map((m) => m.id);
  const scores = machines.map((m) => matcher(m).score(t)), best = Math.max(0, ...scores);
  return best ? machines.filter((_, i) => scores[i] === best).map((m) => m.id) : [];
}

/** Qué máquinas podrían ser las de una frase que no alcanza para saberlo. Vacío: puede ser cualquiera. */
export function candidatesFor(text: string, machines: ReaderMachine[]): string[] {
  const names = allNames(machines), a = amounts(plain(mend(text, machines, names)), anyOf(machines, names)), ids = mentioned(a.rest, machines);
  return ids.length || (a.km == null && a.ran == null) ? ids : machines.filter(inKm).map((m) => m.id); // los kilómetros son de una camioneta
}

/** De las versiones que da el dictado, la más probable; si no nombra ninguna máquina, la primera que sí. */
export const bestHeard = (versions: string[], machines: ReaderMachine[]): string => versions.find((x) => candidatesFor(x, machines).length) ?? versions[0]!;

/** ¿El fragmento solo nombra una máquina? («y el Puma») */
function onlyNames(t: string, machines: ReaderMachine[]): boolean {
  const known = new Set('el la los las al a del de en maquina interno'.split(' '));
  ALL_CATEGORY_WORDS.forEach((w) => known.add(w));
  Object.values(BRAND_ALIAS).forEach((a) => a.split('|').forEach((w) => known.add(w)));
  for (const m of machines) {
    for (const s of [m.brand, m.model, m.internal_code, m.nickname]) {
      for (const w of words(s ?? '')) { known.add(w); known.add(w.replace(/[a-z]+$/, '')); }
    }
  }
  return words(t).every((w) => known.has(w));
}

// ---------- Cantidades ----------

const NUM = '(\\d+(?:[.,]\\d+)*)', START = '(^|[^\\w.,$])';

interface Amounts {
  /** Horas: las que marca y las que se trabajaron. */
  reading: number | null; worked: number | null;
  /** Kilómetros: los que marca y los que se anduvieron. */
  km: number | null; ran: number | null;
  liters: number | null; cost: number | null; currency: Currency; rest: string;
}
const NOTHING: Amounts = { reading: null, worked: null, km: null, ran: null, liters: null, cost: null, currency: 'USD', rest: '' };

/** Lo que sigue a los palos: «un palo doscientos mil» y, a secas, «un palo doscientos». */
const MORE = '(\\d{5,6}(?!\\w)|\\d{1,3}\\s*mil(?!\\w)|\\d00(?=\\s*(?:$|[,;:.)]|(?:pesos|mangos|y|en|entre|por|para|con|al?)\\b)))';
const thousandsIn = (s: string): number => parseNumber(s) * (/mil/.test(s) || parseNumber(s) < 1000 ? 1e3 : 1);
const scale = (word: string | undefined): number =>
  !word ? 1 : /^(mil|lucas?|k)$/.test(word) ? 1e3 : 1e6;

/** Lo que se sabe de la frase entera antes de cortarla: hace falta para leer cifras sin unidad. */
interface Context {
  /** Las máquinas de las que habla; si no se sabe, todas. */
  about: ReaderMachine[];
  /** Palabras que nombran máquinas: «cambié filtros 180 mil Puma». */
  names: Set<string>;
  /** Habla de un trabajo o una compra: «180 mil» a secas es lo que se pagó. */
  spends: boolean;
  /** Se sabe de qué máquinas habla. */
  known: boolean;
  /** Una cifra suelta ya no puede ser lo que marca: dice que se pagó, o los kilómetros están aparte. */
  paid: boolean;
  /** Cuenta un viaje: «fuimos a Rosario, 640 km». */
  trip: boolean;
}
/** Todavía no se sabe de cuál habla: cuentan solo las cifras que dicen qué son. */
const anyOf = (about: ReaderMachine[], names: Set<string>): Context => ({ about, names, spends: false, known: false, paid: false, trip: false });
const hasEngine = (m: ReaderMachine): boolean => !WITHOUT_METER.has(m.category);
const inKm = (m: ReaderMachine): boolean => unitOf(m) === 'km';
/** «6130» en un tractor que iba por 6.120 es el horómetro. */
const nearReading = (v: number, m: ReaderMachine): boolean => m.hours > 0 && v >= m.hours && v <= m.hours + METER[unitOf(m)].near;
/** En una camioneta, «95 mil» es un precio y también un kilometraje posible. Sin nada que lo aclare no se elige: la app lo pregunta. */
const mayBeKm = (v: number, m: ReaderMachine): boolean => inKm(m) && (m.hours > 0 ? v >= m.hours && v <= m.hours + METER.km.jump : v <= 400_000);

/** Delante de una cifra sin unidad: dice que es plata, o que es otra cosa («a las 20 mil», «service de 20 mil», «número 45000»). */
const PRICE = /\b(sali[oe]|costo|cuesta|pag(ue|amos|o)|gast(e|amos|o)|cobr(o|aron)|factura|total|importe)\s+(unos\s+|como\s+|de\s+|por\s+)?$/;
const NOT_PRICE = /\b(service|de|del|los|las|cada|tiene|tenia|con|marca|modelo|numero|nro|codigo|serie|parte|tel|telefono|celular|hace|faltan?)[\s.:#]*$/;
/** Detrás de una cifra sin unidad: si sigue otra palabra, cuenta otra cosa («20 mil hectáreas», «180 rollos»). */
const ALONE = /^\s*(?:$|[,;:)]|\d|(?:y|en|entre|por|para|mas|todo|total|al?|el|la|los|las|hoy|ayer|(?:de|con) (?:repuestos|mano de obra|materiales|flete|iva|todo))\b)/;

const KM = '(?:kms?|[kq]u?ilometros?)';
/** Delante de unos kilómetros: cada cuánto, cuánto falta, a qué distancia. No es lo que marca ni lo que se anduvo. */
const NOT_KM = /\b(cada|faltan?|quedan?|dentro de|hace|(?:service|servicio|cambio|control) de(?: los)?|de los|(?:proximos|primeros|ultimos))\s*$/;
const DROVE = /\b(hice|hicimos|hizo|hicieron|anduv[a-z]*|recorri[a-z]*|viaj[a-z]*|sum(?:e|o|amos|aron)|met(?:i|io|imos|ieron))\s+(?:(?:unos|como|casi|otros|mas de|cerca de)\s+)*$/;
const TRIP = /\b(fui|fuimos|fue|fueron|viaj[a-z]*|ida y vuelta)\b/;
/** Detrás de «a los 86 mil»: si cuenta otra cosa, no son kilómetros. */
const OTHER_UNIT = /^\s*(?:pesos|mangos|dolar|usd|u\$|lucas|palos|millon|litros?|lts?|metros?|mts?|dias?|anos?|meses|minutos?|min|segundos?|grados|kilos?|kg|rpm|vueltas|revoluciones|horas?|hs|hect|has)\b/;
/** «86 mil» → «86000», sin cambiar el largo: así se compara con lo que marcaba la camioneta. */
const thousands = (t: string): string => t.replace(/(^|[^\w.,$])(\d{1,3}(?:[.,]\d{1,2})?)(\s*mil)(?![a-z])(?!\s*(?:(?:de\s+)?(?:gas|nafta|combus|diesel|super|infinia)|pesos|mangos|dolar|usd|us\$|u\$s|verdes))/g,
  (all, start: string, n: string, mil: string, at: number) => (/\bpor\s*$/.test(t.slice(0, at + start.length)) ? all : start + String(Math.round(parseNumber(n) * 1e3)).padStart(n.length + mil.length)));

/** Una cifra que puede ser plata. Sin «mil» ni punto de miles tiene que ser redonda: «filtro 84587» es un código. */
const looksPaid = (v: number, digits: string, mil: string | undefined, before: string, paid: boolean): boolean =>
  v >= (paid ? 5e3 : 2e4) && (!!mil || /\.\d{3}$/.test(digits) || v % 1e3 === 0) && !NOT_PRICE.test(before);

const standsAlone = (after: string, names?: Set<string>): boolean => ALONE.test(after) || !!names?.has(/^\s*([a-z0-9]+)/.exec(after)?.[1] ?? '');

/** Saca horas, kilómetros, litros y plata, y los tapa en `rest` para que no se confundan con modelos. */
function amounts(text: string, ctx: Context): Amounts {
  const t = spokenNumbers(text);
  const a: Amounts = { ...NOTHING, rest: t };
  const each = (re: string, fn: (g: string[], index: number) => unknown) => {
    a.rest = a.rest.replace(new RegExp(re, 'g'), (...args: unknown[]) => {
      const index = args.findIndex((x) => typeof x === 'number');
      const taken = fn(args.slice(0, index) as string[], args[index] as number) !== false;
      return taken ? ' '.repeat((args[0] as string).length) : args[0] as string;
    });
  };
  // Si se nombran dos monedas, vale la primera que se guarda; el título conserva la frase entera.
  const money = (n: number, currency: Currency) => {
    if (!(n > 0) || (a.cost != null && a.currency !== currency)) return;
    a.cost = Math.round(((a.cost ?? 0) + n) * 100) / 100;
    a.currency = currency;
  };
  const MULT = '(?:\\s*(mil|lucas?|k|millon(?:es)?|palos?)(?![a-z]))?';
  // Los kilómetros van primero: «va por 85 mil km» no es plata.
  const drive = (v: number, before: string, least: number) => {
    if (NOT_KM.test(before)) return;
    if (v <= METER.km.most && (DROVE.test(before) || (ctx.trip && !/\ba (?:los |unos |mas de |menos de )?$/.test(before)))) a.ran = (a.ran ?? 0) + v;
    else if (v >= least) a.km = Math.max(a.km ?? 0, v); // menos que eso es una distancia: «quedó a 20 km»
  };
  each(`${START}${NUM}\\s*${KM}\\s*(?:/|por)\\s*h(?:s|ora)?(?![a-z0-9])`, () => undefined); // una velocidad
  each(`${START}${NUM}(\\s*(?:mil|k)(?![a-z]))?\\s*(?:de\\s+)?${KM}(?![a-z0-9])`, (g, index) => {
    const before = t.slice(0, index + g[1]!.length);
    drive(parseNumber(g[2]!) * (g[3] ? 1e3 : 1), before, /\b(tiene|tenia|marca)\s+$/.test(before) ? 100 : 1000);
  });
  each(`((?:odometro|cuentakilometros|kilometraje)[^\\d]{0,12})${NUM}(\\s*mil(?![a-z]))?`, (g) => drive(parseNumber(g[2]!) * (g[3] ? 1e3 : 1), '', 100));
  each(`((?:^|[^a-z0-9])${KM}\\s*:?\\s*)${NUM}(\\s*mil(?![a-z]))?(?![\\w])`, (g, index) => { if (!/\b(el|del|al)\s*$/.test(t.slice(0, index + 1))) drive(parseNumber(g[2]!) * (g[3] ? 1e3 : 1), '', 1000); });
  // «A los 86 mil», «va por los 86.300»: en una camioneta es lo que marca, aunque no diga qué.
  if (ctx.about.some(inKm)) each(`((?:^|[^a-z0-9])(?:(?:a|en|por) los|(?:va|anda|iba) por(?: los)?)\\s+)${NUM}(\\s*mil(?![a-z]))?(?![\\w/-])`, (g, index) => {
    const v = parseNumber(g[2]!) * (g[3] ? 1e3 : 1);
    if (v < (ctx.about.every(inKm) ? 500 : 5000) || OTHER_UNIT.test(t.slice(index + g[0]!.length)) || (!g[3] && isName(g[2]!, ctx.names))) return false;
    a.km = Math.max(a.km ?? 0, v);
  });
  each(`(?:us\\$|u\\$s|u\\$d|usd)\\s*${NUM}${MULT}`, (g) => money(parseNumber(g[1]!) * scale(g[2]), 'USD'));
  each(`${START}${NUM}${MULT}\\s*(?:de\\s+)?(?:dolar(?:es)?|usd|us\\$|u\\$s|verdes)(?![a-z])`, (g) => money(parseNumber(g[2]!) * scale(g[3]), 'USD'));
  each(`\\$\\s*${NUM}${MULT}`, (g) => money(parseNumber(g[1]!) * scale(g[2]), 'ARS'));
  each(`${START}${NUM}${MULT}\\s*(?:de\\s+)?(?:pesos?|mangos)(?![a-z])`, (g) => money(parseNumber(g[2]!) * scale(g[3]), 'ARS'));
  each(`${START}${NUM}\\s*(?:palos?|millon(?:es)?)\\s+${MORE}`, (g) => money(parseNumber(g[2]!) * 1e6 + thousandsIn(g[3]!), 'ARS'));
  each(`${START}${NUM}\\s*(lucas?|palos?|millon(?:es)?)(?![a-z])`, (g) => money(parseNumber(g[2]!) * scale(g[3]), 'ARS'));
  each(`${START}${NUM}(?=\\s+(?:el|por|x|cada)\\s+litro(?![a-z]))`, (g) => money(parseNumber(g[2]!), 'ARS'));
  each(`${START}${NUM}\\s*mil(?=\\s+de\\s+(?:gas ?oil|nafta|combustible))`, (g) => money(parseNumber(g[2]!) * 1e3, 'ARS'));
  each(`((?:sali[oe]|costo|cuesta|pag(?:ue|amos|o)|gast(?:e|amos|o)|cobr(?:o|aron)|por)\\s+(?:unos\\s+|como\\s+)?)${NUM}\\s*mil(?![a-z])`, (g) => money(parseNumber(g[2]!) * 1e3, 'ARS'));

  each(`${START}${NUM}\\s*(?:litros?|lts?|l)(?![a-z0-9])`, (g) => { a.liters = (a.liters ?? 0) + parseNumber(g[2]!); });
  each(`${START}${NUM}\\s+(?:de\\s+)?(?=gas ?oil|nafta)`, (g) => { a.liters = (a.liters ?? 0) + parseNumber(g[2]!); });
  each(`${START}${NUM}\\s*(?:horas?|hrs?|hs?)(?![a-z0-9])`, (g, index) => {
    const v = parseNumber(g[2]!), before = t.slice(0, index + g[1]!.length);
    if (/\b(hace|cada|faltan?|dentro de|service de( las| los)?)\s*$/.test(before)) return;
    if (v <= 24 && /\b(a las|en|durante|tipo)\s*$/.test(before)) return;
    const usage = v <= 200 && /\b(trabaj|anduv|labur|hizo|hice|hicimos|hicieron|sumo|sume|metio|metimos)/.test(t);
    if (usage || (v <= 24 && /\bde (trabajo|siembra|cosecha|laboreo|pulverizada)/.test(t))) a.worked = (a.worked ?? 0) + v;
    else if (v > 24) a.reading = Math.max(a.reading ?? 0, v);
  });
  each(`(?:horometro|cuentahoras|reloj)[^\\d]{0,12}${NUM}`, (g) => {
    const v = parseNumber(g[1]!);
    if (v > 24) a.reading = Math.max(a.reading ?? 0, v);
  });
  each(`${START}${NUM}(\\s*(?:mil|k)(?![a-z]))?(?![\\w/-])`, (g, index) => {
    const v = parseNumber(g[2]!) * (g[3] ? 1e3 : 1), before = t.slice(0, index + g[1]!.length);
    if (!standsAlone(t.slice(index + g[0]!.length), ctx.names)) return false;
    if (PRICE.test(before) ? v < 1e3 : !ctx.spends || !looksPaid(v, g[2]!, g[3], before, ctx.paid) || (!g[3] && isName(g[2]!, ctx.names))
      || ctx.about.some((m) => (inKm(m) ? ctx.known && !ctx.paid && mayBeKm(v, m) : nearReading(v, m)))) return false;
    money(v, 'ARS');
  });
  // Un precio por unidad no es el total: por litro se multiplica, lo demás no se inventa.
  if (a.cost != null && /(?:\b(?:el|por|x|cada)\s+|\/\s?)(?:litro|lt?)(?![a-z])/.test(t)) a.cost = a.liters ? Math.round(a.cost * a.liters * 100) / 100 : null;
  else if (/\b(?:cada un[oa]|la unidad|(?:la|por) hora)\b|\bc\/u/.test(t)) a.cost = null;
  return a;
}

// ---------- Qué pasó ----------

const PENDING = /\b((quedan?|faltan?) [\d.,]+ (mil )?(horas?|hs|dias?|kms?|kilometros?) para|no paso la (vtv|rto)|cambio [a-z ]*pendiente|hay que|habria que|(hace|haria) falta [a-z]+(ar|er|ir)|necesita|tengo que|tenemos que|toca|acordate|acordarme|recordar|recordame|agendar?|agendame|pendiente|falta ([a-z]+(ar|er|ir)|grasa|((el|un) )?(service|cambio|engrase))|(esta|anda|quedo) para [a-z]+(ar|er|ir)(l[eao]s?)?|para (hacerle|cambiarle|hacer el)|(manana|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)) [a-z]+(ar|er|ir)(l[eao]s?)?)\b/;
/** «Se venció el seguro», «la VTV vence en marzo»: hay que renovarlo. «Se venció el elástico» es una falla. */
const EXPIRES = /\b(vencen?|vencio|vencieron|vencid[oa]s?|vencimiento)\b/, PAPERS = /\b(seguro|poliza|patente|vtv|rto|matafuegos?|oblea|carnet|registro|cedula|garantia|habilitacion|service)\b/;
const RENEWED = /\b(pague|pagamos|pago|renove|renovamos|renovo|saque|sacamos|saco|hice|hicimos|hizo|paso)\b/;
const LEAK = /\b(pierd[a-z]*|perd(io|iendo|ida)|fugas?|gote[a-z]*|chorre[a-z]*|larg(a|ando) (aceite|agua|liquido|gas ?oil))\b/;
const FUEL = /\b(gas ?oil|combustible|nafta|diesel|infinia|v ?power|de super)\b/;
const FILL = /\b(re)?(carg[a-z]*|llen[a-z]*|ech[a-z]*|puse|pusimos|puso|pusieron|meti|metimos|metio|agregue|agregamos|complete|completamos)\b/;
const FLUID = /\b(aceite|refrigerante|agua|hidraulico|adblue|liquido|grasa)\b/;
const SUPPLY = /\b(caldo|producto|glifosato|herbicida|insecticida|fungicida|fertilizante|urea|semillas?|grano)\b/;
const MAINTENANCE = /\b(cambi(e|amos|aron|ado)|renov(e|amos|aron|o)|repus(e|o|imos|ieron)|soplete(e|amos|aron|o)|instal(e|amos|aron|o)|coloc(amos|aron|o)|coloque|mont(amos|aron)|aline(e|amos|aron|o|acion)|balance(e|amos|aron|o)|lav(e|amos|aron|ado)|lubri(que|camos|caron|co|cacion)|revis(e|amos|aron|ado)|cheque(e|amos|aron)|desarm(e|amos|aron)|enderec(e|zamos|zaron|zo)|enderezamos|emparch(e|amos|aron|o)|apret(e|amos|aron|o)|pint(e|amos|aron)|tir(e|amos|aron|o) grasa|rotacion de cubiertas|rot(e|amos|aron) las cubiertas|vtv|rto|(le|se|les) (la |lo |las |los )?cambio|(mecanicos?|tecnicos?|gomeros?|electricistas?|taller|gomeria|concesionari[oa]) ([a-z]+ ){0,4}?y (ya |me |nos )*(la|lo|las|los) cambio|cambio (el|la|los|las)|cambio de (?!(marchas?|velocidad(es)?|primera|segunda|tercera|cuarta|quinta|sexta|lote|campo|cuadro|potrero|turno|tractor|maquina|planes|operario|chofer|tractorista|maquinista|cultivo|horario|rumbo)\b)[a-z]+|recambio|reparacion(es)?|revision|rectificacion|puesta a punto|engras[a-z]*|service|mantenimiento|arregl(e|amos|aron|o|ado)|repar(e|amos|aron|o|ado)|solucion[a-z]*|limpi(e|amos|aron|o|eza)|ajust(e|amos|aron|o)|reempla[a-z]*|sople|soplamos|calibr[a-z]*|regul(e|amos|aron|o)|purg[a-z]*|sold(e|amos|aron|o)|les? (hice|hicimos|hizo|hicieron) (el|la|los|las) (embragues?|motor|caja|frenos?|inyectores|bomba|tapa|juntas?|rulemanes|direccion|cubiertas?|tren delantero|distribucion|amortiguadores|pastillas)|(puse|pusimos|puso|pusieron)(?! en ))\b/;
/** «Cambio aceite y filtros», «hice la colocación de la bomba»: el trabajo dicho como título. «Cambio trabado» habla de las marchas. */
const JOB = /(^|[,.;:]|\by )\s*(cambio (?!(de|del|no|se|que|y|en|a|al|por|con|para|muy|esta|anda|salta|patina|duro|trabado|roto|pendiente|primera|segunda|tercera|cuarta|quinta|sexta)\b)[a-z]{3,}|((le |les |se |se le )?(hice|hicimos|hizo|hicieron) )?((la|una) )?(instalacion|colocacion|regulacion|afinacion) )/;
const GEARS = /\b(cajas?|palancas?|cables?|perillas?) de cambios?\b/g;
const isWork = (t: string): boolean => MAINTENANCE.test(t.replace(GEARS, ' ')) || JOB.test(t);
const FAILURE = /\b(romp[a-z]*|perdian?|no (tiene|tienen|tenia|tenian) (fuerza|potencia|presion|frenos?|luz|luces|corriente)|vencio|vencieron|vencid[oa]s?|aboll[a-z]*|ray(aron|ad[oa]s?)|chocad[oa]|a pata|(dejo|quede|quedamos|quedo) a pie|rob(aron|ado|ada)|titil[a-z]*|golpete[a-z]*|desinfl[a-z]*|descalibr[a-z]*|desaline[a-z]*|cortocircuito|(muerta|descargada|agotada)|sin bateria|(consum|gast)(e|a|iendo|ando) (mucho |mucha |un poco de |demasiad[oa] )?(aceite|agua|gas ?oil|combustible|de mas)|entro agua|tira (para|a) (un|el|la) (costado|lado|derecha|izquierda)|(corta|moj[oa]|aplica|siembra|ata|tira|trabaja|frena|carga|anda|funciona|[a-z]+(ando|iendo)) mal|faltan? (un|una|el|la|los|las|dos|tres|cuatro) [a-z]+|no (corta|ata|siembra|moja|marca|lee|agarra|cierra|abre|acelera|regula|quedan?)|se (me |le |nos )?(fue|vino|safo|zafo|pincho|corrio|bloqueo|clavo|recalento)|revent[a-z]*|fundi[a-z]*|tap(o|ada|ado|adas|ados)|clavad[oa]|ahog[a-z]*|agarrotad[oa]|flojo|floja|afloj[a-z]*|suelt[oa]|no da|no (quiso|quiere)|no larga|se (me |le |nos )?(salio|cayo|solto|trabo|corto|quedo|doblo|partio)|quedo sin|agua en el aceite|rot[oa]s?|rotura|quebr[a-z]*|partio|ruidos?|chirri[a-z]*|fall[a-z]*|no (me |se |le )?(arranc|and|funcion|levant|fren|carg|prend|enganch|tir|encend|enciend|enfri|gir|respond|baj|sub|dobl|entr)[a-z]*|anda (mal|raro)|humo|hume[a-z]*|(re)?cal[ie]*nt[a-z]*|temperatura|alarmas?|alerta|luz|testigos?|codigos?|error(es)?|pinch[a-z]*|parad[oa]|se (me |le |nos )?(paro|planto|apag[a-z]*|cort[a-z]*|trabo|traba|solto|salio)|no (quedo|quedaron|esta|estan|volvio|volvieron) (a )?(bien|list[oa]s?|del todo|(and|arranc|funcion)[a-z]+)|(esta|anda|quedo|se puso) (muy |re |medio )?dur[oa]|entra (aire|agua|tierra|polvo)|tirad[oa]|vibr[a-z]*|trabad[oa]|patin[a-z]*|desgast[a-z]*|gastad[oa]s?|fisur[a-z]*|golpe[a-z]*|choc(o|aron|amos|ado)|quem(o|a|ado|ada|aron)|olor|(sin|falta|poca|menos) (de )?(fuerza|potencia|presion|frenos?)|raro|tose|tosiendo|tiene juego)\b/;
const UNEVENTFUL = /\b((anda|anduvo|quedo|esta|funciona|trabajo|viene|arranco) (muy |todo |re |de )*(bien|perfect[oa]|joya|barbaro|10|diez|nuevo|impecable)|(ya )?(esta|quedo) andando|(ya|volvio a|volvieron a) (anda[nr]?|arranc(o|a[nr]?)|funciona[nr]?)|(quedo|quedaron|esta|estan) list[oa]s?|cambio de (lote|campo|cuadro|potrero|turno|tractor|maquina)|no se (uso|movio|trabajo)|(traj|llev|vend|prest|devolv|guard|estacion)[a-z]*(e|o|amos|imos|aron|eron)|vendi|dej(e|o|amos) (el|la|en)|(uso|use|usamos|usaron|manejo|maneje) (el|la)|estuvo ([\d.,]+ [a-z]+ )?en|quedo en (el|la) (galpon|campo|lote|casa|monte)|(fumig|sembr|cosech|ar|enfard|rastr|pulveriz)(amos|aron)|consum[a-z]* [\d.,]+ ?(litros|lts|l)|parad[oa]s? (por|x) [a-z ]*(lluvi|barro|agua|humedad)[a-z]*|compr(e|o|amos|aron)|(el|del|al|un|pag[a-z]+) seguro|seguro (de|del|contra)|patente|peajes?|multas?|pas(e|amos|o) a buscar|llegaron|hect?areas|has|termin(e|o|amos|aron) (de |el |la |los |las )?(lotes?|campo|cuadro|potrero|siembra|cosecha|sembrar|cosechar|fumigar|pulverizar|arar))\b/;
/** Lo que entró por una venta no es un gasto. */
const SOLD = /\bvend(i|imos|io|ieron)\b/;
const BUYING = /\b(compr(e|o|amos|aron)|repuestos?|mano de obra|nuev[oa]s?|(vino|vinieron|llego|paso) (el|la|un|una) (mecanic|tecnic|gomer|electricist)[a-z]*)\b/;
/** Con esto, una cifra suelta es lo que se pagó. */
const PAID = /\b(pag(ue|amos|o|aron)|compr(e|o|amos|aron)|gast(e|amos|o|aron)|(me|nos|que) sali[oe]|salieron|costo|costaron|cobr(o|aron)|seguro|patente|peajes?|multas?|lavadero)\b/;
/** «Le puse 40 mil a la camioneta»: es combustible, dicho en plata. */
const FILLED = /\b(puse|pusimos|puso|pusieron|cargue|cargamos|cargo|cargaron|eche|echamos|meti|metimos)\s+(unos |como )?(\d{4,}|\d{1,3}\.\d{3})(?!\d)/;
/** Una camioneta o un camión cargados como «Otra»: «180 mil» pueden ser kilómetros. */
const VEHICLE = /\b(camionetas?|camion(es)?|chatas?|pick ?up|hilux|ranger|amarok|km|kilometros?)\b/;

/** «Arreglé la pérdida» es el arreglo, no la falla; «la arreglé y sigue perdiendo», sí. */
const FIXED = /\b(arregle|arreglamos|arreglaron|repare|reparamos|repararon|solucione|solucionamos|solucionaron|(arreglo|reparo|soluciono|tape|tapamos) (la|el|las|los) |(quedo|quedaron|esta|estan) (arreglad|reparad|solucionad)[oa]s?)\b/;
const NOT_FIXED = /\b(no (la |lo |se |le |pud[a-z]* )*(arregl|repar|solucion)[a-z]*|sigue|siguen|igual|todavia|de nuevo|otra vez)\b/;

function typeOf(t: string, a: Amounts): LogType | null {
  if (PENDING.test(t) || (EXPIRES.test(t) && PAPERS.test(t) && !RENEWED.test(t)) || /^\s*(avisar|llamar|comprar|pedir|llevar|traer|mirar|revisar|ver|cambiar|arreglar|engrasar|hacer|buscar|encargar|reparar|limpiar|controlar)(l[eao]s?)?\b/.test(t)) return 'pend';
  if ((LEAK.test(t) && !(FIXED.test(t) && !NOT_FIXED.test(t))) || /\b(le (erre|erramos)|(me|nos) equivo[a-z]*)\b/.test(t)) return 'falla';
  const mentionsPart = /\b(filtro|bomba|manguera|sensor|tapa|agua|consum|gast(a|ando)\b)/.test(t);
  const other = FLUID.test(t) || SUPPLY.test(t);
  if (!mentionsPart) {
    if (FUEL.test(t) && (FILL.test(t) || a.liters != null)) return 'comb';
    if (a.liters != null && !other) return 'comb';
    if ((/\btanques? llenos?\b/.test(t) || (FILL.test(t) && /\b(tanque|deposito)\b/.test(t))) && !other && !/\b(pulv|fumig)/.test(t)) return 'comb';
  }
  if (FILL.test(t) && FLUID.test(t) && !/\bno (me |se |le )?carg/.test(t)) return 'mant';
  if (/\bno (?:(?:la|lo|las|los|se|le|me|nos|pud[a-z]*|quis[a-z]*) )*(?:arregl|repar(?!t)|solucion)[a-z]*/.test(t)) return 'pend';
  if (isWork(t)) return 'mant';
  if (FAILURE.test(t.replace(/parad[oa]s? (por|x) [a-z ]*(lluvi|barro|agua|humedad)[a-z]*/g, ''))) return 'falla';
  if (a.reading != null || a.worked != null || a.km != null || a.ran != null) return 'horas';
  if (UNEVENTFUL.test(t) || (FILL.test(t) && SUPPLY.test(t)) || /^\s*(ya )?arranco\b/.test(t)) return 'nota';
  return null;
}

/**
 * Lo más probable cuando ninguna palabra conocida lo dice. Queda marcado para confirmar.
 * «Le reapretamos las tuercas»: alguien le hizo algo a la máquina → mantenimiento.
 * El resto suele ser un problema, y conviene que se vea como falla abierta antes que perderse en una nota.
 */
function guess(t: string, a: Amounts): LogType {
  if (/^\s*(hola|buen[oa]?s?|gracias|chau|probando|prueba)\b/.test(t)) return 'nota';
  if (FUEL.test(t) || /^\s*(le )?(cargue|cargamos|llene|llenamos)\b/.test(t)) return 'comb';
  if (a.cost != null) return 'mant';
  if (/\bles? [a-z]{2,}(e|i|amos|imos|aron|ieron)\b/.test(t) && !/\bles? (falt|dobl|robo|choc)/.test(t)) return 'mant';
  if (/^\s*[a-z]{3,}(amos|imos)\b/.test(t)) return 'mant';
  if (/^\s*[a-z]{4,}e (el|la|los|las|un|una)\b/.test(t) && !/^\s*(encontre|note|escuche|pierde)\b/.test(t)) return 'mant';
  return 'falla';
}

const CRITICAL = /\b(no (me )?(arranc|and|funcion|fren)[a-z]*|no (quiso|quiere) arrancar|se (me |le |nos )?(paro|planto|apag[a-z]*)|se (me|nos) quedo(?! (trabad|pegad|clavad|abiert|cerrad|prendid|sin (gas|nafta|combus|luz|luces|aire)))|a pata|(dejo|quede|quedamos|quedo) a pie|parad[oa]|tirad[oa]|sin frenos?|romp[a-z]*|roturas?|quebr[a-z]*|fundi[a-z]*|clavad[oa]|no da arranque|agua en el aceite|fuego|incendi[a-z]*|recal[ie]*nt[a-z]*|temperatura)\b/;
const HIGH = /\b(pierd[a-z]*|perd[a-z]*|fugas?|larg(a|ando) (aceite|agua)|potencia|fuerza|presion|humo|hume[a-z]*|alarmas?|alerta|testigos?|luz|codigos?|vibr[a-z]*|patin[a-z]*|calient[a-z]*)\b/;
const MILD = /\b(leve|poco|poquito|apenas|detalle|menor|a veces|de a ratos)\b/;
export const severityOf = (text: string): number => {
  const t = plain(text);
  return Math.max(0, (CRITICAL.test(t) ? 3 : HIGH.test(t) ? 2 : 1) - (MILD.test(t) ? 1 : 0));
};

// ---------- Cuándo ----------

const blank = (t: string, spans: readonly { from: number; to: number }[]): string => spans.reduce((r, x) => r.slice(0, x.from) + ' '.repeat(x.to - x.from) + r.slice(x.to), t);
const sameDay = (a: DateSaid, b: DateSaid): boolean => dateKey(a.date!) === dateKey(b.date!);

/** Saca de la frase las fechas, que se ven aparte. `t` es la misma frase en limpio y va a la par: «Le cambié ayer el aceite» → «Le cambié el aceite». */
function undated(original: string, t: string, spans: readonly { from: number; to: number }[]): [string, string] {
  for (const { from, to } of [...spans].reverse()) {
    let i = from, j = to;
    const near = () => { while (i > 0 && /\s/.test(original[i - 1]!)) i--; while (j < original.length && /\s/.test(original[j]!)) j++; };
    near();
    const [a, b] = [original[i - 1], original[j]];
    if (a === '(' && b === ')') { i--; j++; near(); } else if (/[,;:]/.test(a ?? '') && /[,;:.]/.test(b ?? '')) { i--; near(); }
    const joint = i > 0 && j < original.length && !/[,;:.)]/.test(original[j]!) ? ' ' : '';
    [original, t] = [original, t].map((x) => x.slice(0, i) + joint + x.slice(j)) as [string, string];
  }
  return [original, t];
}

// ---------- El título ----------

/** Las palabras con las que se puede nombrar a una máquina. */
function nameWords(m: ReaderMachine): Set<string> {
  const out = new Set<string>(['maquina', 'interno', ...(CATEGORY_WORDS[m.category] ?? [])]);
  for (const w of words(m.brand)) for (const x of [w, ...(BRAND_ALIAS[w] ?? '').split('|')]) if (x) out.add(x);
  for (const [letters, a, b] of dotted(m.model)) for (const x of [`${a}${b}`, `${letters}${a}${b}`]) out.add(x);
  for (const w of words([m.model, m.internal_code, m.nickname].join(' '))) {
    if (LINKERS.has(w)) continue;
    out.add(w);
    const parts = /^(\d+)([a-z]+)$|^([a-z]+)(\d+)$/.exec(w);
    if (parts) for (const x of parts.slice(1)) if (x) out.add(x);
    if (/^0+\d/.test(w)) out.add(w.replace(/^0+/, ''));
  }
  return out;
}
const LINKERS = new Set(['el', 'la', 'al', 'a', 'del', 'de', 'en', 'con', 'para', 'lo']);
const allNames = (machines: ReaderMachine[]): Set<string> => new Set(machines.flatMap((m) => [...nameWords(m)]));

const UNIT_READ = `(?:horas?|hrs?|hs?|${KM})`, COINS = '(?:pesos?|mangos|dolar(?:es)?|usd|us\\$|u\\$s|verdes)';
const READING_END = new RegExp(`(?:^|[\\s,;:-]+)(?:(?:a l[ao]s|con|tiene|tenia|en|y|en l[ao]s|(?:va|anda) por(?: l[ao]s)?|marca|hoy|ya|(?:el )?(?:horometro|cuentahoras|reloj|odometro|cuentakilometros|kilometraje)(?: en| marca)?)\\s+)*(\\d[\\d.,]*)\\s*(mil)?\\s*${UNIT_READ}?$`);
const READING_START = new RegExp(`^\\s*(?:a l[ao]s |con )?(\\d[\\d.,]*)\\s*(mil)?\\s*${UNIT_READ}[\\s,;:-]+|^\\s*a l[ao]s (\\d[\\d.,]*)\\s*(mil)?[\\s,;:-]+`);
const USED_END = new RegExp(`(?:^|[\\s,;:-]+)(?:(?:de|con|en|por|como|casi|unos|unas|son|fueron|total|hice|hicimos|hizo|hicieron|anduv[a-z]+|recorri[a-z]*|trabaj[a-z]+|estuv[a-z]+)\\s+)*(\\d[\\d.,]*)\\s*(mil)?\\s*${UNIT_READ}$`);
const COST_END = new RegExp(`(?:^|[\\s,;:-]+)(?:(?:me|nos|que)\\s+)?(?:(?:sali[oe]|costo|pague|pagamos|gaste|gastamos|cobro|cobraron|por|en|a|y|son|fueron|un|una|gasto|factura|total|importe|de)\\s+(?:unos\\s+|como\\s+)?)*(?:us\\$|u\\$s|u\\$d|usd|\\$)?\\s*(?:(\\d[\\d.,]*)\\s*(?:palos?|millon(?:es)?)\\s+(?=\\d))?(\\d[\\d.,]*)\\s*(mil|lucas?|k|millon(?:es)?|palos?)?\\s*(?:de\\s+)?${COINS}?$`);
const costIn = (g: RegExpExecArray): number => (g[1] ? parseNumber(g[1]) * 1e6 + thousandsIn(g[2]! + (g[3] ?? '')) : parseNumber(g[2]!) * scale(g[3]));

/** Lo que se dice al pasar las horas o los kilómetros y ya se ve en la cifra: «hoy hicimos 320 km». */
const USAGE = new RegExp(`^(?:${UNIT_READ}|mil|lectura|horometro|cuentahoras|reloj|odometro|cuentakilometros|kilometraje|hic[a-z]+|hizo|and[ao](?:n|mos|ndo|ba|bamos|ban)?|anduv[a-z]+|recorri[a-z]*|trabaj[a-z]+|us[ao](?:mos|ndo|n)?|estuv[a-z]+|esta(?:mos|ba)?|fui|fue|fuimos|fueron|son|tien[a-z]+|tenia|marc[a-z]+|llev[a-z]+|lleg[a-z]+|qued[a-z]+|sum[a-z]+|van|iba|una?s|otr[ao]s?|mas|casi|como|por|que|los|las|hasta|hoy|ayer|ahora|recien|dia|manana|tarde|noche|total|actual(?:es)?)$`);
const tells = (t: string, known: ReadonlySet<string>): boolean => (t.match(/[a-z0-9]+/g) ?? []).some((w) => w.length > 2 && !/^\d/.test(w) && !known.has(w) && !USAGE.test(w));
/** Si el título de unas horas dice algo más que la cifra: «Fuimos a Rosario», «Sembramos el lote 4». */
export const tellsMore = (title: string, m: ReaderMachine | null | undefined): boolean => tells(spokenNumbers(plain(title)), m ? nameWords(m) : new Set());

/**
 * El título dice qué pasó. Se le saca lo que ya se ve aparte: el nombre de la máquina al principio o al final,
 * y las horas y el costo del final. La frase completa queda siempre guardada en el registro.
 */
function titleOf(original: string, t: string, m: ReaderMachine | null, a: Amounts): string {
  let i = 0, j = t.length;
  // Se recorta sobre lo que la persona dijo: en `t`, «doscientos» es «       200» y se perderían letras.
  const trim = () => { while (i < j && /[\s,.;:-]/.test(original[i]!)) i++; while (j > i && /[\s,.;:-]/.test(original[j - 1]!)) j--; };
  trim();
  const all: [number, number] = [i, j];
  if (m) {
    const known = nameWords(m);
    for (let again = true; again;) {
      again = false;
      const s = t.slice(i, j), reading = READING_END.exec(s), used = USED_END.exec(s), cost = COST_END.exec(s), first = READING_START.exec(s);
      if (a.reading != null && reading && parseNumber(reading[1]!) * scale(reading[2]) === a.reading) { j = i + reading.index; again = true; }
      else if (a.worked != null && used && parseNumber(used[1]!) * scale(used[2]) === a.worked && tells(s.slice(0, used.index), known)) { j = i + used.index; again = true; }
      else if (a.cost != null && cost && Math.abs(costIn(cost) - a.cost) < 0.01) { j = i + cost.index; again = true; }
      else if (a.reading != null && first && parseNumber(first[1] ?? first[3]!) * scale(first[2] ?? first[4]) === a.reading) { i += first[0].length; again = true; }
      else {
        const list = [...s.matchAll(/[a-z0-9]+/g)], n = list.length, is = (k: number) => known.has(list[k]![0]), links = (k: number) => LINKERS.has(list[k]![0]);
        let head = 0;
        while (head < n && links(head)) head++;
        const named = head;
        while (head < n && is(head)) head++;
        let tail = n;
        while (tail > 0 && is(tail - 1)) tail--;
        const last = tail;
        while (tail > 0 && links(tail - 1)) tail--;
        if (head > named && head < n) { i += list[head]!.index; again = true; }
        else if (last < n && tail < last && tail >= 2) { j = i + list[tail - 1]!.index + list[tail - 1]![0].length; again = true; }
      }
      trim();
    }
  }
  if (!/[a-z]{3}/.test(t.slice(i, j))) [i, j] = all;
  return capitalize(original.slice(i, j).slice(0, 200).trim());
}

/** El título de algo que se anotó sin saber de qué máquina era, cuando se la elige: «Cambio de embrague del tractor» → «Cambio de embrague». */
export function retitle(title: string, m: ReaderMachine): string {
  const t = plain(title);
  return t.length === title.length ? titleOf(title, t, m, NOTHING) : title;
}

/** «Le toca el service a las 5000 horas»: es para cuándo, no lo que marca hoy. */
const DUE = /\b(?:a|para|en|antes de) l[ao]s\s+(\d+(?:[.,]\d+)*)\s*(mil)?/g;

/**
 * «Le cambié la batería a la Hilux, 95 mil», y la Hilux iba por 85.000: pueden ser pesos o kilómetros. No se elige, se pregunta.
 * Devuelve la cifra y cómo queda el título sin ella.
 */
export function unclearFigure(title: string, m: ReaderMachine): { value: number; title: string } | null {
  const t = thousands(spokenNumbers(plain(title)));
  if (!inKm(m) || t.length !== title.length) return null;
  const a = amounts(t, { ...anyOf([m], nameWords(m)), spends: true, known: true });
  const found = [...a.rest.matchAll(LOOSE)].map((g) => ({ v: parseNumber(g[2]!), digits: g[2]!, before: t.slice(0, g.index + g[1]!.length), after: t.slice(g.index + g[0].length) }))
    .filter((x) => looksPaid(x.v, x.digits, undefined, x.before, false) && mayBeKm(x.v, m) && standsAlone(x.after));
  if (found.length !== 1 || a.cost != null || a.km != null) return null;
  return { value: found[0]!.v, title: titleOf(title, t, m, { ...a, cost: found[0]!.v }) };
}

/** Lo que se dice antes de empezar a contar, y al despedirse: «Hola, buen día…», «…, gracias». */
const OPENING = /^(?:(?:hola+|che|bueno|buen dia|buenos dias|buenas(?: tardes| noches)?|eh+|em+|mechagro|(?:anota|registra)(?:me|lo)?(?: que)?|te (?:cuento|aviso|comento)(?: que)?)(?![a-z0-9])[\s,.;:!¡¿?-]*)+/;
const CLOSING = /[\s,.;:!-]+(?:(?:muchas |mil )?gracias|nada mas|eso es todo)[\s.!]*$/;
function bare(text: string): string {
  const t = plain(text), from = OPENING.exec(t)?.[0].length ?? 0, to = CLOSING.exec(t)?.index ?? t.length;
  return /[a-z]{4}|\d{2}/.test(t.slice(from, to)) ? text.slice(from, to) : text;
}

/** Una cifra suelta: no es parte de una fecha, un código ni un decimal. */
const LOOSE = /(^|[^\w.,/-])(\d+(?:[.,]\d+)*)(?![\w/-])/g;
/** Lo que puede ir delante de una cantidad sin unidad. «En el lote 12» no entra. */
const LEADS = /(?:^|[,;:]|\b(?:gas ?oil|combustible|nafta|diesel|con|hoy|unos|como|otros|hizo|trabajo|tiene|marca|va|va por|carg[a-z]*|llen[a-z]*|ech[a-z]*|puse|pusimos|puso|pusieron|met[a-z]*|agreg[a-z]*))\s*$/;
/** «7.90» en una CR 7.90, «6.155» en un 6155: es el modelo, no una cantidad. */
const isName = (n: string, names: Set<string>): boolean => names.has(String(parseNumber(n))) || names.has(n.replace(/\D/g, ''));
const lastWord = (before: string): string => /([a-z0-9]+)\s*$/.exec(before)?.[1] ?? '';

/** La única cifra sin unidad de un fragmento: «200 al Puma», «el Massey 8». No cuentan el horómetro ni el número del modelo. */
function loneFigure(t: string, rest: string, names: Set<string>, about: ReaderMachine[]): number | null {
  const found = [...rest.matchAll(LOOSE)]
    .filter((g) => !isName(g[2]!, names) && !about.some((m) => nearReading(parseNumber(g[2]!), m)))
    .map((g) => ({ v: parseNumber(g[2]!), before: t.slice(0, g.index + g[1]!.length), after: t.slice(g.index + g[0].length) }));
  const only = found.length === 1 ? found[0]! : null;
  return only && standsAlone(only.after, names) && (LEADS.test(only.before) || names.has(lastWord(only.before))) ? only.v : null;
}

/** Sacando las cifras, ¿el fragmento solo nombra máquinas? */
const justNames = (rest: string, machines: ReaderMachine[]): boolean =>
  onlyNames(rest.replace(LOOSE, '$1').replace(/\b(hoy|ayer|tiene|marca|va|por|con|otros|hizo|trabajo)\b/g, ' '), machines);

/** Lo que acompaña a una cifra sin contar nada nuevo: «salió 180 mil en total», «iba por las 6352». */
const AROUND = /\b(me|nos|que|sali[oe]|costo|pague|pagamos|gaste|gastamos|gasto|cobro|cobraron|son|fueron|unos|como|factura|total|importe|todo|y|ya|iba|tenia|horometro|cuentahoras|reloj|repuestos|mano de obra|materiales|flete|iva)\b/g;
/** «6352 horas», «salió 180 mil», «200 litros»: solo cifras, que completan lo que se venía contando. */
const onlyFigures = (t: string, rest: string, machines: ReaderMachine[]): boolean => /\d/.test(t) && justNames(rest.replace(AROUND, ' '), machines);

/**
 * Un número suelto cerca de la última lectura es el horómetro: «puma 6130», «…a las 6130», «…, 6130».
 * Si la frase ya cuenta otra cosa, tiene que estar donde se dicen las horas: «rodamiento 6205» no es una lectura.
 * En `rest` ya están tapadas las cifras que eran otra cosa. `ask`: si es redonda, puede ser lo que costó (ver unclearFigure).
 */
function looseReading(t: string, rest: string, m: ReaderMachine, strict: boolean, ask: boolean): number | null {
  const own = nameWords(m), km = inKm(m), at = km ? /\b(marca|tiene|tenia|con)\s+$/ : /\b(a las|en las|va por|marca)\s+$/;
  for (const g of rest.matchAll(/(^|[^\w.,/-])(\d+(?:[.,]\d+)*)(?![\w/-])/g)) {
    const v = parseNumber(g[2]!), before = t.slice(0, g.index + g[1]!.length), after = t.slice(g.index + g[0].length);
    // «A las 6800» se toma aunque esté lejos de la última: si no es creíble, la app lo pregunta.
    const explicit = v > (km ? 1000 : 100) && at.test(before) && !/^\s*(mil|rpm|vueltas|revoluciones|km|kilometros|hect?areas|has)\b/.test(after) && (!km || standsAlone(after));
    if (!(nearReading(v, m) || explicit) || isName(g[2]!, own) || (ask && !explicit && v % 1e3 === 0)) continue;
    if (!strict) return v;
    const said = /(^|[,;])\s*$/.test(before) || own.has(lastWord(before))
      || /\b(con|hoy|ya|tiene|litros|lts|mil|pesos|lucas)\s+$/.test(before)
      || (v > 2000 && /\b(service|aceite|engrase|gas ?oil)\s+$/.test(before)); // «service 500» es cuál, no cuándo
    if (explicit || (said && /^\s*(?:$|[,;])/.test(after))) return v;
  }
  return null;
}

// ---------- La frase completa ----------

type Span = [number, number];
/** Acá empieza a contarse otra cosa, aunque no haya coma ni «y»: «…180 mil pesos | le cargué 150 litros al T7». */
const DEED = new RegExp('\\s(?=(?:(?:le|les|lo|la|los|las|me|nos|ya|hoy|ayer)\\s+)*(?:(?:puse|pusimos)\\s+\\d|(?:cargue|cargamos|cambie|cambiamos|engrase|engrasamos|hice|hicimos|arregle|arreglamos|repare|reparamos'
  + '|revise|revisamos|limpie|limpiamos|compre|compramos|ajuste|ajustamos|complete|completamos|llene|llenamos|eche|echamos|agregue|agregamos|saque|sacamos|lleve|llevamos|lave|lavamos|soplete|sopleteamos'
  + '|instale|instalamos|coloque|colocamos|renove|renovamos|solde|soldamos|tape|tapamos)\\b))', 'g');
/** Con esto no termina nada: se corta antes. */
const DANGLING = /\s(?:y|e|pero|ademas|tambien|despues|luego|le|les|lo|la|los|las|me|nos|ya|hoy|ayer)$/;
const cutsIn = (t: string, ...where: RegExp[]): number[] => where.flatMap((r) => [...t.matchAll(r)].map((x) => x.index)).filter((at) => !DANGLING.test(t.slice(0, at)));
const CONNECTOR = /\s(?:y|e|pero|ademas|tambien|despues|luego)(?=\s)/g, CONNECTOR_NEXT = new RegExp(CONNECTOR.source), CONNECTOR_FIRST = /^\s*(?:y|e|pero|ademas|tambien|despues|luego)(?=\s)/;

interface Group {
  from: number; to: number; type: LogType | null; ids: string[]; also: string[][]; a: Amounts; nameOnly: boolean;
  /** Cuándo pasó, si lo dice. */
  when: DateSaid | null;
  /** La fecha abre lo que se cuenta: «Ayer se rompió la correa». */
  opens: boolean;
  /** «…y al Puma»: repite el trabajo de este otro. */
  like?: Group;
  /** «…y la cambié»: es el arreglo de esta falla. */
  fixes?: Group;
}

/** «…, 200 al Puma», «…y al Puma a las 6130»: lo mismo que a la máquina anterior, con sus propias cifras. */
function repeats(prev: Group, t: string, a: Amounts, type: LogType | null, figure: number | null, machines: ReaderMachine[]): boolean {
  // «Trabajó 10» suelto es «anduvo de diez»; después de «trabajó 8 horas», son horas.
  if ((type && type !== 'horas' && !(type === 'nota' && prev.a.worked != null)) || !justNames(a.rest, machines)) return false;
  if (prev.type === 'comb' && figure != null && figure <= 3000) { a.liters = figure; return true; }
  if (prev.a.worked != null) {
    const h = figure ?? parseNumber(/(\d[\d.,]*)\s*(?:horas?|hrs?|hs?)(?![a-z0-9])/.exec(t)?.[1] ?? '');
    if (h > 0 && h <= METER.h.most) { a.worked = h; a.reading = null; return true; }
  }
  if (prev.a.ran != null && (a.ran != null || (figure != null && figure <= METER.km.most))) { a.ran ??= figure; return true; }
  return prev.type === 'mant' && /^\s*(al?|en)\s/.test(t);
}

/** Lo que se cuenta, sin la fecha del principio: «Hoy sopleteamos el radiador». */
const afterDate = (t: string): string => t.replace(/^(\s*)hoy(?=\s)/, '$1   ');
/** «Cambié la correa que se rompió el lunes»: esa fecha es la de la rotura, y no de lo que se cuenta. */
const BROKE = /\bque (?:(?:se|me|le|nos|ya) )*(?:habian? |estaban? )?(?:romp|rot|pinch|quebr|cort|sali|solt|fall|fund|part|gast|perd|qued|cay|trab)[a-z]*/;
/** ¿Le faltaba esta cifra a lo que se venía contando? */
const lacks = (g: Group, a: Amounts): boolean =>
  a.liters != null ? g.a.liters == null && (g.type === 'comb' || g.nameOnly)
    : a.cost != null ? g.a.cost == null && g.type !== 'horas'
      : a.worked != null || a.ran != null ? (g.a.worked ?? g.a.ran) == null : (g.a.reading ?? g.a.km) == null;

const add = (x: number | null, y: number | null) => (x == null ? y : y == null ? x : x + y);

/** Mensajes copiados de WhatsApp: «[20/12/2026, 15:30] José: se rompió la manguera». Queda la fecha, y se va quién lo mandó. */
const CHAT = /^\s*\[?(?:\d{1,2}:\d\d(?::\d\d)?(?:\s?[ap]\.?\s?m\.?)?,\s*)?(\d{1,2}\/\d{1,2}(?:\/(?:\d{4}|\d\d))?)(?:,?\s+\d{1,2}:\d\d(?::\d\d)?(?:\s?[ap]\.?\s?m\.?)?)?\]?\s*(?:-\s*)?[^:\n]{1,40}:\s+/gim;

export function readPhrase(input: string, machines: ReaderMachine[], selected: string | null = null, now = new Date()): ReadResult {
  let original = input.normalize('NFC').replace(CHAT, (all, day: string) => (/\]| - |\d:\d\d/.test(all) ? `el ${day} ` : all)).trim();
  if (plain(original).length !== original.length) original = plain(original);
  const names = allNames(machines);
  original = mend(bare(original), machines, names);
  let p = spokenNumbers(plain(original)); // antes de cortar: «treinta y cinco» es un solo número

  // Las fechas se leen primero. En su lugar queda «hoy», que el resto del lector ya sabe saltear: «el lunes 21» no es una cifra ni un modelo.
  const found = datesIn(p, now, names).filter((x) => x.date), dates = /[a-z0-9]/.test(blank(p, found)) ? found : [];
  const said = p;
  for (const x of dates) p = p.slice(0, x.from) + 'hoy'.padEnd(x.to - x.from) + p.slice(x.to);
  const datesOf = (from: number, to: number): DateSaid[] => dates.filter((x) => x.from >= from && x.to <= to);

  // Si se habla de gastar se decide con la frase entera: el monto suele quedar solo en su fragmento.
  const whole = amounts(p, { ...anyOf(machines, names), trip: TRIP.test(p) }), named = mentioned(whole.rest, machines), pickups = machines.filter(inKm).map((m) => m.id);
  const known = named.length ? named : selected ? [selected] : machines.length === 1 ? [machines[0]!.id] : whole.km != null || whole.ran != null ? pickups : [];
  const about = known.length ? machines.filter((m) => known.includes(m.id)) : machines, vehicle = VEHICLE.test(p) && !about.some(inKm);
  if (about.some(inKm)) p = thousands(p);
  const ctx: Context = {
    about, names, known: known.length > 0, paid: PAID.test(p) || FILLED.test(p) || whole.km != null, trip: TRIP.test(p),
    spends: (isWork(p) || BUYING.test(p) || FUEL.test(p) || PAID.test(p) || (whole.liters != null && FILL.test(p))) && !PENDING.test(p) && !vehicle && !(known.length && about.some((m) => m.category === 'Otra')),
  };

  const look = (t: string) => {
    const a = amounts(t, ctx);
    let ids = mentioned(a.rest, machines);
    // Los kilómetros son de una camioneta, aunque no se la nombre.
    if (!ids.length && !selected && (a.km != null || a.ran != null)) { const own = pickups.filter((id) => about.some((m) => m.id === id)); ids = own.length || a.km == null ? own : pickups; }
    const mine = ids.length ? machines.filter((m) => ids.includes(m.id)) : about;
    // Y en una camioneta las horas no cuentan: «estuvo 3 horas en el taller». Como «llevé el 6155 30 km» en un tractor.
    if (!mine.some(inKm)) a.km = a.ran = null;
    else if (mine.every(inKm)) a.reading = a.worked = null;
    const figure = loneFigure(t, a.rest, ctx.names, mine), says = afterDate(t);
    let type = typeOf(says, a);
    if (a.cost != null && a.liters == null && FILLED.test(t) && onlyNames(a.rest.replace(FILL, ' ').replace(/\b(les?|unos|como|hoy|ayer|ya)\b/g, ' '), machines)) type = 'comb';
    // «Cargué 180 al 6155», «gasoil: 180»: son litros, aunque no lo diga.
    const fuel = type === 'comb' || (!type && (FUEL.test(t) || (guess(says, a) === 'comb' && mine.every(hasEngine))));
    if (fuel && a.liters == null && figure != null && figure >= 5 && figure <= 3000) { a.liters = figure; type = 'comb'; }
    return { a, ids, type, figure };
  };

  // 1. Se corta en fragmentos: por puntos y comas, después donde aparece otra máquina, y al final por conectores.
  const pieces = ([from, to]: Span, separator: RegExp): Span[] => {
    const out: Span[] = [];
    let start = from;
    for (const x of p.slice(from, to).matchAll(separator)) { out.push([start, from + x.index]); start = from + x.index + x[0].length; }
    return [...out, [start, to]];
  };
  // El dictado no pone comas: «el Puma pierde aceite el Massey no arranca» son dos cosas. Se corta si las dos partes dicen algo.
  const says = (t: string) => {
    const { a, type, figure } = look(t);
    return !!type || (justNames(a.rest, machines) && (figure != null || [...t.matchAll(LOOSE)].filter((x) => !isName(x[2]!, ctx.names)).length === 1));
  };
  /** Dónde empieza lo que nombra a una máquina, con su «al» o «el». */
  const startOf = (t: string, x: Mention): number => t.slice(0, x.from).replace(/(?:\b(?:a|al|de|del|en|el|la|los|las)\s+)+$/, '').length;
  const nextMachine = (t: string): number | null => {
    const found = mentionsIn(amounts(t, ctx).rest, machines), article = (x: Mention) => new RegExp(`^${ARTICLE}\\b`).exec(t.slice(x.from))?.[0] ?? lastWord(t.slice(0, x.from));
    for (const [k, b] of found.entries()) {
      const a = found[k - 1];
      if (!a || !apart(a, b)) continue;
      const before = startOf(t, b);
      const joints = cutsIn(t.slice(0, before), CONNECTOR, DEED).filter((x) => x >= a.to).sort((x, y) => y - x), rest = CONNECTOR_NEXT.exec(t.slice(b.to));
      const end = rest ? b.to + rest.index : t.length;
      // «…no arranca y le cambié el aceite al Puma a las 6200»: el arreglo es del Puma, no solo las horas.
      const tail = t.slice(before, end), owns = /^\s*al?\b/.test(tail) && onlyFigures(tail, amounts(tail, ctx).rest, machines) ? joints.filter((x) => look(t.slice(x, before).replace(CONNECTOR_FIRST, '')).type) : [];
      // El corte más cercano a la otra máquina que deje algo dicho de los dos lados.
      for (const cut of [...owns, before, ...joints, a.to]) if (cut >= a.to && says(t.slice(0, cut)) && says(t.slice(cut, end).replace(CONNECTOR_FIRST, ''))) return cut;
      // «Engrasé el 6155 el Puma y el Massey»: una lista.
      if (!t.slice(a.to, before).trim() && article(a) === article(b) && says(t.slice(0, a.to)) && onlyNames(t.slice(a.to).split(CONNECTOR)[0]!, machines)) return a.to;
    }
    return null;
  };
  const clauses = pieces([0, p.length], /[.;!?]+(?=\s|$)|,(?=\s|$)|\n+/g);
  for (let k = 0; k < clauses.length; k++) {
    const [from, to] = clauses[k]!, cut = nextMachine(p.slice(from, to));
    if (cut != null) clauses.splice(k, 1, [from, from + cut], [from + cut, to]);
  }
  // «Se rompió el lunes la cambiamos ayer»: dos fechas son dos cosas, si las dos partes dicen algo. «Cambié ayer la correa que se rompió el lunes», no.
  for (let k = 0; k < clauses.length; k++) {
    const [from, to] = clauses[k]!, t = p.slice(from, to), [a, b] = datesOf(from, to);
    if (!a || !b || sameDay(a, b) || CONNECTOR_NEXT.test(t.slice(a.to - from, b.from - from)) || /\bque\b/.test(t.slice(a.to - from, b.from - from))) continue;
    const cut = [...cutsIn(t, DEED).filter((x) => x > a.to - from && x < b.from - from), b.from - from, a.to - from].find((x) => says(t.slice(0, x)) && says(t.slice(x)));
    if (cut) clauses.splice(k, 1, [from, from + cut], [from + cut, to]);
  }
  /** «Al 6155 le cargué 180 litros» empieza otro tema. «El 6155 quedó joya» cierra lo que se venía contando. */
  const opens = (t: string): boolean => {
    const x = mentionsIn(amounts(t, ctx).rest, machines)[0];
    return !!x && !t.slice(0, startOf(t, x)).replace(/\b(hoy|ayer|ahora|recien|para)\b/g, '').trim() && (says(t) || look(t).a.cost != null) && !/\bqued(o|aron)\b/.test(t);
  };
  /** «…, 6352 horas al 6155 le cargué 180», «…, 6352 horas le cargué 180 al 6155»: la cifra del principio va aparte. */
  const afterFigure = (t: string): number => {
    const x = mentionsIn(amounts(t, ctx).rest, machines)[0];
    if (!x) return 0;
    return [startOf(t, x), ...cutsIn(t, DEED).filter((at) => at <= x.from)].find((at) => {
      const head = t.slice(0, at), next = at ? look(t.slice(at)).type : null;
      return next && next !== 'horas' && onlyFigures(head, amounts(head, ctx).rest, machines);
    }) ?? 0;
  };
  // «Cambié aceite y filtros al Puma»: si la oración nombra una sola máquina, vale también para lo que va antes del «y».
  // Pero en «…, 6352 horas y al 6155 le cargué 180», lo de antes del «y» (`before`) no es del 6155.
  const cuts = clauses.flatMap((c) => {
    const { rest } = amounts(p.slice(...c), ctx), whose = twoMachines(mentionsIn(rest, machines)) ? [] : mentioned(rest, machines);
    const parts = pieces(c, CONNECTOR).flatMap(([from, to]): Span[] => { const cut = afterFigure(p.slice(from, to)); return cut ? [[from, from + cut], [from + cut, to]] : [[from, to]]; });
    const other = parts.findIndex((x) => opens(p.slice(...x)));
    return parts.map(([from, to], k) => ({ from, to, whose, before: k < other && parts[k + 1]![0] > to }));
  });
  // «…, ayer vino el mecánico y la cambió»: quién vino es parte de lo que hizo, y no de la rotura.
  for (let k = 0; k + 1 < cuts.length; k++) {
    const { from, to } = cuts[k]!, next = cuts[k + 1]!;
    if (visits(p.slice(from, to)) && typeOf(p.slice(from, next.to), NOTHING) === 'mant') cuts.splice(k, 2, { ...next, from });
  }
  // Con una máquina elegida, «pierde aceite y al 6155 le cargué 180»: lo primero es de la elegida.
  const first = selected ? cuts.findIndex(({ from, to }) => look(p.slice(from, to)).ids.length) : -1;
  const lead = first > 0 && opens(p.slice(cuts[first]!.from, cuts[first]!.to)) ? first : 0;
  /** Cuánto le falta a su última lectura para llegar a esta. Infinito: no puede ser la suya, o está lejos. */
  const gap = (v: number, ids: string[]): number => Math.min(...machines.filter((m) => ids.includes(m.id)).map((m) => (nearReading(v, m) ? v - m.hours : Infinity)));

  // 2. Los fragmentos que hablan de lo mismo se juntan en un hecho.
  const groups: Group[] = [];
  let g: Group | null = null;
  /** ¿Este fragmento, que no nombra máquina, sigue con la anterior y no con la que se nombra después? */
  const goesBack = (prev: Group, t: string, a: Amounts, whose: string[], before: boolean): boolean => {
    if (!prev.ids.length || !whose.length || whose.some((k) => prev.ids.includes(k))) return false;
    const figures = onlyFigures(t, a.rest, machines);
    if (!before && !(figures && lacks(prev, a))) return false;
    const loose = figures && a.liters == null ? [...a.rest.matchAll(LOOSE)] : [], v = a.reading ?? a.km ?? (loose.length === 1 ? parseNumber(loose[0]![2]!) : null);
    if (v == null || gap(v, whose) === Infinity) return true;
    // El horómetro no vuelve atrás: si solo puede ser de la otra máquina, es de esa. Y sin un «y» que las separe, de la más cercana.
    return before ? machines.some((m) => prev.ids.includes(m.id) && v >= m.hours && (inKm(m) || v < 5e4)) : gap(v, prev.ids) <= gap(v, whose);
  };
  /** «Ayer, …»: la fecha quedó sola, y es de lo que sigue. */
  let carry: DateSaid | null = null;
  for (const [k, { from, to, whose, before }] of cuts.entries()) {
    const t = p.slice(from, to), own = datesOf(from, to);
    if (!/[a-z0-9]/.test(t)) continue;
    if (own.length && !/[a-z0-9]/.test(t.replace(/\bhoy\b/g, ''))) {
      if (g && !(g as Group).when) (g as Group).when = own[0]!; else carry = own[0]!;
      continue;
    }
    const { a, ids: named, type, figure } = look(t), last = groups.at(-1);
    // «Cargué gasoil al 6155, 200»: son los litros.
    if (last?.type === 'comb' && last.a.liters == null && a.liters == null && figure != null && figure >= 5 && figure <= 3000 && onlyFigures(t, a.rest, machines)) a.liters = figure;
    const ids = named.length ? named : k < lead ? [selected!] : last && goesBack(last, t, a, whose, before) ? last.ids : whose;
    const empty = !type && a.cost == null, nameOnly = empty && onlyNames(t.replace(/\bhoy\b/g, '   '), machines);
    const mine = own.find((x) => type !== 'mant' || !BROKE.test(p.slice(from, x.from))) ?? null, when: DateSaid | null = mine ?? carry;
    const opens = mine ? !/[a-z0-9]/.test(p.slice(from, mine.from).replace(CONNECTOR_FIRST, '')) : carry != null;
    carry = null;
    const open = (use: string[], x: Partial<Group> = {}) => { g = { from, to, type: x.like ? x.like.type : type, ids: use, also: [], a, nameOnly, when, opens, ...x }; groups.push(g); };
    if (!g) { open(ids); continue; }
    const prev: Group = g;
    const common = ids.filter((k) => prev.ids.includes(k));
    if (ids.length && prev.ids.length && !common.length) { // otra máquina
      if (nameOnly && prev.type && when && prev.when && !sameDay(when, prev.when)) open(ids, { like: prev.like ?? prev });
      else if (nameOnly) { prev.also.push(ids); prev.to = to; prev.when ??= when; }
      else if (prev.nameOnly) Object.assign(prev, { also: [...prev.also, ids], type, a, to, nameOnly: false, when: prev.when ?? when });
      else open(ids, repeats(prev, t, a, type, figure, machines) ? { like: prev.like ?? prev } : {});
      continue;
    }
    const same = common.length ? common : ids.length ? ids : prev.ids;
    // «…y la cambié»: la rotura y el arreglo son dos cosas, cada una con su fecha.
    if (prev.type === 'falla' && (type === 'mant' || !type) && fixesIt(afterDate(t), p.slice(prev.from, prev.to), !type)) { open(same, { type: 'mant', also: prev.also, fixes: prev }); continue; }
    // «Cargué 200 litros el lunes y 180 el jueves», «trabajó 8 horas ayer y hoy 10»: otro día es otra cosa.
    if (when && prev.type && (prev.when ? !sameDay(when, prev.when) : opens)) {
      const again = repeats(prev, t, a, type, figure, machines);
      if (again || type) { open(same, again || (type === prev.type && justNames(a.rest, machines)) ? { like: prev.like ?? prev } : {}); continue; }
    }
    if (!type || !prev.type || type === prev.type || type === 'horas' || prev.type === 'horas' || (prev.type === 'falla' && type === 'pend')) {
      prev.to = to;
      prev.nameOnly = prev.nameOnly && nameOnly;
      // «No arranca, ayer andaba bien»: la fecha es de lo otro, y queda en el texto.
      if (!prev.when && !(prev.type && !type && opens && !onlyFigures(t, a.rest, machines))) Object.assign(prev, { when, opens: opens && !prev.type });
      prev.type = !prev.type || (prev.type === 'horas' && type) ? type ?? prev.type : prev.type;
      prev.ids = common.length ? common : prev.ids.length ? prev.ids : ids;
      const sameCurrency = prev.a.cost == null || a.cost == null || prev.a.currency === a.currency;
      prev.a = {
        reading: Math.max(prev.a.reading ?? 0, a.reading ?? 0) || null,
        worked: add(prev.a.worked, a.worked),
        km: Math.max(prev.a.km ?? 0, a.km ?? 0) || null,
        ran: add(prev.a.ran, a.ran),
        liters: add(prev.a.liters, a.liters),
        cost: sameCurrency ? add(prev.a.cost, a.cost) : prev.a.cost,
        currency: prev.a.cost == null ? a.currency : prev.a.currency,
        rest: '',
      };
    } else open(same);
  }
  // Una fecha vale para lo que se cuenta después, hasta la próxima. Lo de antes es del mismo día si la fecha lo cierra («… y engrasé ayer»), y de ahora si abre otra cosa («…. Ayer se rompió»).
  const dated = groups.findIndex((x) => x.when);
  for (const [k, x] of groups.entries()) x.when ??= k > dated ? groups[k - 1]?.when ?? null : groups[dated]!.opens ? null : groups[dated]!.when;
  // Nada se arregla antes de romperse.
  for (const x of groups) if (x.fixes && x.when && !x.fixes.when) x.fixes.when = x.when;

  // 3. Cada hecho, por cada máquina que nombra. Si el mensaje nombra una sola, vale para todos.
  const single = [...new Set(groups.filter((x) => x.ids.length === 1 && !x.also.length).map((x) => x.ids[0]!))];
  const titles = new Map<Group, string>();
  const events = groups.flatMap((x) => [x.ids, ...x.also].map((found): ReadEvent => {
    const text = p.slice(x.from, x.to), several = x.also.length > 0;
    const ids = !found.length && single.length === 1 ? single : found;
    const machine_id = ids.length === 1 ? ids[0]!
      : selected && (!ids.length || ids.includes(selected)) ? selected
      : machines.length === 1 ? machines[0]!.id : null;
    const m = machines.find((z) => z.id === machine_id) ?? null, km = m ? inKm(m) : x.a.km != null || x.a.ran != null;
    // «Al Puma le cambié el aceite, 95 mil, y pinchó la Hilux»: sabiendo de cuál es, ya se sabe que es plata.
    const told = amounts(text, m && about.some(inKm) ? { ...ctx, about: [m], known: true } : ctx), { rest } = told;
    let { type } = x, { liters, cost, currency } = x.a, reading = km ? x.a.km : x.a.reading, worked = km ? x.a.ran : x.a.worked, doubt = false;
    if (cost == null && about.some(inKm)) ({ cost, currency } = told);
    if (SOLD.test(text)) cost = null;
    if (type === 'pend' && [...text.matchAll(DUE)].some((g) => parseNumber(g[1]!) * scale(g[2]) === reading)) reading = null;
    if (m && reading == null && type !== 'pend') {
      reading = looseReading(text, rest, m, type != null, km && ctx.spends && cost == null);
      if (!type && reading != null) type = 'horas';
    }
    const figure = !type && m && hasEngine(m) && justNames(rest, machines) ? loneFigure(text, rest, ctx.names, [m]) : null;
    if (m && figure != null) { // Solo la máquina y una cifra: «Valtra 2350», «Puma 200», «Hilux 60». Falla no es.
      type = 'horas';
      if (km ? figure > METER.km.most || (figure > 1000 && !m.hours) : figure > 1000 || (figure > 24 && figure > m.hours)) reading = figure;
      else if (km ? figure > 100 : figure <= 24) worked = figure;
      else { type = 'comb'; liters = figure; }
      doubt = km ? reading == null : figure <= 1000;
    }
    // «El 6155 hizo 20 km», «trabajamos 5 horas con la camioneta»: no se suma, queda contado.
    if (!type && m && (km ? told.reading ?? told.worked : told.km ?? told.ran) != null) type = 'nota';
    if (!type) { type = guess(afterDate(text), x.a); doubt = true; }
    // La fecha se ve aparte. Si es para adelante, o es otra, queda escrita.
    const title = (from: number) => {
      const all = datesOf(from, x.to), out = all.filter((d) => x.when && type !== 'pend' && !d.rough && (sameDay(d, x.when) || (d.to <= x.from && x.fixes?.when && sameDay(d, x.fixes.when))) && !/^\s+(?:al?|hasta)\s+(?:el\s+)?hoy\b/.test(p.slice(d.to)));
      const text = all.reduce((r, d) => (out.includes(d) ? r : r.slice(0, d.from) + said.slice(d.from, d.to) + r.slice(d.to)), p).slice(from, x.to);
      return titleOf(...undated(original.slice(from, x.to), text, out.map((d) => ({ from: d.from - from, to: d.to - from }))), several ? null : m, { ...x.a, cost, currency, reading, worked: type === 'horas' ? worked : null });
    };
    const own = title(x.from), load = km ? 'Carga de combustible' : 'Carga de gasoil';
    // «Le puse 40 mil a la Hilux»: sin la plata ni la máquina queda «Le puse».
    // «Engrasé el Puma y hoy el 6155»: del título del otro, solo lo que se hizo.
    const again = () => { const one = titles.get(x.like!), at = one ? mentionsIn(plain(one), machines)[0] : null; return at && one!.length === plain(one!).length ? one!.slice(0, startOf(plain(one!), at)).trim() || one : one; };
    const named = type === 'comb' && (x.like || /^(les? )?[a-z]+$/.test(plain(own))) ? load : x.like && type === 'horas' ? METER[km ? 'km' : 'h'].worked : (x.like && again()) ?? own;
    titles.set(x, named);
    return {
      machine_id, candidates: machine_id ? [] : ids, type, title: named,
      severity: type === 'falla' ? severityOf(text) : null,
      // «500 litros entre el Puma y el Massey»: no se sabe cuánto a cada una, no se inventa.
      reading: several ? null : reading,
      worked: several || type === 'mant' ? null : worked, // en un arreglo son horas de mano de obra
      liters: several ? null : liters,
      cost: several ? null : cost,
      currency,
      doubt,
      when: type === 'pend' ? null : x.when?.date ?? null,
      fixes: x.fixes ? title(x.fixes.from) : null,
    };
  }));
  const clear = original.length <= 160 && events.length > 0 && events.every((v) => v.machine_id && !v.doubt)
    && (events.length === 1 || (events.length === 2 && events[1]!.fixes != null) || events.every((v) => v.type === 'horas' || (v.type === 'comb' && v.liters != null)));
  return { events, clear, when: events.find((v) => v.when)?.when ?? null, rough: groups.some((x) => x.when?.rough && x.type !== 'pend') };
}

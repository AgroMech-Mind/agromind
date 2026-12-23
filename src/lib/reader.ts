/**
 * Lector de frases: convierte lo que alguien dice o escribe en eventos.
 * No usa IA ni conexión: corre en el teléfono, sin señal.
 *
 * Prefiere preguntar antes que adivinar: si no reconoce qué pasó propone lo más probable y marca `doubt`,
 * y si no sabe de qué máquina se habla deja `machine_id` en null con las candidatas.
 */
import { WITHOUT_METER, type Currency, type LogType, type Machine } from './types';
import { capitalize, parseNumber, plain, spokenNumbers, words } from './text';

export type ReaderMachine = Pick<Machine, 'id' | 'category' | 'brand' | 'model' | 'nickname' | 'internal_code' | 'hours'>;

export interface ReadEvent {
  machine_id: string | null;
  /** Si no se sabe la máquina, cuáles podrían ser (vacío: cualquiera). */
  candidates: string[];
  type: LogType;
  title: string;
  severity: number | null;
  /** Lectura del horómetro. */
  reading: number | null;
  /** Horas trabajadas que se suman. */
  worked: number | null;
  liters: number | null;
  cost: number | null;
  currency: Currency;
  /** El tipo es una suposición: hay que confirmarlo. */
  doubt: boolean;
}
export interface ReadResult {
  events: ReadEvent[];
  /** El resultado es claro: no hace falta la IA ni preguntar nada. */
  clear: boolean;
  /** Cuándo pasó, si lo dice («ayer», «hace tres días»). */
  when: Date | null;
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
  Acoplado: ['acoplado'],
};
const ALL_CATEGORY_WORDS = Object.values(CATEGORY_WORDS).flat();

/** Cómo se dicen las marcas en el campo. */
const BRAND_ALIAS: Record<string, string> = {
  deere: 'john|jhon|jon|deere|deer|jd', holland: 'holland|nh', massey: 'massey|masey|masei|mf', case: 'case|keis',
  valtra: 'valtra|baltra', deutz: 'deutz|deuz', jacto: 'jacto|yacto',
};
const BRAND_NOISE = new Set(['generica', 'new', 'don', 'sin', 'marca']);

interface Matcher { score(t: string): number }
const matchers = new WeakMap<ReaderMachine, Matcher>();

function matcher(m: ReaderMachine): Matcher {
  const cached = matchers.get(m);
  if (cached) return cached;
  const rx = (re: string) => new RegExp(`(?:^|[^a-z0-9])(?:${re})(?![a-z0-9])`);
  const category = (CATEGORY_WORDS[m.category] ?? []).join('|');
  const strong: [RegExp, number][] = [], weak: RegExp[] = [], short: [RegExp, RegExp][] = [];

  const nick = words(m.nickname ?? '').filter((w) => !['el', 'la', 'los', 'las'].includes(w));
  if (nick.length && nick.join('').length > 2) strong.push([rx(nick.join('[\\s-]+')), 7]);

  const code = plain(m.internal_code ?? '').match(/[a-z]+|\d+/g) ?? [];
  const codeNumber = code.filter((x) => /\d/.test(x)).pop();
  if (code.length > 1) strong.push([rx(code.map((x) => (/\d/.test(x) ? `0*${Number(x)}` : x)).join('[\\s-]*')), 6]);
  else if (code.length === 1 && !codeNumber && code[0]!.length > 2) strong.push([rx(code[0]!), 6]);
  if (codeNumber) strong.push([rx(`(?:${category ? `${category}|` : ''}interno|maquina)\\s+(?:numero |nro\\.? |n )?0*${Number(codeNumber)}`), 5]);

  const brandWords = words(m.brand).filter((w) => w.length > 2 && !BRAND_NOISE.has(w));
  const brand = brandWords.length ? rx(brandWords.map((w) => BRAND_ALIAS[w] ?? w).join('|')) : null;

  for (const w of words(m.model)) {
    if (ALL_CATEGORY_WORDS.includes(w)) continue;
    const digitsFirst = /^(\d{3,})([a-z]+)$/.exec(w), lettersFirst = /^([a-z]+)(\d+)$/.exec(w);
    if (digitsFirst) weak.push(rx(`${digitsFirst[1]}(?:\\s?${digitsFirst[2]})?`));
    else if (lettersFirst) weak.push(rx(`${lettersFirst[1]}\\s?${lettersFirst[2]}`));
    else if (/^\d{1,3}$/.test(w)) short.push([rx(`(?:el|la|al|del)\\s+${w}`), rx(w)]);
    else if (w.length > 3) weak.push(rx(w));
  }
  const cat = category ? rx(category) : null;

  const result: Matcher = {
    score(t) {
      let points = 0, model = 0, loose = 0;
      for (const [re, p] of strong) if (re.test(t)) points += p;
      for (const re of weak) if (re.test(t)) model += 3;
      for (const [withArticle, bare] of short) if (withArticle.test(t)) model += 3; else if (bare.test(t)) loose++;
      const named = brand?.test(t) ?? false;
      return points + model + (named ? 2 : 0) + (model || named ? loose : 0) + (cat?.test(t) ? 1 : 0);
    },
  };
  matchers.set(m, result);
  return result;
}

/** Máquinas que nombra un texto: las de mayor puntaje. */
function mentioned(text: string, machines: ReaderMachine[]): string[] {
  const t = text.replace(/(^|[^a-z0-9])(\d{1,3})\.(\d{3})(?!\d)/g, '$1$2$3');
  const scores = machines.map((m) => matcher(m).score(t)), best = Math.max(0, ...scores);
  return best ? machines.filter((_, i) => scores[i] === best).map((m) => m.id) : [];
}

/** Qué máquinas podrían ser las de una frase que no alcanza para saberlo. Vacío: puede ser cualquiera. */
export const candidatesFor = (text: string, machines: ReaderMachine[]): string[] => mentioned(amounts(plain(text)).rest, machines);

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

interface Amounts { reading: number | null; worked: number | null; liters: number | null; cost: number | null; currency: Currency; rest: string }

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
}
const hasEngine = (m: ReaderMachine): boolean => !WITHOUT_METER.has(m.category);
/** «6130» en un tractor que iba por 6.120 es el horómetro. */
const nearReading = (v: number, m: ReaderMachine): boolean => m.hours > 0 && v >= m.hours && v <= m.hours + 500;

/** Delante de una cifra sin unidad: dice que es plata, o que es otra cosa («a las 20 mil», «service de 20 mil», «número 45000»). */
const PRICE = /\b(sali[oe]|costo|cuesta|pag(ue|amos|o)|gast(e|amos|o)|cobr(o|aron)|factura|total|importe)\s+(unos\s+|como\s+|de\s+|por\s+)?$/;
const NOT_PRICE = /\b(service|de|del|los|las|cada|tiene|tenia|con|marca|modelo|numero|nro|codigo|serie|parte|tel|telefono|celular|hace|faltan?)[\s.:#]*$/;
/** Detrás de una cifra sin unidad: si sigue otra palabra, cuenta otra cosa («20 mil hectáreas», «180 rollos»). */
const ALONE = /^\s*(?:$|[,;:)]|(?:y|en|entre|por|para|mas|todo|total|al?|el|la|los|las|hoy|ayer|(?:de|con) (?:repuestos|mano de obra|materiales|flete|iva|todo))\b)/;

const standsAlone = (after: string, names?: Set<string>): boolean => ALONE.test(after) || !!names?.has(/^\s*([a-z0-9]+)/.exec(after)?.[1] ?? '');

/** Saca horas, litros y plata, y los tapa en `rest` para que no se confundan con modelos. */
function amounts(text: string, ctx: Context | null = null): Amounts {
  const t = spokenNumbers(text);
  const a: Amounts = { reading: null, worked: null, liters: null, cost: null, currency: 'USD', rest: t };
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
  each(`(?:us\\$|u\\$s|u\\$d|usd)\\s*${NUM}${MULT}`, (g) => money(parseNumber(g[1]!) * scale(g[2]), 'USD'));
  each(`${START}${NUM}${MULT}\\s*(?:de\\s+)?(?:dolar(?:es)?|usd|us\\$|u\\$s|verdes)(?![a-z])`, (g) => money(parseNumber(g[2]!) * scale(g[3]), 'USD'));
  each(`\\$\\s*${NUM}${MULT}`, (g) => money(parseNumber(g[1]!) * scale(g[2]), 'ARS'));
  each(`${START}${NUM}${MULT}\\s*(?:de\\s+)?(?:pesos?|mangos)(?![a-z])`, (g) => money(parseNumber(g[2]!) * scale(g[3]), 'ARS'));
  each(`${START}${NUM}\\s*(?:palos?|millon(?:es)?)\\s+(\\d{5,6}|\\d{1,3}\\s*mil)(?![\\w])`, (g) => money(parseNumber(g[2]!) * 1e6 + parseNumber(g[3]!) * (/mil/.test(g[3]!) ? 1e3 : 1), 'ARS'));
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
    const n = parseNumber(g[2]!), v = g[3] ? n * 1e3 : n, before = t.slice(0, index + g[1]!.length);
    if (!standsAlone(t.slice(index + g[0]!.length), ctx?.names)) return false;
    // Sin «mil» ni punto de miles tiene que ser redonda: «filtro 84587» es un código.
    const looksPaid = v >= 2e4 && (g[3] || /\.\d{3}$/.test(g[2]!) || n % 1e3 === 0) && !NOT_PRICE.test(before);
    if (PRICE.test(before) ? v < 1e3 : !ctx?.spends || !looksPaid || ctx.about.some((m) => nearReading(v, m))) return false;
    money(v, 'ARS');
  });
  // Un precio por unidad no es el total: por litro se multiplica, lo demás no se inventa.
  if (a.cost != null && /(?:\b(?:el|por|x|cada)\s+|\/\s?)(?:litro|lt?)(?![a-z])/.test(t)) a.cost = a.liters ? Math.round(a.cost * a.liters * 100) / 100 : null;
  else if (/\b(?:cada un[oa]|la unidad|(?:la|por) hora)\b|\bc\/u/.test(t)) a.cost = null;
  return a;
}

// ---------- Qué pasó ----------

const PENDING = /\b(quedan? [\d.,]+ (horas?|hs|dias?) para|faltan? [\d.,]+ (horas?|hs|dias?) para|cambio [a-z ]*pendiente|hay que|habria que|(hace|haria) falta [a-z]+(ar|er|ir)|necesita|tengo que|tenemos que|toca|acordate|acordarme|recordar|pendiente|falta ([a-z]+(ar|er|ir)|grasa|service)|(esta|anda|quedo) para [a-z]+(ar|er|ir)(l[eao]s?)?|para (hacerle|cambiarle|hacer el)|(manana|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)) [a-z]+(ar|er|ir)(l[eao]s?)?)\b/;
const LEAK = /\b(pierd[a-z]*|perd(io|iendo|ida)|fugas?|gote[a-z]*|chorre[a-z]*|larg(a|ando) (aceite|agua|liquido|gas ?oil))\b/;
const FUEL = /\b(gas ?oil|combustible|nafta|diesel)\b/;
const FILL = /\b(re)?(carg[a-z]*|llen[a-z]*|ech[a-z]*|puse|pusimos|puso|pusieron|meti|metimos|metio|agregue|agregamos|complete|completamos)\b/;
const FLUID = /\b(aceite|refrigerante|agua|hidraulico|adblue|liquido|grasa)\b/;
const SUPPLY = /\b(caldo|producto|glifosato|herbicida|insecticida|fungicida|fertilizante|urea|semillas?|grano)\b/;
const MAINTENANCE = /\b(cambi(e|amos|aron|ado)|renov(e|amos|aron|o)|repus(e|o|imos|ieron)|soplete(e|amos|aron|o)|instal(e|amos|aron|o)|coloc(amos|aron|o)|coloque|mont(amos|aron)|aline(e|amos|aron|o|acion)|balance(e|amos|aron|o)|lav(e|amos|aron|ado)|lubri(que|camos|caron|co|cacion)|revis(e|amos|aron|ado)|cheque(e|amos|aron)|desarm(e|amos|aron)|enderec(e|zamos|zaron|zo)|enderezamos|emparch(e|amos|aron|o)|apret(e|amos|aron|o)|pint(e|amos|aron)|tir(e|amos|aron|o) grasa|rotacion de cubiertas|rot(e|amos|aron) las cubiertas|(hice|hicimos|hizo|hicieron) la (vtv|rto)|(le|se|les) (la |lo |las |los )?cambio|cambio (el|la|los|las)|cambio de (aceite|filtros?|correas?|cubiertas?|bateria|rejas|cuchillas)|engras[a-z]*|service|mantenimiento|arregl(e|amos|aron|o|ado)|repar(e|amos|aron|o|ado)|solucion[a-z]*|limpi(e|amos|aron|o|eza)|ajust(e|amos|aron|o)|reempla[a-z]*|sople|soplamos|calibr[a-z]*|regul(e|amos|aron|o)|purg[a-z]*|sold(e|amos|aron|o)|les? (hice|hicimos|hizo|hicieron) (el|la|los|las) (embragues?|motor|caja|frenos?|inyectores|bomba|tapa|juntas?|rulemanes|direccion|cubiertas?)|(puse|pusimos|puso)(?! en ))\b/;
const FAILURE = /\b(romp[a-z]*|rob(aron|ado|ada)|titil[a-z]*|golpete[a-z]*|desinfl[a-z]*|descalibr[a-z]*|desaline[a-z]*|cortocircuito|(muerta|descargada|agotada)|sin bateria|(consum|gast)(e|a|iendo|ando) (mucho |mucha |un poco de |demasiad[oa] )?(aceite|agua|gas ?oil|combustible|de mas)|entro agua|tira (para|a) (un|el|la) (costado|lado|derecha|izquierda)|(corta|moj[oa]|aplica|siembra|ata|tira|trabaja|frena|carga|anda|funciona) mal|faltan? (un|una|el|la|los|las|dos|tres|cuatro) [a-z]+|no (corta|ata|siembra|moja|marca|lee|agarra|cierra|abre|acelera|regula|quedan?)|se (me |le |nos )?(fue|vino|safo|zafo|pincho|corrio|bloqueo|clavo|recalento)|revent[a-z]*|fundi[a-z]*|tap(o|ada|ado|adas|ados)|clavad[oa]|ahog[a-z]*|agarrotad[oa]|flojo|floja|afloj[a-z]*|suelt[oa]|no da|no (quiso|quiere)|no larga|se (me |le |nos )?(salio|cayo|solto|trabo|corto|quedo|doblo|partio)|quedo sin|agua en el aceite|rot[oa]s?|rotura|quebr[a-z]*|partio|ruidos?|chirri[a-z]*|fall[a-z]*|no (me |se |le )?(arranc|and|funcion|levant|fren|carg|prend|enganch|tir|encend|enciend|gir|respond|baj|sub|dobl|entr)[a-z]*|anda (mal|raro)|humo|hume[a-z]*|(re)?cal[ie]*nt[a-z]*|temperatura|alarmas?|alerta|luz|testigos?|codigos?|error(es)?|pinch[a-z]*|parad[oa]|se (paro|planto|apag[a-z]*|cort[a-z]*|trabo|traba|solto|salio)|tirad[oa]|vibr[a-z]*|trabad[oa]|patin[a-z]*|desgast[a-z]*|gastad[oa]s?|fisur[a-z]*|golpe[a-z]*|choc(o|aron|amos|ado)|quem(o|a|ado|ada|aron)|olor|(sin|falta|poca|menos) (de )?(fuerza|potencia|presion|frenos?)|raro|tose|tosiendo|tiene juego)\b/;
const UNEVENTFUL = /\b((anda|anduvo|quedo|esta|funciona|trabajo|viene) (muy |todo |re |de )*(bien|perfect[oa]|joya|barbaro|10|diez|nuevo|impecable)|(ya )?(esta|quedo) andando|no se (uso|movio|trabajo)|(traj|llev|vend|prest|devolv|guard|estacion)[a-z]*(e|o|amos|imos|aron|eron)|dej(e|o|amos) (el|la|en)|(uso|use|usamos|usaron|manejo|maneje) (el|la)|estuvo en|quedo en (el|la) (galpon|campo|lote|casa|monte)|(fumig|sembr|cosech|ar|enfard|rastr|pulveriz)(amos|aron)|consum[a-z]* [\d.,]+ ?(litros|lts|l)|parad[oa]s? (por|x) [a-z ]*(lluvi|barro|agua|humedad)[a-z]*|compr(e|o|amos|aron)|pas(e|amos|o) a buscar|llegaron|hect?areas|has)\b/;
const BUYING = /\b(compr(e|o|amos|aron)|repuestos?|mano de obra|nuev[oa]s?)\b/;
/** En una camioneta o un camión, «180 mil» pueden ser kilómetros. */
const VEHICLE = /\b(camionetas?|camion(es)?|chatas?|pick ?up|hilux|ranger|amarok|km|kilometros?)\b/;
/** «…y la cambié»: el arreglo de la falla que se acaba de contar. */
const REPAIR = /^\s*(ya )?(la|lo|las|los|se la|se lo) |\b(arregl|repar|solucion)/;

function typeOf(t: string, a: Amounts): LogType | null {
  if (PENDING.test(t) || /^\s*(avisar|llamar|comprar|pedir|llevar|traer|mirar|revisar|ver|cambiar|arreglar|engrasar|hacer|buscar|encargar|reparar|limpiar|controlar)(l[eao]s?)?\b/.test(t)) return 'pend';
  if (LEAK.test(t) || /\b(le (erre|erramos)|(me|nos) equivo[a-z]*)\b/.test(t)) return 'falla';
  const mentionsPart = /\b(filtro|bomba|manguera|sensor|tapa|agua|consum|gast(a|ando)\b)/.test(t);
  const other = FLUID.test(t) || SUPPLY.test(t);
  if (!mentionsPart) {
    if (FUEL.test(t) && (FILL.test(t) || a.liters != null)) return 'comb';
    if (a.liters != null && !other) return 'comb';
    if ((/\btanques? llenos?\b/.test(t) || (FILL.test(t) && /\b(tanque|deposito)\b/.test(t))) && !other && !/\b(pulv|fumig)/.test(t)) return 'comb';
  }
  if (FILL.test(t) && FLUID.test(t) && !/\bno (me |se |le )?carg/.test(t)) return 'mant';
  if (MAINTENANCE.test(t)) return 'mant';
  if (FAILURE.test(t.replace(/parad[oa]s? (por|x) [a-z ]*(lluvi|barro|agua|humedad)[a-z]*/g, ''))) return 'falla';
  if (a.reading != null || a.worked != null) return 'horas';
  if (UNEVENTFUL.test(t) || (FILL.test(t) && SUPPLY.test(t))) return 'nota';
  return null;
}

/**
 * Lo más probable cuando ninguna palabra conocida lo dice. Queda marcado para confirmar.
 * «Le reapretamos las tuercas»: alguien le hizo algo a la máquina → mantenimiento.
 * El resto suele ser un problema, y conviene que se vea como falla abierta antes que perderse en una nota.
 */
function guess(t: string, a: Amounts): LogType {
  if (FUEL.test(t) || /^\s*(le )?(cargue|cargamos|llene|llenamos)\b/.test(t)) return 'comb';
  if (a.cost != null) return 'mant';
  if (/\bles? [a-z]{2,}(e|i|amos|imos|aron|ieron)\b/.test(t) && !/\bles? (falt|dobl|robo|choc)/.test(t)) return 'mant';
  if (/^\s*[a-z]{3,}(amos|imos)\b/.test(t)) return 'mant';
  if (/^\s*[a-z]{4,}e (el|la|los|las|un|una)\b/.test(t) && !/^\s*(encontre|note|escuche|pierde)\b/.test(t)) return 'mant';
  return 'falla';
}

const CRITICAL = /\b(no (me )?(arranc|and|funcion|fren)[a-z]*|no (quiso|quiere) arrancar|se (paro|planto|apag[a-z]*)|parad[oa]|tirad[oa]|sin frenos?|romp[a-z]*|quebr[a-z]*|fundi[a-z]*|clavad[oa]|no da arranque|agua en el aceite|fuego|incendi[a-z]*|recal[ie]*nt[a-z]*|temperatura)\b/;
const HIGH = /\b(pierd[a-z]*|perd[a-z]*|fugas?|larg(a|ando) (aceite|agua)|potencia|fuerza|presion|humo|hume[a-z]*|alarmas?|alerta|testigos?|luz|codigos?|vibr[a-z]*|patin[a-z]*|calient[a-z]*)\b/;
const MILD = /\b(leve|poco|poquito|apenas|detalle|menor|a veces|de a ratos)\b/;
export const severityOf = (text: string): number => {
  const t = plain(text);
  return Math.max(0, (CRITICAL.test(t) ? 3 : HIGH.test(t) ? 2 : 1) - (MILD.test(t) ? 1 : 0));
};

// ---------- Cuándo ----------

const DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha pasada que nombra el texto, o null si habla de ahora. */
export function readWhen(text: string, now: Date): Date | null {
  const t = spokenDays(plain(text));
  const back = (days: number) => { const d = new Date(now); d.setDate(d.getDate() - days); return d; };
  if (/\b(anteayer|antes de ayer|antier)\b/.test(t)) return back(2);
  if (/\b(ayer|anoche)\b/.test(t)) return back(1);
  let m = /\bhace (\d{1,3}) (dias?|semanas?|mes(?:es)?)\b/.exec(t);
  if (m) return back(Number(m[1]) * (m[2]!.startsWith('d') ? 1 : m[2]!.startsWith('s') ? 7 : 30));
  if (/\b(la semana pasada)\b/.test(t)) return back(7);
  m = /\bel (\d{1,2})(?:\/(\d{1,2})| de ([a-z]+))(?!\d)/.exec(t);
  if (m) {
    const day = Number(m[1]), month = m[2] ? Number(m[2]) - 1 : MONTHS.indexOf(m[3]!.replace('setiembre', 'septiembre'));
    if (day >= 1 && day <= 31 && month >= 0 && month < 12) {
      const d = new Date(now); d.setMonth(month, day);
      if (d.getMonth() !== month) return null;
      if (d > now) d.setFullYear(d.getFullYear() - 1);
      return d;
    }
  }
  m = new RegExp(`\\bel (?:${DAYS.join('|')})(?: pasado)?\\b`).exec(t);
  if (m) {
    const i = DAYS.findIndex((d) => m![0].includes(d)), diff = (now.getDay() - i + 7) % 7;
    return back(diff || 7);
  }
  return null;
}
const spokenDays = (t: string) => t.replace(/\bhace (un|una|dos|tres|cuatro|cinco|seis|siete|ocho|diez|quince) (?=dia|semana|mes)/g, (_, w: string) =>
  `hace ${({ un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, diez: 10, quince: 15 } as Record<string, number>)[w]} `);

// ---------- El título ----------

/** Las palabras con las que se puede nombrar a una máquina. */
function nameWords(m: ReaderMachine): Set<string> {
  const out = new Set<string>(['maquina', 'interno', ...(CATEGORY_WORDS[m.category] ?? [])]);
  for (const w of words(m.brand)) for (const x of [w, ...(BRAND_ALIAS[w] ?? '').split('|')]) if (x) out.add(x);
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

const UNIT_HOURS = '(?:horas?|hrs?|hs?)', COINS = '(?:pesos?|mangos|dolar(?:es)?|usd|us\\$|u\\$s|verdes)';
const READING_END = new RegExp(`(?:^|[\\s,;:-]+)(?:(?:a las|con|tiene|tenia|en|y|en las|va por(?: las)?|marca|hoy|ya|(?:el )?(?:horometro|cuentahoras|reloj)(?: en| marca)?)\\s+)*(\\d[\\d.,]*)\\s*${UNIT_HOURS}?$`);
const READING_START = new RegExp(`^\\s*(?:a las |con )?(\\d[\\d.,]*)\\s*${UNIT_HOURS}[\\s,;:-]+`);
const COST_END = new RegExp(`(?:^|[\\s,;:-]+)(?:(?:me|nos|que)\\s+)?(?:(?:sali[oe]|costo|pague|pagamos|gaste|gastamos|cobro|cobraron|por|en|a|y|son|fueron|un|una|gasto|factura|total|importe|de)\\s+(?:unos\\s+|como\\s+)?)*(?:us\\$|u\\$s|u\\$d|usd|\\$)?\\s*(\\d[\\d.,]*)\\s*(mil|lucas?|k|millon(?:es)?|palos?)?\\s*(?:de\\s+)?${COINS}?$`);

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
      const s = t.slice(i, j), reading = READING_END.exec(s), cost = COST_END.exec(s), first = READING_START.exec(s);
      if (a.reading != null && reading && parseNumber(reading[1]!) === a.reading) { j = i + reading.index; again = true; }
      else if (a.cost != null && cost && Math.abs(parseNumber(cost[1]!) * scale(cost[2]) - a.cost) < 0.01) { j = i + cost.index; again = true; }
      else if (a.reading != null && first && parseNumber(first[1]!) === a.reading) { i += first[0].length; again = true; }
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

/** Una cifra suelta: no es parte de una fecha, un código ni un decimal. */
const LOOSE = /(^|[^\w.,/-])(\d+(?:[.,]\d+)*)(?![\w/-])/g;
/** Lo que puede ir delante de una cantidad sin unidad. «En el lote 12» no entra. */
const LEADS = /(?:^|[,;:]|\b(?:gas ?oil|combustible|nafta|diesel|con|unos|como|otros|hizo|trabajo|tiene|marca|va|va por|carg[a-z]*|llen[a-z]*|ech[a-z]*|puse|pusimos|puso|pusieron|met[a-z]*|agreg[a-z]*))\s*$/;
const lastWord = (before: string): string => /([a-z0-9]+)\s*$/.exec(before)?.[1] ?? '';

/** La única cifra sin unidad de un fragmento: «200 al Puma», «el Massey 8». No cuentan el horómetro ni el número del modelo. */
function loneFigure(t: string, rest: string, names: Set<string>, about: ReaderMachine[]): number | null {
  const found = [...rest.matchAll(LOOSE)]
    .map((g) => ({ v: parseNumber(g[2]!), before: t.slice(0, g.index + g[1]!.length), after: t.slice(g.index + g[0].length) }))
    .filter(({ v }) => !names.has(String(v)) && !about.some((m) => nearReading(v, m)));
  const only = found.length === 1 ? found[0]! : null;
  return only && standsAlone(only.after, names) && (LEADS.test(only.before) || names.has(lastWord(only.before))) ? only.v : null;
}

/** Sacando las cifras, ¿el fragmento solo nombra máquinas? */
const justNames = (rest: string, machines: ReaderMachine[]): boolean =>
  onlyNames(rest.replace(LOOSE, '$1').replace(/\b(hoy|ayer|tiene|marca|va|por|con|otros|hizo|trabajo)\b/g, ' '), machines);

/**
 * Un número suelto cerca de la última lectura es el horómetro: «puma 6130», «…a las 6130», «…, 6130».
 * Si la frase ya cuenta otra cosa, tiene que estar donde se dicen las horas: «rodamiento 6205» no es una lectura.
 * En `rest` ya están tapadas las cifras que eran otra cosa.
 */
function looseReading(t: string, rest: string, m: ReaderMachine, strict: boolean): number | null {
  const own = nameWords(m);
  for (const g of rest.matchAll(/(^|[^\w.,/-])(\d+(?:[.,]\d+)*)(?![\w/-])/g)) {
    const v = parseNumber(g[2]!), before = t.slice(0, g.index + g[1]!.length), after = t.slice(g.index + g[0].length);
    // «A las 6800» se toma aunque esté lejos de la última: si no es creíble, la app lo pregunta.
    const explicit = v > 100 && /\b(a las|en las|va por|marca)\s+$/.test(before);
    if (!(nearReading(v, m) || explicit) || own.has(String(v))) continue;
    if (!strict) return v;
    const said = explicit || /(^|[,;])\s*$/.test(before) || own.has(lastWord(before))
      || /\b(con|hoy|ya|tiene|litros|lts|mil|pesos|lucas)\s+$/.test(before)
      || (v > 2000 && /\b(service|aceite|engrase|gas ?oil)\s+$/.test(before)); // «service 500» es cuál, no cuándo
    if (said && /^\s*(?:$|[,;])/.test(after)) return v;
  }
  return null;
}

// ---------- La frase completa ----------

interface Group {
  from: number; to: number; type: LogType | null; ids: string[]; also: string[][]; a: Amounts; nameOnly: boolean;
  /** «…y al Puma»: repite el trabajo de este otro. */
  like?: Group;
}

/** «…, 200 al Puma», «…y al Puma a las 6130»: lo mismo que a la máquina anterior, con sus propias cifras. */
function repeats(prev: Group, t: string, a: Amounts, type: LogType | null, figure: number | null, machines: ReaderMachine[]): boolean {
  if ((type && type !== 'horas') || !justNames(a.rest, machines)) return false;
  if (prev.type === 'comb' && figure != null && figure <= 3000) { a.liters = figure; return true; }
  if (prev.a.worked != null) {
    const h = figure ?? parseNumber(/(\d[\d.,]*)\s*(?:horas?|hrs?|hs?)(?![a-z0-9])/.exec(t)?.[1] ?? '');
    if (h > 0 && h <= 200) { a.worked = h; a.reading = null; return true; }
  }
  return prev.type === 'mant' && /^\s*(al?|en)\s/.test(t);
}

const add = (x: number | null, y: number | null) => (x == null ? y : y == null ? x : x + y);

export function readPhrase(input: string, machines: ReaderMachine[], selected: string | null = null, now = new Date()): ReadResult {
  let original = input.normalize('NFC').trim();
  const flat = plain(original);
  if (flat.length !== original.length) original = flat;
  const p = spokenNumbers(flat); // antes de cortar: «treinta y cinco» es un solo número

  // 1. Se corta en fragmentos: puntos, comas y conectores.
  const cuts: [number, number][] = [], separator = /[.;\n!?]+(?=\s|$)|,(?=\s|$)|\s(?:y|e|pero|ademas|tambien|despues|luego)(?=\s)/g;
  let start = 0;
  for (let x = separator.exec(p); x; x = separator.exec(p)) { cuts.push([start, x.index]); start = x.index + x[0].length; }
  cuts.push([start, p.length]);

  // Si se habla de gastar se decide con la frase entera: el monto suele quedar solo en su fragmento.
  const named = mentioned(amounts(p).rest, machines), known = named.length ? named : selected ? [selected] : machines.length === 1 ? [machines[0]!.id] : [];
  const about = known.length ? machines.filter((m) => known.includes(m.id)) : machines;
  const ctx: Context = {
    about, names: new Set(machines.flatMap((m) => [...nameWords(m)])),
    spends: (MAINTENANCE.test(p) || BUYING.test(p) || FUEL.test(p)) && !PENDING.test(p) && !VEHICLE.test(p) && !(known.length && about.some((m) => m.category === 'Otra')),
  };

  // 2. Los fragmentos que hablan de lo mismo se juntan en un hecho.
  const groups: Group[] = [];
  let g: Group | null = null;
  for (const [from, to] of cuts) {
    const t = p.slice(from, to);
    if (!/[a-z0-9]/.test(t)) continue;
    const a = amounts(t, ctx), ids = mentioned(a.rest, machines), mine = ids.length ? machines.filter((m) => ids.includes(m.id)) : about;
    const figure = loneFigure(t, a.rest, ctx.names, mine);
    let type = typeOf(t, a);
    // «Cargué 180 al 6155», «gasoil: 180»: son litros, aunque no lo diga.
    const fuel = type === 'comb' || (!type && (FUEL.test(t) || (guess(t, a) === 'comb' && mine.every(hasEngine))));
    if (fuel && a.liters == null && figure != null && figure >= 5 && figure <= 3000) { a.liters = figure; type = 'comb'; }
    const empty = !type && a.cost == null, nameOnly = empty && onlyNames(t, machines);
    const open = (use: string[], like?: Group) => { g = { from, to, type: like ? like.type : type, ids: use, also: [], a, nameOnly, like }; groups.push(g); };
    if (!g) { open(ids); continue; }
    const prev: Group = g;
    const common = ids.filter((k) => prev.ids.includes(k));
    if (ids.length && prev.ids.length && !common.length) { // otra máquina
      if (nameOnly) { prev.also.push(ids); prev.to = to; }
      else if (prev.nameOnly) Object.assign(prev, { also: [...prev.also, ids], type, a, to, nameOnly: false });
      else open(ids, repeats(prev, t, a, type, figure, machines) ? prev.like ?? prev : undefined);
      continue;
    }
    const fixed = prev.type === 'falla' && type === 'mant' && REPAIR.test(t);
    if (!type || !prev.type || type === prev.type || type === 'horas' || prev.type === 'horas' || (prev.type === 'falla' && type === 'pend') || fixed) {
      prev.to = to;
      prev.nameOnly = prev.nameOnly && nameOnly;
      prev.type = fixed ? 'mant' : !prev.type || (prev.type === 'horas' && type) ? type ?? prev.type : prev.type;
      prev.ids = common.length ? common : prev.ids.length ? prev.ids : ids;
      const sameCurrency = prev.a.cost == null || a.cost == null || prev.a.currency === a.currency;
      prev.a = {
        reading: Math.max(prev.a.reading ?? 0, a.reading ?? 0) || null,
        worked: add(prev.a.worked, a.worked),
        liters: add(prev.a.liters, a.liters),
        cost: sameCurrency ? add(prev.a.cost, a.cost) : prev.a.cost,
        currency: prev.a.cost == null ? a.currency : prev.a.currency,
        rest: '',
      };
    } else open(common.length ? common : ids.length ? ids : prev.ids);
  }

  // 3. Cada hecho, por cada máquina que nombra. Si el mensaje nombra una sola, vale para todos.
  const single = [...new Set(groups.filter((x) => x.ids.length === 1 && !x.also.length).map((x) => x.ids[0]!))];
  const titles = new Map<Group, string>();
  const events = groups.flatMap((x) => [x.ids, ...x.also].map((found): ReadEvent => {
    const text = p.slice(x.from, x.to), several = x.also.length > 0;
    const ids = !found.length && single.length === 1 ? single : found;
    const machine_id = ids.length === 1 ? ids[0]!
      : selected && (!ids.length || ids.includes(selected)) ? selected
      : machines.length === 1 ? machines[0]!.id : null;
    const m = machines.find((z) => z.id === machine_id) ?? null, { rest } = amounts(text, ctx);
    let { type } = x, { reading, worked, liters } = x.a, doubt = false;
    if (m && reading == null && type !== 'pend') {
      reading = looseReading(text, rest, m, type != null);
      if (!type && reading != null) type = 'horas';
    }
    const figure = !type && m && hasEngine(m) && justNames(rest, machines) ? loneFigure(text, rest, ctx.names, [m]) : null;
    if (m && figure != null) { // Solo la máquina y una cifra: «Valtra 2350», «Puma 200». Falla no es.
      type = 'horas';
      if (figure > 1000 || (figure > 24 && figure > m.hours)) reading = figure;
      else if (figure <= 24) worked = figure;
      else { type = 'comb'; liters = figure; }
      doubt = figure <= 1000;
    }
    if (!type) { type = guess(text, x.a); doubt = true; }
    const own = () => titleOf(original.slice(x.from, x.to), text, several ? null : m, { ...x.a, reading });
    const title = !x.like ? own() : type === 'comb' ? 'Carga de gasoil' : titles.get(x.like) ?? own();
    titles.set(x, title);
    return {
      machine_id, candidates: machine_id ? [] : ids, type, title,
      severity: type === 'falla' ? severityOf(text) : null,
      // «500 litros entre el Puma y el Massey»: no se sabe cuánto a cada una, no se inventa.
      reading: several ? null : reading,
      worked: several || type === 'mant' ? null : worked, // en un arreglo son horas de mano de obra
      liters: several ? null : liters,
      cost: several ? null : x.a.cost,
      currency: x.a.currency,
      doubt,
    };
  }));
  const clear = original.length <= 160 && events.length > 0 && events.every((v) => v.machine_id && !v.doubt)
    && (events.length === 1 || events.every((v) => v.type === 'horas' || v.type === 'comb'));
  const when = events.length && events.every((v) => v.type !== 'pend') ? readWhen(original, now) : null;
  return { events, clear, when };
}

/** Carga de máquinas a partir de una línea escrita como salga: «john deere 6155m 2019 4820 horas TR-01», «hilux 2019 85.000 km». */
import { unitOf } from './meter';
import type { Machine } from './types';
import { capitalize, parseNumber, plain } from './text';

export type NewMachine = Pick<Machine, 'category' | 'brand' | 'model' | 'year' | 'internal_code' | 'nickname' | 'base_hours'>;

const CATEGORY: [RegExp, string][] = [
  [/\b(cosechadora|trilladora)\b/, 'Cosechadora'],
  [/\b(pulverizadora|pulve|fumigadora|mosquito)\b/, 'Pulverizadora'],
  [/\b(sembradora)\b/, 'Sembradora'],
  [/\b(fertilizadora)\b/, 'Fertilizadora'],
  [/\b(tolva|monotolva|autodescargable)\b/, 'Tolva'],
  [/\b(mixer)\b/, 'Mixer'],
  [/\b(rotoenfardadora|enfardadora|rollera)\b/, 'Enfardadora'],
  [/\b(embolsadora|extractora)\b/, 'Embolsadora'],
  [/\b(pala cargadora|cargadora|pala|retropala|manipulador(?:a)?)\b/, 'Pala cargadora'],
  [/\b(acoplado|carreton|batea)\b/, 'Acoplado'],
  [/\b(rastra|cincel|rolo|desmalezadora|cabezal|maicero|disco|implemento|barredora|segadora|hileradora|cortadora)\b/, 'Implemento'],
  [/\b(camionetas?|chata|pick ?up)\b/, 'Camioneta'],
  [/\b(tractor)\b/, 'Tractor'],
];

/** Marca, cómo se la escribe y qué suele ser. */
const BRANDS: [string, RegExp, string][] = [
  ['John Deere', /\b(john deere?|jhon deere?|jon deere?|deere|jd)\b/, 'Tractor'],
  ['New Holland', /\b(new holland|newholland|nh)\b/, 'Tractor'],
  ['Case IH', /\b(case ?ih|case|keis)\b/, 'Tractor'],
  ['Massey Ferguson', /\b(mass?ey ferguson|mass?ey|mf)\b/, 'Tractor'],
  ['Deutz-Fahr', /\b(deutz[ -]fahr|deutz)\b/, 'Tractor'],
  ['Agco Allis', /\b(agco[ -]allis|agco|allis)\b/, 'Tractor'],
  ...(['Valtra', 'Pauny', 'Zanello', 'Fendt', 'Fiat', 'Agrale', 'Landini', 'Kubota', 'Zetor', 'Challenger', 'Ford'] as const)
    .map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Tractor']),
  ['Don Roque', /\bdon roque\b/, 'Cosechadora'],
  ...(['Vassalli', 'Claas', 'Gleaner'] as const).map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Cosechadora']),
  ...(['Metalfor', 'Pla', 'Jacto', 'Caimán', 'Praba', 'Golondrin'] as const)
    .map((b): [string, RegExp, string] => [b, new RegExp(`\\b${plain(b)}\\b`), 'Pulverizadora']),
  ['Súper Walter', /\bsuper walter\b/, 'Sembradora'],
  ...(['Agrometal', 'Crucianelli', 'Apache', 'Erca', 'Gherardi', 'Pierobon', 'Juber', 'Bertini', 'Tanzi', 'Giorgi', 'Fabimag', 'Schiarre', 'Migra', 'Fercam'] as const)
    .map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Sembradora']),
  ...(['Cestari', 'Ombú', 'Akron', 'Ascanelli', 'Montecor', 'Comofra'] as const).map((b): [string, RegExp, string] => [b, new RegExp(`\\b${plain(b)}\\b`), 'Tolva']),
  ...(['Fertec', 'Altina', 'Syra', 'Yomel'] as const).map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Fertilizadora']),
  ['Mainero', /\bmainero\b/, 'Mixer'],
  ['Richiger', /\brichiger\b/, 'Embolsadora'],
  ...(['Krone', 'Vermeer'] as const).map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Enfardadora']),
  ...(['Caterpillar', 'JCB', 'Bobcat', 'Manitou', 'Michigan', 'Lonking'] as const)
    .map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Pala cargadora']),
  ['Volkswagen', /\b(volkswagen|wolkswagen|vw)\b/, 'Camioneta'],
  ['RAM', /\b(dodge[ -]ram|ram|dodge)\b/, 'Camioneta'],
  ...(['Toyota', 'Chevrolet', 'Nissan', 'Renault', 'Mitsubishi', 'Isuzu', 'Peugeot', 'Citroen', 'Jeep'] as const)
    .map((b): [string, RegExp, string] => [b, new RegExp(`\\b${b.toLowerCase()}\\b`), 'Camioneta']),
];
export const BRAND_NAMES = BRANDS.map((b) => b[0]);

/** Las que se nombran por el modelo: «la Hilux», «una F-100». Ford y Fiat también hacen tractores: ahí decide el modelo. */
const PICKUPS: [RegExp, string][] = [
  [/\bhilux\b/, 'Toyota'],
  [/\b(ranger|maverick|transit|f[ -]?1[05]0)\b/, 'Ford'],
  [/\b(amarok|saveiro)\b/, 'Volkswagen'],
  [/\b(silverado|montana|[sc][ -]?10|d[ -]?20)\b/, 'Chevrolet'],
  [/\b(frontier|np ?300)\b/, 'Nissan'],
  [/\b(alaskan|oroch|kangoo)\b/, 'Renault'],
  [/\b(toro|strada|titano|fiorino|ducato)\b/, 'Fiat'],
  [/\bl[ -]?200\b/, 'Mitsubishi'],
  [/\bpartner\b/, 'Peugeot'],
  [/\bberlingo\b/, 'Citroen'],
];
/** Otros vehículos, aunque la marca haga camionetas o tractores: «camión Ford Cargo», «VW 17.220», «Polaris Ranger». */
const OTHER_VEHICLE = /\b(camion(es|cito)?|auto(movil)?|moto|cuatri(ciclo)?|colectivo|polaris|(vw|volkswagen) (\d{1,2}[.-]?\d{3}|constellation|worker|delivery))\b/;

/** Modelos de cosechadora de marcas que también hacen tractores. */
const COMBINE = /\b(s ?[5-7]\d0|cr ?\d|cx ?\d|tc ?\d{2}|axial|lexion|ideal|sts|9[5-8]\d0)\b/;

const FIGURE = '(\\d+(?:[.,]\\d+)*)', AFTER = (unit: string) => new RegExp(`(?:^|[^\\w.,])${FIGURE}\\s*(mil)?\\s*(?:${unit})(?![a-z0-9])`), BEFORE = (unit: string) => new RegExp(`\\b(?:${unit})\\s*:?\\s*${FIGURE}(\\s*mil(?![a-z]))?`);
const HOURS = [AFTER('horas?|hrs?|hs?'), BEFORE('horometro|horas?')], KM = [AFTER('kms?|kilometros?'), BEFORE('kilometraje|odometro|cuentakilometros|kilometros?|kms?')];

export function readMachine(line: string): NewMachine | null {
  let rest = line.normalize('NFC').replace(/^\s*(?:[-*•·]|\d{1,2}[).-])\s+/, '').trim();
  if (!/[a-záéíóúñ0-9]/i.test(rest)) return null;
  // Se tapa lo que ya se entendió; lo que sobra es el modelo.
  const take = (...forms: RegExp[]): RegExpExecArray | null => {
    for (const re of forms) {
      const p = plain(rest), m = re.exec(p);
      if (m && p.length === rest.length) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
      if (m) return m;
    }
    return null;
  };

  // Qué es: manda lo que dice, después el modelo y al final lo que suele hacer esa marca.
  const whole = plain(rest), told = CATEGORY.find(([re]) => re.test(whole)), named = BRANDS.find(([, re]) => re.test(whole)), other = OTHER_VEHICLE.test(whole);
  const model_of = PICKUPS.find(([re]) => re.test(whole))?.[1], pickup = model_of && !other && (!named || named[0] === model_of) && (!told || told[1] === 'Camioneta') ? model_of : null;
  const usual = other ? '' : pickup || (!named && KM.some((re) => re.test(whole))) ? 'Camioneta' : named?.[2] ?? ''; // con kilómetros solo se carga una camioneta
  const inKm = unitOf({ category: told?.[1] ?? usual }) === 'km';

  let nickname: string | null = null;
  rest = rest.replace(/["“«]([^"”»]{2,40})["”»]/, (_, n: string) => { nickname = n.trim(); return ' '; });
  const said = /[,;(]?\s*\b(?:le decimos|alias|apodo|apodad[oa]|la llamamos|lo llamamos)\s+([^,;)]{2,40})\)?/i.exec(rest);
  if (said) { nickname = said[1]!.trim(); rest = rest.replace(said[0], ' '); }
  // «El Rojo, tractor Case Puma 185»: lo que va entre el artículo y la marca, el tipo o un número es cómo le dicen.
  const article = /^(?:el|la|los|las)\s+/i.exec(rest);
  if (article && !nickname) {
    const p = plain(rest), known = [...CATEGORY.map((c) => c[0]), ...BRANDS.map((b) => b[1]), ...(pickup ? PICKUPS.map((x) => x[0]) : [])].map((re) => re.exec(p)?.index ?? p.length);
    const end = Math.min(p.length, p.search(/[,;:()–]|\s-|\s\S*\d|$/), ...known);
    if (p.length === rest.length && end > article[0].length) { nickname = capitalize(rest.slice(0, end).trim()).slice(0, 60); rest = rest.slice(end); }
  }

  const km = take(...KM), hours = take(...HOURS), y = take(/\b(?:modelo |ano |del )?((?:19[5-9]|20[0-3])\d)\b/);
  const plate = take(/\b(?:patente|dominio)\s*:?\s*([a-z]{2,3})[ -]?(\d{3}) ?([a-z]{2})?\b/) ?? (inKm ? take(/\b([a-z]{2}) ?(\d{3}) ?([a-z]{2})\b/) : null);
  const code = plate ? null : take(/\b(?:interno|int\.?|nro\.?|numero)\s*([a-z]{0,3}[ -]?\d{1,4})\b/) ?? (pickup ? null : take(/\b([a-z]{1,3}-\d{1,3})\b/));
  // «Hilux 2019, 85.000»: en una camioneta, una cifra así de larga son los kilómetros.
  const read = !inKm ? hours : km ?? take(/(?:^|[^\w.,-])(\d{5,6}|\d{1,3}\.\d{3}|\d{1,3}(?=\s*mil\b))(\s*mil\b)?(?![\w.,-])/);
  const value = read ? parseNumber(read[1]!) * (read[2] ? 1e3 : 1) : 0;

  let kind = '';
  if (told) {
    const [re, name] = told, m = re.exec(plain(rest));
    // «Rastra de discos»: la palabra dice más que la categoría, así que queda en el nombre.
    if (m && (name === 'Implemento' || name === 'Acoplado') && m[0] !== plain(name)) kind = m[0]; else take(re);
  }
  if (named) take(named[1]);
  const brand = pickup ?? named?.[0] ?? '';

  let model = rest.replace(/[\s,;:()/]+/g, ' ').trim().replace(/^(?:de|la|el|los|las|un|una|marca|modelo|y)(?:\s+|$)/i, '').replace(/[\s.-]+$/, '').trim();
  const category = told?.[1] ?? (COMBINE.test(plain(model)) && usual === 'Tractor' ? 'Cosechadora' : usual || (/^\d{3,4}[a-z]?$/i.test(model) ? 'Tractor' : 'Otra'));
  // «6155m» → «6155M», «srv» → «SRV»; los nombres quedan como se escribieron, con mayúscula inicial.
  model = model.split(' ').map((w) => (/^\dx\d$/i.test(w) ? w.toLowerCase() : /\d/.test(w) || /^[b-df-hj-np-tv-z]{2,3}$/i.test(w) ? w.toUpperCase() : kind ? w : capitalize(w))).join(' ').slice(0, 80);
  if (kind) model = capitalize(model);
  if (!brand && !model && !kind && !nickname && !code && category === 'Otra') return null;
  return {
    category, brand, model, year: y ? Number(y[1]) : null,
    internal_code: plate ? plate.slice(1).filter(Boolean).join(' ').toUpperCase() : code ? code[1]!.toUpperCase().replace(' ', '-') : null,
    nickname, base_hours: value >= 0 && value < 1e6 ? value : 0,
  };
}

/** Una máquina por renglón; si vino todo en uno, separadas por punto y coma. */
export function readFleet(text: string): NewMachine[] {
  const lines = text.includes('\n') ? text.split('\n') : text.split(';');
  return lines.map(readMachine).filter((m): m is NewMachine => m !== null);
}

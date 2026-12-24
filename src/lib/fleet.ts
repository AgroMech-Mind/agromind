/** Carga de máquinas a partir de una línea escrita como salga: «john deere 6155m 2019 4820 horas TR-01». */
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
];
export const BRAND_NAMES = BRANDS.map((b) => b[0]);

/** Modelos de cosechadora de marcas que también hacen tractores. */
const COMBINE = /\b(s ?[5-7]\d0|cr ?\d|cx ?\d|tc ?\d{2}|axial|lexion|ideal|sts|9[5-8]\d0)\b/;

export function readMachine(line: string): NewMachine | null {
  let rest = line.normalize('NFC').replace(/^\s*(?:[-*•·]|\d{1,2}[).-])\s+/, '').trim();
  if (!/[a-záéíóúñ0-9]/i.test(rest)) return null;
  // Se tapa lo que ya se entendió; lo que sobra es el modelo.
  const take = (re: RegExp): RegExpExecArray | null => {
    const p = plain(rest), m = re.exec(p);
    if (m && p.length === rest.length) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    return m;
  };

  let nickname: string | null = null;
  rest = rest.replace(/["“«]([^"”»]{2,40})["”»]/, (_, n: string) => { nickname = n.trim(); return ' '; });
  const said = /[,;(]?\s*\b(?:le decimos|alias|apodo|apodad[oa]|la llamamos|lo llamamos)\s+([^,;)]{2,40})\)?/i.exec(rest);
  if (said) { nickname = said[1]!.trim(); rest = rest.replace(said[0], ' '); }
  // «El Rojo, tractor Case Puma 185»: lo que va entre el artículo y la marca, el tipo o un número es cómo le dicen.
  const article = /^(?:el|la|los|las)\s+/i.exec(rest);
  if (article && !nickname) {
    const p = plain(rest), known = [...CATEGORY.map((c) => c[0]), ...BRANDS.map((b) => b[1])].map((re) => re.exec(p)?.index ?? p.length);
    const end = Math.min(p.length, p.search(/[,;:()–]|\s-|\s\S*\d|$/), ...known);
    if (p.length === rest.length && end > article[0].length) { nickname = capitalize(rest.slice(0, end).trim()).slice(0, 60); rest = rest.slice(end); }
  }

  const h = take(/(?:^|[^\w.,])(\d+(?:[.,]\d+)*)\s*(?:horas?|hrs?|hs?)(?![a-z0-9])/) ?? take(/\b(?:horometro|horas?)\s*:?\s*(\d+(?:[.,]\d+)*)/);
  const base_hours = h ? parseNumber(h[1]!) : 0;
  const y = take(/\b(?:modelo |ano |del )?((?:19[5-9]|20[0-3])\d)\b/);
  const code = take(/\b(?:interno|int\.?|nro\.?|numero)\s*([a-z]{0,3}[ -]?\d{1,4})\b/) ?? take(/\b([a-z]{1,3}-\d{1,3})\b/);

  let category = '', kind = '';
  for (const [re, name] of CATEGORY) {
    const m = re.exec(plain(rest));
    if (!m) continue;
    category = name;
    // «Rastra de discos»: la palabra dice más que la categoría, así que queda en el nombre.
    if ((name === 'Implemento' || name === 'Acoplado') && m[0] !== plain(name)) kind = m[0]; else take(re);
    break;
  }
  let brand = '', usual = '';
  for (const [name, re, kind] of BRANDS) { const m = take(re); if (m) { brand = name; usual = kind; break; } }

  let model = rest.replace(/[\s,;:()/]+/g, ' ').trim().replace(/^(?:de|la|el|los|las|un|una|marca|modelo|y)\s+/i, '').replace(/[\s.-]+$/, '').trim();
  if (!category) category = COMBINE.test(plain(model)) && usual === 'Tractor' ? 'Cosechadora' : usual || (/^\d{3,4}[a-z]?$/i.test(model) ? 'Tractor' : 'Otra');
  // «6155m» → «6155M»; los nombres quedan como se escribieron, con mayúscula inicial.
  model = model.split(' ').map((w) => (/\d/.test(w) ? w.toUpperCase() : kind ? w : capitalize(w))).join(' ').slice(0, 80);
  if (kind) model = capitalize(model);
  if (!brand && !model && !kind && !nickname && !code && category === 'Otra') return null;
  return {
    category, brand, model, year: y ? Number(y[1]) : null,
    internal_code: code ? code[1]!.toUpperCase().replace(' ', '-') : null,
    nickname, base_hours: base_hours >= 0 && base_hours < 1e6 ? base_hours : 0,
  };
}

/** Una máquina por renglón; si vino todo en uno, separadas por punto y coma. */
export function readFleet(text: string): NewMachine[] {
  const lines = text.includes('\n') ? text.split('\n') : text.split(';');
  return lines.map(readMachine).filter((m): m is NewMachine => m !== null);
}

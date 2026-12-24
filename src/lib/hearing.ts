/**
 * El dictado escribe las marcas como le suenan: «Pauny» sale «Pawn» o «pauli», «Gherardi» sale «Gerardi», «Agrometal» sale «agro metal».
 * Acá se comparan por sonido con los nombres de las máquinas del campo, y solo donde la frase puede nombrar una: «al pauli», «el tractor pauli».
 * Con una palabra común, o con dos nombres igual de cerca, no se toca nada: la app pregunta.
 */
import { BRAND_NAMES } from './fleet';
import { plain, words } from './text';
import type { Machine } from './types';

export type Named = Pick<Machine, 'brand' | 'model' | 'nickname'>;

/** Cómo se dicen las marcas en el campo, y las camionetas que se nombran por el modelo. */
export const BRAND_ALIAS: Record<string, string> = {
  deere: 'john|jhon|jon|deere|deer|jd|johndeere|jondeere|yondir|jondir', holland: 'holland|nh', massey: 'massey|masey|masei|mf', case: 'case|keis',
  valtra: 'valtra|baltra', deutz: 'deutz|deuz|doits', jacto: 'jacto|yacto',
  toyota: 'toyota|toyo', volkswagen: 'volkswagen|volvaguen|volsvaguen|vw', chevrolet: 'chevrolet|chevro|chevy', peugeot: 'peugeot|peyo|pejot', jeep: 'jeep|yip',
  hilux: 'hilux|jilux|hailux|jailux', ranger: 'ranger|renger|rainger|reinger|reinyer', kangoo: 'kangoo|kangu', partner: 'partner|parner', alaskan: 'alaskan|alaska',
};

/** Lo que el dictado escribe en su lugar aunque sea otra palabra: en un campo con una Claas, «la clase» es la Claas. */
const HEARD_AS: Record<string, string> = { claas: 'clase', pauny: 'paul|pony', fendt: 'fen|fender', juber: 'uber', case: 'key', massey: 'macy', deere: 'dir|dier', renault: 'reno|renol' };

/**
 * Palabras corrientes que suenan como alguna marca de la lista: «el sector» no es el Zetor, «la cubeta» no es la Kubota.
 * Salieron de comparar cada marca con las palabras del castellano; al sumar una marca, hay que mirar las suyas.
 */
const COMMON = new Set(('maxi valora banera valdria valdra valdran palta baldia varta salio anhelo saltillo sandro canelo salino salero sabelo santero zaguero sangro'
  + ' aclare agrade hablale hagale agrave cuota cubeta capota senor sector seto setos basa basan bazar basal basar vasallo basas pasale metafora metanol jacta'
  + ' caigan queman caminan caian callan caeran calman camal brava braga paraba pava priva proba cruciales apague agache gerardo vertice taxi jorge'
  + ' mira negra migrar miga mitra migran magra cerca cercas fernan cercar cercan sentare aaron montero monsenor montejo monteros montador fertil'
  + ' harina antena andina alteza altera alterna alquila aldana alina angina alpina altea artica albina altiva minero marinero gallinero manero maicero'
  + ' crono clone corone perder verme verter vergel manito manido manitos ranking situen misal tetano').split(' '));

/** Una letra por sonido: la «h» no suena, «ll» e «y» suenan igual, «v» y «b» también. */
const sound = (w: string): string => w
  .replace(/ph/g, 'f').replace(/sch|[cs]h/g, 'C').replace(/gh(?=[ei])/g, 'j').replace(/h/g, '')
  .replace(/ck|qu?|c(?![ei])/g, 'k').replace(/gu(?=[ei])/g, 'G').replace(/g(?=[ei])/g, 'j').replace(/G/g, 'g')
  .replace(/rr/g, 'R').replace(/ll|y/g, 'i').replace(/v/g, 'b').replace(/w/g, 'u').replace(/[czx]/g, 's').replace(/ts/g, 's').replace(/(.)\1+/g, '$1');

const ALIKE = new Set(['bp', 'dt', 'gk', 'gj', 'lr', 'ln', 'mn', 'ei', 'ou', 'sf'].flatMap((x) => [x, x[1]! + x[0]!]));
const swap = (a: string, b: string): number => (a === b ? 0 : ALIKE.has(a + b) ? 0.5 : 1);

/** Cuántos sonidos hay que cambiar para pasar de uno a otro. El primero pesa más: es el que mejor se oye. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j - 1]! + swap(a[i - 1]!, b[j - 1]!), row[j]! + 1, next[j - 1]! + 1);
    row = next;
  }
  return row[b.length]! + (swap(a[0]!, b[0]!) === 1 ? 0.5 : 0);
}

interface Name { text: string; keys: { key: string; limit: number }[] }
const CATALOGUE = new Set(BRAND_NAMES.flatMap(words));
const NOT_NAMES = new Set(['new', 'don', 'super', 'sin', 'marca', 'generica']);
/** Cuánto se puede apartar. Para lo que escribió cada uno (apodo, modelo, otra marca) no hay lista de palabras parecidas: casi igual o nada. */
const limitOf = (length: number, known: boolean): number => (length < 5 ? 0 : !known ? 0.5 : length < 6 ? 1 : length < 8 ? 1.5 : 2);

function namesOf(machines: readonly Named[]): Name[] {
  const out = new Map<string, Name>();
  for (const m of machines) {
    for (const text of [m.brand, m.model, m.nickname ?? ''].join(' ').normalize('NFC').match(/[a-záéíóúüñë]{4,}/gi) ?? []) {
      const w = plain(text);
      if (out.has(w) || NOT_NAMES.has(w)) continue;
      const forms = new Set([w, w.replace(/ll/g, 'l'), ...(BRAND_ALIAS[w]?.split('|') ?? [])].map(sound));
      out.set(w, { text, keys: [...[...forms].map((key) => ({ key, limit: limitOf(key.length, CATALOGUE.has(w)) })), ...(HEARD_AS[w]?.split('|') ?? []).map((x) => ({ key: sound(x), limit: 0 }))] });
    }
  }
  return [...out.values()];
}

/** El nombre que más se parece, si hay uno solo. */
function closest(heard: string, names: readonly Name[], most = Infinity): string | null {
  const said = sound(heard);
  let best = Infinity, found: string | null = null;
  for (const { text, keys } of names) {
    const d = Math.min(...keys.map(({ key, limit }) => { const x = distance(said, key); return x <= Math.min(limit, most) ? x : Infinity; }));
    if (d > best || d === Infinity) continue;
    found = d === best ? null : text;
    best = d;
  }
  return found;
}

const BEFORE = new Set(['el', 'la', 'al', 'del', 'a', 'de', 'en', 'con', 'para', 'y', 'e']);

/** La misma frase, con los nombres de las máquinas bien escritos. `known` son las palabras que ya nombran a alguna. */
export function mend(text: string, machines: readonly Named[], known: ReadonlySet<string>): string {
  const flat = plain(text), names = namesOf(machines), tokens = [...flat.matchAll(/[a-z0-9]+/g)].map((g) => ({ w: g[0], from: g.index, to: g.index + g[0].length }));
  if (!names.length || flat.length !== text.length) return text;
  let out = '', done = 0;
  for (const [i, t] of tokens.entries()) {
    const prev = tokens[i - 1], next = tokens[i + 1];
    if (t.from < done || known.has(t.w) || /\d/.test(t.w)) continue;
    if (prev && !BEFORE.has(prev.w) && !known.has(prev.w) && !/[,.;:!?\n]/.test(flat.slice(prev.to, t.from))) continue;
    // «agro metal»: el nombre partido en dos.
    const split = next && t.w.length > 1 && next.w.length > 1 && !/\d/.test(next.w) && !known.has(next.w) && /^[ -]$/.test(flat.slice(t.to, next.from)) ? closest(t.w + next.w, names, 0.5) : null;
    const name = split ?? (COMMON.has(t.w) ? null : closest(t.w, names));
    if (!name) continue;
    out += text.slice(done, t.from) + name;
    done = split ? next!.to : t.to;
  }
  return out + text.slice(done);
}

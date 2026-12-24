/**
 * Une lo que se acaba de anotar con lo que estaba abierto:
 * «le hice el service» cumple el service programado; «cambié la manguera» cierra la falla de la manguera.
 * Solo lo hace solo (`sure`) cuando no hay duda; si no, la app lo propone para confirmarlo con un toque.
 */
import type { LogEvent, Task } from './types';
import { plain } from './text';

/** Palabras que no dicen de qué parte se habla. */
const FILLER = new Set(('cambi camb hice hici hizo hicie hicim reali compl gener motor siste maqui tract cosec sembr pulve fumig ferti tolva'
  + ' camio chata kilom revis servi mante repar arreg soluc lista listo andan anda anduv quedo queda estab estan tiene tenia poner pusim nuevo nueva nuevos'
  + ' horas hora litro pesos dolar cada para pero porqu desde hasta sobre entre atras adela izqui derec lado mucho poco algo ayer manan lunes marte'
  + ' mierc jueve viern sabad domin esta este esto esas esos toda todo todas todos falla rompi rotur rota roto parte resue termi vino mecan talle').split(' '));
/** Se nombran tanto en una falla como en un service: por sí solas no alcanzan para unirlos. */
const FLUIDS = new Set(['aceit', 'agua', 'gasoi', 'gas', 'oil', 'combu', 'liqui', 'refri', 'hidra', 'grasa', 'presi', 'tempe']);
const LEAK = /^(pierd|perd|fuga|gote|chorre)/;

function parts(title: string): { strong: Set<string>; weak: Set<string> } {
  const strong = new Set<string>(), weak = new Set<string>();
  for (const w of plain(title).match(/[a-z]{4,}/g) ?? []) {
    const s = LEAK.test(w) ? 'fuga' : w.replace(/(es|s)$/, '').slice(0, 5);
    if (FILLER.has(s) || FILLER.has(w.slice(0, 5)) || FILLER.has(w.slice(0, 4))) continue;
    (FLUIDS.has(s) ? weak : strong).add(s);
  }
  return { strong, weak };
}

const shares = (a: Set<string>, b: Set<string>): number => [...a].filter((x) => b.has(x)).length;
const same = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && shares(a, b) === a.size;

const SERVICE = /\b(service|servis|servicio|mantenimiento general)\b/;
const GREASE = /\b(engras[a-z]*|grasa)\b/;
/** La revisión técnica de una camioneta tiene tres letras, y según la provincia son otras. */
const INSPECTION = /\b(vtv|rto|itv|revision tecnica|verificacion tecnica)\b/;
const REPLACE = /\b((re)?cambi[a-z]*|reempla[a-z]*|renov[a-z]*|puse|pusimos|puso|pusieron|nuev[oa]s?)\b/;
const REPAIR = /\b(arregl[a-z]*|repar[a-z]*|solucion[a-z]*|sold[a-z]*|resolv[a-z]*|resuelt[oa]s?|cur[ea])\b/;
const WORKING = /\b((ya|volvio a|quedo|esta) (anda|andar|andando|arranca|arranco|arrancar|funciona|funciono|funcionar|funcionando|bien|listo|lista))\b/;
/** Dice que la máquina volvió a andar: «ya anda», «quedó listo». «Todavía no quedó bien» no. */
export function works(title: string): boolean {
  const t = plain(title);
  return WORKING.test(t) && !/\b(no|todavia|casi|falta|cuando|hasta)\b/.test(t);
}

/** «La cambié», «ya lo arreglamos», «se arregló con un parche», «quedó reparada»: lo que se nombra es lo que se venía contando. «Lo engrasé» es la máquina. */
const IT = [
  /^\s*(?:y )?(?:ya )?(?:se )?(?:la|lo|las|los) (?:(?:volvi|volvimos|mande|mandamos) a |hice |hicimos )?(?:cambi|reempl|arregl|repar(?!t)|solucion|sold|emparch|renov|ajust|apret|destap|saqu|puse|pusi)/,
  /^\s*(?:y )?(?:ya )?se (?:le )?(?:arregl|repar(?!t)|solucion)[a-z]*(?![a-z]| (?:el|la|los|las|un|una) )/,
];
/** «Rotura de manguera 1/12, arreglada 3/12». */
const DONE = /^\s*(?:y )?(?:ya )?(?:(?:quedo|quedaron|esta|estan|fue) )?(?:arreglad|reparad|solucionad|cambiad|reemplazad)[oa]s?\b/;
/** «Ayer vino el mecánico y…», «lo llevé al taller y…»: quién lo hizo o dónde. Lo que se hizo viene después. */
const WHO = '(?:mecanicos?|tecnicos?|gomeros?|electricistas?|torneros?|herreros?|soldador(?:es)?|taller(?:es)?|gomeria|torneria|herreria|rectificadora|concesionari[oa]|agencia)';
const VISIT = `^\\s*(?:(?:y|e|pero|entonces|despues|luego|recien|hoy|ayer|ya)\\s+)*(?:(?:vino|vinieron|llego|llegaron|paso|aparecio)\\s+(?:el|la|los|un|una|unos)|(?:(?:me|nos|se)\\s+)?(?:(?:la|lo|las|los|le|les)\\s+)?(?:llev|mand|llam)(?:e|o|amos|aron)\\s+(?:al?(?:\\s+(?:la|los|un|una))?|un|una))\\s+(?:[a-z]+\\s+(?:de\\s+(?:la\\s+)?|del\\s+))?${WHO}(?:\\s+(?:de|del|en)(?:\\s+(?!y\\s)[a-z]+){1,3})?`;
const VISIT_ONLY = new RegExp(`${VISIT}\\s*$`), VISIT_FIRST = new RegExp(`${VISIT}\\s*(?:,|y|que)?\\s+`);
/** ¿Dice solo que vino el mecánico, o que se llevó al taller? */
export const visits = (t: string): boolean => VISIT_ONLY.test(t);

/** ¿Este trabajo es el arreglo de la falla que se acaba de contar? «Pierde aceite y arreglé la rueda»: no. `vague`: no se sabe si es un trabajo. */
export function fixesIt(work: string, failure: string, vague = false): boolean {
  work = work.replace(VISIT_FIRST, '');
  if (DONE.test(work) || (!vague && IT.some((x) => x.test(work)))) return true;
  if (vague) return false;
  if (!/\b(arregl|repar(?!t)|solucion)/.test(work)) return false;
  const mine = parts(work), theirs = parts(failure);
  return shares(mine.strong, theirs.strong) > 0 || shares(mine.weak, theirs.weak) > 0 || (!mine.strong.size && !mine.weak.size);
}

export interface Link<T> { target: T; sure: boolean }

/** El mantenimiento programado que cumple este trabajo. */
export function matchTask(title: string, tasks: readonly Task[]): Link<Task> | null {
  const t = plain(title), mine = parts(title);
  const known = (s: string) => (SERVICE.test(s) ? 'service' : GREASE.test(s) ? 'engrase' : INSPECTION.test(s) ? 'vtv' : null);
  const kind = known(t) ?? (REPLACE.test(t) ? 'cambio' : null);
  const found = tasks.map((task) => {
    const k = plain(task.title), theirs = parts(task.title);
    const theirKind = known(k) ?? 'cambio';
    if (kind === theirKind && kind !== 'cambio') return { target: task, score: 10, sure: true };
    // «Cambié aceite y filtros» suele ser el service, pero no siempre está completo.
    if (theirKind === 'service' && kind === 'cambio' && mine.weak.has('aceit') && !theirs.strong.size) return { target: task, score: 1, sure: false };
    const common = shares(mine.strong, theirs.strong) * 2 + shares(mine.weak, theirs.weak);
    return { target: task, score: common, sure: kind === 'cambio' && common > 0 && same(mine.strong, theirs.strong) && same(mine.weak, theirs.weak) };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || Number(b.sure) - Number(a.sure));
  const [best, second] = found;
  if (!best) return null;
  // Dos planes que encajan igual: que elija la persona.
  return { target: best.target, sure: best.sure && !(second?.sure && second.score === best.score) };
}

/** La falla o el pendiente que resuelve este trabajo. */
export function matchIssue(title: string, open: readonly LogEvent[]): Link<LogEvent> | null {
  const t = plain(title), mine = parts(title), back = works(title);
  const fixes = REPAIR.test(t) || REPLACE.test(t) || back;
  const found = open.map((e) => {
    const theirs = parts(e.title);
    return { target: e, strong: shares(mine.strong, theirs.strong), weak: shares(mine.weak, theirs.weak) };
  }).filter((x) => x.strong || (x.weak && REPAIR.test(t))).sort((a, b) => b.strong - a.strong || b.weak - a.weak);
  const [best, second] = found;
  if (best) return { target: best.target, sure: fixes && best.strong > 0 && best.strong !== second?.strong };
  // «Ya lo arreglé», sin decir qué, y hay una sola cosa abierta.
  const vague = !mine.strong.size && !mine.weak.size;
  if (vague && open.length === 1 && REPAIR.test(t)) return { target: open[0]!, sure: true };
  if (!back) return null;
  // «Ya anda», a secas: quedó resuelto lo que la tenía parada. Una pérdida puede seguir ahí, eso se pregunta.
  const rest = parts(t.replace(WORKING, ' ')), stopped = open.filter((e) => e.type === 'falla' && e.severity === 3);
  if (stopped.length === 1 && !rest.strong.size && !rest.weak.size) return { target: stopped[0]!, sure: true };
  return open.length === 1 ? { target: open[0]!, sure: false } : null;
}

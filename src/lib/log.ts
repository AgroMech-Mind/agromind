/**
 * Anotar, corregir y deshacer. Son funciones puras: reciben lo que hay y devuelven los cambios a guardar,
 * así la vista previa mientras se escribe es exactamente lo que después se guarda.
 */
import type { Change, Data } from '../data/store';
import type { Interpretation } from '../data/sync';
import { machineHours, plausibleReading } from './derive';
import { matchIssue, matchTask, works } from './link';
import { unitOf, type Unit } from './meter';
import { readPhrase, retitle, severityOf, type ReadEvent } from './reader';
import type { Entry, EventType, LogEvent, LogType, Machine, Source, Task } from './types';
import type { View } from './view';

const uuid = (): string => crypto.randomUUID();
const iso = (d: Date): string => d.toISOString();

export type EventFields = Partial<LogEvent> & Pick<LogEvent, 'type' | 'title'>;

function newEvent(org: string, at: Date, when: Date, x: EventFields): LogEvent {
  return {
    id: uuid(), org_id: org, entry_id: null, machine_id: null, severity: null, reading: null, reading_ok: true, worked: null, liters: null,
    cost: null, currency: 'USD', task_id: null, resolves_id: null, doubt: false, reader: 'reglas', voided_at: null,
    ...x, title: x.title.trim().slice(0, 300) || 'Sin detalle', occurred_at: iso(when), created_at: iso(at),
  };
}

const eventsOf = (v: View, machine: string): readonly LogEvent[] => v.byMachine.get(machine) ?? [];
const openOf = (v: View, machine: string, except?: string): LogEvent[] => v.issues.filter((i) => i.machine_id === machine && i.id !== except);
const tasksOf = (v: View, machine: string): Task[] => v.tasks.filter((t) => t.task.machine_id === machine).map((t) => t.task);

/** Las horas que tenía la máquina en ese momento, sin contar el propio evento. */
export function hoursBefore(v: View, machine: string, when: string, except?: string): number {
  const m = v.data.machines.get(machine);
  return m ? machineHours(m, eventsOf(v, machine).filter((e) => e.id !== except), Date.parse(when)) : 0;
}

/** Completa lo que se deduce de la máquina: si la lectura es creíble, y qué service o falla deja resueltos. */
function settle(v: View, e: LogEvent): LogEvent {
  if (!e.machine_id) return { ...e, task_id: null, resolves_id: null, reading_ok: true };
  const reading_ok = e.reading == null || plausibleReading(Number(e.reading), hoursBefore(v, e.machine_id, e.occurred_at, e.id), unitOf(v.data.machines.get(e.machine_id)));
  if (e.type !== 'mant') return { ...e, reading_ok, task_id: null, resolves_id: null };
  const task = e.task_id ? null : matchTask(e.title, tasksOf(v, e.machine_id)), issue = e.resolves_id ? null : matchIssue(e.title, openOf(v, e.machine_id, e.id));
  return { ...e, reading_ok, task_id: e.task_id ?? (task?.sure ? task.target.id : null), resolves_id: e.resolves_id ?? (issue?.sure ? issue.target.id : null) };
}

/** Lo que podría estar relacionado pero no es seguro: se propone para confirmar con un toque. */
export function suggestions(v: View, e: LogEvent): { task: Task | null; issue: LogEvent | null } {
  if (!e.machine_id || e.doubt || (e.type !== 'mant' && e.type !== 'nota')) return { task: null, issue: null };
  const task = e.type === 'mant' && !e.task_id ? matchTask(e.title, tasksOf(v, e.machine_id)) : null;
  const issue = e.resolves_id ? null : matchIssue(e.title, openOf(v, e.machine_id, e.id).filter((i) => i.occurred_at <= e.occurred_at));
  return { task: task?.target ?? null, issue: issue?.target ?? null };
}

/** Sin decir cuál, se habla de algo reciente. */
const RECENT = 30 * 864e5;

/** De qué máquina se habla cuando solo se cuenta el arreglo: «cambio de embrague del tractor», y uno solo tenía roto el embrague. */
function repaired(v: View, read: readonly ReadEvent[], now: Date): string | null {
  const found = new Set<string>();
  for (const e of read) {
    if (e.machine_id) continue;
    if (e.type !== 'mant' && !(e.type === 'nota' && works(e.title))) return null;
    const issue = matchIssue(e.title, v.issues.filter((i) => i.machine_id && (e.candidates.length ? e.candidates.includes(i.machine_id) : i.type === 'falla' && +now - Date.parse(i.occurred_at) < RECENT)));
    if (!issue?.sure) return null;
    found.add(issue.target.machine_id!);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/** «Ya anda»: si algo la tenía parada, es el arreglo de eso. */
function backToWork(v: View, d: EventFields): EventFields {
  const issue = d.type === 'nota' && d.machine_id && works(d.title) ? matchIssue(d.title, openOf(v, d.machine_id)) : null;
  return issue?.sure ? { ...d, type: 'mant', resolves_id: issue.target.id } : d;
}

export interface CaptureInput {
  text: string;
  source: Source;
  /** La máquina elegida en pantalla. */
  machine?: string | null;
  photos?: Blob[];
  now?: Date;
}
export interface Capture { entry: Entry; events: LogEvent[]; clear: boolean; changes: Change[] }

export function capture(v: View, org: string, input: CaptureInput): Capture {
  const now = input.now ?? new Date(), text = input.text.trim().slice(0, 2000), photos = (input.photos ?? []).slice(0, 6), machine = input.machine ?? null;
  const machines = v.machines.map((m) => ({ ...m, hours: v.hours.get(m.id) ?? 0 })), first = readPhrase(text, machines, machine, now);
  const own = machine ?? repaired(v, first.events, now), read = own === machine ? first : readPhrase(text, machines, own, now);
  const when = read.when ?? now, id = uuid();
  const entry: Entry = {
    id, org_id: org, text, source: input.source, photos: photos.map((_, i) => `${org}/${id}/${i}.jpg`),
    occurred_at: iso(when), voided_at: null, created_at: iso(now),
  };
  const drafts: EventFields[] = read.events.length ? read.events.map(({ candidates: _candidates, ...e }) => e)
    : photos.length ? [{ type: 'nota', title: 'Foto sin detalle', machine_id: machine ?? (v.machines.length === 1 ? v.machines[0]!.id : null), doubt: true }] : [];
  // Un arreglo puede cerrar lo que se cuenta en la misma frase, pero dos trabajos no cumplen el mismo service.
  const used = new Set<string>();
  const events = drafts.map((d) => {
    const e = settle(v, newEvent(org, now, when, { ...backToWork(v, d), entry_id: id }));
    const once = (x: string | null) => { if (!x || used.has(x)) return null; used.add(x); return x; };
    return { ...e, task_id: once(e.task_id), resolves_id: once(e.resolves_id) };
  });
  return {
    entry, events, clear: read.clear && !photos.length,
    changes: [
      { kind: 'insert', table: 'entries', row: entry },
      ...events.map((row): Change => ({ kind: 'insert', table: 'events', row })),
      ...photos.map((blob, i): Change => ({ kind: 'photo', path: entry.photos[i]!, blob })),
    ],
  };
}

/** Un registro hecho con botones: ya se sabe todo, no hay nada que interpretar. */
export function tap(v: View, org: string, x: EventFields & { machine_id: string }, now = new Date(), when = now): { entry: Entry; event: LogEvent; changes: Change[] } {
  const entry: Entry = { id: uuid(), org_id: org, text: '', source: 'toque', photos: [], occurred_at: iso(when), voided_at: null, created_at: iso(now) };
  const event = settle(v, newEvent(org, now, when, {
    severity: x.type === 'falla' ? severityOf(x.title) : null, reader: 'persona', ...x, entry_id: entry.id,
  }));
  return { entry, event, changes: [{ kind: 'insert', table: 'entries', row: entry }, { kind: 'insert', table: 'events', row: event }] };
}

/** Marca algo como resuelto o hecho. */
export function resolve(v: View, org: string, target: { issue: LogEvent } | { task: Task }, extra: Partial<LogEvent> = {}): ReturnType<typeof tap> | null {
  const machine_id = 'issue' in target ? target.issue.machine_id : target.task.machine_id;
  if (!machine_id) return null;
  const title = 'task' in target ? target.task.title : target.issue.type === 'pend' ? `Hecho: ${target.issue.title}` : `Resuelto: ${target.issue.title}`;
  return tap(v, org, { type: 'mant', title, ...('issue' in target ? { resolves_id: target.issue.id } : { task_id: target.task.id }), ...extra, machine_id });
}

/** «Hilux 60» se tomó como litros, y eran kilómetros, o al revés: al decir qué fue, la cifra es la misma. */
export const sameFigure = (e: LogEvent, type: EventType): Partial<LogEvent> => (!e.doubt ? {}
  : type === 'horas' && e.worked == null && e.reading == null ? { worked: e.liters, liters: null } : type === 'comb' && e.liters == null ? { liters: e.worked, worked: null } : {});

/** En qué se midió lo que un registro ya tiene anotado: lo dice su máquina o, mientras falte, lo que se contó. Null si no se sabe. */
export function unitSaid(v: View, e: LogEvent): Unit | null {
  const m = v.data.machines.get(e.machine_id ?? '');
  if (m) return unitOf(m);
  for (const t of [e.title, v.data.entries.get(e.entry_id ?? '')?.text ?? '']) {
    const km = /\bkms?\b|kil[oó]metro/i.test(t);
    if (km !== /\b(horas?|hr?s?)\b/i.test(t)) return km ? 'km' : 'h';
  }
  return null;
}

/** Corrige un evento. Si cambia la máquina o el tipo, se vuelve a deducir lo que dependía de eso. */
export function correct(v: View, e: LogEvent, patch: Partial<LogEvent>): Change[] {
  const next: LogEvent = { ...e, ...patch, doubt: patch.doubt ?? false, reader: 'persona' };
  if (patch.machine_id !== undefined && patch.machine_id !== e.machine_id) Object.assign(next, { task_id: null, resolves_id: null });
  if (patch.type && patch.type !== e.type) {
    next.severity = patch.type === 'falla' ? patch.severity ?? severityOf(next.title) : null;
    if (patch.type !== 'mant') { next.task_id = null; next.resolves_id = null; }
  }
  if (patch.type && patch.reading === undefined && patch.worked === undefined && patch.liters === undefined) Object.assign(next, sameFigure(e, patch.type));
  // Ocho horas no son ocho kilómetros: en una máquina que se mide en otra cosa se cuentan, pero no se suman.
  const said = patch.machine_id ? unitSaid(v, e) : null, other = said != null && said !== unitOf(v.data.machines.get(patch.machine_id!));
  if (other && e.worked != null && patch.worked == null) { next.worked = null; if (next.type === 'horas' && next.reading == null) next.type = 'nota'; }
  if (patch.title !== undefined) next.title = patch.title.trim().slice(0, 300) || e.title;
  // «Cambio de embrague del tractor»: al elegir cuál, el título no necesita repetirlo.
  else if (patch.machine_id && !e.machine_id && e.reader !== 'persona') next.title = retitle(e.title, v.data.machines.get(patch.machine_id)!);
  const relink = (patch.machine_id !== undefined && patch.machine_id !== e.machine_id) || (patch.type !== undefined && patch.type !== e.type);
  // Si la persona escribió el número a mano, se le cree.
  if (patch.reading !== undefined && patch.reading_ok === undefined) next.reading_ok = true;
  const settled = relink ? settle(v, next) : next;
  // Y lo que marcaba una no puede ser la primera lectura de la otra sin que alguien lo mire.
  if (other && next.reading != null && patch.reading === undefined && !hoursBefore(v, patch.machine_id!, next.occurred_at, e.id)) settled.reading_ok = false;
  const changed = Object.fromEntries(Object.entries(settled).filter(([k, x]) => x !== e[k as keyof LogEvent])) as Partial<LogEvent>;
  return Object.keys(changed).length ? [{ kind: 'update', table: 'events', id: e.id, patch: changed }] : [];
}

/** Anula un registro entero, o lo recupera. */
export function voidEntry(d: Data, entry: string, undo = false, now = new Date()): Change[] {
  const voided_at = undo ? null : iso(now), was = d.entries.get(entry)?.voided_at;
  const events = [...d.events.values()].filter((e) => e.entry_id === entry && (undo ? e.voided_at === was : !e.voided_at));
  return [
    ...events.map((e): Change => ({ kind: 'update', table: 'events', id: e.id, patch: { voided_at } })),
    { kind: 'update', table: 'entries', id: entry, patch: { voided_at } },
  ];
}

/** Anula un evento. Si era lo único del registro, se anula el registro completo. */
export function voidEvent(d: Data, e: LogEvent, undo = false, now = new Date()): Change[] {
  const others = [...d.events.values()].some((x) => x.entry_id === e.entry_id && x.id !== e.id && !x.voided_at);
  if (e.entry_id && !others) return voidEntry(d, e.entry_id, undo, now);
  return [{ kind: 'update', table: 'events', id: e.id, patch: { voided_at: undo ? null : iso(now) } }];
}

/**
 * Lo que entendió la IA reemplaza a la lectura básica, salvo que la persona ya lo haya tocado:
 * lo que corrige una persona vale más.
 */
export function applyInterpretation(v: View, entryId: string, found: Extract<Interpretation, { ok: true }>['events'], now = new Date()): Change[] {
  const entry = v.data.entries.get(entryId);
  const old = [...v.data.events.values()].filter((e) => e.entry_id === entryId && !e.voided_at);
  if (!entry || entry.voided_at || !found.length || !old.length || old.some((e) => e.reader !== 'reglas')) return [];
  const active = new Set(v.machines.map((m) => m.id)), rest: View = { ...v, issues: v.issues.filter((i) => i.entry_id !== entryId) };
  const events = found.slice(0, 10).map((f) => settle(rest, newEvent(entry.org_id, now, new Date(entry.occurred_at), {
    ...f, machine_id: f.machine_id && active.has(f.machine_id) ? f.machine_id : null, entry_id: entryId, reader: 'ia',
  })));
  return [
    ...old.map((e): Change => ({ kind: 'update', table: 'events', id: e.id, patch: { voided_at: iso(now) } })),
    ...events.map((row): Change => ({ kind: 'insert', table: 'events', row })),
  ];
}

// ---------- Botones de la carga rápida ----------

export interface Shortcut { label: string; type: LogType; title: string; severity?: number; task?: Task; ask?: 'liters' | 'hours' }

const COMMON: Shortcut[] = [
  { label: 'No arranca', type: 'falla', title: 'No arranca', severity: 3 },
  { label: 'Se paró', type: 'falla', title: 'Se paró', severity: 3 },
  { label: 'Pierde aceite', type: 'falla', title: 'Pierde aceite', severity: 2 },
  { label: 'Levanta temperatura', type: 'falla', title: 'Levanta temperatura', severity: 3 },
  { label: 'Ruido raro', type: 'falla', title: 'Ruido raro', severity: 1 },
  { label: 'Pinchó', type: 'falla', title: 'Pinchó una rueda', severity: 1 },
  { label: 'Engrasé', type: 'mant', title: 'Engrase' },
  { label: 'Cambié aceite y filtros', type: 'mant', title: 'Cambio de aceite y filtros' },
];
/** Una camioneta no se engrasa todos los días, y lo suyo es la ruta. */
const ON_ROAD: Shortcut[] = [
  { label: 'No arranca', type: 'falla', title: 'No arranca', severity: 3 },
  { label: 'Pinchó', type: 'falla', title: 'Pinchó una rueda', severity: 1 },
  { label: 'Luz en el tablero', type: 'falla', title: 'Luz prendida en el tablero', severity: 2 },
  { label: 'Ruido raro', type: 'falla', title: 'Ruido raro', severity: 1 },
  { label: 'Pierde aceite', type: 'falla', title: 'Pierde aceite', severity: 2 },
  { label: 'Levanta temperatura', type: 'falla', title: 'Levanta temperatura', severity: 3 },
  { label: 'Cambié aceite y filtros', type: 'mant', title: 'Cambio de aceite y filtros' },
  { label: 'Alineación y balanceo', type: 'mant', title: 'Alineación y balanceo' },
];

/**
 * Lo que más probablemente haya que anotar de esta máquina: primero lo que está por vencer, después lo que
 * se anota seguido en este campo y al final lo común a todas.
 */
export function shortcuts(v: View, m: Machine): Shortcut[] {
  const due = v.tasks.filter((t) => t.task.machine_id === m.id && t.state !== 'al-dia').slice(0, 2)
    .map((t): Shortcut => ({ label: `Hice: ${t.task.title}`, type: 'mant', title: t.task.title, task: t.task }));
  const since = +v.now - 180 * 864e5, count = new Map<string, { n: number; e: LogEvent }>();
  for (const e of v.events) {
    if ((e.type !== 'falla' && e.type !== 'mant') || e.title.length > 32 || e.task_id || e.resolves_id || Date.parse(e.occurred_at) < since) continue;
    if (v.data.machines.get(e.machine_id ?? '')?.category !== m.category) continue;
    const k = `${e.type} ${e.title.toLowerCase()}`, c = count.get(k);
    if (c) c.n++; else count.set(k, { n: 1, e });
  }
  const usual = [...count.values()].filter((c) => c.n >= 3).sort((a, b) => b.n - a.n).slice(0, 4)
    .map(({ e }): Shortcut => ({ label: e.title, type: e.type as LogType, title: e.title, severity: e.severity ?? undefined }));
  const seen = new Set<string>(), out: Shortcut[] = [];
  for (const s of [...due, ...usual, ...(unitOf(m) === 'km' ? ON_ROAD : COMMON)]) { const k = `${s.type} ${s.title.toLowerCase()}`; if (!seen.has(k)) { seen.add(k); out.push(s); } }
  return out.slice(0, 10);
}

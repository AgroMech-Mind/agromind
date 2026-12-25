/**
 * El Excel que se baja, armado como la app: la primera hoja tiene todas las máquinas y cómo están, y después va una para cada una.
 * Al final, el mantenimiento programado y todos los registros juntos. Lo que dice cada renglón sale de sheet.ts; el archivo lo escribe xlsx.ts.
 */
import { byNewest, spent, type TaskStatus } from './derive';
import { date, dueOn, dueText, dueWide, everyText, internal, liters, machineName, meter, money, number, parse, plural, unitIn } from './format';
import { typeLabel, unitOf, type Unit } from './meter';
import { STATE, fleet, historyOf, missing, photosOf, severityTone, sorted, titleOf, typeTone, type FleetRow, type Row, type Tone } from './sheet';
import { plain } from './text';
import { SEVERITY, type Currency, type LogEvent, type Machine } from './types';
import type { View } from './view';
import { letter, tabName, xlsx, type Cell, type Look, type Tab } from './xlsx';

/** Los colores de día de base.css: una planilla de Excel siempre se ve en blanco. */
export const PAPER = {
  bg: '#F4F6F8', sf: '#FFFFFF', tx: '#16202D', mu: '#55616F', bd: '#D3DAE2', ac: '#F28C0C', lk: '#2B5B8E', deep: '#182536',
  ok: '#1B7046', 'ok-bg': '#E3F3EA', wn: '#865000', 'wn-bg': '#FCF1D8', av: '#B43C08', 'av-bg': '#FEEBE0', er: '#B3222B', 'er-bg': '#FCE9EA',
} as const;
const TITLE: Look = { bold: true, size: 16 }, QUIET: Look = { ink: PAPER.mu }, LINK: Look = { ink: PAPER.lk, underline: true }, BASE: Look = { ink: PAPER.tx, align: 'left' };
const HEAD: Look = { ...BASE, bold: true, ink: PAPER.sf, fill: PAPER.deep, line: PAPER.mu, top: true, wrap: true }, SUM: Look = { ...BASE, bold: true, fill: PAPER.bg, line: PAPER.bd }, BODY: Look = { ...BASE, line: PAPER.bd, top: true };
/** La solapa de cada máquina, del color de su estado. */
const FLAG = { critica: PAPER.er, revisar: PAPER.ac, operativa: PAPER.ok } as const;

type Maybe<T> = T | null | undefined | false | '';
interface Column<R> {
  head: string;
  w: number;
  cell: (r: R) => Maybe<Cell>;
  /** Se suma arriba de todo. Al filtrar, suma solo lo que queda a la vista. */
  sum?: true;
  /** Acá se dice cuántos renglones hay: «71 registros». */
  count?: string;
  /** Queda afuera al imprimir. */
  aside?: true;
}

const text = (v: Maybe<string>, look?: Look): Cell | null => (v ? { v: v.replace(/\u00a0/g, ' '), look } : null);
const toned = (t: Tone): Look => (t === 'mu' ? QUIET : { ink: PAPER[t], fill: PAPER[`${t}-bg`] });
const day = (d: Maybe<string | Date>, about = false): Cell | null => (d ? { v: parse(d), look: { format: `dd/mm/yyyy${about ? '" aprox."' : ''}` } } : null);
/** Los decimales, solo si los tiene. */
const places = (n: number): string => { const x = String(n).split('.')[1]; return x ? `.${'0'.repeat(Math.min(2, x.length))}` : ''; };
const figure = (n: number | null): Cell | null => (n == null ? null : { v: Number(n), look: { format: `#,##0${places(Number(n))}`, align: 'right' } });
const cash = (n: number, c: Currency): Cell | null => (n > 0 ? { v: n, look: { format: `"${c === 'USD' ? 'US$' : '$'} "#,##0${Number.isInteger(n) ? '' : '.00'}`, align: 'right' } } : null);
const joined = (list: Maybe<string | number>[], by = ' · '): string => list.filter(Boolean).join(by);

/** Una hoja: de qué es, los totales, los títulos y los renglones. Las columnas que no dicen nada en ningún renglón no van. */
function table<R>(name: string, color: string | undefined, intro: Maybe<Cell>[], columns: Column<R>[], rows: readonly R[]): Tab {
  const all = columns.map((c) => ({ ...c, cells: rows.map((r) => c.cell(r) || null) })), shown = rows.length ? all.filter((c) => c.cells.some(Boolean)) : all;
  const top = intro.filter((c): c is Cell => Boolean(c)).map((c) => [{ ...c, look: { ...BASE, ...c.look } }]), head = top.length + (rows.length ? 2 : 1);
  const below = (i: number) => `${letter(i)}${head + 1}:${letter(i)}${head + rows.length}`;
  const sums = shown.map((c, i): Cell => {
    if (c.count) return { v: rows.length, f: `SUBTOTAL(103,${below(0)})`, look: { ...SUM, format: `[=1]0" ${c.count}";#,##0" ${c.count}s"` } };
    if (!c.sum) return { v: i ? null : 'Total', look: SUM };
    const list = c.cells.filter((x) => x != null), format = list.reduce((a, { look }) => (look!.format!.length > a.length ? look!.format! : a), ''); // con los decimales del que más tenga
    return { v: Math.round(list.reduce((a, x) => a + Number(x.v), 0) * 100) / 100, f: `SUBTOTAL(109,${below(i)})`, look: { ...SUM, align: 'right', format } };
  });
  const aside = shown.findIndex((c) => c.aside);
  return {
    name, color, head, widths: shown.map((c) => c.w), print: aside > 0 ? aside : undefined,
    rows: [...top, ...(rows.length ? [sums] : []), shown.map((c) => ({ v: c.head, look: HEAD })),
      ...rows.map((_, y) => shown.map(({ cells }): Cell => { const x = cells[y]; return { v: null, ...x, look: { ...BODY, wrap: typeof x?.v === 'string', ...x?.look } }; }))],
  };
}

/** Por qué está así una máquina: lo más grave, y cuánto más hay. */
const why = ({ issue, overdue: late, failures, chores }: FleetRow, now: Date): string => joined([
  issue?.title ?? (late && `${late.task.title}, ${late.by === 'fecha' ? `venció el ${date(late.dueDate!)}` : dueText(late, now).main.toLowerCase()}`),
  failures > 1 && `${plural(failures - 1, 'falla')} más`, chores > 0 && plural(chores, 'pendiente'),
]);
/** Cuándo toca un mantenimiento. La que se calcula por el uso también es una fecha, y dice que es aproximada. */
function due(t: TaskStatus, now: Date): Cell | null {
  const { when } = dueWide(t, now), on = dueOn(t, now), x = on?.date === when ? day(on.day, on.about) : text(when);
  return x && { ...x, look: { ...x.look, ...(t.state === 'vencido' ? toned('av') : t.state === 'pronto' ? toned('wn') : null) } };
}
const left = (t: TaskStatus, now: Date): Cell | null => { const x = dueWide(t, now); return text(joined([x.left, x.also], ' ')); };

/** Lo de arriba de la hoja de una máquina: cuál es, cómo está y qué le toca. */
function about(v: View, r: FleetRow, back?: string): Maybe<Cell>[] {
  const { m, issue, next } = r, u = unitOf(m), use = v.use.get(m.id), [tone, label] = STATE[r.state];
  return [
    back && { v: '← Todas las máquinas', look: LINK, to: back },
    { v: machineName(m), look: TITLE },
    text(joined([m.category, m.nickname && joined([m.brand, m.model], ' '), m.year, internal(m) && `${u === 'km' ? 'Patente' : 'Interno'} ${internal(m)}`,
      r.hours > 0 && `${meter(r.hours, u)}${r.read ? ` al ${date(r.read)}` : ''}`, use && `${number(use, u === 'km' ? 0 : 1)} ${u}/día`]), QUIET),
    m.archived ? text('Archivada', { ...QUIET, bold: true }) : text(joined([`${label}${issue ? ` desde el ${date(issue.occurred_at)}` : ''}`, why(r, v.now)], ': '), { bold: true, ink: PAPER[tone] }),
    next && text(`Próximo mantenimiento: ${joined([next.task.title, ...Object.values(dueText(next, v.now))])}`),
  ];
}

/** Cómo siguió un registro, y lo que no tiene columna propia. */
function detail(v: View, { e, by, of }: Row, u: Unit): string {
  const task = e.task_id ? v.data.tasks.get(e.task_id) : undefined, photos = photosOf(v, e);
  return joined([
    by?.title, of && `${of.type === 'falla' ? 'Arregla' : 'Cumple'}: ${of.title} (${date(of.occurred_at)})`,
    task && (task.title === e.title ? 'Programado' : `Programado: ${task.title}`),
    e.type === 'pend' && Number(e.cost) > 0 && `Presupuesto: ${money(Number(e.cost), e.currency)}`,
    e.type !== 'comb' && e.liters != null && liters(Number(e.liters)),
    joined([missing(v, e, u), !e.reading_ok && e.reading != null && `decía ${meter(Number(e.reading), u)}`], ': '),
    photos > 0 && `${plural(photos, 'foto')} en la app`,
  ]);
}

/** Lo que se rompió, se hizo o falta resalta; el combustible y las jornadas, que son la mayoría, no. */
const matters = (e: LogEvent): boolean => ['falla', 'mant', 'rep', 'pend'].includes(e.type);

/** Las columnas del historial. Horas y kilómetros van aparte: sumados no dirían nada. */
function history(v: View, units: readonly Unit[], whose = false): Column<Row>[] {
  const machine = ({ e }: Row) => v.data.machines.get(e.machine_id ?? ''), unit = (r: Row) => unitIn(r.e, machine(r));
  return [
    { head: 'Fecha', w: 13, cell: ({ e }) => day(e.occurred_at) },
    ...(whose ? [{ head: 'Máquina', w: 24, cell: (r: Row) => { const m = machine(r); return m ? text(machineName(m)) : text('Falta la máquina', toned('wn')); } }] : []),
    { head: 'Tipo', w: 17, cell: (r) => { const tone = typeTone(r.e); return text(typeLabel(r.e.type, unit(r)), { bold: matters(r.e), ...(tone !== 'mu' && { ink: PAPER[tone] }) }); } },
    { head: 'Qué pasó', w: 38, count: 'registro', cell: (r) => text(titleOf(r.e, unit(r)), { bold: matters(r.e) }) },
    { head: 'Gravedad', w: 12, cell: ({ e }) => e.severity != null && text(SEVERITY[e.severity], toned(severityTone(e.severity))) },
    { head: 'Se arregló o se hizo', w: 15, cell: ({ e, by }) => (by ? day(by.occurred_at) : e.type === 'falla' ? text('Sin arreglar', { ...toned(severityTone(Math.max(1, e.severity ?? 1))), bold: true }) : e.type === 'pend' && text('Pendiente', toned('wn'))) },
    { head: 'Días', w: 8, cell: ({ days }) => figure(days) },
    { head: 'Detalle', w: 36, cell: (r) => text(detail(v, r, unit(r))) },
    ...units.flatMap((u): Column<Row>[] => [
      { head: `Marcaba (${u})`, w: 14, cell: (r) => unit(r) === u && r.e.reading_ok && figure(r.e.reading) },
      // Una corrección para atrás no resta.
      { head: `Sumó (${u})`, w: 12, sum: true, cell: (r) => unit(r) === u && (r.grew ?? 0) > 0 && figure(r.grew) },
    ]),
    { head: 'Litros', w: 12, sum: true, cell: ({ e }) => e.type === 'comb' && figure(e.liters) },
    { head: 'Costo en pesos', w: 18, sum: true, cell: ({ e }) => e.currency === 'ARS' && cash(spent(e), 'ARS') },
    { head: 'Costo en dólares', w: 16, sum: true, cell: ({ e }) => e.currency === 'USD' && cash(spent(e), 'USD') },
    // En un renglón: es la última columna y sigue de largo.
    { head: 'Mensaje original', w: 60, aside: true, cell: ({ e }) => text(e.entry_id && v.data.entries.get(e.entry_id)?.text, { ...QUIET, wrap: false }) },
  ];
}

/** Lo programado, primero lo más urgente. */
function plans(v: View, name: string, list: readonly TaskStatus[], tabs?: ReadonlyMap<string, string>): Tab {
  const state = { vencido: ['av', 'Vencido'], pronto: ['wn', 'Se acerca'], 'al-dia': ['ok', 'Al día'], hecho: ['mu', 'Hecho'] } as const;
  return table<TaskStatus>(name, undefined, [{ v: 'Mantenimiento programado', look: TITLE }, text(`Al ${date(v.now)}`, QUIET)], [
    { head: 'Toca', w: 19, cell: (t) => due(t, v.now) },
    ...(tabs ? [{ head: 'Máquina', w: 26, cell: ({ task }: TaskStatus) => ({ v: machineName(v.data.machines.get(task.machine_id)!), look: LINK, to: tabs.get(task.machine_id) }) }] : []),
    { head: 'Qué hay que hacer', w: 36, count: 'mantenimiento', cell: ({ task }) => text(task.title, { bold: true }) },
    { head: 'Estado', w: 14, cell: (t) => text(state[t.state][1], toned(state[t.state][0])) },
    { head: 'Falta', w: 22, cell: (t) => left(t, v.now) },
    { head: 'Se repite', w: 28, cell: (t) => text(everyText(t).replace(/^c/, 'C') || 'Una sola vez') },
    { head: 'Se hizo por última vez', w: 16, cell: (t) => day(t.last?.occurred_at) },
  ], list);
}

/** La portada: un renglón por máquina, primero las que necesitan algo, y al tocar su nombre se abre su hoja. */
function cover(v: View, name: string, farm: string, tabs: ReadonlyMap<string, string>, note: Maybe<Cell>): Tab {
  const list = [...sorted(fleet(v), 'estado'), ...fleet(v, v.archived)], use = (u: Unit) => ({ m, hours }: FleetRow) => unitOf(m) === u && hours > 0 && figure(hours);
  const states = (['critica', 'revisar', 'operativa'] as const).map((s) => { const n = list.filter((r) => !r.m.archived && r.state === s).length; return n > 0 && `${n} ${STATE[s][n === 1 ? 1 : 2].toLowerCase()}`; });
  return table<FleetRow>(name, PAPER.deep, [{ v: farm, look: TITLE }, text(`Toda la maquinaria al ${date(v.now)}`, QUIET), text(joined(states), { bold: true }), note], [
    { head: 'Máquina', w: 26, count: 'máquina', cell: ({ m }) => ({ v: machineName(m), look: { ...LINK, bold: true }, to: tabs.get(m.id) }) },
    { head: 'Estado', w: 17, cell: ({ m, state }) => { const [tone, label] = STATE[state]; return m.archived ? text('Archivada', QUIET) : text(label, { ...toned(tone), bold: true }); } },
    { head: 'Por qué', w: 34, cell: (r) => text(why(r, v.now)) },
    { head: 'Desde', w: 13, cell: ({ issue, overdue }) => day(issue?.occurred_at ?? (overdue?.by === 'fecha' && overdue.dueDate)) },
    { head: 'Próximo mantenimiento', w: 28, cell: ({ m, next }) => (next ? text(next.task.title) : !m.archived && text('Sin programar', QUIET)) },
    { head: 'Toca', w: 19, cell: ({ next }) => next && due(next, v.now) },
    { head: 'Falta', w: 18, cell: ({ next }) => next && left(next, v.now) },
    { head: 'Horas', w: 11, cell: use('h') }, { head: 'Kilómetros', w: 13, cell: use('km') }, { head: 'Leído el', w: 13, cell: ({ read }) => day(read) },
    { head: 'Último registro', w: 13, aside: true, cell: ({ last }) => day(last?.occurred_at) }, { head: 'Qué fue', w: 32, cell: ({ last }) => text(last?.title) },
    { head: 'Pesos en 12 meses', w: 18, sum: true, cell: ({ cost }) => cash(cost.ARS, 'ARS') }, { head: 'Dólares en 12 meses', w: 16, sum: true, cell: ({ cost }) => cash(cost.USD, 'USD') },
    { head: 'Tipo', w: 16, cell: ({ m }) => text(m.category) }, { head: 'Marca y modelo', w: 24, cell: ({ m }) => text(joined([m.brand, m.model], ' ')) },
    { head: 'Interno o patente', w: 14, cell: ({ m }) => text(internal(m)) }, { head: 'Año', w: 9, cell: ({ m }) => m.year != null && { v: m.year, look: { format: '0' } } },
  ], list);
}

/** Todo el campo o, con `only`, una sola máquina con lo que tiene programado. */
export function workbook(v: View, farm: string, only?: Machine): Promise<Uint8Array<ArrayBuffer>> {
  const taken = new Set(['history']); // ese nombre se lo guarda Excel
  const name = { all: tabName('Máquinas', taken), loose: tabName('Sin máquina', taken), plans: tabName('Mantenimiento', taken), events: tabName('Todos los registros', taken) };
  const list = only ? fleet(v, [only]) : [...fleet(v), ...fleet(v, v.archived)], tabs = new Map(list.map(({ m }) => [m.id, tabName(machineName(m), taken)]));
  const rows = new Map(list.map(({ m }) => [m.id, historyOf(v, m)])), loose = only ? [] : historyOf(v, null), tasks = v.tasks.filter((t) => tabs.has(t.task.machine_id));
  const sheets = list.map((r) => table(tabs.get(r.m.id)!, r.m.archived ? undefined : FLAG[r.state], about(v, r, only ? undefined : name.all), history(v, [unitOf(r.m)]), rows.get(r.m.id)!));
  if (!only) {
    const missed = `${plural(loose.length, 'registro')} sin máquina: falta decir de cuál ${loose.length === 1 ? 'es' : 'son'}`;
    sheets.unshift(cover(v, name.all, farm, tabs, loose.length > 0 && { v: missed, look: LINK, to: name.loose }));
    if (loose.length) sheets.push(table(name.loose, undefined, [{ v: 'Sin máquina', look: TITLE }, text('Lo que todavía no dice de qué máquina es. En la app, tocalo para completarlo.', QUIET)], history(v, ['h', 'km']), loose));
  }
  if (tasks.length) sheets.push(plans(v, name.plans, tasks, only ? undefined : tabs));
  if (!only) sheets.push(table(name.events, undefined, [{ v: 'Todos los registros', look: TITLE }, text(`${farm}, al ${date(v.now)}. Al filtrar, los totales cambian con lo que queda a la vista.`, QUIET)], history(v, ['h', 'km'], true), [...rows.values(), loose].flat().sort((a, b) => byNewest(a.e, b.e))));
  return xlsx(sheets);
}

/** «mechagro-la-esperanza-el-rojo-24-12-2026.xlsx» */
export const fileName = (farm: string, what: string, now: Date): string => `mechagro-${[farm, what].map((x) => plain(x).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean).join('-')}-${date(now).replace(/\//g, '-')}.xlsx`;

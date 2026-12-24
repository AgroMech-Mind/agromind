/** El historial de una máquina, en una planilla: una hoja por tema, con sus totales y todo separado por mes. */
import { useMemo, useState, type ReactNode } from 'react';
import { download, historyCsv, fileName } from '../../lib/csv';
import { ago, date, liters, machineName, money, number, plural } from '../../lib/format';
import { METER, typeLabel, unitOf } from '../../lib/meter';
import { block, blocks, finds, historyOf, inSheet, type Block, type Row, type SheetKind } from '../../lib/sheet';
import { SEVERITY, type Currency, type LogEvent, type LogType, type Machine } from '../../lib/types';
import type { View } from '../../lib/view';
import { useApp } from '../context';
import { NARROW, PHONE, TABLET, WIDE, useRoom } from '../room';
import { Grid, type Col } from './grid';
import { Icon } from './icons';
import { Badge, Button, Chip, Section, TypeIcon, severityTone, typeTone } from './kit';

/** Con pocos renglones está todo abierto; con muchos, los últimos meses. */
const FEW = 20, FIRST = 10;
/** Cada hoja, y lo que se carga a mano desde ahí. */
const SHEETS: [SheetKind, string, LogType][] = [['todo', 'Todo', 'falla'], ['roturas', 'Roturas', 'falla'], ['trabajos', 'Arreglos y services', 'mant'], ['combustible', 'Combustible', 'comb'], ['uso', 'Horas', 'horas'], ['notas', 'Notas', 'nota']];

/** Pesos y dólares nunca se suman: van uno abajo del otro. */
export const cash = (c: Record<Currency, number>): ReactNode => (['ARS', 'USD'] as const).filter((k) => c[k] > 0).map((k) => <span key={k} className="cash">{money(c[k], k)}</span>);
const costOf = (e: LogEvent): ReactNode => (e.cost != null && Number(e.cost) > 0 ? money(Number(e.cost), e.currency) : null);

/** Lo que falta decir de un registro para que la planilla esté completa. */
export function missing(v: View, e: LogEvent, km: boolean): string | null {
  return e.doubt || !e.machine_id || v.unclear.has(e.id) ? 'Falta completar' : e.reading_ok ? null : `Revisar ${km ? 'los kilómetros' : 'las horas'}`;
}

export function History({ m }: { m: Machine }) {
  const app = useApp(), { view, profile } = app, room = useRoom(), u = unitOf(m), km = u === 'km', meterName = km ? 'Km' : 'Horas';
  const [chosen, setChosen] = useState<SheetKind>('todo'), [q, setQ] = useState(''), [moved, setMoved] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => historyOf(view, m), [view, m]);
  const sheets = SHEETS.map(([kind, name, type]) => ({ kind, name: kind === 'uso' ? meterName : name, type, n: rows.filter((r) => inSheet(r, kind)).length })).filter((s) => s.n > 0 || s.kind === 'todo');
  const sheet = sheets.find((s) => s.kind === chosen) ?? sheets[0]!, { kind } = sheet;
  const list = useMemo(() => rows.filter((r) => inSheet(r, kind) && (!q.trim() || finds(view, r, q))), [rows, kind, q, view]);
  const groups = useMemo(() => blocks(list), [list]);

  const phone = room < TABLET, usage = (r: Row) => [marked(r) && <span key="u">{figure(r)}</span>, r.e.liters != null && <span key="l">{liters(Number(r.e.liters))}</span>].filter(Boolean);
  const photos = (e: LogEvent) => (e.entry_id ? view.data.entries.get(e.entry_id)?.photos.length ?? 0 : 0);
  const title = (e: LogEvent) => (e.type === 'horas' && e.title === METER[u].worked && e.reading != null ? METER[u].reading : e.title);
  /** Lo que marcaba o lo que sumó: solo lo anotado, sin inventar lecturas. */
  const marked = (r: Row) => (r.e.reading != null ? <span className={r.e.reading_ok ? undefined : 'off'}>{number(Number(r.e.reading))}</span> : r.e.worked != null ? `+${number(Number(r.e.worked))}` : null);
  const figure = (r: Row) => <>{marked(r)}{'\u00a0'}{u}</>, grew = ({ grew: n }: Row) => n != null && n !== 0 && `${n > 0 ? '+' : ''}${number(n)}`, added = (b: Block) => b.grew > 0 && `+${number(b.grew)}`;
  /** Cómo siguió: con qué se arregló y cuándo, o qué fue lo que arregló. */
  const follow = ({ e, by, of, days }: Row): ReactNode => {
    const task = e.task_id ? view.data.tasks.get(e.task_id) : undefined;
    if (e.type === 'falla') return by ? <small className="ok">Arreglada el {date(by.occurred_at)}{days ? ` · ${plural(days, 'día')}` : ''}</small> : <small className={severityTone(Math.max(1, e.severity ?? 1))}>Sin arreglar{days ? ` · ${plural(days, 'día')}` : ''}</small>;
    if (e.type === 'pend') return by ? <small className="ok">Hecho el {date(by.occurred_at)}</small> : <small className="wn">Pendiente</small>;
    if (of) return <small>{of.type === 'falla' ? 'Arregla' : 'Cumple'}: {of.title} ({date(of.occurred_at)})</small>;
    return task ? <small>{task.title === e.title ? 'Programado' : `Programado: ${task.title}`}</small> : null;
  };
  const extra = (e: LogEvent) => { const flag = missing(view, e, km), n = photos(e); return <>{n > 0 && <small>{plural(n, 'foto')}</small>}{flag && <small className="wn">{flag}</small>}</>; };
  /** En el teléfono, lo que marcaba y los litros van abajo de lo que pasó. */
  const beside = (r: Row) => { const list = usage(r); return phone && list.length > 0 && <small className="line">{list}</small>; };
  const open = (e: LogEvent, below?: ReactNode) => <><button type="button" className="open">{title(e)}</button>{below}{extra(e)}</>;
  const day = (head: string, below?: (r: Row) => ReactNode): Col<Row, Block> => ({ head, kind: 'date', cell: (r) => <>{date(r.e.occurred_at)}{below?.(r)}</> });
  const hours: Col<Row, Block> = { head: meterName, kind: 'num', from: TABLET, cell: marked, sum: added };
  const cost: Col<Row, Block> = { head: 'Costo', kind: 'num', cell: (r) => costOf(r.e), sum: (b) => cash(b.sum.cost) };
  const type = (e: LogEvent) => <span className={`kind ${typeTone(e)}`}><TypeIcon e={e} /><span className={phone ? 'sr' : undefined}>{typeLabel(e.type, u)}</span></span>;

  const COLS: Record<SheetKind, Col<Row, Block>[]> = {
    todo: [
      day('Fecha', phone ? (r) => type(r.e) : undefined), { head: 'Tipo', from: TABLET, cell: (r) => type(r.e) },
      { head: 'Qué pasó', kind: 'main', cell: (r) => open(r.e, <>{beside(r)}{follow(r)}</>) },
      hours, { head: 'Litros', kind: 'num', from: TABLET, cell: (r) => r.e.liters != null && number(Number(r.e.liters)), sum: (b) => b.sum.liters > 0 && number(b.sum.liters) }, cost,
    ],
    roturas: [
      day('Se rompió', phone ? undefined : (r) => marked(r) && <small>{figure(r)}</small>),
      { head: 'Qué se rompió', kind: 'main', cell: ({ e, by, cost: c }) => open(e, <>
        {e.severity != null && room < WIDE && <small className={severityTone(e.severity)}>{SEVERITY[e.severity]}</small>}
        {phone && by && <small>{by.title}</small>}{phone && (c.ARS > 0 || c.USD > 0) && <small>{cash(c)}</small>}</>) },
      { head: 'Gravedad', from: WIDE, cell: ({ e }) => e.severity != null && <Badge tone={severityTone(e.severity)}>{SEVERITY[e.severity]}</Badge> },
      { head: 'Se arregló', kind: 'date', sum: (b) => b.open > 0 && <span className="wn">{b.open} sin arreglar</span>, tone: ({ e, by }) => e.type === 'falla' && !by && severityTone(Math.max(1, e.severity ?? 1)),
        cell: ({ e, by, days }) => (e.type !== 'falla' ? null : <>{by ? date(by.occurred_at) : <b>Sin arreglar</b>}<small>{days ? plural(days, 'día') : by ? 'el mismo día' : 'desde hoy'}</small></>) },
      { head: 'Qué se le hizo', kind: 'main', from: TABLET, cell: ({ by }) => by && <button type="button" className="to" onClick={(x) => { x.stopPropagation(); app.edit(by); }}>{by.title}</button> },
      { head: 'Costo', kind: 'num', from: TABLET, cell: (r) => cash(r.cost), sum: (b) => cash(b.repairs) },
    ],
    trabajos: [
      day('Fecha'), { head: 'Qué se hizo', kind: 'main', cell: (r) => open(r.e, <>{beside(r)}{follow(r)}</>) }, hours, cost,
    ],
    combustible: [
      day('Fecha', room === NARROW ? (r) => marked(r) && <small>{figure(r)}</small> : undefined), { head: 'Litros', kind: 'num', cell: (r) => <button type="button" className="open">{r.e.liters != null ? number(Number(r.e.liters)) : 'Sin litros'}</button>, sum: (b) => b.sum.liters > 0 && number(b.sum.liters) },
      { ...hours, from: PHONE, cell: (r) => <>{marked(r)}{r.e.reading != null && r.grew != null && r.grew > 0 && <small>+{number(r.grew)}</small>}{extra(r.e)}</> }, cost,
      { head: 'Por litro', kind: 'num', from: TABLET, cell: ({ e }) => e.cost != null && Number(e.liters) > 0 && money(Math.round(Number(e.cost) / Number(e.liters) * (e.currency === 'USD' ? 100 : 1)) / (e.currency === 'USD' ? 100 : 1), e.currency) },
    ],
    uso: [
      day('Fecha'), { head: 'Marcaba', kind: 'num', cell: (r) => <>{r.e.reading != null && marked(r)}{room === NARROW && <small>{grew(r)}</small>}</>, sum: room === NARROW ? added : undefined }, { head: 'Sumó', kind: 'num', from: PHONE, cell: grew, sum: added },
      { head: 'Anotado con', kind: 'main', cell: (r) => open(r.e) },
    ],
    notas: [
      day('Fecha'), { head: 'Nota', kind: 'main', cell: (r) => open(r.e, follow(r)) }, { head: 'Costo', kind: 'num', from: TABLET, cell: (r) => costOf(r.e) },
    ],
  };

  let above = 0;
  const visible = groups.map((g) => {
    const first = above < FIRST || list.length <= FEW || q.trim() !== '';
    above += g.rows.length;
    return { ...g, shut: !(moved[g.key] ?? first) };
  }).map((g) => (groups.length > 1 ? { ...g, toggle: () => setMoved({ ...moved, [g.key]: g.shut }) } : g));
  const closed = visible.filter((g) => g.shut);
  const total = block('total', kind === 'roturas' ? plural(list.length, 'rotura') : plural(list.length, 'registro'), list);
  return (
    <Section title="Historial" action={<>
      {!m.archived && <Button kind="link" icon="plus" onClick={() => app.add(m.id, sheet.type)}>Cargar</Button>}
      <Button kind="link" icon="download" onClick={() => download(fileName(profile.org.name, machineName(m), view.now), historyCsv(view, view.byMachine.get(m.id) ?? []))}>Excel</Button></>}>
      <div className="tools">
        {sheets.length > 2 && <div className="chips scroll" role="group" aria-label="Qué ver">{sheets.map((s) => <Chip key={s.kind} on={s.kind === kind} onClick={() => setChosen(s.kind)}>{s.name} <i>{number(s.n, 0)}</i></Chip>)}</div>}
        {rows.length > 8 && <label className="search"><Icon name="search" /><input type="search" placeholder="Buscar: correa, 12/2026, marzo…" aria-label="Buscar en el historial" value={q} onChange={(e) => { setQ(e.target.value); setMoved({}); }} /></label>}
      </div>
      {list.length > 0 ? <Grid label={`${sheet.name === 'Todo' ? 'Historial' : sheet.name} de ${machineName(m)}`} cols={COLS[kind]} groups={visible} total={list.length > 1 ? total : undefined} id={(r) => r.e.id} onOpen={(r) => app.edit(r.e)} />
        : <p className="mu">{q.trim() ? `No hay nada que diga «${q.trim()}».` : 'Todavía no hay nada anotado.'}</p>}
      {closed.length > 1 && <Button kind="soft" className="wide" onClick={() => setMoved(Object.fromEntries(groups.map((g) => [g.key, true])))}>Abrir todo ({plural(list.length, 'registro')})</Button>}
    </Section>
  );
}

/** Los últimos registros de todas las máquinas. */
export function Recent({ events }: { events: readonly LogEvent[] }) {
  const { view, edit } = useApp(), phone = useRoom() < TABLET;
  const of = (e: LogEvent) => view.data.machines.get(e.machine_id ?? '');
  const mark = (e: LogEvent) => { const u = unitOf(of(e)); return e.reading != null && e.reading_ok ? <span className="cash">{number(Number(e.reading))}{'\u00a0'}{u}</span> : e.worked != null && <span className="cash">+{number(Number(e.worked))}{'\u00a0'}{u}</span>; };
  const cols: Col<LogEvent>[] = [
    { head: 'Fecha', kind: 'date', w: phone ? undefined : '100px', cell: (e) => <>{date(e.occurred_at)}<small>{ago(e.occurred_at, view.now)}</small></> },
    { head: 'Máquina', w: '25%', from: TABLET, cell: (e) => { const m = of(e); return m ? machineName(m) : <span className="wn">Falta la máquina</span>; } },
    { head: 'Qué pasó', kind: 'main', cell: (e) => { const m = of(e), flag = missing(view, e, unitOf(m) === 'km'); return <><button type="button" className="open">{e.title}</button>{phone && <small>{m ? machineName(m) : 'Falta la máquina'}</small>}{flag && <small className="wn">{flag}</small>}</>; } },
    ...(phone ? [{ head: 'Cuánto', kind: 'num' as const, cell: (e: LogEvent) => <>{costOf(e)}{e.liters != null && <span className="cash">{liters(Number(e.liters))}</span>}{mark(e)}</> }]
      : [{ head: 'Marcaba', kind: 'num' as const, w: '92px', cell: mark }, { head: 'Litros', kind: 'num' as const, w: '66px', cell: (e: LogEvent) => e.liters != null && number(Number(e.liters)) }, { head: 'Costo', kind: 'num' as const, w: '104px', cell: costOf }]),
  ];
  return <Grid label="Últimos registros" cols={cols} groups={[{ key: '', rows: events }]} id={(e) => e.id} onOpen={edit} />;
}

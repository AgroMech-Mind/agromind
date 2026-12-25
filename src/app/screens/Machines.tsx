/** El inicio: toda la maquinaria del campo y cómo está hoy cada una. */
import { useMemo, useState } from 'react';
import type { Change } from '../../data/store';
import type { MachineState } from '../../lib/derive';
import { BRAND_NAMES, readFleet, type NewMachine } from '../../lib/fleet';
import { date, dueCell, dueText, internal, machineDetail, machineName, meter, plural } from '../../lib/format';
import { METER, unitOf } from '../../lib/meter';
import { STATE, fleet, fleetFinds, sorted, type FleetRow, type FleetSort } from '../../lib/sheet';
import { CATEGORIES, type Machine } from '../../lib/types';
import { useApp } from '../context';
import { downloadExcel } from '../excel';
import { Grid, all, type Col } from '../parts/grid';
import { cash } from '../parts/history';
import { Icon } from '../parts/icons';
import { AsyncButton, Button, Empty, Field, NumberInput, Section, Sheet, useOnce } from '../parts/kit';
import { MachineIcon } from '../parts/machine';
import { NARROW, PHONE, SIDE, TABLET, WIDE, useRoom } from '../room';
import { go, swap, useRoute } from '../router';

export function machineRow(org: string, m: NewMachine, now = new Date()): Machine {
  return { id: crypto.randomUUID(), org_id: org, archived: false, serial: null, ...m, hours: m.base_hours, created_at: now.toISOString() };
}
/** Las altas llevan fechas distintas, para que queden en el orden en que se escribieron. */
export const machineChanges = (org: string, list: NewMachine[], now = Date.now()): Change[] =>
  list.map((m, i) => ({ kind: 'insert', table: 'machines', row: machineRow(org, m, new Date(now + i)) }));

const SORT: [FleetSort, string][] = [['nombre', 'Máquina'], ['estado', 'Estado'], ['proximo', 'Próximo mantenimiento'], ['horas', 'Horas'], ['ultimo', 'Último registro'], ['gasto', 'Gastado']];
const STATES = ['critica', 'revisar', 'operativa'] as const;

/** Toda la maquinaria y cómo está hoy: un renglón por máquina, y al tocarlo se abre su hoja. */
export function MachinesScreen() {
  const app = useApp(), { view } = app, route = useRoute(), side = useRoom() >= SIDE, add = () => swap('maquinas?agregar=1');
  const [q, setQ] = useState(''), [old, setOld] = useState(false), [chosen, setOnly] = useState<MachineState | null>(null), [by, setBy] = useState<FleetSort>('estado');
  const rows = useMemo(() => fleet(view), [view]), retired = useMemo(() => fleet(view, view.archived), [view]);
  const count = (s: MachineState) => rows.filter((r) => r.state === s).length, only = chosen && count(chosen) ? chosen : null;
  const list = sorted(rows.filter((r) => (!only || r.state === only) && (!q.trim() || fleetFinds(r, q))), by), adding = route.query.has('agregar');
  const acts = <div className="acts"><Button kind="soft" icon="plus" onClick={add}>Agregar máquina</Button><AsyncButton kind="soft" icon="download" run={() => downloadExcel(app)}>Excel</AsyncButton></div>;
  return (
    <>
      {/* En el teléfono la solapa «Todas» ya hace de título: ese lugar es para las máquinas. */}
      <header className="home"><h1 className={side ? undefined : 'sr'}>Máquinas</h1>
        {rows.length > 0 && <div className="states" role="group" aria-label="Ver según el estado">
          {STATES.map((s) => { const [tone, one, many] = STATE[s], n = count(s); return (
            <button key={s} type="button" className={n ? tone : 'none'} aria-pressed={only === s} disabled={!n} onClick={() => setOnly(only === s ? null : s)}><b>{n}</b><span>{n === 1 ? one : many}</span></button>); })}
        </div>}
        {side && rows.length > 0 && acts}
      </header>
      {!rows.length && <Empty icon="tractor" title="Todavía no cargaste máquinas"><p>Podés escribirlas todas juntas, una por renglón.</p><Button icon="plus" onClick={add}>Agregar máquinas</Button></Empty>}
      {rows.length > 0 && <>
        {rows.length > 8 && <label className="search"><Icon name="search" /><input type="search" placeholder="Buscar" aria-label="Buscar una máquina" value={q} onChange={(e) => setQ(e.target.value)} /></label>}
        {list.length > 0 ? <FleetTable rows={list} label={`Máquinas al ${date(view.now)}`} by={by} onSort={setBy} /> : <p className="mu">No hay ninguna que diga «{q}».</p>}
        {!side && acts}
      </>}
      {retired.length > 0 && <Section title="Archivadas" count={retired.length} action={<Button kind="link" onClick={() => setOld(!old)}>{old ? 'Ocultar' : 'Ver'}</Button>}>{old && <FleetTable rows={retired} label="Máquinas archivadas" archived />}</Section>}
      {adding && <AddSheet onClose={() => swap('maquinas')} />}
    </>
  );
}

function FleetTable({ rows, label, by, onSort, archived = false }: { rows: readonly FleetRow[]; label: string; by?: FleetSort; onSort?: (s: FleetSort) => void; archived?: boolean }) {
  const { view } = useApp(), room = useRoom(), phone = room < TABLET;
  const sort = (s: FleetSort) => onSort && { on: by === s, run: () => onSort(s) }, head = (s: FleetSort) => SORT.find(([k]) => k === s)![1];
  const hours = (r: FleetRow) => (r.hours > 0 ? meter(r.hours, unitOf(r.m)) : null);
  const [name, state, coming, use, last, spent] = (room >= WIDE ? [21, 23, 20, 11, 14, 11] : room >= TABLET ? [30, 30, 24, 16] : room >= PHONE ? [38, 36, 26] : [48, 52]).map((n) => `${n}%`);
  /** Por qué está así y desde cuándo. */
  const why = ({ issue, overdue, failures, chores }: FleetRow) => {
    const more = [failures > 1 && `y ${plural(failures - 1, 'falla')} más`, chores > 0 && plural(chores, 'pendiente')].filter(Boolean).join(' · ');
    return <>{issue ? <small>{issue.title}<span className="br">desde {date(issue.occurred_at)}</span></small> : overdue && <small>{overdue.task.title}<span className="br">{overdue.by === 'fecha' ? `venció ${date(overdue.dueDate!)}` : dueText(overdue, view.now).main.toLowerCase()}</span></small>}{more && <small>{more}</small>}</>;
  };
  const next = ({ next: t }: FleetRow) => {
    if (!t) return <small>Sin programar</small>;
    const [when, note] = dueCell(t, view.now), tone = t.state === 'vencido' ? 'av' : t.state === 'pronto' ? 'wn' : undefined;
    return <><span className="clip">{phone ? t.task.title.replace(/(.)\s*\(.*\)$/, '$1') : t.task.title}</span><small className={tone}>{t.hoursLeft != null && t.hoursLeft > 0 && t.by === 'horas' ? <>Faltan {meter(t.hoursLeft, t.unit)}<span className="br">{when === 'Sin fecha' ? '' : `cerca del ${when}`}</span></> : <>{when} {note}</>}</small></>;
  };
  /** En el teléfono, lo que marca va abajo del nombre, al lado del dibujo. */
  const short = (r: FleetRow) => <>
    <a href={`#/maquinas/${r.m.id}`} className="open">{machineName(r.m)}</a>{!r.m.nickname && internal(r.m) && <> <small className="in">{internal(r.m)}</small></>}
    {r.m.nickname && <small>{[r.m.brand, r.m.model].filter(Boolean).join(' ')}</small>}
    <span className="mq"><MachineIcon category={r.m.category} /><small>{hours(r) ? <><b>{hours(r)}</b>{r.read && <span className="br">al {date(r.read)}</span>}</> : r.m.category}</small></span></>;
  const cols: Col<FleetRow>[] = [
    { head: head('nombre'), kind: 'main', w: archived ? undefined : name, sort: sort('nombre'), cell: (r) => (phone ? short(r)
      : <span className="mq"><MachineIcon category={r.m.category} /><span><a href={`#/maquinas/${r.m.id}`} className="open">{machineName(r.m)}</a><small>{machineDetail(r.m)}</small></span></span>) },
    ...(archived ? [] : [
      { head: head('estado'), w: state, sort: sort('estado'), tone: (r: FleetRow) => `st ${STATE[r.state][0]}`, cell: (r: FleetRow) => <><b>{STATE[r.state][1]}</b>{why(r)}{room === NARROW && r.next && <div className="then">{next(r)}</div>}</> },
      { head: phone ? 'Próximo' : head('proximo'), w: coming, from: PHONE, sort: sort('proximo'), cell: next },
    ]),
    { head: 'Horas', kind: 'num', w: use, from: TABLET, sort: sort('horas'), cell: (r) => <>{hours(r) ?? '–'}{r.read && <small>al {date(r.read)}</small>}</> },
    { head: head('ultimo'), w: last, from: WIDE, sort: sort('ultimo'), cell: (r) => (r.last ? <>{date(r.last.occurred_at)}<small className="clip">{r.last.title}</small></> : <small>Nada todavía</small>) },
    { head: 'Gastado en 12 meses', kind: 'num', w: spent, from: WIDE, sort: sort('gasto'), cell: (r) => (r.cost.ARS || r.cost.USD ? cash(r.cost) : '–') },
  ];
  return <Grid label={label} cols={cols} groups={all(rows)} id={(r) => r.m.id} onOpen={(r) => go(`maquinas/${r.m.id}`)} />;
}

export function FleetPreview({ list }: { list: NewMachine[] }) {
  return <ul className="fleet">{list.map((m, i) => <li key={i}><MachineIcon category={m.category} /><span><b>{machineName({ ...m, internal_code: m.internal_code })}</b><small>{[m.nickname && [m.brand, m.model].filter(Boolean).join(' '), m.category, m.year, m.internal_code, m.base_hours ? meter(m.base_hours, unitOf(m)) : null].filter(Boolean).join(' · ')}</small></span></li>)}</ul>;
}

export const FLEET_EXAMPLE = 'John Deere 6155M 2019, 4820 horas\nCosechadora New Holland CR 7.90, 3100 horas\nToyota Hilux 2019, 85.000 km\nTolva Cestari';

function AddSheet({ onClose }: { onClose: () => void }) {
  const { profile, save, toast } = useApp(), once = useOnce(), [text, setText] = useState(''), [form, setForm] = useState(false);
  const list = useMemo(() => readFleet(text), [text]);
  const [one, setOne] = useState<NewMachine>({ category: 'Tractor', brand: '', model: '', year: null, internal_code: null, nickname: null, base_hours: 0 });
  const add = (l: NewMachine[]) => once(async () => {
    const changes = machineChanges(profile.org.id, l);
    if (!await save(changes)) return;
    toast({ text: l.length === 1 ? 'Máquina agregada' : `${l.length} máquinas agregadas` });
    const only = changes.length === 1 && changes[0]!.kind === 'insert' ? changes[0]!.row.id : null;
    if (only) go(`maquinas/${only}`); else onClose();
  });
  const valid = one.model.trim() || one.brand.trim() || one.nickname?.trim();
  return form ? (
    <Sheet title="Agregar una máquina" onClose={onClose} footer={<><Button kind="soft" onClick={() => setForm(false)}>Volver</Button><Button disabled={!valid} onClick={() => void add([one])}>Agregar</Button></>}>
      <MachineFields m={one} onChange={(x) => setOne({ ...one, ...x })} />
      <Field label={`${METER[unitOf(one)].name} que tiene hoy`}>{(id) => <NumberInput id={id} unit={unitOf(one)} value={one.base_hours || null} onChange={(n) => setOne({ ...one, base_hours: n ?? 0 })} />}</Field>
    </Sheet>
  ) : (
    <Sheet title="Agregar máquinas" onClose={onClose} footer={<><Button kind="soft" onClick={() => setForm(true)}>Con formulario</Button><Button disabled={!list.length} onClick={() => void add(list)}>{list.length > 1 ? `Agregar ${list.length}` : 'Agregar'}</Button></>}>
      <Field label="Una por renglón, como te salga" hint="Marca y modelo alcanzan. Si sabés el año y las horas o los kilómetros, mejor.">{(id) => <textarea id={id} rows={6} autoFocus placeholder={FLEET_EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      {list.length > 0 && <FleetPreview list={list} />}
    </Sheet>
  );
}

type Fields = Pick<Machine, 'category' | 'brand' | 'model' | 'year' | 'nickname' | 'internal_code'>;
export function MachineFields({ m, onChange }: { m: Fields; onChange: (x: Partial<Fields>) => void }) {
  return (
    <>
      <Field label="Qué es">{(id) => <span className="pick"><MachineIcon category={m.category} /><select id={id} value={m.category} onChange={(e) => onChange({ category: e.target.value })}>{[...new Set([...CATEGORIES, m.category])].map((c) => <option key={c}>{c}</option>)}</select></span>}</Field>
      <div className="two">
        <Field label="Marca">{(id) => <><input id={id} list="marcas" maxLength={80} autoComplete="off" value={m.brand} onChange={(e) => onChange({ brand: e.target.value })} /><datalist id="marcas">{BRAND_NAMES.map((b) => <option key={b} value={b} />)}</datalist></>}</Field>
        <Field label="Modelo">{(id) => <input id={id} maxLength={80} autoComplete="off" value={m.model} onChange={(e) => onChange({ model: e.target.value })} />}</Field>
      </div>
      <Field label="¿Cómo le dicen en el campo? (opcional)" hint="Vas a poder nombrarla así al hablar.">{(id) => <input id={id} maxLength={60} autoComplete="off" placeholder="El Colorado" value={m.nickname ?? ''} onChange={(e) => onChange({ nickname: e.target.value || null })} />}</Field>
      <div className="two">
        <Field label="Año">{(id) => <input id={id} inputMode="numeric" maxLength={4} autoComplete="off" value={m.year ?? ''} onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')); onChange({ year: n || null }); }} />}</Field>
        <Field label={unitOf(m) === 'km' ? 'Patente' : 'Interno'}>{(id) => <input id={id} maxLength={40} autoComplete="off" placeholder={unitOf(m) === 'km' ? 'AB 123 CD' : 'TR-01'} value={m.internal_code ?? ''} onChange={(e) => onChange({ internal_code: e.target.value || null })} />}</Field>
      </div>
    </>
  );
}

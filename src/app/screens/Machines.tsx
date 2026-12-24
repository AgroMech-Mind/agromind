/** Las máquinas del campo y cómo está cada una. */
import { useMemo, useState } from 'react';
import type { Change } from '../../data/store';
import { readFleet, type NewMachine } from '../../lib/fleet';
import { machineDetail, machineName, meter, plural } from '../../lib/format';
import { METER, unitOf } from '../../lib/meter';
import { plain } from '../../lib/text';
import { CATEGORIES, WITHOUT_METER, type Machine } from '../../lib/types';
import { useApp } from '../context';
import { Icon } from '../parts/icons';
import { Badge, Button, Empty, Field, NumberInput, Section, Sheet, useOnce } from '../parts/kit';
import { MachineIcon, MachineTile } from '../parts/machine';
import { go, swap, useRoute } from '../router';
import { BRAND_NAMES } from '../../lib/fleet';

export const STATE = { critica: ['er', 'Falla crítica'], revisar: ['wn', 'Para revisar'], operativa: ['ok', 'Operativa'] } as const;

export function machineRow(org: string, m: NewMachine, now = new Date()): Machine {
  return { id: crypto.randomUUID(), org_id: org, archived: false, serial: null, ...m, hours: m.base_hours, created_at: now.toISOString() };
}
/** Las altas llevan fechas distintas, para que queden en el orden en que se escribieron. */
export const machineChanges = (org: string, list: NewMachine[], now = Date.now()): Change[] =>
  list.map((m, i) => ({ kind: 'insert', table: 'machines', row: machineRow(org, m, new Date(now + i)) }));

export function MachinesScreen() {
  const { view } = useApp(), route = useRoute();
  const [q, setQ] = useState(''), [old, setOld] = useState(false);
  const adding = route.query.has('agregar'), t = plain(q.trim());
  const list = view.machines.filter((m) => !t || plain([m.nickname, m.brand, m.model, m.category, m.internal_code].join(' ')).includes(t));
  return (
    <>
      <header className="head"><h1>Máquinas</h1><Button icon="plus" onClick={() => swap('maquinas?agregar=1')}>Agregar</Button></header>
      {view.machines.length > 6 && <label className="search"><Icon name="search" /><input type="search" placeholder="Buscar" aria-label="Buscar una máquina" value={q} onChange={(e) => setQ(e.target.value)} /></label>}
      {!view.machines.length && <Empty icon="tractor" title="Todavía no cargaste máquinas"><p>Podés escribirlas todas juntas, una por renglón.</p><Button icon="plus" onClick={() => swap('maquinas?agregar=1')}>Agregar máquinas</Button></Empty>}
      <div className="grid">{list.map((m) => <MachineCard key={m.id} m={m} />)}</div>
      {t && !list.length && <p className="mu">No hay ninguna que diga «{q}».</p>}
      {view.archived.length > 0 && <Section title="Archivadas" count={view.archived.length} action={<Button kind="link" onClick={() => setOld(!old)}>{old ? 'Ocultar' : 'Ver'}</Button>}>{old && <div className="grid">{view.archived.map((m) => <MachineCard key={m.id} m={m} />)}</div>}</Section>}
      {adding && <AddSheet onClose={() => swap('maquinas')} />}
    </>
  );
}

function MachineCard({ m }: { m: Machine }) {
  const { view } = useApp(), h = view.hours.get(m.id) ?? 0, [tone, label] = STATE[view.state.get(m.id) ?? 'operativa'];
  const own = view.issues.filter((i) => i.machine_id === m.id), failures = own.filter((i) => i.type === 'falla').length, todo = own.length - failures;
  const due = view.tasks.filter((t) => t.task.machine_id === m.id && t.state !== 'al-dia').length;
  return (
    <a href={`#/maquinas/${m.id}`} className="card mac">
      <MachineTile m={m} tone={m.archived ? 'ok' : tone} />
      <span className="mac-t">
        <b>{machineName(m)}</b>
        <small>{[machineDetail(m), h > 0 ? meter(h, unitOf(m)) : WITHOUT_METER.has(m.category) ? '' : `Sin ${METER[unitOf(m)].name.toLowerCase()}`].filter(Boolean).join(' · ')}</small>
        {!m.archived && <span className="mac-f"><Badge tone={tone}>{label}</Badge>
          <small>{[failures && plural(failures, 'falla'), todo && plural(todo, 'pendiente'), due && plural(due, 'mantenimiento')].filter(Boolean).join(' · ')}</small></span>}
      </span>
    </a>
  );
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

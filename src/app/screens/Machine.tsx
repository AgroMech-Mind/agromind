/** Una máquina: cómo está, qué le toca y todo lo que le pasó. */
import { useMemo, useState } from 'react';
import type { Change } from '../../data/store';
import { addDays, consumption, dateKey, totals, type TaskStatus } from '../../lib/derive';
import { ago, liters, machineDetail, machineName, meter, money, number } from '../../lib/format';
import { tap } from '../../lib/log';
import { METER, typeLabel, unitOf } from '../../lib/meter';
import { plain } from '../../lib/text';
import { WITHOUT_METER, type EventType, type Machine, type Task } from '../../lib/types';
import { useApp } from '../context';
import { Timeline } from '../parts/event';
import { Icon } from '../parts/icons';
import { Badge, Button, Chip, Empty, Facts, Field, NumberInput, Section, Sheet, useOnce } from '../parts/kit';
import { MachineTile } from '../parts/machine';
import { go } from '../router';
import { MachineFields, STATE } from './Machines';
import { IssueCard, TaskCard } from './Todo';

const FILTERS: [string, EventType[]][] = [['Todo', []], ['Fallas', ['falla', 'diag']], ['Mantenimiento', ['mant', 'rep', 'orden']], ['Combustible', ['comb']], ['Horas', ['horas']], ['Notas', ['nota', 'pend']]];
const PAGE = 40;

export function MachineScreen({ id }: { id: string }) {
  const app = useApp(), { view } = app, m = view.data.machines.get(id);
  const [filter, setFilter] = useState(0), [q, setQ] = useState(''), [shown, setShown] = useState(PAGE), [sheet, setSheet] = useState<'datos' | 'horas' | { plan: Task | null } | null>(null);
  const all = view.byMachine.get(id) ?? [], t = plain(q.trim());
  const list = useMemo(() => {
    const types = FILTERS[filter]![1];
    return all.filter((e) => (!types.length || types.includes(e.type)) && (!t || plain(`${e.title} ${e.entry_id ? view.data.entries.get(e.entry_id)?.text ?? '' : ''} ${typeLabel(e.type, unitOf(m))}`).includes(t)));
  }, [all, filter, t, view.data.entries, m]);
  const year = useMemo(() => (m ? totals([m], all, { from: +addDays(view.now, -365), to: +view.now })[0]! : null), [m, all, view.now]);

  if (!m || !year) return <Empty icon="tractor" title="Esa máquina no está"><Button onClick={() => go('maquinas')}>Ver todas</Button></Empty>;
  const h = view.hours.get(id) ?? 0, use = view.use.get(id), [tone, label] = STATE[view.state.get(id) ?? 'operativa'], u = unitOf(m), km = u === 'km', rate = consumption(year);
  const issues = view.issues.filter((i) => i.machine_id === id), tasks = view.tasks.filter((x) => x.task.machine_id === id);
  const spending = (['ARS', 'USD'] as const).filter((c) => year.cost[c] > 0).map((c) => money(year.cost[c], c)), facts: [string, ...string[]][] = [];
  if (spending.length) facts.push(['Gastado en 12 meses', ...spending]);
  if (year.liters > 0) facts.push([`${km ? 'Combustible' : 'Gasoil'} en 12 meses`, liters(year.liters)]);
  if (rate) facts.push(['Consumo', `${number(rate)}\u00a0${METER[u].rate}`]);

  return (
    <>
      <a href="#/maquinas" className="crumb"><Icon name="back" size={18} />Máquinas</a>
      <header className="who">
        <MachineTile m={m} tone={m.archived ? 'ok' : tone} />
        <div><h1>{machineName(m)}</h1><p><span className="mu">{[machineDetail(m), m.year].filter(Boolean).join(' · ')}</span><Badge tone={m.archived ? 'mu' : tone}>{m.archived ? 'Archivada' : label}</Badge></p></div>
      </header>
      <div className="card hero night">
        <div className="hero-r">
          <button type="button" className={h > 0 ? 'hero-h' : 'hero-h none'} onClick={() => setSheet('horas')} disabled={m.archived}>
            <b>{h > 0 ? meter(h, u) : WITHOUT_METER.has(m.category) ? 'Sin horómetro' : km ? 'Sin kilómetros cargados' : 'Sin horas cargadas'}{!m.archived && <Icon name="edit" />}</b>
            <small>{use ? (km ? `Unos ${number(use, 0)} km por día` : `Unas ${number(use)} horas por día`) : m.archived ? '' : h > 0 ? `Tocá para actualizar${km ? 'los' : 'las'}` : `Tocá para cargar ${km ? 'kilómetros' : 'horas'}`}</small>
          </button>
          {!m.archived && <Button icon="mic" onClick={() => go(`?maquina=${id}`)}>Registrar</Button>}
        </div>
        {facts.length > 0 && <Facts list={facts} />}
      </div>
      {issues.length > 0 && <Section title="Abierto" count={issues.length}>{issues.map((e) => <IssueCard key={e.id} e={e} showMachine={false} />)}</Section>}
      {!m.archived && <Section title="Mantenimiento" action={<Button kind="link" icon="plus" onClick={() => setSheet({ plan: null })}>Programar</Button>}>
        {tasks.map((x) => <TaskCard key={x.task.id} t={x} showMachine={false} onEdit={() => setSheet({ plan: x.task })} />)}
        {!tasks.length && <p className="mu">Programá el service y te aviso cuando se acerque, por {km ? 'kilómetros' : 'horas'} o por fecha.</p>}
      </Section>}
      <Section title="Historial" count={list.length}>
        <div className="chips scroll" role="group" aria-label="Filtrar">{FILTERS.map(([name], i) => <Chip key={name} on={i === filter} onClick={() => { setFilter(i); setShown(PAGE); }}>{name === 'Horas' ? METER[u].name : name}</Chip>)}</div>
        {all.length > 8 && <label className="search"><Icon name="search" /><input type="search" placeholder="Buscar en el historial" aria-label="Buscar en el historial" value={q} onChange={(e) => setQ(e.target.value)} /></label>}
        <Timeline events={list.slice(0, shown)} machine={false} />
        {!list.length && <p className="mu">No hay nada con ese filtro.</p>}
        {list.length > shown && <Button kind="soft" onClick={() => setShown(shown + PAGE)}>Ver más</Button>}
      </Section>
      <Button kind="link" icon="edit" onClick={() => setSheet('datos')}>Datos de la máquina</Button>
      {sheet === 'datos' && <DataSheet m={m} onClose={() => setSheet(null)} />}
      {sheet === 'horas' && <HoursSheet m={m} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === 'object' && <PlanSheet m={m} task={sheet.plan} status={tasks.find((x) => x.task.id === sheet.plan?.id)} onClose={() => setSheet(null)} />}
    </>
  );
}

function HoursSheet({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { view, profile, save, toast } = useApp(), once = useOnce(), h = view.hours.get(m.id) ?? 0, [n, setN] = useState<number | null>(null), u = unitOf(m);
  const done = () => once(async () => {
    if (n == null) return;
    // La persona está mirando la máquina y corrige el número: se le cree aunque sea menor.
    const t = tap(view, profile.org.id, { type: 'horas', title: METER[u].reading, machine_id: m.id, reading: n });
    t.event.reading_ok = true;
    if (await save(t.changes)) { onClose(); toast({ text: `${machineName(m)}: ${meter(n, u)}` }); }
  });
  return <Sheet title={METER[u].name} onClose={onClose} footer={<Button disabled={n == null} onClick={() => void done()}>Guardar</Button>}>
    <Field label={`¿Qué marca el ${METER[u].device}?`} hint={h ? `Ahora figura con ${meter(h, u)}` : undefined}>{(id) => <NumberInput id={id} className="huge" autoFocus unit={u} value={n} onChange={setN} />}</Field>
  </Sheet>;
}

function DataSheet({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { save, toast, store } = useApp(), [f, setF] = useState(m);
  const change = (patch: Partial<Machine>): Change[] => [{ kind: 'update', table: 'machines', id: m.id, patch }];
  async function done() {
    const patch: Partial<Machine> = {};
    for (const k of ['category', 'brand', 'model', 'year', 'nickname', 'internal_code', 'serial'] as const) if (f[k] !== m[k]) (patch as Record<string, unknown>)[k] = typeof f[k] === 'string' ? (f[k] as string).trim() : f[k];
    if (!Object.keys(patch).length || await save(change(patch))) onClose();
  }
  async function archive(archived: boolean) {
    if (!await save(change({ archived }))) return;
    onClose();
    toast({ text: archived ? 'Máquina archivada. Su historial se conserva.' : 'Máquina recuperada', actions: [{ label: 'Deshacer', run: () => void store.write(change({ archived: !archived })) }] });
  }
  return (
    <Sheet title="Datos de la máquina" onClose={onClose} footer={<><Button kind={m.archived ? 'soft' : 'danger'} onClick={() => void archive(!m.archived)}>{m.archived ? 'Recuperar' : 'Archivar'}</Button><Button onClick={() => void done()}>Guardar</Button></>}>
      <MachineFields m={f} onChange={(x) => setF({ ...f, ...x })} />
      <Field label="Número de serie (opcional)">{(id) => <input id={id} maxLength={80} autoComplete="off" value={f.serial ?? ''} onChange={(e) => setF({ ...f, serial: e.target.value || null })} />}</Field>
    </Sheet>
  );
}

const IDEAS: Record<string, [string, number | null, number | null][]> = {
  motor: [['Service (aceite y filtros)', 250, null], ['Engrase general', 50, null], ['Filtro de aire', 500, null], ['Aceite de transmisión e hidráulico', 1000, null], ['Batería y correas', null, 180]],
  camioneta: [['Service (aceite y filtros)', 10_000, 365], ['Alineación, balanceo y rotación', 10_000, null], ['Frenos', 20_000, null], ['Filtros de aire y combustible', 20_000, null], ['VTV', null, 365]],
  arrastre: [['Engrase general', null, 7], ['Revisión antes de la campaña', null, 180], ['Rulemanes y cadenas', null, 90]],
};

/** Programar un mantenimiento, por horas o kilómetros, por fecha o lo que pase primero. */
function PlanSheet({ m, task, status, onClose }: { m: Machine; task: Task | null; status: TaskStatus | undefined; onClose: () => void }) {
  const { view, save, toast } = useApp(), once = useOnce(), h = view.hours.get(m.id) ?? 0, byHours = !WITHOUT_METER.has(m.category), u = unitOf(m), km = u === 'km', at = km ? 'los' : 'las';
  const [title, setTitle] = useState(task?.title ?? ''), [everyHours, setEveryHours] = useState(task?.every_hours ?? null), [everyDays, setEveryDays] = useState(task?.every_days ?? null);
  const [lastHours, setLastHours] = useState<number | null>(null), [nextHours, setNextHours] = useState(status?.dueHours ?? null), [nextDate, setNextDate] = useState(status?.dueDate ?? '');
  const canSave = title.trim() !== '' && (everyHours || everyDays || nextHours || nextDate);

  const done = () => once(async () => {
    if (!canSave) return;
    let changes: Change[];
    if (task) {
      const patch: Partial<Task> = {};
      if (title.trim() !== task.title) patch.title = title.trim();
      if (everyHours !== task.every_hours) patch.every_hours = everyHours;
      if (everyDays !== task.every_days) patch.every_days = everyDays;
      // Antes de la primera vez, el vencimiento es el que se cargó; después se cuenta desde la última.
      if (!status?.last) {
        const due = nextHours ?? (everyHours ? h + everyHours : null), date = nextDate || (everyDays ? dateKey(addDays(new Date(), everyDays)) : null);
        if (due !== task.due_hours) patch.due_hours = due;
        if (date !== task.due_date) patch.due_date = date;
      }
      changes = Object.keys(patch).length ? [{ kind: 'update', table: 'tasks', id: task.id, patch }] : [];
    } else {
      const row: Task = {
        id: crypto.randomUUID(), machine_id: m.id, title: title.trim().slice(0, 160), every_hours: everyHours, every_days: everyDays,
        due_hours: everyHours ? (lastHours ?? h) + everyHours : null, due_date: everyDays ? dateKey(addDays(new Date(), everyDays)) : null,
        done_at: null, voided_at: null, created_at: new Date().toISOString(),
      };
      changes = [{ kind: 'insert', table: 'tasks', row }];
    }
    if (await save(changes)) { onClose(); if (!task) toast({ text: 'Programado. Te aviso en «Atender».' }); }
  });
  async function remove() {
    if (!task || !await save([{ kind: 'update', table: 'tasks', id: task.id, patch: { voided_at: new Date().toISOString() } }])) return;
    onClose();
    toast({ text: 'Dejé de avisar de este mantenimiento', actions: [{ label: 'Deshacer', run: () => void save([{ kind: 'update', table: 'tasks', id: task.id, patch: { voided_at: null } }]) }] });
  }

  return (
    <Sheet title={task ? 'Mantenimiento programado' : 'Programar mantenimiento'} onClose={onClose}
      footer={<>{task && <Button kind="danger" onClick={() => void remove()}>Quitar</Button>}<Button disabled={!canSave} onClick={() => void done()}>Guardar</Button></>}>
      {!task && <div className="chips">{IDEAS[km ? 'camioneta' : byHours ? 'motor' : 'arrastre']!.map(([name, eh, ed]) => <Chip key={name} on={title === name} onClick={() => { setTitle(name); setEveryHours(eh); setEveryDays(ed); }}>{name}</Chip>)}</div>}
      <Field label="Qué hay que hacer">{(id) => <input id={id} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <div className="two">
        {byHours && <Field label={km ? 'Cada cuántos kilómetros' : 'Cada cuántas horas'}>{(id) => <NumberInput id={id} unit={u} value={everyHours} onChange={(n) => setEveryHours(n || null)} />}</Field>}
        <Field label="Cada cuántos días">{(id) => <NumberInput id={id} unit="días" value={everyDays} onChange={(n) => setEveryDays(n ? Math.max(1, Math.round(n)) : null)} />}</Field>
      </div>
      {!task && <p className="mu small">Los valores son una guía: ajustalos a lo que dice el manual de tu máquina.</p>}
      {!task && everyHours != null && <Field label={`${km ? '¿A cuántos kilómetros' : '¿A qué horas'} se hizo el último? (opcional)`} hint={`Si no te acordás, cuento desde ahora${h ? ` (${meter(h, u)})` : ''}.`}>{(id) => <NumberInput id={id} unit={u} value={lastHours} onChange={setLastHours} />}</Field>}
      {!task && everyHours != null && <p className="tied mu"><Icon name="clock" />El próximo, a {at} {meter((lastHours ?? h) + everyHours, u)}</p>}
      {task && !status?.last && <div className="two">
        {(task.due_hours != null || everyHours != null) && <Field label={`Próximo a ${at}`}>{(id) => <NumberInput id={id} unit={u} value={nextHours} onChange={setNextHours} />}</Field>}
        {(task.due_date != null || everyDays != null) && <Field label="Próximo el">{(id) => <input id={id} type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />}</Field>}
      </div>}
      {status?.last && <p className="tied mu"><Icon name="check" />Se hizo {ago(status.last.occurred_at, view.now)}</p>}
    </Sheet>
  );
}

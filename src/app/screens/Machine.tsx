/** La hoja de una máquina: cómo está hoy, lo que tiene abierto, lo que le toca y todo lo que le pasó. */
import { useMemo, useState } from 'react';
import type { Change } from '../../data/store';
import { onDay } from '../../lib/dates';
import { addDays, consumption, dateKey, totals, type TaskStatus } from '../../lib/derive';
import { ago, date, liters, machineDetail, machineName, meter, money, number } from '../../lib/format';
import { hoursBefore, tap } from '../../lib/log';
import { METER, unitOf } from '../../lib/meter';
import { STATE, fleet } from '../../lib/sheet';
import { WITHOUT_METER, type Machine, type Task } from '../../lib/types';
import { useApp } from '../context';
import { History } from '../parts/history';
import { Icon } from '../parts/icons';
import { Badge, Button, Chip, DateInput, Empty, Facts, Field, NumberInput, Section, Sheet, WhenField, useOnce } from '../parts/kit';
import { MachineTile } from '../parts/machine';
import { TABLET, WIDE, useRoom } from '../room';
import { go } from '../router';
import { MachineFields } from './Machines';
import { IssueTable, TaskTable } from './Todo';

export function MachineScreen({ id }: { id: string }) {
  const { view } = useApp(), m = view.data.machines.get(id), side = useRoom() >= WIDE;
  const [sheet, setSheet] = useState<'datos' | 'horas' | { plan: Task | null } | null>(null);
  const now = useMemo(() => {
    const own = view.byMachine.get(id) ?? [];
    return m ? { row: fleet(view, [m])[0]!, year: totals([m], own, { from: +addDays(view.now, -365), to: +view.now })[0]! } : null;
  }, [m, id, view]);

  if (!m || !now) return <Empty icon="tractor" title="Esa máquina no está"><Button onClick={() => go('maquinas')}>Ver todas</Button></Empty>;
  const { row, year } = now, h = row.hours, use = view.use.get(id), [tone, label] = STATE[row.state], u = unitOf(m), km = u === 'km', rate = consumption(year);
  const issues = view.issues.filter((i) => i.machine_id === id), tasks = view.tasks.filter((x) => x.task.machine_id === id);
  const spending = (['ARS', 'USD'] as const).filter((c) => year.cost[c] > 0).map((c) => money(year.cost[c], c)), facts: [string, ...string[]][] = [];
  if (spending.length) facts.push(['Gastado', ...spending]);
  if (year.liters > 0) facts.push([km ? 'Combustible' : 'Gasoil', liters(year.liters)]);
  if (rate) facts.push(['Consumo', `${number(rate)}\u00a0${METER[u].rate}`]);
  // Dos planillas cortas van una al lado de la otra cuando hay lugar.
  const pair = side && issues.length > 0 && !m.archived ? TABLET - 1 : undefined;

  return (
    <>
      <div className="top-s">
        <header className="who">
          <MachineTile m={m} tone={m.archived ? 'ok' : tone} />
          <div><h1>{machineName(m)}</h1><p className="mu">{[machineDetail(m), m.year].filter(Boolean).join(' · ')}</p>
            <p><Badge tone={m.archived ? 'mu' : tone}>{m.archived ? 'Archivada' : label}</Badge>{!m.archived && row.issue && <small>desde {date(row.issue.occurred_at)}</small>}</p></div>
          <button type="button" className="icon" aria-label="Datos de la máquina" onClick={() => setSheet('datos')}><Icon name="edit" /></button>
        </header>
        <div className="card hero night">
          <div className="hero-r">
            <button type="button" className={h > 0 ? 'hero-h' : 'hero-h none'} onClick={() => setSheet('horas')} disabled={m.archived}>
              <b>{h > 0 ? meter(h, u) : WITHOUT_METER.has(m.category) ? 'Sin horómetro' : km ? 'Sin kilómetros cargados' : 'Sin horas cargadas'}{!m.archived && <Icon name="edit" />}</b>
              <small>{h > 0 ? [row.read && `Al ${date(row.read)}`, use && `${number(use, km ? 0 : 1)}\u00a0${u}/día`].filter(Boolean).join(' · ') : m.archived ? '' : `Tocá para cargar ${km ? 'kilómetros' : 'horas'}`}</small>
            </button>
            {!m.archived && <Button icon="mic" onClick={() => go(`registrar?maquina=${id}`)}>Registrar</Button>}
          </div>
          {facts.length > 0 && <div className="year"><p className="mu">En los últimos 12 meses</p><Facts list={facts} /></div>}
        </div>
      </div>
      <div className={pair ? 'pair' : undefined}>
        {issues.length > 0 && <Section title="Sin arreglar" count={issues.length}><IssueTable list={issues} label={`Sin arreglar en ${machineName(m)}`} own most={pair} /></Section>}
        {!m.archived && <Section title="Mantenimiento" action={<Button kind="link" icon="plus" onClick={() => setSheet({ plan: null })}>Programar</Button>}>
          {tasks.length > 0 ? <TaskTable list={tasks} label={`Mantenimiento programado de ${machineName(m)}`} own onOpen={(t) => setSheet({ plan: t.task })} most={pair} />
            : <p className="mu">Programá el service y te aviso cuando se acerque, por {km ? 'kilómetros' : 'horas'} o por fecha.</p>}
        </Section>}
      </div>
      <History m={m} />
      {sheet === 'datos' && <DataSheet m={m} onClose={() => setSheet(null)} />}
      {sheet === 'horas' && <HoursSheet m={m} onClose={() => setSheet(null)} />}
      {sheet && typeof sheet === 'object' && <PlanSheet m={m} task={sheet.plan} status={tasks.find((x) => x.task.id === sheet.plan?.id)} onClose={() => setSheet(null)} />}
    </>
  );
}

function HoursSheet({ m, onClose }: { m: Machine; onClose: () => void }) {
  const { view, profile, save, toast } = useApp(), once = useOnce(), today = dateKey(new Date()), [n, setN] = useState<number | null>(null), [day, setDay] = useState(today), u = unitOf(m);
  const at = onDay(day), h = day === today ? view.hours.get(m.id) ?? 0 : hoursBefore(view, m.id, at.toISOString());
  const done = () => once(async () => {
    if (n == null) return;
    const now = new Date(), when = onDay(day, now), t = tap(view, profile.org.id, { type: 'horas', title: METER[u].reading, machine_id: m.id, reading: n }, now, when);
    // La persona está mirando la máquina y corrige el número: se le cree aunque sea menor.
    t.event.reading_ok = true;
    if (await save(t.changes)) { onClose(); toast({ text: `${machineName(m)}: ${meter(n, u)} al ${date(when)}` }); }
  });
  return <Sheet title={METER[u].name} onClose={onClose} footer={<Button disabled={n == null} onClick={() => void done()}>Guardar</Button>}>
    <Field label={`¿Qué ${day === today ? 'marca' : 'marcaba'} el ${METER[u].device}?`} hint={h ? `${day === today ? 'Ahora' : 'Para esa fecha'} figura con ${meter(h, u)}` : undefined}>{(id) => <NumberInput id={id} className="huge" autoFocus unit={u} value={n} onChange={setN} />}</Field>
    <WhenField label="¿Qué día?" value={day} onChange={setDay} />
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
  const [lastHours, setLastHours] = useState<number | null>(null), [lastDate, setLastDate] = useState(''), [nextHours, setNextHours] = useState(status?.dueHours ?? null), [nextDate, setNextDate] = useState(status?.dueDate ?? '');
  const canSave = title.trim() !== '' && (everyHours || everyDays || nextHours || nextDate);
  // Se cuenta desde la última vez: por lo que marcaba, por la fecha o, si no se sabe, desde hoy.
  const since = lastHours ?? (lastDate ? hoursBefore(view, m.id, onDay(lastDate).toISOString()) || h : h), from = lastDate ? onDay(lastDate) : new Date();
  const firstHours = everyHours ? since + everyHours : null, firstDate = everyDays ? dateKey(addDays(from, everyDays)) : null;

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
        due_hours: firstHours, due_date: firstDate,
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
      {!task && (everyHours != null || everyDays != null) && <>
        <div className="two">
          <Field label="¿Cuándo se hizo el último? (opcional)">{(id) => <DateInput id={id} value={lastDate} max={dateKey(new Date())} onChange={setLastDate} />}</Field>
          {everyHours != null && <Field label={`¿A ${km ? 'cuántos kilómetros' : 'qué horas'}? (opcional)`}>{(id) => <NumberInput id={id} unit={u} value={lastHours} onChange={setLastHours} />}</Field>}
        </div>
        <p className="tied mu"><Icon name="calendar" /><span>El próximo, {[firstHours != null && `a ${at} ${meter(firstHours, u)}`, firstDate && `el ${date(firstDate)}`].filter(Boolean).join(' o ')}.{!lastDate && lastHours == null && ` Cuento desde hoy${everyHours && h ? ` (${meter(h, u)})` : ''}.`}</span></p>
      </>}
      {task && !status?.last && <div className="two">
        {(task.due_hours != null || everyHours != null) && <Field label={`Próximo a ${at}`}>{(id) => <NumberInput id={id} unit={u} value={nextHours} onChange={setNextHours} />}</Field>}
        {(task.due_date != null || everyDays != null) && <Field label="Próximo el">{(id) => <DateInput id={id} value={nextDate} onChange={setNextDate} />}</Field>}
      </div>}
      {status?.last && <p className="tied mu"><Icon name="check" />El último se hizo el {date(status.last.occurred_at)} ({ago(status.last.occurred_at, view.now)})</p>}
    </Sheet>
  );
}

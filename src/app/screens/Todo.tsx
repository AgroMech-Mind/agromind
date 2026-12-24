/** Para atender: lo que está roto, lo que vence y lo que quedó pendiente. Cada cosa se cierra desde su renglón. */
import type { TaskStatus } from '../../lib/derive';
import { ago, date, dueCell, dueWide, machineName, meter, plural } from '../../lib/format';
import { SEVERITY, type LogEvent, type Machine } from '../../lib/types';
import { useApp } from '../context';
import { EventBlock } from '../parts/event';
import { Grid, all, type Col } from '../parts/grid';
import { Badge, Button, Empty, Section, severityTone } from '../parts/kit';
import { MachineIcon } from '../parts/machine';
import { NARROW, PHONE, TABLET, WIDE, useRoom } from '../room';
import { go } from '../router';

const Which = ({ m }: { m: Machine | undefined }) => (m ? <span className="which"><MachineIcon category={m.category} />{machineName(m)}</span> : null);

/** Lo que está roto o quedó pendiente, con la fecha desde la que está así. `own`: adentro de la hoja de una máquina, que no hace falta nombrar. */
export function IssueTable({ list, label, own = false, most }: { list: readonly LogEvent[]; label: string; own?: boolean; most?: number }) {
  const { view, edit, finish } = useApp(), room = Math.min(useRoom(), most ?? 9), phone = room < TABLET, of = (e: LogEvent) => view.data.machines.get(e.machine_id ?? '');
  const photos = (e: LogEvent) => (e.entry_id ? view.data.entries.get(e.entry_id)?.photos.length ?? 0 : 0), failures = list.every((e) => e.type === 'falla');
  // Adentro de la máquina, fallas y pendientes van juntos y hay que distinguirlos.
  const badge = (e: LogEvent) => (e.type === 'pend' ? <Badge tone="mu">Pendiente</Badge> : e.severity != null && <Badge tone={severityTone(e.severity)}>{SEVERITY[e.severity]}</Badge>);
  const wide = (w: string) => (phone ? undefined : w), close = (e: LogEvent) => <Button kind="soft" aria-label={`${e.type === 'falla' ? 'Arreglada' : 'Hecho'}: ${e.title}`} onClick={() => finish({ issue: e })}>{e.type === 'falla' ? 'Arreglada' : 'Hecho'}</Button>;
  const cols: Col<LogEvent>[] = [
    { head: failures ? 'Se rompió' : 'Desde', kind: 'date', w: wide('108px'), tone: (e) => e.type === 'falla' && severityTone(e.severity), cell: (e) => <>{date(e.occurred_at)}<small>{ago(e.occurred_at, view.now)}</small></> },
    ...(own ? [] : [{ head: 'Máquina', w: '25%', from: TABLET, cell: (e: LogEvent) => <a href={`#/maquinas/${e.machine_id}`} className="to"><Which m={of(e)} /></a> }]),
    { head: failures ? 'Qué se rompió' : 'Qué es', kind: 'main', cell: (e) => <><button type="button" className="open">{e.title}</button>{phone && <span className="sub">{!own && <Which m={of(e)} />}{badge(e)}</span>}{photos(e) > 0 && <small>{plural(photos(e), 'foto')}</small>}{room === NARROW && close(e)}</> },
    { head: failures ? 'Gravedad' : 'Tipo', w: '100px', from: TABLET, cell: badge },
    { head: 'Cerrar', kind: 'act', w: wide('114px'), from: PHONE, cell: close },
  ];
  return <Grid label={label} cols={cols} groups={all(list)} id={(e) => e.id} onOpen={edit} most={most} />;
}

/** Los mantenimientos programados: cuándo tocan, cuánto falta y cuándo se hizo el último. */
export function TaskTable({ list, label, own = false, onOpen, most }: { list: readonly TaskStatus[]; label: string; own?: boolean; onOpen: (t: TaskStatus) => void; most?: number }) {
  const { view, finish } = useApp(), room = Math.min(useRoom(), most ?? 9), phone = room < TABLET, of = (t: TaskStatus) => view.data.machines.get(t.task.machine_id);
  const tone = (t: TaskStatus) => (t.state === 'vencido' ? 'av' : t.state === 'pronto' && 'wn'), last = (t: TaskStatus) => t.last && date(t.last.occurred_at);
  const every = ({ task, unit }: TaskStatus) => [task.every_hours && `cada ${meter(Number(task.every_hours), unit)}`, task.every_days && `cada ${plural(task.every_days, 'día')}`].filter(Boolean).join(' o ');
  // Adentro de la máquina no va su nombre, y sobra lugar para una columna más.
  const lasts = own ? TABLET : WIDE, wide = (w: string) => (phone ? undefined : w), close = (t: TaskStatus) => <Button kind="soft" aria-label={`Hecho: ${t.task.title}`} onClick={() => finish({ task: t.task })}>Hecho</Button>;
  const cols: Col<TaskStatus>[] = [
    { head: 'Toca', kind: 'date', w: wide('108px'), tone, cell: (t) => { const x = dueWide(t, view.now), [when, note] = phone ? dueCell(t, view.now) : [x.when, x.note]; return <>{when}{note && <small>{note}</small>}</>; } },
    ...(own ? [] : [{ head: 'Máquina', w: '25%', from: TABLET, cell: (t: TaskStatus) => <a href={`#/maquinas/${t.task.machine_id}`} className="to"><Which m={of(t)} /></a> }]),
    { head: 'Mantenimiento', kind: 'main', cell: (t) => <><button type="button" className="open">{t.task.title}</button>{phone && <>{!own && <span className="sub"><Which m={of(t)} /></span>}
      {t.hoursLeft != null && t.hoursLeft > 0 && <small className={tone(t) || undefined}>{t.hoursLeft === 1 ? 'Falta' : 'Faltan'} {meter(t.hoursLeft, t.unit)}</small>}</>}{room < lasts && last(t) && <small>Último: {last(t)}</small>}{room >= WIDE && every(t) && <small>{every(t)}</small>}{room === NARROW && close(t)}</> },
    { head: 'Falta', w: '100px', from: TABLET, cell: (t) => { const x = dueWide(t, view.now); return <><span className={tone(t) || undefined}>{x.left}</span>{x.also && <small>{x.also}</small>}</>; } },
    { head: 'Último', kind: 'date', w: '96px', from: lasts, cell: (t) => last(t) || '–' },
    { head: 'Cerrar', kind: 'act', w: wide('92px'), from: PHONE, cell: close },
  ];
  return <Grid label={label} cols={cols} groups={all(list)} id={(t) => t.task.id} onOpen={onOpen} most={most} />;
}

export function TodoScreen() {
  const { view } = useApp(), open = (t: TaskStatus) => go(`maquinas/${t.task.machine_id}`);
  const failures = view.issues.filter((e) => e.type === 'falla' && !e.doubt && e.machine_id), chores = view.issues.filter((e) => e.type === 'pend' && !e.doubt && e.machine_id);
  const due = view.tasks.filter((t) => t.state !== 'al-dia'), next = view.tasks.filter((t) => t.state === 'al-dia');
  const nothing = !failures.length && !chores.length && !due.length && !view.incomplete.length;
  return (
    <>
      <header className="head"><h1>Para atender</h1><small className="mu">Al {date(view.now)}</small></header>
      {nothing && <Empty icon="check" title={view.events.some((e) => e.type !== 'registro') ? 'No hay nada abierto' : 'Todavía no hay nada anotado'}>
        <p>Las fallas que anotes aparecen acá hasta que se arreglen, junto con los services que vencen.</p>
        {!view.tasks.length && view.machines.length > 0 && <p>Para que te avise de los services, abrí una máquina y tocá «Programar».</p>}
      </Empty>}
      {view.incomplete.length > 0 && <Section title="Falta completar" count={view.incomplete.length}>{view.incomplete.map((e) => <div key={e.id} className="card"><EventBlock e={e} /></div>)}</Section>}
      {failures.length > 0 && <Section title="Fallas sin arreglar" count={failures.length}><IssueTable list={failures} label="Fallas sin arreglar" /></Section>}
      {due.length > 0 && <Section title="Mantenimiento que toca" count={due.length}><TaskTable list={due} label="Mantenimiento que toca" onOpen={open} /></Section>}
      {chores.length > 0 && <Section title="Pendientes" count={chores.length}><IssueTable list={chores} label="Pendientes" /></Section>}
      {next.length > 0 && <Section title="Más adelante" count={next.length}><TaskTable list={next} label="Más adelante" onOpen={open} /></Section>}
    </>
  );
}

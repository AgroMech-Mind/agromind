/** Para atender: lo que está roto, lo que vence y lo que quedó pendiente. Cada cosa se cierra con un toque. */
import { ago, day, hours, machineName, plural } from '../../lib/format';
import { resolve, voidEvent } from '../../lib/log';
import type { TaskStatus } from '../../lib/derive';
import type { LogEvent } from '../../lib/types';
import { useApp } from '../context';
import { EventBlock } from '../parts/event';
import { Icon } from '../parts/icons';
import { Badge, Button, Empty, Section, TypeIcon, typeText, typeTone, useOnce } from '../parts/kit';
import { go } from '../router';

/** Cierra algo y deja a mano agregar el costo o deshacer. */
export function useResolve(): (target: Parameters<typeof resolve>[2], text: string) => Promise<void> {
  const app = useApp(), once = useOnce();
  return (target, text) => once(async () => {
    const r = resolve(app.view, app.profile.org.id, target);
    if (!r || !await app.save(r.changes)) return;
    navigator.vibrate?.(40);
    app.toast({ text, actions: [
      { label: 'Agregar costo', run: () => app.edit(app.store.snapshot().events.get(r.event.id) ?? r.event, 'cost') },
      { label: 'Deshacer', run: () => void app.save(voidEvent(app.store.snapshot(), r.event)) },
    ] });
  });
}

export function dueText(t: TaskStatus, now: Date): string {
  const parts: string[] = [];
  if (t.hoursLeft != null) parts.push(t.hoursLeft <= 0 ? (t.hoursLeft === 0 ? 'Toca ahora' : `Pasado por ${hours(-t.hoursLeft)}`) : `Faltan ${hours(t.hoursLeft)}${t.estimate != null && t.estimate > 0 ? `, unos ${plural(t.estimate, 'día')} a este ritmo` : ''}`);
  if (t.daysLeft != null) parts.push(t.daysLeft < 0 ? `Venció ${ago(t.dueDate!, now)}` : t.daysLeft === 0 ? 'Vence hoy' : t.daysLeft === 1 ? 'Vence mañana' : `Vence en ${t.daysLeft} días (${day(t.dueDate!, now)})`);
  return parts.join(' · ');
}

export function IssueCard({ e, showMachine = true }: { e: LogEvent; showMachine?: boolean }) {
  const { view, edit } = useApp(), close = useResolve(), m = e.machine_id ? view.data.machines.get(e.machine_id) : undefined;
  const photos = e.entry_id ? view.data.entries.get(e.entry_id)?.photos.length : 0;
  return (
    <article className="card item">
      <button type="button" className="item-t" onClick={() => edit(e)}>
        <TypeIcon e={e} />
        <span><b>{e.title}</b><small>{showMachine && m && `${machineName(m)} · `}{ago(e.occurred_at, view.now)}{photos ? ` · ${plural(photos, 'foto')}` : ''}</small></span>
        <Badge tone={typeTone(e)}>{typeText(e).replace('Falla ', '')}</Badge>
      </button>
      <Button kind="soft" icon="check" onClick={() => void close({ issue: e }, e.type === 'falla' ? 'Falla resuelta' : 'Pendiente hecho')}>{e.type === 'falla' ? 'Resuelta' : 'Hecho'}</Button>
    </article>
  );
}

const TONE = { vencido: 'er', pronto: 'wn', 'al-dia': 'ok', hecho: 'mu' } as const;
export function TaskCard({ t, showMachine = true, onEdit }: { t: TaskStatus; showMachine?: boolean; onEdit?: () => void }) {
  const { view } = useApp(), close = useResolve(), m = view.data.machines.get(t.task.machine_id);
  const inner = <>
    <span className={`ti ${TONE[t.state]}`}><Icon name={t.dueHours != null ? 'clock' : 'calendar'} /></span>
    <span><b>{t.task.title}</b><small>{showMachine && m && `${machineName(m)} · `}{dueText(t, view.now)}</small></span>
    {t.state !== 'al-dia' && <Badge tone={TONE[t.state]}>{t.state === 'vencido' ? 'Vencido' : 'Pronto'}</Badge>}
  </>;
  return (
    <article className="card item">
      <button type="button" className="item-t" onClick={() => (onEdit ? onEdit() : go(`maquinas/${t.task.machine_id}`))}>{inner}</button>
      <Button kind="soft" icon="check" onClick={() => void close({ task: t.task }, `${t.task.title}: hecho`)}>Hecho</Button>
    </article>
  );
}

export function TodoScreen() {
  const { view } = useApp();
  const failures = view.issues.filter((e) => e.type === 'falla' && !e.doubt && e.machine_id), chores = view.issues.filter((e) => e.type === 'pend' && !e.doubt && e.machine_id);
  const due = view.tasks.filter((t) => t.state !== 'al-dia'), next = view.tasks.filter((t) => t.state === 'al-dia').slice(0, 5);
  const nothing = !failures.length && !chores.length && !due.length && !view.incomplete.length;
  return (
    <>
      <header className="head"><h1>Para atender</h1></header>
      {nothing && <Empty icon="check" title={view.events.some((e) => e.type !== 'registro') ? 'No hay nada abierto' : 'Todavía no hay nada anotado'}>
        <p>Las fallas que anotes aparecen acá hasta que alguien las resuelva, junto con los services que vencen.</p>
        {!view.tasks.length && view.machines.length > 0 && <p>Para que te avise de los services, abrí una máquina y tocá «Programar».</p>}
      </Empty>}
      {view.incomplete.length > 0 && <Section title="Falta completar" count={view.incomplete.length}>{view.incomplete.map((e) => <div key={e.id} className="card"><EventBlock e={e} /></div>)}</Section>}
      {failures.length > 0 && <Section title="Fallas abiertas" count={failures.length}>{failures.map((e) => <IssueCard key={e.id} e={e} />)}</Section>}
      {due.length > 0 && <Section title="Mantenimiento" count={due.length}>{due.map((t) => <TaskCard key={t.task.id} t={t} />)}</Section>}
      {chores.length > 0 && <Section title="Pendientes" count={chores.length}>{chores.map((e) => <IssueCard key={e.id} e={e} />)}</Section>}
      {next.length > 0 && <Section title="Más adelante">{next.map((t) => <TaskCard key={t.task.id} t={t} />)}</Section>}
    </>
  );
}

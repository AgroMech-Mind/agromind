/** Para atender: lo que está roto, lo que vence y lo que quedó pendiente. Cada cosa se cierra con un toque. */
import { useId } from 'react';
import { ago, dueText, machineName, plural } from '../../lib/format';
import { resolve, voidEvent } from '../../lib/log';
import type { TaskStatus } from '../../lib/derive';
import { SEVERITY, type LogEvent, type Machine } from '../../lib/types';
import { useApp } from '../context';
import { EventBlock } from '../parts/event';
import type { IconName } from '../parts/icons';
import { Badge, Button, Empty, Section, typeTone, useOnce } from '../parts/kit';
import { MachineIcon } from '../parts/machine';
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

interface ItemProps {
  title: string; machine?: Machine | false; badge?: { tone: string; icon?: IconName; text: string } | false; note: string;
  onOpen: () => void; action: string; onDone: () => void;
}
/** Una cosa para atender: qué es a todo el ancho, y abajo de qué máquina y cómo viene. Se abre tocándola en cualquier parte y se cierra con el botón. */
function Item({ title, machine, badge, note, onOpen, action, onDone }: ItemProps) {
  const id = useId();
  return (
    <article className="card item">
      <button type="button" className="item-t" aria-describedby={id} onClick={onOpen}><b>{title}</b></button>
      <p className="item-m" id={id}>
        {machine && <span className="item-w"><MachineIcon category={machine.category} />{machineName(machine)}</span>}
        <small>{badge && <Badge tone={badge.tone} icon={badge.icon}>{badge.text}</Badge>}{note && <span>{note}</span>}</small>
      </p>
      <Button kind="soft" icon="check" aria-label={`${action}: ${title}`} onClick={onDone}>{action}</Button>
    </article>
  );
}

export function IssueCard({ e, showMachine = true }: { e: LogEvent; showMachine?: boolean }) {
  const { view, edit } = useApp(), close = useResolve(), failure = e.type === 'falla';
  const photos = e.entry_id ? view.data.entries.get(e.entry_id)?.photos.length : 0;
  // Adentro de la máquina, fallas y pendientes van en la misma lista y hay que distinguirlos.
  const badge = failure ? e.severity != null && { tone: typeTone(e), icon: 'alert' as const, text: SEVERITY[e.severity]! } : !showMachine && { tone: 'wn', icon: 'flag' as const, text: 'Pendiente' };
  return (
    <Item title={e.title} machine={showMachine && e.machine_id ? view.data.machines.get(e.machine_id) : false} badge={badge}
      note={[ago(e.occurred_at, view.now), photos ? plural(photos, 'foto') : ''].filter(Boolean).join(' · ')} onOpen={() => edit(e)}
      action={failure ? 'Resuelta' : 'Hecho'} onDone={() => void close({ issue: e }, failure ? 'Falla resuelta' : 'Pendiente hecho')} />
  );
}

export function TaskCard({ t, showMachine = true, onEdit }: { t: TaskStatus; showMachine?: boolean; onEdit?: () => void }) {
  const { view } = useApp(), close = useResolve(), { main, rest } = dueText(t, view.now);
  const tone = t.state === 'vencido' ? 'av' : t.state === 'pronto' && 'wn';
  return (
    <Item title={t.task.title} machine={showMachine && view.data.machines.get(t.task.machine_id)}
      badge={tone && { tone, text: main }} note={tone ? rest : [main, rest].filter(Boolean).join(' · ')}
      onOpen={() => (onEdit ? onEdit() : go(`maquinas/${t.task.machine_id}`))} action="Hecho" onDone={() => void close({ task: t.task }, `${t.task.title}: hecho`)} />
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

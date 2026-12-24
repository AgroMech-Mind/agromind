/** Dar algo por arreglado o hecho. Con tocar Guardar alcanza: queda con la fecha de hoy. */
import { useState } from 'react';
import { onDay } from '../../lib/dates';
import { dateKey } from '../../lib/derive';
import { ago, date, machineName } from '../../lib/format';
import { resolve, voidEvent, type Target } from '../../lib/log';
import { METER, unitOf } from '../../lib/meter';
import { capitalize } from '../../lib/text';
import { WITHOUT_METER } from '../../lib/types';
import { useApp } from '../context';
import { MoneyInput, useCurrency } from './editor';
import { Button, Field, NumberInput, Sheet, WhenField, useOnce } from './kit';

export function CloseSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const app = useApp(), { view, profile, save, toast } = app, once = useOnce(), usual = useCurrency();
  const issue = 'issue' in target ? target.issue : null, task = 'task' in target ? target.task : null, failure = issue?.type === 'falla';
  const m = view.data.machines.get((issue ? issue.machine_id : task!.machine_id) ?? ''), u = unitOf(m), min = issue ? dateKey(new Date(issue.occurred_at)) : undefined;
  const [day, setDay] = useState(() => dateKey(new Date())), [what, setWhat] = useState(''), [reading, setReading] = useState<number | null>(null), [cost, setCost] = useState<number | null>(null), [currency, setCurrency] = useState(usual);
  const last = task ? view.tasks.find((t) => t.task.id === task.id)?.last : null, name = issue?.title ?? task!.title;

  const done = () => once(async () => {
    const now = new Date(), at = onDay(min && day < min ? min : day, now, issue?.occurred_at), said = what.trim();
    const r = resolve(view, profile.org.id, target, { ...(said ? { title: task ? `${task.title}: ${said}` : said } : {}), ...(reading != null ? { reading } : {}), ...(cost ? { cost, currency } : {}) }, now, at);
    if (!r || !await save(r.changes)) return;
    navigator.vibrate?.(40);
    onClose();
    const odd = !r.event.reading_ok;
    toast({ text: `${failure ? 'Arreglada' : task ? `${task.title}: hecho` : 'Hecho'} el ${date(at)}${odd ? `. Fijate ${u === 'km' ? 'los kilómetros: no coinciden' : 'las horas: no coinciden'} con lo que marcaba` : ''}`, actions: [
      ...(odd ? [{ label: 'Corregir', run: () => app.edit(app.store.snapshot().events.get(r.event.id) ?? r.event) }] : []),
      { label: 'Deshacer', run: () => void app.save(voidEvent(app.store.snapshot(), r.event)) },
    ] });
  });

  return (
    <Sheet title={failure ? 'Ya se arregló' : 'Ya se hizo'} onClose={onClose} footer={<Button className="big" icon="check" onClick={() => void done()}>Guardar</Button>}>
      <p className="what"><b>{name}</b><small>{[m && machineName(m), issue ? `${failure ? 'se rompió' : 'anotado'} el ${date(issue.occurred_at)} (${ago(issue.occurred_at, view.now)})` : last ? `la última vez, el ${date(last.occurred_at)}` : ''].filter(Boolean).join(' · ')}</small></p>
      <WhenField label={failure ? 'Se arregló el' : 'Se hizo el'} value={day} min={min} onChange={setDay} />
      <Field label={failure ? '¿Qué se le hizo? (opcional)' : 'Detalle (opcional)'}>{(id) => <input id={id} maxLength={200} autoComplete="off" placeholder={failure ? 'Correa nueva' : 'Aceite, filtros, quién lo hizo…'} value={what} onChange={(e) => setWhat(e.target.value)} />}</Field>
      <Field label="¿Cuánto costó? (opcional)">{(id) => <MoneyInput id={id} cost={cost} currency={currency} onChange={(c, k) => { setCost(c); setCurrency(k); }} />}</Field>
      {m && (!WITHOUT_METER.has(m.category) || (view.hours.get(m.id) ?? 0) > 0) && <Field label={`${capitalize(METER[u].device)} (opcional)`}>{(id) => <NumberInput id={id} unit={u} value={reading} onChange={setReading} />}</Field>}
    </Sheet>
  );
}

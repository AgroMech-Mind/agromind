/** Ver y corregir un evento. */
import { useState } from 'react';
import { dateKey } from '../../lib/derive';
import { dayTime, internal, machineName, meter, time, unitIn } from '../../lib/format';
import { correct, sameFigure, unitSaid, voidEvent } from '../../lib/log';
import { METER, typeLabel } from '../../lib/meter';
import { SEVERITY, TYPE_LABEL, type Currency, type LogEvent } from '../../lib/types';
import { capitalize } from '../../lib/text';
import { useApp } from '../context';
import { sendIssue } from '../share';
import { LOG_TYPES, Photos } from './event';
import { Button, Chip, Field, NumberInput, Sheet } from './kit';

const SOURCE = { voz: 'Dictado', texto: 'Escrito', toque: 'Con botones', foto: 'Foto', compartido: 'Compartido desde otra app' };

export function MoneyInput({ cost, currency, onChange, id, autoFocus }: { cost: number | null; currency: Currency; onChange: (cost: number | null, currency: Currency) => void; id?: string; autoFocus?: boolean }) {
  return (
    <div className="money">
      <div className="seg" role="group" aria-label="Moneda">
        {(['ARS', 'USD'] as const).map((c) => <Chip key={c} on={currency === c} onClick={() => onChange(cost, c)}>{c === 'ARS' ? '$' : 'US$'}</Chip>)}
      </div>
      <NumberInput id={id} value={cost} autoFocus={autoFocus} onChange={(n) => onChange(n, currency)} />
    </div>
  );
}

/** La moneda en la que se viene cargando, para no tener que elegirla cada vez. */
export function useCurrency(): Currency {
  return useApp().view.events.find((e) => e.cost != null)?.currency ?? 'ARS';
}

export function EventEditor({ event, focus, onClose }: { event: LogEvent; focus?: 'cost'; onClose: () => void }) {
  const app = useApp(), { view, save, toast } = app, usual = useCurrency();
  const [f, setF] = useState<LogEvent>(() => (event.cost == null ? { ...event, currency: usual } : event));
  const put = (x: Partial<LogEvent>) => setF((o) => ({ ...o, ...x }));
  const entry = event.entry_id ? view.data.entries.get(event.entry_id) : undefined;
  const unit = (id: string | null) => unitIn(event, view.data.machines.get(id ?? ''));
  const system = !(LOG_TYPES as string[]).includes(event.type), u = unit(f.machine_id);
  const tasks = view.tasks.filter((t) => t.task.machine_id === f.machine_id), issues = view.issues.filter((i) => i.machine_id === f.machine_id && i.id !== event.id);
  const linkedTask = f.task_id ? view.data.tasks.get(f.task_id) : undefined, linkedIssue = f.resolves_id ? view.data.events.get(f.resolves_id) : undefined;
  const when = new Date(f.occurred_at);
  const setWhen = (date: string, hour: string) => { const d = new Date(`${date}T${hour || '12:00'}`); if (!Number.isNaN(+d)) put({ occurred_at: d.toISOString() }); };

  /** Lo que anduvo una camioneta no son horas de un tractor: al cambiar de una a otro queda vacío, para poner lo que corresponde. */
  const move = (id: string | null) => put({ machine_id: id, task_id: null, resolves_id: null, ...(unit(id) === u ? {} : { worked: unit(id) === (unitSaid(view, event) ?? unit(id)) ? event.worked : null }) });

  async function done() {
    const patch: Partial<LogEvent> = {};
    for (const k of ['machine_id', 'type', 'title', 'severity', 'reading', 'worked', 'liters', 'cost', 'task_id', 'resolves_id', 'occurred_at'] as const) {
      if (f[k] !== event[k]) (patch as Record<string, unknown>)[k] = f[k];
    }
    if (f.cost != null && f.currency !== event.currency) patch.currency = f.currency;
    if (!f.title.trim()) { toast({ text: 'Falta decir qué pasó.', tone: 'er' }); return; }
    if (Number(f.worked) > METER[u].limit) { toast({ text: `${meter(Number(f.worked), u)} es mucho para un solo registro. Si es lo que marca, va en «${capitalize(METER[u].device)}».`, tone: 'er' }); return; }
    if (await save(correct(view, event, patch))) onClose();
  }
  async function remove() {
    if (!await save(voidEvent(view.data, event))) return;
    onClose();
    toast({ text: 'Registro anulado', actions: [{ label: 'Recuperar', run: () => void save(voidEvent(app.store.snapshot(), event, true)) }] });
  }

  return (
    <Sheet title={system ? 'Registro' : 'Corregir'} onClose={onClose} footer={system ? undefined : <><Button kind="danger" onClick={() => void remove()}>Anular</Button><Button onClick={() => void done()}>Guardar</Button></>}>
      {entry?.text && entry.text.toLowerCase() !== event.title.toLowerCase() && <p className="phrase">«{entry.text}»</p>}
      {entry && entry.photos.length > 0 && <Photos paths={entry.photos} />}
      {system ? <><p><b>{TYPE_LABEL[event.type]}</b></p><p>{event.title}</p></> : (
        <>
          <Field label="Máquina">{(id) => (
            <select id={id} value={f.machine_id ?? ''} onChange={(e) => move(e.target.value || null)}>
              {!f.machine_id && <option value="">Elegí la máquina</option>}
              {view.machines.map((m) => <option key={m.id} value={m.id}>{machineName(m)}{internal(m) && ` (${internal(m)})`}</option>)}
              {view.archived.filter((m) => m.id === event.machine_id).map((m) => <option key={m.id} value={m.id}>{machineName(m)} (archivada)</option>)}
            </select>)}</Field>
          <div className="field"><span className="lab">Qué fue</span><div className="chips">{LOG_TYPES.map((t) => <Chip key={t} on={f.type === t} onClick={() => put({ type: t, severity: t === 'falla' ? f.severity ?? 1 : null, ...sameFigure(f, t) })}>{typeLabel(t, u)}</Chip>)}</div></div>
          <Field label={f.type === 'falla' ? 'Qué le pasa' : 'Detalle'}>{(id) => <textarea id={id} rows={2} maxLength={300} value={f.title} onChange={(e) => put({ title: e.target.value })} />}</Field>
          {f.type === 'falla' && <div className="field"><span className="lab">Gravedad</span><div className="chips">{SEVERITY.map((s, i) => <Chip key={s} on={f.severity === i} onClick={() => put({ severity: i })}>{s}</Chip>)}</div></div>}
          <div className="two">
            <Field label={capitalize(METER[u].device)}>{(id) => <NumberInput id={id} unit={u} value={f.reading == null ? null : Number(f.reading)} onChange={(reading) => put({ reading })} />}</Field>
            {(f.type === 'horas' || f.worked != null) && <Field label={METER[u].worked}>{(id) => <NumberInput id={id} unit={u} value={f.worked == null ? null : Number(f.worked)} onChange={(worked) => put({ worked: worked || null })} />}</Field>}
            {(f.type === 'comb' || f.liters != null) && <Field label="Litros">{(id) => <NumberInput id={id} unit="L" value={f.liters == null ? null : Number(f.liters)} onChange={(liters) => put({ liters: liters || null })} />}</Field>}
          </div>
          <Field label="Costo (opcional)">{(id) => <MoneyInput id={id} autoFocus={focus === 'cost'} cost={f.cost == null ? null : Number(f.cost)} currency={f.currency} onChange={(cost, currency) => put({ cost, currency })} />}</Field>
          {f.type === 'mant' && (tasks.length > 0 || linkedTask) && <Field label="Cumple un mantenimiento programado">{(id) => (
            <select id={id} value={f.task_id ?? ''} onChange={(e) => put({ task_id: e.target.value || null })}><option value="">No</option>
              {linkedTask && !tasks.some((t) => t.task.id === linkedTask.id) && <option value={linkedTask.id}>{linkedTask.title}</option>}
              {tasks.map((t) => <option key={t.task.id} value={t.task.id}>{t.task.title}</option>)}</select>)}</Field>}
          {f.type === 'mant' && (issues.length > 0 || linkedIssue) && <Field label="Resuelve algo que estaba abierto">{(id) => (
            <select id={id} value={f.resolves_id ?? ''} onChange={(e) => put({ resolves_id: e.target.value || null })}><option value="">No</option>
              {linkedIssue && !issues.some((i) => i.id === linkedIssue.id) && <option value={linkedIssue.id}>{linkedIssue.title}</option>}
              {issues.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select>)}</Field>}
          <div className="two">
            <Field label="Fecha">{(id) => <input id={id} type="date" max={dateKey(new Date())} value={dateKey(when)} onChange={(e) => setWhen(e.target.value, time(when))} />}</Field>
            <Field label="Hora">{(id) => <input id={id} type="time" value={time(when)} onChange={(e) => setWhen(dateKey(when), e.target.value)} />}</Field>
          </div>
        </>
      )}
      {event.type === 'falla' && event.machine_id && <Button kind="soft" icon="share" onClick={() => void sendIssue(app, event)}>Mandar al mecánico</Button>}
      <p className="mu small">{[entry && SOURCE[entry.source], `anotado ${dayTime(event.created_at).toLowerCase()}`, event.reader === 'ia' && 'leído con IA'].filter(Boolean).join(' · ')}</p>
    </Sheet>
  );
}

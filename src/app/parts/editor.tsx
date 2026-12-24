/** Ver, corregir y cargar a mano: el mismo formulario, con la fecha a la vista. */
import { useState } from 'react';
import { moveTo, onDay } from '../../lib/dates';
import { dateKey } from '../../lib/derive';
import { date, dateTime, internal, machineName, meter, unitIn } from '../../lib/format';
import { correct, links, resolve, sameFigure, tap, unitSaid, voidEvent } from '../../lib/log';
import { METER, typeLabel } from '../../lib/meter';
import { repairs } from '../../lib/sheet';
import { capitalize } from '../../lib/text';
import { SEVERITY, TYPE_LABEL, type Currency, type LogEvent, type LogType } from '../../lib/types';
import { useApp } from '../context';
import { sendIssue } from '../share';
import { LOG_TYPES, Photos } from './event';
import { Button, Chip, Field, NumberInput, Sheet, WhenField, useOnce } from './kit';

const SOURCE = { voz: 'Dictado', texto: 'Escrito', toque: 'Con botones', foto: 'Foto', compartido: 'Compartido desde otra app' };
const WHEN: Record<LogType, string> = { falla: 'Se rompió el', mant: 'Se hizo el', comb: 'Se cargó el', horas: 'Marcaba eso el', pend: 'Anotado el', nota: 'Fecha' };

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

/** Algo en blanco para completar en la hoja de una máquina. */
const blank = (org: string, machine_id: string, type: LogType, currency: Currency): LogEvent => {
  const now = new Date().toISOString();
  return { id: '', org_id: org, entry_id: null, machine_id, type, title: '', severity: type === 'falla' ? 1 : null, reading: null, reading_ok: true, worked: null, liters: null, cost: null, currency, task_id: null, resolves_id: null, doubt: false, reader: 'persona', occurred_at: now, voided_at: null, created_at: now };
};

/** `event` para corregir uno; `machine` y `type` para cargar uno nuevo. */
type Props = { onClose: () => void } & ({ event: LogEvent; focus?: 'cost' } | { machine: string; type: LogType });
export function EventEditor(props: Props) {
  const { onClose } = props, fresh = 'machine' in props, focus = 'focus' in props ? props.focus : undefined;
  const app = useApp(), { view, save, toast, profile } = app, usual = useCurrency(), once = useOnce();
  const [event] = useState<LogEvent>(() => (fresh ? blank(profile.org.id, props.machine, props.type, usual) : props.event));
  const [f, setF] = useState<LogEvent>(() => (event.cost == null ? { ...event, currency: usual } : event));
  const [day, setDay] = useState(() => dateKey(new Date(event.occurred_at)));
  // Al cargar algo que ya se arregló, van juntas la rotura y su arreglo.
  const [fixed, setFixed] = useState<string | null>(null), [how, setHow] = useState('');
  const put = (x: Partial<LogEvent>) => setF((o) => ({ ...o, ...x }));
  const entry = event.entry_id ? view.data.entries.get(event.entry_id) : undefined;
  const unit = (id: string | null) => unitIn(event, view.data.machines.get(id ?? ''));
  const system = !(LOG_TYPES as string[]).includes(event.type), u = unit(f.machine_id), type = f.type as LogType;
  const tasks = view.tasks.filter((t) => t.task.machine_id === f.machine_id), issues = view.issues.filter((i) => i.machine_id === f.machine_id && i.id !== event.id);
  // Mientras nadie elija, lo nuevo queda enlazado por lo que dice.
  const [tied, setTied] = useState(!fresh), auto = tied ? f : { ...f, ...links(view, { ...f, occurred_at: onDay(day).toISOString() }) };
  const linkedTask = auto.task_id ? view.data.tasks.get(auto.task_id) : undefined, linkedIssue = auto.resolves_id ? view.data.events.get(auto.resolves_id) : undefined;
  const tie = (x: Partial<LogEvent>) => { setTied(true); put({ task_id: auto.task_id, resolves_id: auto.resolves_id, ...x }); };
  const by = event.type === 'falla' || event.type === 'pend' ? repairs(view.events).get(event.id) : undefined, open = !by && event.machine_id !== null && view.issues.some((i) => i.id === event.id);

  /** Lo que anduvo una camioneta no son horas de un tractor: al cambiar de una a otro queda vacío, para poner lo que corresponde. */
  const move = (id: string | null) => put({ machine_id: id, task_id: null, resolves_id: null, ...(unit(id) === u ? {} : { worked: unit(id) === (unitSaid(view, event) ?? unit(id)) ? event.worked : null }) });
  /** El combustible y las horas ya dicen qué son: el detalle no hace falta. */
  const usualTitle = type === 'comb' ? `Carga de ${u === 'km' ? 'combustible' : 'gasoil'}` : type === 'horas' ? (f.reading == null && f.worked != null ? METER[u].worked : METER[u].reading) : '';

  const done = () => once(async () => {
    const title = f.title.trim() || (fresh ? usualTitle : '');
    if (!title) { toast({ text: 'Falta decir qué pasó.', tone: 'er' }); return; }
    if (fresh && type === 'comb' && !f.liters) { toast({ text: 'Faltan los litros.', tone: 'er' }); return; }
    if (fresh && type === 'horas' && f.reading == null && f.worked == null) { toast({ text: `Falta el número del ${METER[u].device}.`, tone: 'er' }); return; }
    if (Number(f.worked) > METER[u].limit) { toast({ text: `${meter(Number(f.worked), u)} es mucho para un solo registro. Si es lo que marca, va en «${capitalize(METER[u].device)}».`, tone: 'er' }); return; }
    if (fresh) {
      const now = new Date(), { severity, reading, worked, liters, currency } = f, repaired = type === 'falla' && fixed !== null, cost = f.cost || null;
      const t = tap(view, profile.org.id, { type, title, machine_id: f.machine_id!, severity, reading, worked, liters, ...(cost && !repaired ? { cost, currency } : { currency }) }, now, onDay(day, now));
      // Queda enlazado con lo que se ve en el formulario, y no con otra cosa.
      if (type === 'mant') Object.assign(t.event, { task_id: auto.task_id, resolves_id: auto.resolves_id });
      const r = repaired ? resolve(view, profile.org.id, { issue: t.event }, { ...(how.trim() ? { title: how.trim() } : {}), ...(cost ? { cost, currency } : {}) }, now, onDay(fixed < day ? day : fixed, now, t.event.occurred_at)) : null;
      if (!await save([...t.changes, ...(r?.changes ?? [])])) return;
      onClose();
      toast({ text: `Anotado el ${date(t.event.occurred_at)}`, actions: [{ label: 'Deshacer', run: () => void save([t.event, ...(r ? [r.event] : [])].flatMap((e) => voidEvent(app.store.snapshot(), e))) }] });
      return;
    }
    const patch: Partial<LogEvent> = {};
    for (const k of ['machine_id', 'type', 'title', 'severity', 'reading', 'worked', 'liters', 'cost', 'task_id', 'resolves_id'] as const) {
      if (f[k] !== event[k]) (patch as Record<string, unknown>)[k] = f[k];
    }
    if (day !== dateKey(new Date(event.occurred_at))) patch.occurred_at = moveTo(event.occurred_at, day).toISOString();
    if (f.cost != null && f.currency !== event.currency) patch.currency = f.currency;
    if (await save(correct(view, event, patch))) onClose();
  });
  async function remove() {
    if (!await save(voidEvent(view.data, event))) return;
    onClose();
    toast({ text: 'Registro anulado', actions: [{ label: 'Recuperar', run: () => void save(voidEvent(app.store.snapshot(), event, true)) }] });
  }

  const m = view.data.machines.get(f.machine_id ?? '');
  const detail = <Field label={type === 'falla' ? '¿Qué se rompió?' : type === 'mant' ? '¿Qué se hizo?' : 'Detalle'}>{(id) => <textarea id={id} rows={2} maxLength={300} value={f.title} placeholder={usualTitle || undefined} onChange={(e) => put({ title: e.target.value })} />}</Field>;
  const figures = (
    <div className="two">
      {(type === 'comb' || f.liters != null) && <Field label="Litros">{(id) => <NumberInput id={id} unit="L" autoFocus={fresh && type === 'comb'} value={f.liters == null ? null : Number(f.liters)} onChange={(liters) => put({ liters: liters || null })} />}</Field>}
      <Field label={capitalize(METER[u].device)}>{(id) => <NumberInput id={id} unit={u} autoFocus={fresh && type === 'horas'} value={f.reading == null ? null : Number(f.reading)} onChange={(reading) => put({ reading })} />}</Field>
      {(type === 'horas' || f.worked != null) && <Field label={METER[u].worked}>{(id) => <NumberInput id={id} unit={u} value={f.worked == null ? null : Number(f.worked)} onChange={(worked) => put({ worked: worked || null })} />}</Field>}
    </div>
  );
  const quick = type === 'comb' || type === 'horas'; // lo que importa es el número: va primero

  return (
    <Sheet title={fresh ? `Cargar en ${m ? machineName(m) : ''}` : system ? 'Registro' : 'Corregir'} onClose={onClose}
      footer={system ? undefined : <>{!fresh && <Button kind="danger" onClick={() => void remove()}>Anular</Button>}<Button onClick={() => void done()}>Guardar</Button></>}>
      {entry?.text && entry.text.toLowerCase() !== event.title.toLowerCase() && <p className="phrase">«{entry.text}»</p>}
      {entry && entry.photos.length > 0 && <Photos paths={entry.photos} />}
      {by && <p className="note ok tied-n"><span>{event.type === 'falla' ? 'Se arregló' : 'Se hizo'} el <b>{date(by.occurred_at)}</b>: {by.title}</span><button type="button" className="inline" onClick={() => app.edit(by)}>Ver</button></p>}
      {open && !system && <Button kind="soft" icon="check" className="wide" onClick={() => app.finish({ issue: event })}>{event.type === 'falla' ? 'Ya se arregló' : 'Ya se hizo'}</Button>}
      {system ? <><p><b>{TYPE_LABEL[event.type]}</b> · {date(event.occurred_at)}</p><p>{event.title}</p></> : (
        <>
          {!fresh && <Field label="Máquina">{(id) => (
            <select id={id} value={f.machine_id ?? ''} onChange={(e) => move(e.target.value || null)}>
              {!f.machine_id && <option value="">Elegí la máquina</option>}
              {view.machines.map((x) => <option key={x.id} value={x.id}>{machineName(x)}{internal(x) && ` (${internal(x)})`}</option>)}
              {view.archived.filter((x) => x.id === event.machine_id).map((x) => <option key={x.id} value={x.id}>{machineName(x)} (archivada)</option>)}
            </select>)}</Field>}
          <div className="field"><span className="lab">Qué fue</span><div className="chips">{LOG_TYPES.map((t) => <Chip key={t} on={type === t} onClick={() => put({ type: t, severity: t === 'falla' ? f.severity ?? 1 : null, ...sameFigure(f, t) })}>{typeLabel(t, u)}</Chip>)}</div></div>
          <WhenField label={WHEN[type]} value={day} onChange={setDay} />
          {quick ? figures : detail}
          {type === 'falla' && <div className="field"><span className="lab">Gravedad</span><div className="chips">{SEVERITY.map((s, i) => <Chip key={s} on={f.severity === i} onClick={() => put({ severity: i })}>{s}</Chip>)}</div></div>}
          {fresh && type === 'falla' && <>
            <div className="field"><span className="lab">¿Ya está arreglada?</span><div className="chips"><Chip on={fixed === null} onClick={() => setFixed(null)}>Todavía no</Chip><Chip on={fixed !== null} onClick={() => setFixed(fixed ?? day)}>Sí, ya se arregló</Chip></div></div>
            {fixed !== null && <><WhenField label="Se arregló el" value={fixed < day ? day : fixed} min={day} onChange={setFixed} />
              <Field label="¿Qué se le hizo? (opcional)">{(id) => <input id={id} maxLength={200} autoComplete="off" value={how} onChange={(e) => setHow(e.target.value)} />}</Field></>}
          </>}
          <Field label={fixed !== null && type === 'falla' ? '¿Cuánto costó arreglarla? (opcional)' : 'Costo (opcional)'}>{(id) => <MoneyInput id={id} autoFocus={focus === 'cost'} cost={f.cost == null ? null : Number(f.cost)} currency={f.currency} onChange={(cost, currency) => put({ cost, currency })} />}</Field>
          {quick ? detail : figures}
          {type === 'mant' && (tasks.length > 0 || linkedTask) && <Field label="Cumple un mantenimiento programado">{(id) => (
            <select id={id} value={auto.task_id ?? ''} onChange={(e) => tie({ task_id: e.target.value || null })}><option value="">No</option>
              {linkedTask && !tasks.some((t) => t.task.id === linkedTask.id) && <option value={linkedTask.id}>{linkedTask.title}</option>}
              {tasks.map((t) => <option key={t.task.id} value={t.task.id}>{t.task.title}</option>)}</select>)}</Field>}
          {type === 'mant' && (issues.length > 0 || linkedIssue) && <Field label="Arregla algo que estaba abierto">{(id) => (
            <select id={id} value={auto.resolves_id ?? ''} onChange={(e) => tie({ resolves_id: e.target.value || null })}><option value="">No</option>
              {linkedIssue && !issues.some((i) => i.id === linkedIssue.id) && <option value={linkedIssue.id}>{linkedIssue.title} ({date(linkedIssue.occurred_at)})</option>}
              {issues.map((i) => <option key={i.id} value={i.id}>{i.title} ({date(i.occurred_at)})</option>)}</select>)}</Field>}
        </>
      )}
      {event.type === 'falla' && !fresh && event.machine_id && <Button kind="soft" icon="share" onClick={() => void sendIssue(app, event)}>Mandar al mecánico</Button>}
      {!fresh && <p className="mu small">{[entry && SOURCE[entry.source], `anotado el ${dateTime(event.created_at)}`, event.reader === 'ia' && 'leído con IA'].filter(Boolean).join(' · ')}</p>}
    </Sheet>
  );
}

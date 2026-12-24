import { candidatesFor, tellsMore } from '../../lib/reader';
import { amountsOf, day, machineName, meter, number, plural, time, unitIn } from '../../lib/format';
import { correct, hoursBefore, suggestions, voidEntry } from '../../lib/log';
import { METER, typeLabel } from '../../lib/meter';
import type { LogEvent, LogType } from '../../lib/types';
import { useApp } from '../context';
import { usePhoto } from '../photos';
import { sendIssue } from '../share';
import { Icon } from './icons';
import { Amounts, Badge, Button, Chip, TypeIcon, typeText, typeTone } from './kit';
import { MachineChip } from './machine';

export const LOG_TYPES: LogType[] = ['falla', 'mant', 'comb', 'horas', 'pend', 'nota'];

export function useMachineName(): (id: string | null) => string {
  const { view } = useApp();
  return (id) => { const m = id ? view.data.machines.get(id) : undefined; return m ? machineName(m) : 'Sin máquina'; };
}

/** Un evento con todo lo que quede por confirmar. */
export function EventBlock({ e }: { e: LogEvent }) {
  const app = useApp(), { view, save } = app;
  const set = (patch: Partial<LogEvent>) => void save(correct(view, e, patch));
  const machine = e.machine_id ? view.data.machines.get(e.machine_id) : undefined;
  const task = e.task_id ? view.tasks.find((t) => t.task.id === e.task_id) : undefined;
  const taskTitle = e.task_id ? view.data.tasks.get(e.task_id)?.title : undefined;
  const solved = e.resolves_id ? view.data.events.get(e.resolves_id) : undefined;
  const maybe = suggestions(view, e), unclear = view.unclear.get(e.id), u = unitIn(e, machine), km = u === 'km';

  let ask = null;
  if (!machine) {
    const some = candidatesFor(e.title, view.machines), options = some.length ? view.machines.filter((m) => some.includes(m.id)) : view.machines;
    ask = (
      <div className="ask">
        <p className="ask-q">¿Qué máquina es?</p>
        <div className="chips">{options.slice(0, 12).map((m) => <MachineChip key={m.id} m={m} onClick={() => set({ machine_id: m.id, ...(e.doubt ? { doubt: true } : {}) })} />)}</div>
        {!options.length && <p className="mu">Primero cargá tus máquinas en «Máquinas».</p>}
      </div>
    );
  } else if (e.doubt) {
    // «Hilux 60» pueden ser litros o kilómetros; «hace un ruido raro», no.
    const types = e.liters != null || e.reading != null || e.worked != null ? LOG_TYPES : LOG_TYPES.filter((t) => t !== 'horas');
    ask = (
      <div className="ask">
        <p className="ask-q">¿Qué fue?</p>
        <div className="chips">{types.map((t) => <Chip key={t} on={t === e.type} onClick={() => set({ type: t })}>{t === e.type ? `Sí, ${typeLabel(t, u).toLowerCase()}` : typeLabel(t, u)}</Chip>)}</div>
      </div>
    );
  } else if (unclear) {
    ask = (
      <div className="ask">
        <p className="ask-q">¿{number(unclear.value)} son pesos o kilómetros?</p>
        <div className="chips">
          <Chip onClick={() => set({ cost: unclear.value, currency: 'ARS', title: unclear.title })}>Pesos</Chip>
          <Chip onClick={() => set({ reading: unclear.value, title: unclear.title })}>Kilómetros</Chip>
        </div>
      </div>
    );
  }

  return (
    <div className="ev">
      <div className="ev-h">
        <TypeIcon e={e} />
        <div>
          <b>{machine ? machineName(machine) : 'Falta la máquina'}</b>
          <div className="ev-m">{!e.doubt && <Badge tone={typeTone(e)}>{typeText(e, u)}</Badge>}<Amounts e={e} u={u} /></div>
        </div>
      </div>
      {(e.type !== 'horas' || tellsMore(e.title, machine)) && <p className="ev-t">{e.title}</p>}
      {ask}
      {machine && e.reading != null && !e.reading_ok && (
        <div className="note wn">
          <p>{Number(e.reading) < hoursBefore(view, machine.id, e.occurred_at, e.id)
            ? <>{meter(Number(e.reading), u)} es menos que la última lectura ({meter(hoursBefore(view, machine.id, e.occurred_at, e.id), u)}).</>
            : <>De {meter(hoursBefore(view, machine.id, e.occurred_at, e.id), u)} a {meter(Number(e.reading), u)} es un salto muy grande.</>} No cambié {km ? 'los kilómetros' : 'las horas'}.</p>
          <div className="chips"><Chip onClick={() => set({ reading_ok: true })}>Está bien, usarla</Chip><Chip onClick={() => app.edit(e)}>Corregir el número</Chip></div>
        </div>
      )}
      {taskTitle && <p className="tied ok"><Icon name="check" />Cumple «{taskTitle}»{task?.dueHours != null && <>. El próximo, a {km ? 'los' : 'las'} {meter(task.dueHours, u)}</>}{task?.dueHours == null && task?.dueDate && <>. El próximo, el {day(task.dueDate)}</>}</p>}
      {solved && <p className="tied ok"><Icon name="check" /><span>Resuelve «{solved.title}» <button type="button" className="inline" onClick={() => set({ resolves_id: null })}>No era eso</button></span></p>}
      {maybe.task && <div className="ask"><p className="ask-q">¿Con esto quedó hecho «{maybe.task.title}»?</p><div className="chips"><Chip onClick={() => set({ task_id: maybe.task!.id })}>Sí, quedó hecho</Chip></div></div>}
      {maybe.issue && <div className="ask"><p className="ask-q">¿Quedó {maybe.issue.type === 'falla' ? 'resuelta' : 'hecho'} «{maybe.issue.title}»?</p><div className="chips">
        <Chip onClick={() => set({ resolves_id: maybe.issue!.id, ...(e.type === 'nota' ? { type: 'mant' } : {}) })}>Sí, {maybe.issue.type === 'falla' ? 'resuelta' : 'hecho'}</Chip></div></div>}
      <div className="ev-a">
        <Button kind="soft" onClick={() => app.edit(e)}>Corregir</Button>
        {e.type === 'mant' && e.cost == null && !e.doubt && !unclear && <Button kind="soft" onClick={() => app.edit(e, 'cost')}>Agregar costo</Button>}
        {e.type === 'falla' && machine && !e.doubt && <Button kind="soft" icon="share" onClick={() => void sendIssue(app, e)}>Mandar al mecánico</Button>}
      </div>
    </div>
  );
}

/** Lo que se acaba de guardar: se ve cómo quedó y se corrige o deshace con un toque. */
export function EntryCard({ id, onClose }: { id: string; onClose: () => void }) {
  const { view, save, sync } = useApp();
  const entry = view.data.entries.get(id);
  if (!entry) return null;
  const events = view.events.filter((e) => e.entry_id === id).reverse();
  const thinking = view.data.outbox.some((o) => o.kind === 'interpret' && o.entry === id) && sync.current() !== 'sin-senal';
  if (entry.voided_at) return (
    <article className="card saved off"><div className="saved-h"><b>Registro anulado</b><Button kind="link" onClick={() => void save(voidEntry(view.data, id, true))}>Recuperar</Button><button type="button" className="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button></div></article>
  );
  // La frase entera se muestra cuando ayuda a controlar: si se dictó, si quedaron varias cosas o si hay algo dudoso.
  const [only] = events, simple = events.length === 1 && only!.machine_id && !only!.doubt && only!.reader !== 'ia' && entry.source !== 'voz';
  const phrase = simple || only?.title.toLowerCase() === entry.text.toLowerCase() ? null : entry.text || null;
  return (
    <article className="card saved">
      <div className="saved-h"><b className="ok"><Icon name="check" />Guardado</b>
        <Button kind="link" icon="undo" onClick={() => void save(voidEntry(view.data, id))}>Deshacer</Button>
        <button type="button" className="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button></div>
      {phrase && <p className="phrase">«{phrase}»</p>}
      {entry.photos.length > 0 && <Photos paths={entry.photos} />}
      {thinking && <p className="tied mu" role="status"><Icon name="spark" />Lo estoy leyendo mejor. Podés seguir con otra cosa.</p>}
      {events.map((e) => <EventBlock key={e.id} e={e} />)}
    </article>
  );
}

function Photo({ path }: { path: string }) {
  const { store } = useApp(), { url, missing } = usePhoto(store, path);
  if (missing) return <span className="ph missing">Foto disponible con señal</span>;
  return url ? <a href={url} target="_blank" rel="noreferrer" className="ph"><img src={url} alt="Foto del registro" /></a> : <span className="ph" />;
}
export const Photos = ({ paths }: { paths: readonly string[] }) => <div className="photos">{paths.map((p) => <Photo key={p} path={p} />)}</div>;

/** Un renglón del historial. */
export function EventRow({ e, machine = true, date = false }: { e: LogEvent; machine?: boolean; date?: boolean }) {
  const { view, edit } = useApp(), name = useMachineName(), m = view.data.machines.get(e.machine_id ?? ''), u = unitIn(e, m);
  const photos = e.entry_id ? view.data.entries.get(e.entry_id)?.photos.length : 0;
  const missing = e.doubt || !e.machine_id || view.unclear.has(e.id) ? 'Falta completar' : !e.reading_ok ? `Revisar ${u === 'km' ? 'los kilómetros' : 'las horas'}` : null;
  // A la derecha va lo más importante (el costo, los litros o las horas); lo demás acompaña abajo.
  const amounts = amountsOf(e.reading_ok ? e : { ...e, reading: null }, u), main = amounts.pop();
  return (
    <button type="button" className="row" onClick={() => edit(e)}>
      <TypeIcon e={e} />
      <span className="row-t">
        <span>{e.type !== 'horas' || tellsMore(e.title, m) ? e.title : e.reading != null ? METER[u].reading : METER[u].worked}</span>
        <small>{[machine && name(e.machine_id), ...amounts, photos && plural(photos, 'foto'), date ? day(e.occurred_at, view.now) : time(e.occurred_at)].filter(Boolean).join(' · ')}{missing && <em> · {missing}</em>}</small>
      </span>
      {main && <span className="amounts">{main}</span>}
    </button>
  );
}

/** Eventos agrupados por día. */
export function Timeline({ events, machine = true }: { events: LogEvent[]; machine?: boolean }) {
  const { view } = useApp(), groups: { label: string; list: LogEvent[] }[] = [];
  for (const e of events) { const label = day(e.occurred_at, view.now), last = groups.at(-1); if (last?.label === label) last.list.push(e); else groups.push({ label, list: [e] }); }
  return <>{groups.map((g) => <div key={g.label} className="day"><h3>{g.label}</h3><div className="rows">{g.list.map((e) => <EventRow key={e.id} e={e} machine={machine} />)}</div></div>)}</>;
}

/** Registrar: decirlo, escribirlo, sacar una foto o tocar dos botones. Se guarda primero y se corrige después. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { onDay } from '../../lib/dates';
import { dateKey } from '../../lib/derive';
import { amountsOf, date, machineName, meter, number, toMachine, unitIn } from '../../lib/format';
import { capture, shortcuts, tap, type Shortcut } from '../../lib/log';
import { METER, unitOf } from '../../lib/meter';
import { bestHeard } from '../../lib/reader';
import { capitalize } from '../../lib/text';
import type { Machine, Source } from '../../lib/types';
import { unclearIn } from '../../lib/view';
import { useApp } from '../context';
import { EntryCard, EventBlock } from '../parts/event';
import { MoneyInput, useCurrency } from '../parts/editor';
import { Recent } from '../parts/history';
import { Icon } from '../parts/icons';
import { Button, Chip, DateInput, Field, NumberInput, Section, Sheet, TypeIcon, WhenField, typeText, useOnce } from '../parts/kit';
import { MachineChip } from '../parts/machine';
import { shrink, useObjectUrl } from '../photos';
import { go, swap, useRoute } from '../router';
import { DRAFT } from '../session';
import { takeShared } from '../shared';
import { canListen, listen, type Listening } from '../speech';
import { onTalk } from '../talk';

const MAX_PHOTOS = 6;

function Thumb({ blob, onRemove }: { blob: Blob; onRemove: () => void }) {
  const url = useObjectUrl(blob);
  return <span className="thumb">{url && <img src={url} alt="Foto para guardar" />}<button type="button" aria-label="Quitar foto" onClick={onRemove}><Icon name="close" size={16} /></button></span>;
}

export function LogScreen({ hidden }: { hidden: boolean }) {
  const app = useApp(), { view, profile, save, toast } = app, org = profile.org.id, route = useRoute();
  const [text, setText] = useState(() => localStorage.getItem(DRAFT) ?? '');
  const [source, setSource] = useState<Source>('texto');
  const [photos, setPhotos] = useState<Blob[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null); // la fecha elegida a mano; si no, la que diga el texto, y si no, hoy
  const [hearing, setHearing] = useState<{ partial: string } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [asking, setAsking] = useState<{ kind: 'liters' | 'hours'; machine: Machine } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null), ear = useRef<Listening | null>(null), top = useRef<HTMLDivElement>(null), saving = useRef(false), once = useOnce();
  const machine = view.machines.some((m) => m.id === picked) ? picked : null;
  const voice = canListen();

  useEffect(() => { if (text) localStorage.setItem(DRAFT, text); else localStorage.removeItem(DRAFT); }, [text]);

  async function submit(said = text, from = source, extra = photos) {
    const t = said.trim();
    if (!t && !extra.length) { box.current?.focus(); return; }
    if (saving.current) { setText(t); return; } // todavía se guarda lo anterior: esto espera en el cuadro
    const now = new Date(), c = capture(view, org, { text: t, source: extra.length && !t ? 'foto' : from, machine, photos: extra, now, when: day ? onDay(day, now) : null });
    saving.current = true;
    const ok = await save(app.ai && !c.clear ? [...c.changes, { kind: 'interpret', entry: c.entry.id }] : c.changes);
    saving.current = false;
    if (!ok) { setText(t); return; }
    navigator.vibrate?.(40);
    done(c.entry.id);
    // Lo que se haya agregado mientras se guardaba queda para el próximo.
    setText((now) => (now.trim() === text.trim() ? '' : now)); setPhotos((now) => now.filter((p) => !extra.includes(p))); setSource('texto');
  }
  function done(entry: string) {
    setSaved((l) => [entry, ...l].slice(0, 4));
    setPicked(null); setHint(null); setDay(null);
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // Mientras se habla pueden cambiar la máquina o la fecha elegidas: al terminar vale lo que haya en ese momento.
  const latest = useRef(submit);
  latest.current = submit;
  function dictate(about = machine) {
    if (ear.current) { ear.current.stop(); return; }
    setHint(null);
    const before = text.trim();
    ear.current = listen((partial) => setHearing({ partial }), (heard, problem) => {
      ear.current = null; setHearing(null);
      if (heard) void latest.current([before, heard].filter(Boolean).join('. '), 'voz');
      else { setHint(problem ?? 'No te escuché. Probá de nuevo, un poco más cerca.'); if (problem) box.current?.focus(); }
    }, (versions) => (about ? versions[0]! : bestHeard(versions, view.machines)));
    if (ear.current) setHearing({ partial: '' }); else { setHint('Usá el micrófono del teclado.'); box.current?.focus(); }
  }
  const cancel = () => { ear.current?.cancel(); ear.current = null; setHearing(null); };
  useEffect(() => { if (hidden) cancel(); }, [hidden]);
  // «Hablar» también está en el inicio.
  useEffect(() => onTalk((about) => { setPicked(about); if (voice) dictate(about); }));

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    try {
      const list = await Promise.all([...files].slice(0, MAX_PHOTOS - photos.length).map(shrink));
      setPhotos((p) => [...p, ...list].slice(0, MAX_PHOTOS));
      setHint(null);
    } catch { toast({ text: 'No pude abrir esa foto. Probá con otra.', tone: 'er' }); }
  }

  // Atajos que llegan por la dirección: desde una máquina, desde el ícono de la app o compartido por WhatsApp.
  const wanted = route.tab === 'registrar' ? route.query.toString() : '';
  useEffect(() => {
    if (!wanted) return;
    const q = new URLSearchParams(wanted);
    swap('registrar');
    if (q.get('maquina')) setPicked(q.get('maquina'));
    if (q.has('dictar') && voice) dictate(q.get('maquina'));
    if (q.has('compartido')) void takeShared().then(async (s) => {
      if (!s) return;
      const list = (await Promise.allSettled(s.files.slice(0, MAX_PHOTOS).map(shrink))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      setText(s.text); setPhotos(list); setSource('compartido');
      setHint('Revisalo y tocá Guardar.');
    });
  }, [wanted]);

  const ready = text.trim() !== '' || photos.length > 0;
  const read = useMemo(() => (text.trim().length > 2 ? capture(view, org, { text, source, machine, when: day ? onDay(day) : null }) : null), [text, view, org, machine, source, day]);
  const preview = read?.events ?? [], today = dateKey(new Date()), days = [...new Set(preview.map((e) => date(e.occurred_at)))];
  const chosen = view.machines.find((m) => m.id === machine);
  const pending = view.incomplete.filter((e) => !saved.includes(e.entry_id ?? ''));
  const recent = view.events.filter((e) => e.type !== 'registro' && !saved.includes(e.entry_id ?? '')).slice(0, 15);

  const shortcut = (s: Shortcut, m: Machine) => once(async () => {
    const now = new Date(), t = tap(view, org, { type: s.type, title: s.title, machine_id: m.id, ...(s.severity != null ? { severity: s.severity } : {}), ...(s.task ? { task_id: s.task.id } : {}) }, now, day ? onDay(day, now) : now);
    if (await save(t.changes)) { navigator.vibrate?.(40); done(t.entry.id); }
  });

  return (
    <div hidden={hidden} ref={top} className="log">
      <h1 className="sr">Registrar</h1>
      <form className={`cap night ${hearing ? 'live' : ''}`} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <textarea ref={box} rows={3} maxLength={2000} aria-label="Contá qué pasó" readOnly={hearing !== null}
          placeholder={hearing ? 'Te escucho…' : chosen ? `¿Qué pasó con ${machineName(chosen)}?` : '¿Qué pasó? Nombrá la máquina y contalo como te salga'}
          value={hearing ? [text, hearing.partial].filter(Boolean).join('. ') : text}
          onChange={(e) => { setText(e.target.value); if (source === 'voz') setSource('texto'); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); void submit(); } }} />
        {photos.length > 0 && <div className="thumbs">{photos.map((b, i) => <Thumb key={i} blob={b} onRemove={() => setPhotos((p) => p.filter((_, j) => j !== i))} />)}</div>}
        {!hearing && preview.length > 0 && (
          <ul className="preview" aria-label="Lo que entendí">
            {preview.map((e) => { const m = view.data.machines.get(e.machine_id ?? ''), u = unitIn(e, m), unclear = m && unclearIn(e, m, view.byMachine.get(m.id) ?? []); return (
              <li key={e.id}><TypeIcon e={e} /><span><b>{m ? machineName(m) : '¿Qué máquina?'}</b> {[e.doubt ? `¿${typeText(e, u).toLowerCase()}?` : typeText(e, u), ...amountsOf(e, u), unclear && `¿${number(unclear.value)} pesos o kilómetros?`].filter(Boolean).join(' · ')}{days.length > 1 && ` · ${date(e.occurred_at)}`}{e.task_id && ' · cumple lo programado'}{e.resolves_id && ' · arregla una falla'}</span></li>); })}
          </ul>
        )}
        {!hearing && <div className="cap-d">
          <DateInput aria-label="¿Cuándo pasó?" value={day ?? dateKey(read?.said ?? new Date())} max={today} onChange={(k) => setDay(k || null)}>
            {day ? date(day) : days.length > 1 ? days.join(' y ') : read?.said ? `${read.rough ? 'Más o menos el ' : ''}${date(read.said)}` : `Hoy, ${date(today)}`}
          </DateInput>
          {day && day !== today ? <button type="button" className="inline" onClick={() => setDay(null)}>{read?.said ? 'Usar la del texto' : 'Volver a hoy'}</button> : !read?.said && <small>Si fue otro día, decilo o tocá la fecha</small>}
        </div>}
        <div className={ready ? 'cap-b ready' : 'cap-b'}>
          {hearing ? <>
            <Button className="big" icon="check" onClick={() => dictate()}>Listo, guardar</Button>
            <Button kind="ghost" onClick={cancel}>Cancelar</Button>
          </> : <>
            {ready && <Button className="big" icon="check" type="submit">Guardar</Button>}
            {voice && !ready && <Button className="big" icon="mic" onClick={() => dictate()}>Hablar</Button>}
            {!voice && !ready && <Button className="big" icon="edit" onClick={() => { box.current?.focus(); setHint('Tocá el micrófono del teclado y hablá, o escribilo.'); }}>Escribir</Button>}
            {voice && ready && <Button kind="ghost" icon="mic" onClick={() => dictate()} aria-label="Agregar hablando" />}
            <label className="btn ghost"><Icon name="camera" /><span>Foto</span>
              <input type="file" accept="image/*" capture="environment" className="sr" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} /></label>
            <label className="btn ghost" aria-label="Elegir de la galería"><Icon name="image" />
              <input type="file" accept="image/*" multiple className="sr" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }} /></label>
          </>}
        </div>
        <p className="cap-h" aria-live="polite">{hearing ? 'Cuando termines de hablar se guarda solo.' : hint}</p>
      </form>

      <div className="results" aria-live="polite">{saved.map((id) => <EntryCard key={id} id={id} onClose={() => setSaved((l) => l.filter((x) => x !== id))} />)}</div>

      {!view.machines.length ? (
        <div className="card"><h2>Primero, tus máquinas</h2><p className="mu">Cargalas una sola vez y después alcanza con nombrarlas al hablar.</p><p><Button icon="plus" onClick={() => go('maquinas?agregar=1')}>Agregar máquinas</Button></p></div>
      ) : (
        <Section title="Con dos toques">
          <div className="chips scroll" role="group" aria-label="Elegí la máquina">{view.machines.map((m) => <MachineChip key={m.id} m={m} on={m.id === machine} onClick={() => setPicked(m.id === machine ? null : m.id)} />)}</div>
          {chosen && (
            <div className="quick">
              {shortcuts(view, chosen).map((s) => <button type="button" key={s.type + s.label} className={`q ${s.task ? 'due' : ''}`} onClick={() => void shortcut(s, chosen)}><TypeIcon e={{ type: s.type, severity: s.severity ?? 1 }} />{s.label}</button>)}
              <button type="button" className="q" onClick={() => setAsking({ kind: 'liters', machine: chosen })}><TypeIcon e={{ type: 'comb', severity: null }} />Cargué {unitOf(chosen) === 'km' ? 'combustible' : 'gasoil'}…</button>
              <button type="button" className="q" onClick={() => setAsking({ kind: 'hours', machine: chosen })}><TypeIcon e={{ type: 'horas', severity: null }} />Anotar {METER[unitOf(chosen)].name.toLowerCase()}…</button>
            </div>
          )}
          {!chosen && !view.events.some((e) => e.type !== 'registro') && <Examples onPick={(t) => { setText(t); box.current?.focus(); }} />}
        </Section>
      )}

      {pending.length > 0 && <Section title="Falta completar" count={pending.length}>
        {pending.slice(0, 3).map((e) => <div key={e.id} className="card"><EventBlock e={e} /></div>)}
        {pending.length > 3 && <Button kind="soft" onClick={() => go('atender')}>Ver las {pending.length}</Button>}
      </Section>}
      {recent.length > 0 && <Section title="Últimos registros"><Recent events={recent} /></Section>}
      {asking && <AmountSheet {...asking} start={day ?? today} onClose={() => setAsking(null)} onSaved={done} />}
    </div>
  );
}

function Examples({ onPick }: { onPick: (t: string) => void }) {
  const { view } = useApp(), [a, b] = view.machines, h = Math.round(view.hours.get(a!.id) ?? 0), km = unitOf(a) === 'km', other = b ?? a!;
  const list = [`${machineName(a!)} pierde aceite${h > 0 ? (km ? `, ${h + 120} km` : `, ${h + 12} horas`) : ''}`, `Cargué ${unitOf(other) === 'km' ? 60 : 200} litros de gasoil ${toMachine(other)}`, `Le hice el service ${toMachine(a!)}, 180 mil pesos`];
  return <div className="examples"><p className="mu">Se dice así, como te salga. Tocá un ejemplo para probar:</p>{list.map((t) => <button type="button" key={t} onClick={() => onPick(t)}>«{t}»</button>)}</div>;
}

/** Litros, horas o kilómetros: un número grande y listo. */
function AmountSheet({ kind, machine, start, onClose, onSaved }: { kind: 'liters' | 'hours'; machine: Machine; start: string; onClose: () => void; onSaved: (entry: string) => void }) {
  const { view, profile, save } = useApp(), usual = useCurrency(), once = useOnce();
  const [n, setN] = useState<number | null>(null), [cost, setCost] = useState<number | null>(null), [currency, setCurrency] = useState(usual), [day, setDay] = useState(start), today = day === dateKey(new Date());
  const now = view.hours.get(machine.id) ?? 0, u = unitOf(machine), km = u === 'km', fuel = km ? 'combustible' : 'gasoil';
  const last = [...new Set((view.byMachine.get(machine.id) ?? []).flatMap((e) => (e.type === 'comb' && e.liters ? [Number(e.liters)] : [])))].slice(0, 3);
  const done = (x: { liters?: number; reading?: number; worked?: number }) => once(async () => {
    const at = new Date(), t = tap(view, profile.org.id, { type: kind === 'liters' ? 'comb' : 'horas', machine_id: machine.id, title: kind === 'liters' ? `Carga de ${fuel}` : x.worked ? METER[u].worked : METER[u].reading, ...x, ...(cost ? { cost, currency } : {}) }, at, onDay(day, at));
    if (await save(t.changes)) { onClose(); onSaved(t.entry.id); }
  });
  return (
    <Sheet title={`${kind === 'liters' ? capitalize(fuel) : METER[u].name}: ${machineName(machine)}`} onClose={onClose}
      footer={<Button disabled={!n} onClick={() => n && void done(kind === 'liters' ? { liters: n } : { reading: n })}>Guardar</Button>}>
      {kind === 'liters' ? <>
        <Field label="¿Cuántos litros?">{(id) => <NumberInput id={id} className="huge" autoFocus unit="L" value={n} onChange={setN} />}</Field>
        {last.length > 0 && <div className="chips">{last.map((l) => <Chip key={l} onClick={() => setN(l)}>{l.toLocaleString('es-AR')} L</Chip>)}</div>}
        <Field label="¿Cuánto costó? (opcional)">{(id) => <MoneyInput id={id} cost={cost} currency={currency} onChange={(c, k) => { setCost(c); setCurrency(k); }} />}</Field>
      </> : <>
        <Field label={`¿Qué ${today ? 'marca' : 'marcaba'} el ${METER[u].device}?`} hint={now ? `La última: ${meter(now, u)}` : undefined}>{(id) => <NumberInput id={id} className="huge" autoFocus unit={u} value={n} onChange={setN} />}</Field>
        {now > 0 && <div className="field"><span className="lab">O cuánto {km ? 'anduvo' : 'trabajó'} {today ? 'hoy' : 'ese día'}</span><div className="chips">{(km ? [20, 50, 100, 200, 300] : [4, 6, 8, 10, 12]).map((x) => <Chip key={x} onClick={() => void done({ worked: x })}>{x} {km ? 'km' : 'horas'}</Chip>)}</div></div>}
      </>}
      <WhenField label="¿Qué día?" value={day} onChange={setDay} />
    </Sheet>
  );
}

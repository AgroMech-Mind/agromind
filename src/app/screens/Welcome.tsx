/** Los primeros dos minutos: el nombre del campo y las máquinas, todas juntas. */
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { readFleet } from '../../lib/fleet';
import { useApp } from '../context';
import { Mark } from '../parts/icons';
import { AsyncButton, Button, Field } from '../parts/kit';
import { createFarm, explain, signOut, type Profile } from '../session';
import { canListen, listen, type Listening } from '../speech';
import { FLEET_EXAMPLE, FleetPreview, machineChanges } from './Machines';

export function FarmScreen({ profile }: { profile: Profile }) {
  const [name, setName] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await createFarm(name.trim()); } catch (x) { setError(explain(x)); setBusy(false); }
  }
  return (
    <main className="door"><div className="door-in">
      <span className="brand"><Mark size={36} /><b>Mechagro</b></span>
      <h1>¿Cómo se llama tu campo?</h1>
      {profile.workshop && <p className="note wn">Tu cuenta es de un taller. Esa parte está en pausa mientras terminamos la del campo; lo que cargaste sigue guardado. Si también manejás máquinas, creá tu campo acá.</p>}
      <form onSubmit={(e) => void submit(e)}>
        <Field label="Nombre del campo, la empresa o tu apellido">{(id) => <input id={id} required maxLength={120} autoFocus autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <p role="alert" className={error ? 'note er' : 'sr'}>{error}</p>
        <Button type="submit" className="big" disabled={busy || !name.trim()}>Seguir</Button>
      </form>
      <div className="door-l"><Button kind="link" onClick={() => void signOut()}>Salir ({profile.email})</Button></div>
    </div></main>
  );
}

export function FleetScreen({ onDone }: { onDone: () => void }) {
  const { profile, save } = useApp(), [text, setText] = useState(''), [hearing, setHearing] = useState(''), [problem, setProblem] = useState('');
  const ear = useRef<Listening | null>(null), list = useMemo(() => readFleet(text), [text]);
  function dictate() {
    if (ear.current) { ear.current.stop(); return; }
    setProblem(''); setHearing('Te escucho: decí una máquina…');
    ear.current = listen((p) => setHearing(p), (said, why) => {
      ear.current = null; setHearing('');
      if (said) setText((t) => `${t.trimEnd()}${t.trim() ? '\n' : ''}${said}\n`); else setProblem(why ?? 'No te escuché. Probá de nuevo.');
    });
    if (!ear.current) { setHearing(''); setProblem('Usá el micrófono del teclado.'); }
  }
  return (
    <main className="door"><div className="door-in wide">
      <span className="brand"><Mark size={36} /><b>Mechagro</b></span>
      <h1>¿Qué máquinas tenés?</h1>
      <p className="mu">Escribilas como te salga, una por renglón. Con marca y modelo alcanza; las horas y lo demás lo podés sumar después.</p>
      <Field label="Tus máquinas">{(id) => <textarea id={id} rows={6} autoFocus placeholder={FLEET_EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      {canListen() && <Button kind="soft" icon={hearing ? 'check' : 'mic'} onClick={dictate}>{hearing || 'Dictar una'}</Button>}
      {problem && <p className="note wn" role="alert">{problem}</p>}
      {list.length > 0 && <><h2>Esto entendí</h2><FleetPreview list={list} /></>}
      <AsyncButton className="big" disabled={!list.length} run={async () => { if (await save(machineChanges(profile.org.id, list))) onDone(); }}>{list.length > 1 ? `Agregar las ${list.length} y empezar` : 'Agregar y empezar'}</AsyncButton>
      <div className="door-l"><Button kind="link" onClick={onDone}>Lo hago después</Button></div>
    </div></main>
  );
}

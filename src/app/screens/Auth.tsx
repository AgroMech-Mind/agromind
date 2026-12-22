/** Entrar o crear la cuenta. */
import { useState, type FormEvent } from 'react';
import { supabase } from '../../data/remote';
import { Mark } from '../parts/icons';
import { Button, Field } from '../parts/kit';
import { explain, finishRecovery, signOut } from '../session';

type Mode = 'entrar' | 'crear' | 'olvide';
const here = (): string => `${location.origin}${location.pathname}`;

function Password({ id, value, onChange, fresh }: { id: string; value: string; onChange: (v: string) => void; fresh: boolean }) {
  const [show, setShow] = useState(false);
  return <span className="unit"><input id={id} type={show ? 'text' : 'password'} required minLength={fresh ? 8 : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} value={value} onChange={(e) => onChange(e.target.value)} />
    <button type="button" className="show" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Ver'}</button></span>;
}

export function AuthScreen({ notice }: { notice?: string }) {
  const [mode, setMode] = useState<Mode>(() => (location.hash.includes('crear') ? 'crear' : 'entrar'));
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const change = (m: Mode) => { setMode(m); setMessage(null); };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setMessage(null);
    try {
      const mail = email.trim();
      if (mode === 'olvide') {
        const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: here() });
        if (error) throw error;
        setMessage({ text: 'Si ese correo tiene una cuenta, en unos minutos te llega un enlace para elegir otra contraseña. Mirá también en «no deseados».', bad: false });
      } else if (mode === 'crear') {
        const { data, error } = await supabase.auth.signUp({ email: mail, password, options: { emailRedirectTo: here() } });
        if (error) throw error;
        // Sin sesión: falta confirmar el correo, o ya existía la cuenta.
        if (!data.session) setMessage(data.user?.identities?.length === 0 ? { text: 'Ese correo ya tiene una cuenta. Entrá con tu contraseña.', bad: true } : { text: 'Te mandamos un correo para confirmar tu cuenta. Abrí el enlace y volvé.', bad: false });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) throw error;
      }
    } catch (x) { setMessage({ text: explain(x), bad: true }); } finally { setBusy(false); }
  }

  const title = { entrar: 'Entrá a tu campo', crear: 'Creá tu cuenta', olvide: 'Elegí otra contraseña' }[mode];
  return (
    <main className="door">
      <div className="door-in">
        <a href="../" className="brand"><Mark size={36} /><b>AgroMind</b></a>
        <h1>{title}</h1>
        {notice && mode === 'entrar' && <p className="note ok" role="status">{notice}</p>}
        {mode === 'crear' && <p className="mu">Con un correo y una contraseña alcanza. En dos minutos estás anotando.</p>}
        <form onSubmit={(e) => void submit(e)}>
          <Field label="Correo">{(id) => <input id={id} type="email" required autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          {mode !== 'olvide' && <Field label="Contraseña" hint={mode === 'crear' ? 'Al menos 8 caracteres.' : undefined}>{(id) => <Password id={id} value={password} onChange={setPassword} fresh={mode === 'crear'} />}</Field>}
          <p role="alert" className={message ? `note ${message.bad ? 'er' : 'ok'}` : 'sr'}>{message?.text}</p>
          <Button type="submit" className="big" disabled={busy}>{busy ? 'Un momento…' : mode === 'entrar' ? 'Entrar' : mode === 'crear' ? 'Crear cuenta' : 'Mandarme el enlace'}</Button>
        </form>
        <div className="door-l">
          {mode === 'entrar' ? <><Button kind="link" onClick={() => change('crear')}>No tengo cuenta: crear una</Button><Button kind="link" onClick={() => change('olvide')}>Me olvidé la contraseña</Button></>
            : <Button kind="link" onClick={() => change('entrar')}>Ya tengo cuenta: entrar</Button>}
        </div>
      </div>
    </main>
  );
}

export function NewPasswordScreen() {
  const [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await finishRecovery(password); } catch (x) { setError(explain(x)); } finally { setBusy(false); }
  }
  return (
    <main className="door"><div className="door-in">
      <span className="brand"><Mark size={36} /><b>AgroMind</b></span><h1>Elegí tu contraseña nueva</h1>
      <form onSubmit={(e) => void submit(e)}>
        <Field label="Contraseña nueva" hint="Al menos 8 caracteres.">{(id) => <Password id={id} value={password} onChange={setPassword} fresh />}</Field>
        <p role="alert" className={error ? 'note er' : 'sr'}>{error}</p>
        <Button type="submit" className="big" disabled={busy}>Guardar y entrar</Button>
      </form>
      <div className="door-l"><Button kind="link" onClick={() => void signOut()}>Cancelar</Button></div>
    </div></main>
  );
}

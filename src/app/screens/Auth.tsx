/** Entrar o crear la cuenta. */
import { useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../../data/remote';
import { Gate } from '../parts/gate';
import { Button, Field } from '../parts/kit';
import { explain, finishRecovery, lastEmail, session, signOut, type Notice } from '../session';

type Mode = 'entrar' | 'crear' | 'olvide';
const here = (): string => `${location.origin}${location.pathname}`;
/** Con teclado y mouse se puede escribir apenas abre. En el teléfono no: el teclado taparía la pantalla antes de que alguien la mire. */
const typing = matchMedia('(hover: hover) and (pointer: fine)').matches;

function Password({ id, value, onChange, fresh, focus }: { id: string; value: string; onChange: (v: string) => void; fresh: boolean; focus?: boolean }) {
  const [show, setShow] = useState(false);
  return <span className="unit"><input id={id} type={show ? 'text' : 'password'} required minLength={fresh ? 8 : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} autoFocus={focus} value={value} onChange={(e) => onChange(e.target.value)} />
    <button type="button" className="show" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Ver'}</button></span>;
}

export function AuthScreen({ notice }: { notice?: Notice }) {
  const [mode, setMode] = useState<Mode>(() => (location.hash.includes('crear') ? 'crear' : 'entrar'));
  const [email, setEmail] = useState(lastEmail), [password, setPassword] = useState(''), [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const change = (m: Mode) => { setMode(m); setMessage(null); };
  // Si la sesión cambia y sigue esta pantalla (se salió desde otra pestaña), el botón vuelve a andar.
  useEffect(() => session.subscribe(() => setBusy('')), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy('Un momento…'); setMessage(null);
    let inside = false;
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
        inside = !!data.session;
        if (!inside) setMessage(data.user?.identities?.length === 0 ? { text: 'Ese correo ya tiene una cuenta. Entrá con tu contraseña.', bad: true } : { text: 'Te mandamos un correo para confirmar tu cuenta. Abrí el enlace y volvé.', bad: false });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (error) throw error;
        inside = true;
        setBusy('Abriendo tu campo…');
      }
    } catch (x) { setMessage({ text: explain(x), bad: true }); }
    // Al entrar todavía falta buscar el campo, y con poca señal tarda: el botón sigue ocupado hasta que cambie la pantalla.
    if (!inside) setBusy('');
  }

  const title = { entrar: 'Entrá a tu campo', crear: 'Creá tu cuenta', olvide: 'Elegí otra contraseña' }[mode];
  return (
    <Gate title={title} home>
      {notice && mode === 'entrar' && <p className={`note ${notice.tone}`} role="status">{notice.text}</p>}
      {mode !== 'entrar' && <p className="mu">{mode === 'crear' ? 'Con un correo y una contraseña alcanza. En dos minutos estás anotando.' : 'Te mandamos un enlace a tu correo para elegirla.'}</p>}
      <form onSubmit={(e) => void submit(e)}>
        <Field label="Correo">{(id) => <input id={id} type="email" required autoComplete={mode === 'crear' ? 'email' : 'username'} inputMode="email" autoCapitalize="none" autoFocus={typing && !email} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        {mode !== 'olvide' && <Field label="Contraseña" hint={mode === 'crear' ? 'Al menos 8 caracteres.' : undefined}>{(id) => <>
          <Password id={id} value={password} onChange={setPassword} fresh={mode === 'crear'} focus={typing && !!email} />
          {mode === 'entrar' && <Button kind="link" className="forgot" onClick={() => change('olvide')}>Me olvidé la contraseña</Button>}
        </>}</Field>}
        <p role="alert" className={message ? `note ${message.bad ? 'er' : 'ok'}` : 'sr'}>{message?.text}</p>
        <Button type="submit" className="big" disabled={!!busy} aria-busy={!!busy}>{busy || (mode === 'entrar' ? 'Entrar' : mode === 'crear' ? 'Crear cuenta' : 'Mandarme el enlace')}</Button>
      </form>
      <Button kind="soft" className="big" onClick={() => change(mode === 'entrar' ? 'crear' : 'entrar')}>{mode === 'entrar' ? 'Crear mi cuenta' : mode === 'crear' ? 'Ya tengo cuenta' : 'Volver'}</Button>
    </Gate>
  );
}

export function NewPasswordScreen() {
  const [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await finishRecovery(password); } catch (x) { setError(explain(x)); setBusy(false); }
  }
  return (
    <Gate title="Elegí tu contraseña nueva">
      <form onSubmit={(e) => void submit(e)}>
        <Field label="Contraseña nueva" hint="Al menos 8 caracteres.">{(id) => <Password id={id} value={password} onChange={setPassword} fresh />}</Field>
        <p role="alert" className={error ? 'note er' : 'sr'}>{error}</p>
        <Button type="submit" className="big" disabled={busy} aria-busy={busy}>{busy ? 'Un momento…' : 'Guardar y entrar'}</Button>
      </form>
      <Button kind="link" onClick={() => void signOut()}>Cancelar</Button>
    </Gate>
  );
}

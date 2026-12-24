/**
 * Quién está usando la app y con qué establecimiento.
 * Una vez que se entró, la app abre siempre con lo que hay en el teléfono, sin esperar a la red.
 */
import type { User } from '@supabase/supabase-js';
import { LocalDb } from '../data/db';
import { Store } from '../data/store';
import { limit, remote, SESSION_KEY, supabase } from '../data/remote';
import { Sync, type Interpretation } from '../data/sync';
import { applyInterpretation } from '../lib/log';
import { buildView } from '../lib/view';
import { swap } from './router';

export interface Profile { userId: string; email: string; org: { id: string; name: string } | null; workshop: boolean }
export interface Notice { text: string; tone: 'ok' | 'wn' }
export type Session =
  | { step: 'cargando' }
  | { step: 'entrar'; notice?: Notice }
  | { step: 'clave-nueva' }
  | { step: 'sin-conexion'; user: User }
  | { step: 'sin-memoria' }
  | { step: 'campo'; profile: Profile }
  | { step: 'lista'; profile: Profile & { org: { id: string; name: string } }; store: Store; sync: Sync };

// Lo guardado en cada teléfono conserva el nombre anterior de la app: cambiarlo dejaría sin sus datos a quien ya la usa.
const PROFILE = 'agromind-perfil';
export const AI_OFF = 'ia-hasta';
/** Lo que quedó a medio escribir. */
export const DRAFT = 'agromind-borrador';

let state: Session = { step: 'cargando' };
/** De quién es la cuenta abierta. Lo que llega tarde para otra persona se descarta. */
let known: string | null = null;
let leaving = false;
/** Se abrió el enlace para elegir otra contraseña: hasta terminar, nada más cambia de pantalla. */
let recovering = false;
const listeners = new Set<() => void>();
export const session = {
  current: (): Session => state,
  subscribe: (fn: () => void): (() => void) => { listeners.add(fn); return () => listeners.delete(fn); },
};
function set(s: Session): void { state = s; for (const fn of listeners) fn(); }

const readProfile = (): Profile | null => { try { return JSON.parse(localStorage.getItem(PROFILE) ?? 'null') as Profile | null; } catch { return null; } };
const hasSession = (): boolean => localStorage.getItem(SESSION_KEY) !== null;
/** El correo de quien viene usando la app en este teléfono, para no escribirlo de nuevo. */
export const lastEmail = (): string => readProfile()?.email ?? '';
const AGAIN: Notice = { text: 'Volvé a entrar para enviar lo que anotaste. No se perdió nada.', tone: 'ok' };

let opening = Promise.resolve();
/** De a una por vez: si dos avisos llegan juntos, el segundo ya la encuentra abierta. */
function open(profile: Profile): Promise<void> { return (opening = opening.catch(() => {}).then(() => openFarm(profile))); }

async function openFarm(profile: Profile): Promise<void> {
  if (recovering || known !== profile.userId) return; // llegó cuando esa persona ya había salido, o está eligiendo otra contraseña
  const before = readProfile();
  if (before && before.userId !== profile.userId) localStorage.removeItem(DRAFT); // era de otra persona
  localStorage.setItem(PROFILE, JSON.stringify(profile));
  if (!profile.org) { close(); set({ step: 'campo', profile }); return; }
  const org = profile.org;
  if (state.step === 'lista' && state.profile.userId === profile.userId && state.profile.org.id === org.id) {
    set({ ...state, profile: { ...profile, org } });
    void state.sync.run();
    return;
  }
  close();
  let store: Store;
  try { store = await Store.open(`agromind-${profile.userId}-${org.id}`); } catch (e) {
    // El teléfono no deja abrir lo guardado (sin espacio, o el navegador perdió la conexión con su memoria).
    console.error(e);
    if (!recovering && known === profile.userId) set({ step: 'sin-memoria' });
    return;
  }
  if (recovering) { store.close(); return; }
  if (known !== profile.userId) { store.close(); await LocalDb.remove(store.name); return; }
  const sync = new Sync(store, remote(org.id), (entry, r) => interpreted(store, entry, r));
  set({ step: 'lista', profile: { ...profile, org }, store, sync });
  void sync.run();
}

function close(): void { if (state.step === 'lista') { state.sync.stop(); state.store.close(); } }

async function interpreted(store: Store, entry: string, r: Interpretation): Promise<void> {
  if (r.ok) return store.write(applyInterpretation(buildView(store.snapshot(), new Date()), entry, r.events));
  // Sin IA configurada, o sin cupo por hoy: no se vuelve a pedir por un rato. La app funciona igual.
  if (r.reason !== 'unclear') await store.setMeta(AI_OFF, Date.now() + (r.reason === 'off' ? 6 : 2) * 36e5);
}

/** Busca el establecimiento de la persona. Quien vuelve a entrar ya lo tiene en el teléfono: abre sin esperar a la red, y después se actualiza. */
async function identify(user: User): Promise<void> {
  const saved = readProfile();
  if (state.step !== 'lista' && saved?.org && saved.userId === user.id) await open(saved);
  const { data, error } = await supabase.from('memberships').select('role, organizations(id, name, type)').eq('user_id', user.id).abortSignal(limit(12_000));
  if (recovering || known !== user.id) return;
  if (error) {
    if (state.step !== 'lista' && state.step !== 'sin-memoria') set({ step: 'sin-conexion', user });
    return;
  }
  const orgs = (data as unknown as { organizations: { id: string; name: string; type: string } | null }[]).map((m) => m.organizations).filter((o) => o !== null);
  const farm = orgs.find((o) => o.type === 'producer');
  await open({ userId: user.id, email: user.email ?? '', org: farm ? { id: farm.id, name: farm.name } : null, workshop: orgs.some((o) => o.type === 'workshop') });
}

/** Un enlace de correo vencido o ya usado trae el error en la dirección. Si no se dice, parece que la app no anda. */
function brokenLink(): Notice | undefined {
  if (!/[#&]error(_code)?=/.test(location.hash)) return undefined;
  history.replaceState(null, '', location.pathname);
  return { text: 'El enlace del correo venció o ya se usó. Para pedir otro, tocá «Me olvidé la contraseña».', tone: 'wn' };
}

export async function start(): Promise<void> {
  const profile = readProfile();
  // Con el campo en el teléfono y sin sesión: venció la última vez que se usó.
  const notice = brokenLink() ?? (profile?.org && !hasSession() ? AGAIN : undefined);
  if (profile?.org && hasSession()) { known = profile.userId; await open(profile); }
  supabase.auth.onAuthStateChange((event, s) => {
    // supabase-js pide no esperar otras llamadas suyas dentro de este aviso.
    setTimeout(() => {
      if (event === 'PASSWORD_RECOVERY') { recovering = true; close(); set({ step: 'clave-nueva' }); return; }
      if (event === 'SIGNED_OUT') {
        if (leaving) return; // signOut avisa cuando termina de borrar
        known = null; recovering = false;
        if (state.step !== 'lista') set({ step: 'entrar', notice });
        else void state.sync.run(); // venció la sesión: se sigue anotando y la app avisa que hay que volver a entrar
        return;
      }
      // Ya eligió la contraseña, en esta pestaña o en otra: sigue como cualquiera que entra.
      if (recovering && s && event === 'USER_UPDATED') { recovering = false; set({ step: 'cargando' }); }
      if (recovering) return;
      if (!s) { if (!hasSession() && state.step !== 'lista') set({ step: 'entrar', notice }); return; }
      if (event === 'TOKEN_REFRESHED' || (known === s.user.id && state.step === 'lista' && event === 'SIGNED_IN')) {
        if (state.step === 'lista' && state.sync.current() === 'sin-sesion') void state.sync.run();
        return;
      }
      known = s.user.id;
      void identify(s.user);
    }, 0);
  });
}

export const retry = (): void => { if (state.step === 'sin-conexion') { const { user } = state; set({ step: 'cargando' }); void identify(user); } };

/** Para volver a entrar sin perder lo que está en el teléfono. */
export function askSignIn(): void { close(); set({ step: 'entrar', notice: AGAIN }); }

export async function createFarm(name: string): Promise<void> {
  if (state.step !== 'campo') return;
  const { profile } = state, { data, error } = await supabase.rpc('create_organization', { org_name: name, org_type: 'producer' }).abortSignal(limit(20_000));
  if (error) throw error;
  await open({ ...profile, org: { id: data as string, name } });
}

export async function renameFarm(name: string): Promise<void> {
  if (state.step !== 'lista') return;
  const { profile } = state, { error } = await supabase.rpc('rename_organization', { p_org: profile.org.id, p_name: name });
  if (error) throw error;
  await open({ ...profile, org: { id: profile.org.id, name } });
}

/** Guarda la contraseña elegida. Lo que sigue llega con el aviso USER_UPDATED, igual que a las otras pestañas. */
export async function finishRecovery(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

/** Sale y borra del teléfono todo lo de esa cuenta. La pantalla para entrar aparece recién cuando ya no queda nada. */
export async function signOut(): Promise<void> {
  leaving = true;
  recovering = false;
  known = null;
  const name = state.step === 'lista' ? state.store.name : null;
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) console.warn(error.message);
  close();
  for (const key of [PROFILE, SESSION_KEY, DRAFT]) localStorage.removeItem(key);
  // Si otra pestaña la está usando, el navegador la borra cuando esa pestaña la suelte: acá no se espera para siempre.
  if (name) await Promise.race([LocalDb.remove(name).catch(console.warn), new Promise((ok) => setTimeout(ok, 2000))]);
  leaving = false;
  swap('maquinas'); // quien entre después empieza por sus máquinas, y no en la pantalla desde donde se salió
  set({ step: 'entrar' });
}

/** Los errores de Supabase, dichos en criollo. */
export function explain(e: unknown): string {
  const x = e as { message?: string; code?: string; status?: number; name?: string };
  const m = (x.message ?? '').toLowerCase();
  if (x.status === 0 || x.name === 'AuthRetryableFetchError' || /failed to fetch|load failed|networkerror|timeouterror|timed out/.test(m)) return 'No hay conexión. Probá de nuevo cuando tengas señal.';
  if (x.code === 'invalid_credentials' || /invalid login/.test(m)) return 'El correo o la contraseña no coinciden.';
  if (x.code === 'user_already_exists' || /already registered/.test(m)) return 'Ese correo ya tiene una cuenta. Entrá con tu contraseña.';
  if (x.code === 'weak_password' || /password should/.test(m)) return 'La contraseña tiene que tener al menos 8 caracteres.';
  if (x.code === 'email_address_invalid' || /invalid format|unable to validate email/.test(m)) return 'Revisá el correo: no parece válido.';
  if (x.code === 'email_not_confirmed') return 'Falta confirmar el correo: buscá el mensaje que te mandamos.';
  if (x.code === 'email_address_not_authorized') return 'Todavía no podemos mandar correos a esa dirección.';
  if (x.code === 'over_email_send_rate_limit' || x.status === 429) return 'Hubo muchos intentos seguidos. Esperá unos minutos y probá de nuevo.';
  if (x.code === 'same_password') return 'Esa ya era tu contraseña. Elegí otra.';
  return 'Algo no salió bien. Probá de nuevo en un rato.';
}

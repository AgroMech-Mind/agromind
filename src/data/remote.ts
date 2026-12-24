/** La conexión con Supabase. Es lo único de la app que sabe hablar con el servidor. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import type { Changes, Table } from './store';
import { BackendError, type Backend, type Interpretation } from './sync';

/** Lo que tardaría demasiado se corta: con mala señal es mejor reintentar que esperar. */
export const limit = (ms: number): AbortSignal => AbortSignal.timeout(ms);

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
  // Entrar o crear la cuenta no traen límite propio: sin esto, con una señal que no contesta se esperaría minutos.
  global: { fetch: (url, init) => fetch(url, init?.signal || !String(url).includes('/auth/v1/') ? init : { ...init, signal: limit(20_000) }) },
});
/** Donde supabase-js guarda la sesión: si está, la persona no salió, aunque ahora no haya señal para renovarla. */
export const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

const NAMES: Record<Table, string> = { machines: 'machines', tasks: 'maintenance_tasks', entries: 'entries', events: 'events' };

interface Failure { message: string; code?: string }
function check(r: { error: Failure | null; status: number }): void {
  if (!r.error) return;
  const { status, error } = r;
  if (!status) throw new BackendError('offline', 'Sin conexión');
  if (status === 401) throw new BackendError('auth', 'Hay que volver a entrar');
  if (status >= 500 || status === 408 || status === 425 || status === 429) throw new BackendError('server', error.message);
  throw new BackendError('rejected', error.message);
}

/** Con el teléfono sin señal el token puede estar vencido: sin token fresco no se manda nada. */
async function session(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (data.session) return data.session.access_token;
  if (error && 'status' in error && (error.status === 0 || (error.status ?? 0) >= 500 || error.name === 'AuthRetryableFetchError')) throw new BackendError('offline', 'Sin conexión');
  throw new BackendError(navigator.onLine ? 'auth' : 'offline', 'Hay que volver a entrar');
}

export function remote(org: string): Backend {
  return {
    async insert(table, rows) {
      await session();
      check(await supabase.from(NAMES[table]).upsert(rows as never[], { onConflict: 'id', ignoreDuplicates: true }).abortSignal(limit(30_000)));
    },
    async update(table, id, patch) {
      await session();
      check(await supabase.from(NAMES[table]).update(patch as never).eq('id', id).abortSignal(limit(30_000)));
    },
    async upload(path, blob) {
      await session();
      const { error } = await supabase.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (!error) return;
      const status = Number('statusCode' in error ? error.statusCode : 0) || ('status' in error ? Number(error.status) : 0) || 0;
      if (status === 409 || /already exists/i.test(error.message)) return; // ya había subido
      check({ error, status });
    },
    async changes(since) {
      await session();
      const r = await supabase.rpc('changes', { p_org: org, p_since: since }).abortSignal(limit(45_000));
      check(r);
      return r.data as Changes;
    },
    async interpret(entry): Promise<Interpretation> {
      const token = await session();
      let r: Response;
      try {
        r = await fetch(`${SUPABASE_URL}/functions/v1/interpretar`, {
          method: 'POST', signal: limit(60_000),
          headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
          body: JSON.stringify({ entry }),
        });
      } catch (e) {
        if (e instanceof DOMException && e.name === 'TimeoutError') return { ok: false, reason: 'unclear' };
        throw new BackendError('offline', 'Sin conexión');
      }
      // La sesión ya sirvió para subir el registro: si acá no la aceptan, el problema es de la función.
      if (r.status === 401) return { ok: false, reason: 'off' };
      const body = await r.json().catch(() => null) as { events?: unknown; error?: string } | null;
      if (r.ok && Array.isArray(body?.events)) return { ok: true, events: body.events as (Interpretation & { ok: true })['events'] };
      return { ok: false, reason: r.status === 404 || body?.error === 'sin_ia' ? 'off' : body?.error === 'limite' ? 'limit' : 'unclear' };
    },
  };
}

/** Una foto que no está en este teléfono. */
export async function downloadPhoto(path: string): Promise<Blob> {
  await session();
  const { data, error } = await supabase.storage.from('fotos').download(path);
  if (error) throw error;
  return data;
}

/**
 * Lee con Claude lo que el lector de la app no entendió bien: frases dudosas y fotos.
 * La app guarda primero y llama después, así que si esto falla no se pierde nada.
 *
 * Secretos: ANTHROPIC_API_KEY. Opcionales: IA_MODELO, y los topes de lecturas por día IA_TOPE_CAMPO e IA_TOPE_TOTAL.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaStandardSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/standard-schema';
import { createClient } from '@supabase/supabase-js';
import { Buffer } from 'node:buffer';
import { aEventos, GUIA, Lectura, mensaje, type Maquina, type Origen } from './lectura.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): unknown };

const MODELO = Deno.env.get('IA_MODELO') || 'claude-opus-5-6';
const tope = (nombre: string, si_no: number): number => { const n = Number(Deno.env.get(nombre)); return Number.isInteger(n) && n > 0 ? n : si_no; };
const TOPE_CAMPO = tope('IA_TOPE_CAMPO', 60), TOPE_TOTAL = tope('IA_TOPE_TOTAL', 300);
/** La app espera 60 segundos: hay que contestar antes. */
const PLAZO = 50_000;

/** Las claves nuevas vienen en un diccionario; las anteriores se siguen usando donde todavía no están. */
function claveDe(nuevas: string, anterior: string): string {
  try {
    const d = JSON.parse(Deno.env.get(nuevas) ?? '{}') as Record<string, string>, k = d.default ?? Object.values(d)[0];
    if (k) return k;
  } catch { /* se usa la anterior */ }
  return Deno.env.get(anterior) ?? '';
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '86400' };
const responder = (body: unknown, status = 200): Response => Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } });
const sinPersistir = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface Registro { id: string; org_id: string; text: string; source: Origen; photos: string[]; voided_at: string | null }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'metodo' }, 405);
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY'), url = Deno.env.get('SUPABASE_URL')!;
  if (!apiKey) return responder({ error: 'sin_ia' }, 503);

  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const { entry } = await req.json().catch(() => ({})) as { entry?: unknown };
    if (typeof entry !== 'string' || !UUID.test(entry)) return responder({ error: 'pedido' }, 400);

    // Todo se lee con el permiso de la persona: solo ve lo de su establecimiento.
    const db = createClient(url, claveDe('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), { ...sinPersistir, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return responder({ error: 'sesion' }, 401);
    const { data: registro, error } = await db.from('entries').select('id, org_id, text, source, photos, voided_at').eq('id', entry).maybeSingle<Registro>();
    if (error) throw error;
    if (!registro) return responder({ error: 'no_esta' }, 400);
    if (registro.voided_at || (!registro.text.trim() && !registro.photos.length)) return responder({ events: [] });

    const [eventos, maquinas] = await Promise.all([
      db.from('events').select('machine_id, reader').eq('entry_id', entry).is('voided_at', null),
      db.from('machines').select('id, category, brand, model, nickname, internal_code, hours').eq('org_id', registro.org_id).eq('archived', false).order('created_at').limit(300),
    ]);
    if (eventos.error ?? maquinas.error) throw eventos.error ?? maquinas.error;
    const previos = eventos.data as { machine_id: string | null; reader: string }[], flota = maquinas.data as Maquina[];
    // Si alguien ya lo corrigió, o ya se leyó, no hay nada que agregar.
    if (previos.some((e) => e.reader !== 'reglas')) return responder({ events: [] });
    const conocidas = new Set(previos.map((e) => e.machine_id)), elegida = conocidas.size === 1 ? [...conocidas][0]! : null;

    const fotos = (await Promise.all(registro.photos.slice(0, 6).map((p) => db.storage.from('fotos').download(p)))).flatMap((r) => (r.data ? [r.data] : []));
    if (!fotos.length && !registro.text.trim()) return responder({ error: 'sin_fotos' }, 422);

    const servicio = createClient(url, claveDe('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), sinPersistir);
    const uso = await servicio.rpc('ai_start', { p_user: user.id, p_org: registro.org_id, p_kind: fotos.length ? 'foto' : 'texto', p_org_limit: TOPE_CAMPO, p_total_limit: TOPE_TOTAL });
    if (uso.error) throw uso.error;
    if (!uso.data) return responder({ error: 'limite' }, 429);
    const anotarUso = async (modelo: string, entrada: number | null, salida: number | null, ok: boolean) => {
      const r = await servicio.rpc('ai_finish', { p_id: uso.data as string, p_model: modelo, p_input: entrada, p_output: salida, p_ok: ok });
      if (r.error) console.error('No se pudo anotar el uso:', r.error.message);
    };

    try {
      const r = await new Anthropic({ apiKey, maxRetries: 1 }).beta.messages.parse({
        model: MODELO,
        max_tokens: 8000,
        // Si el modelo se niega a responder, la API reintenta sola con el que tiene previsto para eso.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: fotos.length ? 'medium' : 'low', format: betaStandardSchemaOutputFormat(Lectura) },
        system: GUIA,
        messages: [{
          role: 'user',
          content: [
            ...await Promise.all(fotos.map(async (f) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: Buffer.from(await f.arrayBuffer()).toString('base64') } }))),
            { type: 'text', text: mensaje({ texto: registro.text, origen: registro.source, fotos: fotos.length, maquinas: flota, elegida }) },
          ],
        }],
      }, { signal: AbortSignal.timeout(PLAZO) });
      const listo = r.stop_reason === 'end_turn' && r.parsed_output != null;
      await anotarUso(r.model, r.usage.input_tokens, r.usage.output_tokens, listo);
      if (!listo) { console.error('Lectura incompleta:', r.stop_reason); return responder({ error: 'no_se_pudo' }, 502); }
      return responder({ events: aEventos(r.parsed_output!, flota) });
    } catch (e) {
      await anotarUso(MODELO, null, null, false);
      // Clave mal puesta, sin saldo o modelo que no existe: insistir no sirve, la app sigue sin IA por un rato.
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.PaymentRequiredError || e instanceof Anthropic.NotFoundError) {
        console.error('La IA no está bien configurada:', e.status, e.message);
        return responder({ error: 'sin_ia' }, 503);
      }
      console.error('No se pudo leer:', e instanceof Anthropic.APIError ? `${e.constructor.name} ${e.status ?? ''} ${e.message}` : e);
      return responder({ error: 'no_se_pudo' }, 502);
    }
  } catch (e) {
    console.error(e);
    return responder({ error: 'error' }, 500);
  }
});

import { execSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const env = JSON.parse(execSync('npx supabase status -o json 2>/dev/null').toString()) as Record<string, string>;
export const API = env.API_URL!;
export const PUBLISHABLE = env.PUBLISHABLE_KEY!;
export const DB = env.DB_URL!;

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient(API, env.SECRET_KEY!, opts);
export const visitante = () => createClient(API, PUBLISHABLE, opts);

export const sql = (q: string) =>
  execSync(`psql "${DB}" -v ON_ERROR_STOP=1 -At`, { input: q }).toString().trim();

/** Crea una persona con su establecimiento y devuelve el cliente con su sesión. */
export async function persona(nombre: string, tipo: 'producer' | 'workshop' = 'producer') {
  const email = `${nombre}-${crypto.randomUUID().slice(0, 8)}@prueba.local`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: 'clave-de-prueba', email_confirm: true });
  if (error) throw error;
  const db: SupabaseClient = visitante();
  const s = await db.auth.signInWithPassword({ email, password: 'clave-de-prueba' });
  if (s.error) throw s.error;
  const org = await db.rpc('create_organization', { org_name: `Campo de ${nombre}`, org_type: tipo });
  if (org.error) throw org.error;
  return { id: data.user!.id, email, db, org: org.data as string };
}

export async function maquina(p: { db: SupabaseClient; org: string }, extra: Record<string, unknown> = {}) {
  const row = { id: crypto.randomUUID(), org_id: p.org, category: 'Tractor', brand: 'John Deere', model: '6155M', hours: 1000, base_hours: 1000, created_at: new Date(Date.now() - 30 * 864e5).toISOString(), ...extra };
  const { error } = await p.db.from('machines').insert(row);
  if (error) throw error;
  return row.id as string;
}

let paso = 0;
/** Un evento con fecha creciente, para que el orden sea claro. */
export const evento = (org: string, machine_id: string | null, extra: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID() as string, org_id: org, machine_id, type: 'nota', title: 'Prueba',
  occurred_at: new Date(Date.now() - 864e5 + 1000 * ++paso).toISOString(), ...extra,
});

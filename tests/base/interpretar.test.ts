/**
 * La función «interpretar» de punta a punta, con tests/claude-falso.mjs en lugar de Claude.
 * Necesita: cp tests/ia.env supabase/functions/.env antes de «npx supabase start».
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, maquina, persona, PUBLISHABLE, sql } from './ayuda';

type Persona = Awaited<ReturnType<typeof persona>>;
const falso = 'http://127.0.0.1:4010/ultimo';
let servidor: ChildProcess | undefined, ana: Persona, tractor: string, otra: string;

beforeAll(async () => {
  if (!(await fetch(falso).catch(() => null))) {
    servidor = spawn('node', ['tests/claude-falso.mjs'], { stdio: 'ignore' });
    for (let i = 0; i < 50 && !(await fetch(falso).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));
  }
  ana = await persona('ana');
  tractor = await maquina(ana, { nickname: 'El Verde' });
  otra = await maquina(ana, { brand: 'Case IH', model: 'Puma 185', created_at: new Date(Date.now() - 864e5).toISOString() });
});
afterAll(() => { servidor?.kill(); });

async function registro(p: Persona, text: string, extra: { machine?: string | null; photos?: string[]; reader?: string } = {}) {
  const id = crypto.randomUUID();
  const a = await p.db.from('entries').insert({ id, org_id: p.org, text, source: extra.photos ? 'foto' : 'voz', photos: extra.photos ?? [] });
  const b = await p.db.from('events').insert({ id: crypto.randomUUID(), org_id: p.org, entry_id: id, machine_id: extra.machine ?? null, type: 'nota', title: text || 'Foto sin detalle', doubt: true, reader: extra.reader ?? 'reglas' });
  if (a.error ?? b.error) throw a.error ?? b.error;
  return id;
}
async function leer(p: Persona, entry: unknown, token?: string) {
  const { data } = await p.db.auth.getSession();
  const r = await fetch(`${API}/functions/v1/interpretar`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: PUBLISHABLE, Authorization: `Bearer ${token ?? data.session!.access_token}` }, body: JSON.stringify({ entry }),
  });
  return { estado: r.status, cuerpo: await r.json() as { events?: Record<string, unknown>[]; error?: string } };
}
const ultimo = async () => await (await fetch(falso)).json() as { cabeceras: Record<string, string>; pedido: { model: string; messages: { content: { type: string; text?: string; source?: { data: string } }[] }[] } & Record<string, unknown> };
const uso = (org: string) => sql(`select kind, model, input_tokens, output_tokens, ok from private.ai_usage where org_id = '${org}' order by created_at desc limit 1`);

describe('interpretar', () => {
  it('lee una frase dudosa y la devuelve lista para guardar', async () => {
    const r = await leer(ana, await registro(ana, 'la del verde quedó tirada en el lote 8 me avisó el flaco'));
    expect(r).toEqual({ estado: 200, cuerpo: { events: [{ machine_id: tractor, type: 'falla', title: 'Quedó tirada en el lote 8', severity: 3, reading: null, worked: null, liters: null, cost: null, currency: 'USD' }] } });
    const { cabeceras, pedido } = await ultimo();
    expect(cabeceras.authorization).toBe('Bearer clave-de-prueba');
    expect(cabeceras['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(pedido).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default', output_config: { effort: 'low', format: { type: 'json_schema' } } });
    for (const x of ['temperature', 'thinking', 'top_p', 'stream']) expect(pedido).not.toHaveProperty(x);
    expect(uso(ana.org)).toBe('texto|claude-opus-5-6|1200|90|t');
  });

  it('separa varios hechos y descarta lo que no cierra', async () => {
    const r = await leer(ana, await registro(ana, 'varias cosas: bomba de agua y la correa'));
    expect(r.cuerpo.events).toMatchObject([{ machine_id: tractor, type: 'mant', cost: 350000, currency: 'ARS' }, { machine_id: null, type: 'pend' }, { machine_id: tractor, type: 'nota' }].slice(0, 2));
    expect(r.cuerpo.events).toHaveLength(2);
  });

  it('manda la foto y la máquina elegida', async () => {
    const id = crypto.randomUUID(), ruta = `${ana.org}/${id}/0.jpg`, foto = readFileSync('src/public/portada.jpg');
    const subida = await ana.db.storage.from('fotos').upload(ruta, foto, { contentType: 'image/jpeg' });
    expect(subida.error).toBeNull();
    const r = await leer(ana, await registro(ana, '', { photos: [ruta], machine: otra }));
    expect(r.cuerpo.events).toMatchObject([{ machine_id: otra, type: 'horas', reading: 5012 }]);
    const { pedido } = await ultimo();
    expect(pedido.messages[0]!.content[0]!.source!.data).toBe(foto.toString('base64'));
    expect(pedido.output_config).toMatchObject({ effort: 'medium' });
    expect(uso(ana.org)).toMatch(/^foto\|/);
  });

  it('no lee registros de otro establecimiento ni sin sesión', async () => {
    const beto = await persona('beto'), id = await registro(ana, 'esto es de ana');
    expect(await leer(beto, id)).toEqual({ estado: 400, cuerpo: { error: 'no_esta' } });
    expect((await leer(ana, id, PUBLISHABLE)).estado).toBe(401);
    expect(await leer(ana, "x' or 1=1")).toEqual({ estado: 400, cuerpo: { error: 'pedido' } });
    expect(sql(`select count(*) from private.ai_usage where org_id = '${beto.org}'`)).toBe('0');
  });

  it('no gasta en lo que una persona ya corrigió o anuló', async () => {
    const id = await registro(ana, 'quedó tirada en el lote 8', { reader: 'persona' }), antes = sql(`select count(*) from private.ai_usage where org_id = '${ana.org}'`);
    expect(await leer(ana, id)).toEqual({ estado: 200, cuerpo: { events: [] } });
    const anulado = await registro(ana, 'quedó tirada en el lote 8');
    await ana.db.from('entries').update({ voided_at: new Date().toISOString() }).eq('id', anulado);
    expect(await leer(ana, anulado)).toEqual({ estado: 200, cuerpo: { events: [] } });
    expect(sql(`select count(*) from private.ai_usage where org_id = '${ana.org}'`)).toBe(antes);
  });

  it.each([['negativa', 502, 'no_se_pudo'], ['cortada', 502, 'no_se_pudo'], ['esquema', 502, 'no_se_pudo'], ['saturada', 502, 'no_se_pudo'], ['clave', 503, 'sin_ia']])('si la IA falla (%s) avisa sin inventar nada', async (caso, estado, error) => {
    const p = await persona('caro');
    await maquina(p);
    expect(await leer(p, await registro(p, `prueba ${caso}`))).toEqual({ estado, cuerpo: { error } });
    expect(uso(p.org)).toMatch(/\|f$/);
  });

  it('corta al llegar al tope del día del establecimiento', async () => {
    const p = await persona('dani');
    await maquina(p);
    sql(`insert into private.ai_usage (org_id, user_id, kind) select '${p.org}', '${p.id}', 'texto' from generate_series(1, 7)`);
    const id = await registro(p, 'algo raro');
    expect((await leer(p, id)).estado).toBe(200);
    expect(await leer(p, id)).toEqual({ estado: 429, cuerpo: { error: 'limite' } });
    sql(`update private.ai_usage set created_at = created_at - interval '25 hours' where org_id = '${p.org}'`);
    expect((await leer(p, id)).estado).toBe(200);
  });
});

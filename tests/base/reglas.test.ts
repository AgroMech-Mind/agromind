import { beforeAll, describe, expect, it } from 'vitest';
import { evento, maquina, persona, sql, visitante } from './ayuda';

type P = Awaited<ReturnType<typeof persona>>;
let ana: P, beto: P, m: string, mb: string;
const horas = async (p: P, id: string) => Number((await p.db.from('machines').select('hours').eq('id', id).single()).data!.hours);
const bien = <T extends { error: unknown }>(r: T) => { expect(r.error).toBeNull(); return r; };

beforeAll(async () => {
  [ana, beto] = await Promise.all([persona('ana'), persona('beto')]);
  [m, mb] = await Promise.all([maquina(ana), maquina(beto, { model: '7215J' })]);
});

describe('cada establecimiento ve y toca solo lo suyo', () => {
  it('no se leen filas ajenas', async () => {
    bien(await ana.db.from('events').insert(evento(ana.org, m, { title: 'Secreto de Ana' })));
    for (const t of ['machines', 'events', 'entries', 'maintenance_tasks', 'organizations']) {
      const r = bien(await beto.db.from(t).select('*'));
      expect(JSON.stringify(r.data)).not.toContain(ana.org);
      expect(JSON.stringify(r.data)).not.toContain('Secreto de Ana');
    }
  });

  it('no se escribe en un establecimiento ajeno', async () => {
    expect((await beto.db.from('events').insert(evento(ana.org, m))).error?.code).toBe('42501');
    expect((await beto.db.from('entries').insert({ org_id: ana.org, source: 'texto', text: 'x' })).error?.code).toBe('42501');
    expect((await beto.db.from('machines').insert({ org_id: ana.org, category: 'Tractor', brand: 'X', model: 'Y' })).error?.code).toBe('42501');
    const r = await beto.db.from('machines').update({ nickname: 'hackeada' }).eq('id', m).select();
    expect(r.data).toEqual([]);
  });

  it('no se cuelga un evento propio de la máquina, el registro, la falla o la tarea de otro', async () => {
    const antes = await horas(ana, m);
    expect((await beto.db.from('events').insert(evento(beto.org, m, { type: 'horas', reading: 9999 }))).error?.code).toBe('23503');
    const entrada = crypto.randomUUID(), falla = evento(ana.org, m, { type: 'falla', severity: 3 }), tarea = crypto.randomUUID();
    bien(await ana.db.from('entries').insert({ id: entrada, org_id: ana.org, source: 'texto', text: 'x' }));
    bien(await ana.db.from('events').insert(falla));
    bien(await ana.db.from('maintenance_tasks').insert({ id: tarea, machine_id: m, title: 'Service', due_hours: 1200 }));
    expect((await beto.db.from('events').insert(evento(beto.org, mb, { entry_id: entrada }))).error?.code).toBe('23503');
    expect((await beto.db.from('events').insert(evento(beto.org, mb, { resolves_id: falla.id }))).error?.code).toBe('23503');
    expect((await beto.db.from('events').insert(evento(beto.org, mb, { type: 'mant', task_id: tarea }))).error?.code).toBe('23503');
    expect((await beto.db.from('events').insert(evento(beto.org, null, { type: 'mant', task_id: tarea }))).error?.code).toBe('23514');
    expect(await horas(ana, m)).toBe(antes);
  });

  it('un evento no se puede mudar de establecimiento ni cambiar de autor', async () => {
    const e = evento(beto.org, mb);
    bien(await beto.db.from('events').insert({ ...e, created_by: ana.id }));
    await beto.db.from('events').update({ org_id: ana.org, created_by: ana.id, title: 'Otro título' }).eq('id', e.id);
    const { data } = await beto.db.from('events').select('org_id,created_by,title').eq('id', e.id).single();
    expect(data).toEqual({ org_id: beto.org, created_by: beto.id, title: 'Otro título' });
  });

  it('nadie borra filas y sin sesión no se ve nada', async () => {
    expect((await ana.db.from('events').delete().eq('org_id', ana.org)).error?.code).toBe('42501');
    const v = visitante();
    for (const t of ['machines', 'events', 'entries', 'organizations', 'memberships']) expect((await v.from(t).select('*')).error?.code).toBe('42501');
    expect((await v.rpc('changes', { p_org: ana.org })).error?.code).toBe('42501');
    expect((await v.rpc('create_organization', { org_name: 'x', org_type: 'producer' })).error?.code).toBe('42501');
  });

  it('las fotos solo las sube y las ve el establecimiento', async () => {
    const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
    const ruta = `${ana.org}/${crypto.randomUUID()}/1.jpg`;
    bien(await ana.db.storage.from('fotos').upload(ruta, jpg));
    bien(await ana.db.storage.from('fotos').createSignedUrl(ruta, 60));
    expect((await beto.db.storage.from('fotos').createSignedUrl(ruta, 60)).error).not.toBeNull();
    expect((await beto.db.storage.from('fotos').download(ruta)).error).not.toBeNull();
    expect((await beto.db.storage.from('fotos').upload(`${ana.org}/x/1.jpg`, jpg)).error).not.toBeNull();
    // Las rutas de la versión anterior (por máquina) siguen andando.
    bien(await ana.db.storage.from('fotos').upload(`${m}/${crypto.randomUUID()}/1.jpg`, jpg));
    expect((await beto.db.storage.from('fotos').upload(`${m}/x/1.jpg`, jpg)).error).not.toBeNull();
  });

  it('la IA solo se cuenta con la clave de servicio', async () => {
    expect((await ana.db.rpc('ai_start', { p_user: ana.id, p_org: ana.org, p_kind: 'texto', p_org_limit: 9, p_total_limit: 9 })).error?.code).toBe('42501');
    expect((await ana.db.rpc('ai_finish', { p_id: crypto.randomUUID(), p_model: 'x', p_input: 1, p_output: 1, p_ok: true })).error?.code).toBe('42501');
  });
});

describe('las horas salen de la línea de tiempo', () => {
  it('lectura, horas trabajadas, anular, restaurar y cambiar de máquina', async () => {
    const x = await maquina(ana, { model: 'A' }), y = await maquina(ana, { model: 'B', hours: 50, base_hours: 50 });
    const lectura = evento(ana.org, x, { type: 'horas', reading: 1100 }), trabajo = evento(ana.org, x, { type: 'horas', worked: 8 });
    bien(await ana.db.from('events').insert([lectura, trabajo]));
    expect(await horas(ana, x)).toBe(1108);
    bien(await ana.db.from('events').update({ voided_at: new Date().toISOString() }).eq('id', lectura.id));
    expect(await horas(ana, x)).toBe(1008);
    bien(await ana.db.from('events').update({ voided_at: null }).eq('id', lectura.id));
    expect(await horas(ana, x)).toBe(1108);
    bien(await ana.db.from('events').update({ machine_id: y }).eq('id', lectura.id));
    expect([await horas(ana, x), await horas(ana, y)]).toEqual([1008, 1100]);
  });

  it('una lectura dudosa no se aplica hasta confirmarla, y puede ser menor (horómetro cambiado)', async () => {
    const x = await maquina(ana, { model: 'C' }), e = evento(ana.org, x, { type: 'horas', reading: 12, reading_ok: false });
    bien(await ana.db.from('events').insert(e));
    expect(await horas(ana, x)).toBe(1000);
    bien(await ana.db.from('events').update({ reading_ok: true }).eq('id', e.id));
    expect(await horas(ana, x)).toBe(12);
  });

  it('una lectura vieja que llega tarde no pisa a la última', async () => {
    const x = await maquina(ana, { model: 'D' });
    bien(await ana.db.from('events').insert(evento(ana.org, x, { type: 'horas', reading: 1200 })));
    bien(await ana.db.from('events').insert(evento(ana.org, x, { type: 'horas', reading: 1150, occurred_at: new Date(Date.now() - 5 * 864e5).toISOString() })));
    expect(await horas(ana, x)).toBe(1200);
  });

  it('corregir las horas de alta rehace la cuenta y no ensucia el historial', async () => {
    const x = await maquina(ana, { model: 'E' });
    bien(await ana.db.from('events').insert(evento(ana.org, x, { type: 'horas', worked: 5 })));
    bien(await ana.db.from('machines').update({ base_hours: 2000 }).eq('id', x));
    expect(await horas(ana, x)).toBe(2005);
    const { data } = await ana.db.from('events').select('type').eq('machine_id', x);
    expect(data!.map((d) => d.type).sort()).toEqual(['horas', 'registro']);
  });

  it('una camioneta suma los kilómetros de un viaje largo, y un número disparatado no entra', async () => {
    const x = await maquina(ana, { category: 'Camioneta', brand: 'Toyota', model: 'Hilux', hours: 85000, base_hours: 85000 });
    bien(await ana.db.from('events').insert(evento(ana.org, x, { type: 'horas', worked: 1240 })));
    expect(await horas(ana, x)).toBe(86240);
    expect((await ana.db.from('events').insert(evento(ana.org, x, { type: 'horas', worked: 5001 }))).error?.code).toBe('23514');
  });

  it('la versión anterior de la web sigue funcionando: cambiar las horas a mano queda como lectura', async () => {
    const x = await maquina(ana, { model: 'F' });
    bien(await ana.db.from('machines').update({ hours: 1300 }).eq('id', x));
    expect(await horas(ana, x)).toBe(1300);
    const { data } = await ana.db.from('events').select('type,reading').eq('machine_id', x).eq('type', 'horas');
    expect(data).toEqual([{ type: 'horas', reading: 1300 }]);
  });
});

describe('reintentos por mala señal', () => {
  it('mandar dos veces lo mismo no duplica ni pisa una corrección', async () => {
    const e = evento(ana.org, m, { type: 'falla', title: 'Pierde aceite', severity: 2 });
    const manda = () => ana.db.from('events').upsert(e, { onConflict: 'id', ignoreDuplicates: true });
    bien(await manda());
    bien(await ana.db.from('events').update({ title: 'Pierde agua' }).eq('id', e.id));
    bien(await manda());
    const { data } = await ana.db.from('events').select('title').eq('id', e.id);
    expect(data).toEqual([{ title: 'Pierde agua' }]);
  });

  it('crear el establecimiento dos veces a la vez devuelve el mismo', async () => {
    const r = await Promise.all([1, 2, 3].map(() => ana.db.rpc('create_organization', { org_name: 'Otra', org_type: 'producer' })));
    expect(new Set(r.map((x) => x.data))).toEqual(new Set([ana.org]));
  });

  it('solo el dueño cambia el nombre', async () => {
    bien(await ana.db.rpc('rename_organization', { p_org: ana.org, p_name: '  La Esperanza ' }));
    expect((await ana.db.from('organizations').select('name').eq('id', ana.org).single()).data!.name).toBe('La Esperanza');
    expect((await beto.db.rpc('rename_organization', { p_org: ana.org, p_name: 'Mía' })).error?.code).toBe('42501');
  });
});

describe('sincronización', () => {
  it('trae todo por páginas, sin perder ni trabarse, y después solo lo nuevo', async () => {
    const p = await persona('carla'), x = await maquina(p);
    const filas = Array.from({ length: 53 }, (_, i) => evento(p.org, x, { title: `Nota ${i}` }));
    bien(await p.db.from('events').insert(filas));
    const vistos = new Map<string, unknown>();
    let desde: string | null = null, vueltas = 0;
    for (;;) {
      const { data, error }: { data: any; error: unknown } = await p.db.rpc('changes', { p_org: p.org, p_since: desde, p_limit: 10 });
      expect(error).toBeNull();
      for (const t of ['machines', 'tasks', 'entries', 'events']) for (const f of data[t]) vistos.set(t + f.id, f);
      desde = data.next;
      if (!data.more) break;
      expect(++vueltas).toBeLessThan(20);
    }
    expect([...vistos.keys()].filter((k) => k.startsWith('events'))).toHaveLength(54); // 53 + «Cargada en Mechagro»
    expect(vistos.has('machines' + x)).toBe(true);
    const futuro = new Date(Date.now() + 5000).toISOString();
    expect((await p.db.rpc('changes', { p_org: p.org, p_since: futuro })).data.events).toEqual([]);
    expect((await beto.db.rpc('changes', { p_org: p.org })).error?.code).toBe('42501');
  });
});

describe('topes de la IA', () => {
  it('corta por establecimiento y en total', async () => {
    const p = await persona('dario');
    const pide = (org: number, total: number) => sql(`select coalesce(public.ai_start('${p.id}','${p.org}','texto',${org},${total})::text,'tope')`);
    expect(pide(2, 1e6)).not.toBe('tope');
    expect(pide(2, 1e6)).not.toBe('tope');
    expect(pide(2, 1e6)).toBe('tope');
    expect(pide(99, 1)).toBe('tope');
    expect(() => sql(`select public.ai_start('${p.id}','${ana.org}','texto',9,9)`)).toThrow();
  });
});

describe('el módulo de taller, en pausa, sigue entero', () => {
  it('una orden de reparación recorre sus etapas y deja rastro en la línea de tiempo', async () => {
    const taller = await persona('taller', 'workshop'), x = await maquina(ana, { model: 'G' }), id = crypto.randomUUID();
    bien(await ana.db.from('repair_orders').insert({ id, machine_id: x, workshop_id: taller.org, description: 'No arranca' }));
    const pasa = (db: P['db'], v: object) => db.from('repair_orders').update(v).eq('id', id);
    bien(await pasa(taller.db, { stage: 1, technician: 'T' }));
    bien(await pasa(taller.db, { stage: 2, inspection: 'I' }));
    bien(await pasa(taller.db, { stage: 3, preliminary_diagnosis: 'D', estimate: 100 }));
    expect((await pasa(taller.db, { stage: 4 })).error).not.toBeNull();
    bien(await pasa(ana.db, { stage: 4 }));
    bien(await pasa(taller.db, { stage: 5 }));
    bien(await pasa(taller.db, { stage: 6, confirmed_cause: 'Batería', final_cost: 120 }));
    // El diagnóstico y el arreglo nacen en el mismo instante: sin el segundo orden, la base puede devolverlos al revés.
    const { data } = await ana.db.from('events').select('type,cost').eq('machine_id', x).order('created_at').order('type');
    expect(data!.map((d) => d.type)).toEqual(['registro', 'orden', 'orden', 'orden', 'orden', 'orden', 'orden', 'diag', 'rep']);
    expect(data!.at(-1)!.cost).toBe(120);
  });
});

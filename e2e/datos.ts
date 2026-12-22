/** Un campo con un año de trabajo encima, para probar con algo parecido a lo real. */
import { persona } from '../tests/base/ayuda.ts';

export type Campo = Awaited<ReturnType<typeof campo>>;
const DAY = 864e5;

/** Siempre los mismos números, para que las pruebas den igual todas las veces. */
function dice(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}
const must = <T extends { error: unknown }>(r: T): T => { if (r.error) throw r.error; return r; };

export async function campo(nombre = 'La Esperanza', { historia = true } = {}) {
  const p = await persona('productor');
  must(await p.db.rpc('rename_organization', { p_org: p.org, p_name: nombre }));
  const now = Date.now(), start = now - 400 * DAY, id = () => crypto.randomUUID() as string, at = (t: number) => new Date(t).toISOString();
  const M = (category: string, brand: string, model: string, base_hours: number, extra: Record<string, unknown> = {}, i = 0) =>
    ({ id: id(), org_id: p.org, category, brand, model, year: null, internal_code: null, nickname: null, base_hours, hours: base_hours, created_at: at(start + i), ...extra });
  const [deere, rojo, cosechadora, pulve, tolva] = [
    M('Tractor', 'John Deere', '6155M', 4100, { year: 2019, internal_code: 'TR-01' }, 1), M('Tractor', 'Case IH', 'Puma 185', 5480, { nickname: 'El Rojo' }, 2),
    M('Cosechadora', 'New Holland', 'CR 7.90', 2650, { year: 2017 }, 3), M('Pulverizadora', 'Metalfor', '3200', 1400, {}, 4), M('Tolva', 'Cestari', '', 0, {}, 5),
  ] as const;
  must(await p.db.from('machines').insert([deere, rojo, cosechadora, pulve, tolva]));
  if (!historia) return { ...p, deere, rojo, cosechadora, pulve, tolva };

  const r = dice(7), between = (a: number, b: number) => a + r() * (b - a);
  const task = (machine_id: string, title: string, x: Record<string, unknown>) => ({ id: id(), machine_id, title, due_hours: null, due_date: null, every_hours: null, every_days: null, ...x });
  const service = task(deere.id, 'Service (aceite y filtros)', { every_hours: 250, due_hours: 4350 }), engrase = task(rojo.id, 'Engrase general', { every_hours: 50, due_hours: 5530 });
  const cinta = task(cosechadora.id, 'Revisar correas', { due_date: at(now + 9 * DAY).slice(0, 10), every_days: 180 });
  must(await p.db.from('maintenance_tasks').insert([service, engrase, cinta]));

  const entries: Record<string, unknown>[] = [], events: Record<string, unknown>[] = [];
  const add = (t: number, machine_id: string, type: string, title: string, x: Record<string, unknown> = {}) => {
    const entry = { id: id(), org_id: p.org, text: '', source: 'toque', occurred_at: at(t), created_at: at(t) }, event = {
      id: id(), org_id: p.org, entry_id: entry.id, machine_id, type, title, severity: null, reading: null, worked: null, liters: null, cost: null, currency: 'ARS',
      task_id: null, resolves_id: null, reader: 'persona', occurred_at: at(t), created_at: at(t), ...x };
    entries.push(entry); events.push(event);
    return event.id;
  };
  const LITROS = { [deere.id]: 13, [rojo.id]: 16, [cosechadora.id]: 38, [pulve.id]: 11 };
  for (const [m, perWeek, months] of [[deere, 17, null], [rojo, 15, null], [cosechadora, 42, [2, 3, 4, 5, 11]], [pulve, 9, null]] as const) {
    let h: number = m.base_hours, next = m.base_hours + 250;
    for (let t = start + 5 * DAY; t < now - 2 * DAY; t += 7 * DAY) {
      if (months && !(months as readonly number[]).includes(new Date(t).getMonth())) continue;
      h = Math.round(h + between(perWeek * 0.6, perWeek * 1.4));
      const liters = Math.round((perWeek * LITROS[m.id]!) / 10) * 10;
      add(t, m.id, 'comb', 'Carga de gasoil', { reading: h, liters, cost: Math.round(liters * between(1150, 1500) / 100) * 100 });
      if (h >= next) { next = h + 250; add(t + 3600e3, m.id, 'mant', 'Service (aceite y filtros)', { cost: Math.round(between(280, 420)) * 1000, reading: h, task_id: m === deere ? service.id : null }); }
    }
  }
  for (const [ago, m, title, severity, fix, cost, currency] of [
    [320, rojo, 'Pierde aceite por el retén', 2, 'Cambio del retén', 95000, 'ARS'], [260, cosechadora, 'Se cortó la correa de la noria', 3, 'Correa nueva', 1150, 'USD'],
    [180, deere, 'No arranca', 3, 'Batería nueva', 240000, 'ARS'], [90, pulve, 'Pico tapado', 1, 'Limpieza de picos', null, 'ARS'], [40, rojo, 'Pinchó una rueda', 1, 'Emparche', 35000, 'ARS'],
  ] as const) {
    const f = add(now - ago * DAY, m.id, 'falla', title, { severity });
    add(now - (ago - 2) * DAY, m.id, 'mant', fix, { resolves_id: f, cost, currency });
  }
  add(now - 3 * DAY, rojo.id, 'falla', 'Hace ruido la caja en sexta', { severity: 1 });
  add(now - 1 * DAY, cosechadora.id, 'falla', 'Levanta temperatura', { severity: 3 });
  for (const [table, rows] of [['entries', entries], ['events', events]] as const) for (let i = 0; i < rows.length; i += 200) must(await p.db.from(table).insert(rows.slice(i, i + 200)));
  return { ...p, deere, rojo, cosechadora, pulve, tolva };
}

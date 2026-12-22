import { expect, it } from 'vitest';
import { machineHours } from '../../src/lib/derive';
import type { LogEvent, Machine } from '../../src/lib/types';
import { maquina, persona } from './ayuda';

/** Azar repetible. */
const azar = (s: number) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };

it('el teléfono y la base calculan las mismas horas', async () => {
  const p = await persona('horas'), r = azar(7);
  for (let ronda = 0; ronda < 12; ronda++) {
    const m = await maquina(p, { base_hours: Math.round(r() * 5000), hours: 0 });
    const filas = Array.from({ length: 14 }, () => {
      const t = new Date(Date.now() - 45 * 864e5 + Math.floor(r() * 45) * 864e5).toISOString(); // con fechas repetidas y anteriores al alta
      const lectura = r() < 0.5;
      return {
        id: crypto.randomUUID(), org_id: p.org, machine_id: m, type: 'horas', title: 'x', occurred_at: t,
        reading: lectura ? Math.round(r() * 8000) : null, worked: lectura && r() < 0.7 ? null : Math.round(r() * 120) / 10 + 0.1,
        reading_ok: r() < 0.8, voided_at: r() < 0.2 ? t : null,
      };
    });
    expect((await p.db.from('events').insert(filas)).error).toBeNull();
    const [maq, ev] = await Promise.all([p.db.from('machines').select().eq('id', m).single(), p.db.from('events').select().eq('machine_id', m)]);
    expect(machineHours(maq.data as Machine, ev.data as LogEvent[]), `ronda ${ronda}`).toBe(Number(maq.data.hours));
  }
});

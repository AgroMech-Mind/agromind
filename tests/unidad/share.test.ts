/** El mensaje que recibe el mecánico. */
import { expect, it } from 'vitest';
import type { App } from '../../src/app/context';
import { issueText } from '../../src/app/share';
import type { Data } from '../../src/data/store';
import type { Entry } from '../../src/lib/types';
import { buildView } from '../../src/lib/view';
import { evento, maquina } from './hechos';

it('qué máquina, qué le pasa y desde qué día', () => {
  const hoy = new Date(), hace3 = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 3, 12), m = maquina({ nickname: 'El Rojo', brand: 'Case IH', model: 'Puma 185', base_hours: 6351 });
  const entry = { id: 'x1', org_id: 'o1', text: 'Al Rojo le hace ruido la caja en sexta', source: 'voz', photos: [], occurred_at: hace3.toISOString(), voided_at: null, created_at: hace3.toISOString() } as Entry;
  const e = evento(m, hace3.toISOString(), { type: 'falla', title: 'Le hace ruido la caja en sexta', severity: 1, entry_id: entry.id });
  const data: Data = { machines: new Map([[m.id, m]]), tasks: new Map(), entries: new Map([[entry.id, entry]]), events: new Map([[e.id, e]]), outbox: [], synced: 'x' };
  const app = { view: buildView(data, hoy), profile: { org: { id: 'o1', name: 'La Esperanza' } } } as unknown as App, dos = (n: number) => String(n).padStart(2, '0');
  expect(issueText(app, e).split('\n')).toEqual([
    '*El Rojo* (Case IH Puma 185), 6.351 h', `Le hace ruido la caja en sexta. Gravedad media, desde el ${dos(hace3.getDate())}/${dos(hace3.getMonth() + 1)}/${hace3.getFullYear()} (hace 3 días).`,
    '«Al Rojo le hace ruido la caja en sexta»', 'La Esperanza',
  ]);
});

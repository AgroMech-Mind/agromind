import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Store, TABLES, type Change, type Changes, type Table } from '../../src/data/store';
import { BackendError, Sync, type Backend, type Interpretation } from '../../src/data/sync';
import { LocalDb } from '../../src/data/db';
import { evento, maquina } from './hechos';

/** Un servidor de juguete con las reglas de la base que importan acá. */
class Servidor implements Backend {
  filas = Object.fromEntries(TABLES.map((t) => [t, new Map<string, any>()])) as Record<Table, Map<string, any>>;
  fotos = new Set<string>();
  pedidos: string[] = [];
  reloj = 0;
  falla: ((que: string) => 'antes' | 'despues' | BackendError | undefined) | undefined;
  ia: Interpretation = { ok: false, reason: 'off' };

  private async pasa(que: string, hacer: () => void) {
    this.pedidos.push(que);
    const f = this.falla?.(que);
    if (f instanceof BackendError) throw f;
    if (f === 'antes') throw new BackendError('offline', 'sin señal');
    hacer();
    if (f === 'despues') throw new BackendError('offline', 'se cortó antes de la respuesta');
  }
  private sello = () => new Date(Date.UTC(2026, 11, 1) + ++this.reloj).toISOString();
  insert = (t: Table, rows: any[]) => this.pasa(`alta ${t} ${rows.length}`, () => {
    for (const r of rows) {
      if (t === 'events' && r.machine_id && !this.filas.machines.has(r.machine_id)) throw new BackendError('rejected', 'no existe la máquina');
      if (String(r.title ?? '').includes('MALO')) throw new BackendError('rejected', 'título inválido');
    }
    for (const r of rows) if (!this.filas[t].has(r.id)) this.filas[t].set(r.id, { ...r, updated_at: this.sello() });
  });
  update = (t: Table, id: string, patch: object) => this.pasa(`cambio ${t}`, () => { const r = this.filas[t].get(id); if (r) this.filas[t].set(id, { ...r, ...patch, updated_at: this.sello() }); });
  upload = (path: string) => this.pasa('foto', () => { this.fotos.add(path); });
  changes = async (since: string | null): Promise<Changes> => {
    await this.pasa('bajar', () => {});
    const de = (t: Table) => [...this.filas[t].values()].filter((r) => !since || r.updated_at >= since);
    return { machines: de('machines'), tasks: de('tasks'), entries: de('entries'), events: de('events'), more: false, next: this.sello() };
  };
  interpret = async () => { await this.pasa('ia', () => {}); return this.ia; };
}

let n = 0, servidor: Servidor;
const abiertos: { store: Store; sync: Sync }[] = [];
/** Un teléfono: con el mismo nombre, es el mismo teléfono que se volvió a abrir. */
async function telefono(nombre = `t${++n}`, interpretado?: (e: string, r: Interpretation) => Promise<void>) {
  const store = await Store.open(nombre), sync = new Sync(store, servidor, interpretado, 60_000);
  abiertos.push({ store, sync });
  return { store, sync, nombre };
}
const alta = <T extends Table>(table: T, row: any): Change => ({ kind: 'insert', table, row }) as Change;
const listo = async (sync: Sync) => { do { await sync.run(); } while (sync.current() === 'trabajando'); };

beforeEach(() => { servidor = new Servidor(); });
afterEach(() => { for (const { sync, store } of abiertos.splice(0)) { sync.stop(); store.close(); } vi.useRealTimers(); });

describe('sin señal', () => {
  it('se anota, se cierra la app, se vuelve a abrir y al volver la señal sube todo, en orden y una sola vez', async () => {
    servidor.falla = () => 'antes';
    const a = await telefono();
    const m = maquina(), e1 = evento(m, '2026-12-01', { title: 'Uno' }), e2 = evento(m, '2026-12-02', { title: 'Dos' });
    await a.store.write([alta('machines', m)]);
    await a.store.write([alta('events', e1), alta('events', e2)]);
    await a.store.write([{ kind: 'update', table: 'events', id: e1.id, patch: { title: 'Uno corregido' } }]);
    await a.sync.run();
    expect(a.sync.current()).toBe('sin-senal');
    expect(a.store.snapshot().outbox).toHaveLength(4);
    a.sync.stop(); a.store.close();

    const b = await telefono(a.nombre);
    expect(b.store.snapshot().events.get(e1.id)?.title).toBe('Uno corregido');
    servidor.falla = undefined; servidor.pedidos = [];
    await b.sync.run();
    expect(b.sync.current()).toBe('al-dia');
    expect(servidor.pedidos).toEqual(['alta machines 1', 'alta events 2', 'cambio events', 'bajar']);
    expect(b.store.snapshot().outbox).toEqual([]);
    expect(servidor.filas.events.get(e1.id).title).toBe('Uno corregido');
  });

  it('si la respuesta se pierde, reintentar no duplica', async () => {
    const { store, sync } = await telefono(), m = maquina();
    servidor.falla = (q) => (q.startsWith('alta') ? 'despues' : undefined);
    await store.write([alta('machines', m)]);
    await sync.run();
    expect(store.snapshot().outbox).toHaveLength(1);
    servidor.falla = undefined;
    await listo(sync);
    expect(servidor.filas.machines.size).toBe(1);
    expect(store.snapshot().outbox).toEqual([]);
  });

  it('reintenta sola, cada vez con más espera', async () => {
    const { store, sync } = await telefono();
    servidor.falla = () => 'antes';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await store.write([alta('machines', maquina())]);
    await sync.run();
    const antes = servidor.pedidos.length;
    servidor.falla = undefined;
    await vi.advanceTimersByTimeAsync(9000);
    vi.useRealTimers();
    await listo(sync);
    expect(servidor.pedidos.length).toBeGreaterThan(antes);
    expect(servidor.filas.machines.size).toBe(1);
  });
});

describe('dos teléfonos', () => {
  it('lo que carga uno le llega al otro', async () => {
    const a = await telefono(), b = await telefono(), m = maquina();
    await a.store.write([alta('machines', m), alta('events', evento(m, '2026-12-01', { title: 'Desde A' }))]);
    await listo(a.sync); await listo(b.sync);
    expect([...b.store.snapshot().events.values()].map((e) => e.title)).toEqual(['Desde A']);
    expect(b.store.snapshot().synced).not.toBeNull();
  });

  it('lo que llega no pisa una corrección que todavía no se envió', async () => {
    const a = await telefono(), b = await telefono(), m = maquina(), e = evento(m, '2026-12-01', { title: 'Original' });
    await a.store.write([alta('machines', m), alta('events', e)]);
    await listo(a.sync); await listo(b.sync);
    servidor.falla = (q) => (q.startsWith('cambio') ? 'antes' : undefined);
    await b.store.write([{ kind: 'update', table: 'events', id: e.id, patch: { title: 'Corregido en B' } }]);
    await b.sync.run();
    await b.store.merge({ machines: [], tasks: [], entries: [], events: [{ ...servidor.filas.events.get(e.id), liters: 5 }], more: false, next: '2026-12-02T00:00:00Z' });
    expect(b.store.snapshot().events.get(e.id)).toMatchObject({ title: 'Corregido en B', liters: 5 });
    servidor.falla = undefined;
    await listo(b.sync); await listo(a.sync);
    expect(a.store.snapshot().events.get(e.id)?.title).toBe('Corregido en B');
  });
});

describe('rechazos', () => {
  it('una fila que el servidor no acepta queda apartada y no frena a las demás', async () => {
    const { store, sync } = await telefono(), m = maquina();
    await store.write([alta('machines', m), alta('events', evento(m, '2026-12-01', { title: 'Bien 1' })), alta('events', evento(m, '2026-12-01', { title: 'MALO' })), alta('events', evento(m, '2026-12-01', { title: 'Bien 2' }))]);
    await listo(sync);
    expect(sync.current()).toBe('al-dia');
    expect([...servidor.filas.events.values()].map((e) => e.title)).toEqual(['Bien 1', 'Bien 2']);
    expect(store.snapshot().outbox).toMatchObject([{ failed: 'título inválido', row: { title: 'MALO' } }]);
    await sync.retryFailed();
    expect(store.snapshot().outbox).toHaveLength(1);
  });

  it('si venció la sesión, no se pierde nada y avisa', async () => {
    const { store, sync } = await telefono();
    servidor.falla = () => new BackendError('auth', 'entrar');
    await store.write([alta('machines', maquina())]);
    await sync.run();
    expect(sync.current()).toBe('sin-sesion');
    expect(store.snapshot().outbox).toHaveLength(1);
  });
});

describe('fotos e IA', () => {
  it('la foto sube antes de pedir la interpretación, y queda guardada en el teléfono', async () => {
    const recibido = vi.fn(async () => {});
    const { store, sync } = await telefono(undefined, recibido);
    servidor.ia = { ok: true, events: [] };
    await store.write([{ kind: 'interpret', entry: 'x' }, { kind: 'photo', path: 'o/e/0.jpg', blob: new Blob(['foto']) }]);
    await listo(sync);
    expect(servidor.pedidos.filter((p) => p !== 'bajar')).toEqual(['foto', 'ia']);
    expect(recibido).toHaveBeenCalledWith('x', servidor.ia);
    expect(await store.photo('o/e/0.jpg')).toBeDefined();
  });

  it('si algo falla al guardar en el teléfono, no queda a medias', async () => {
    const { store } = await telefono(), m = maquina();
    vi.spyOn(LocalDb.prototype, 'write').mockRejectedValueOnce(new Error('sin espacio'));
    await expect(store.write([alta('machines', m)])).rejects.toThrow('sin espacio');
    expect(store.snapshot().machines.size).toBe(0);
    await store.write([alta('machines', m)]);
    expect(store.snapshot().machines.size).toBe(1);
  });
});

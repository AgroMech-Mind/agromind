/**
 * Los datos del establecimiento en el teléfono: en memoria para la pantalla y en IndexedDB para la próxima vez.
 * Cada cambio se guarda junto con su envío pendiente, así que se puede cerrar la app o quedarse sin señal en
 * cualquier momento sin perder nada.
 */
import type { Entry, LogEvent, Machine, Task } from '../lib/types';
import { LocalDb } from './db';

export interface Tables { machines: Machine; tasks: Task; entries: Entry; events: LogEvent }
export type Table = keyof Tables;
export const TABLES: Table[] = ['machines', 'tasks', 'entries', 'events'];

export type Change =
  | { [T in Table]: { kind: 'insert'; table: T; row: Tables[T] } }[Table]
  | { [T in Table]: { kind: 'update'; table: T; id: string; patch: Partial<Tables[T]> } }[Table]
  | { kind: 'photo'; path: string; blob: Blob }
  | { kind: 'interpret'; entry: string };

/** Un cambio esperando para subir. Las fotos se guardan aparte. */
export type Op = { n: number; at: string; failed?: string } & (Exclude<Change, { kind: 'photo' }> | { kind: 'photo'; path: string });
export type NewOp = Omit<Op, 'n'>;

export interface Changes { machines: Machine[]; tasks: Task[]; entries: Entry[]; events: LogEvent[]; more: boolean; next: string }

export interface Data {
  machines: ReadonlyMap<string, Machine>;
  tasks: ReadonlyMap<string, Task>;
  entries: ReadonlyMap<string, Entry>;
  events: ReadonlyMap<string, LogEvent>;
  outbox: readonly Op[];
  /** Ya se trajo todo alguna vez: si no hay máquinas, es que no hay. */
  synced: string | null;
}

const EMPTY: Data = { machines: new Map(), tasks: new Map(), entries: new Map(), events: new Map(), outbox: [], synced: null };

export class Store {
  private data: Data = EMPTY;
  private readonly listeners = new Set<() => void>();
  /** Lo llama cada escritura local: la sincronización se engancha acá. */
  onWrite: () => void = () => {};
  private readonly channel: BroadcastChannel | null;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(readonly db: LocalDb, readonly name: string) {
    this.channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name);
    if (this.channel) this.channel.onmessage = () => void this.load();
  }

  static async open(name: string): Promise<Store> {
    const s = new Store(await LocalDb.open(name), name);
    await s.load();
    return s;
  }

  close(): void { this.channel?.close(); this.listeners.clear(); this.db.close(); }

  readonly snapshot = (): Data => this.data;
  readonly subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };

  private set(d: Partial<Data>): void { this.data = { ...this.data, ...d }; for (const fn of this.listeners) fn(); }

  /** Una escritura por vez, en el orden en que se pidieron. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.queue.then(fn);
    this.queue = r.catch(() => {});
    return r;
  }

  /** Relee todo del teléfono (al abrir, o porque otra pestaña cambió algo). */
  private load(): Promise<void> {
    return this.serial(async () => {
      const [machines, tasks, entries, events, outbox, synced] = await Promise.all([
        this.db.all<Machine>('machines'), this.db.all<Task>('tasks'), this.db.all<Entry>('entries'), this.db.all<LogEvent>('events'),
        this.db.all<Op>('outbox'), this.db.get<{ value: string }>('meta', 'synced'),
      ]);
      const index = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
      this.set({ machines: index(machines), tasks: index(tasks), entries: index(entries), events: index(events), outbox, synced: synced?.value ?? null });
    });
  }

  meta = async <T>(key: string): Promise<T | undefined> => (await this.db.get<{ value: T }>('meta', key))?.value;
  setMeta = (key: string, value: unknown): Promise<void> => this.db.write(['meta'], (put) => { put('meta', { key, value }); });

  /** Guarda cambios de la persona y los deja en la cola para subir. */
  write(changes: Change[]): Promise<void> {
    if (!changes.length) return Promise.resolve();
    return this.serial(async () => {
      const next = { machines: new Map(this.data.machines), tasks: new Map(this.data.tasks), entries: new Map(this.data.entries), events: new Map(this.data.events) };
      const at = new Date().toISOString();
      const touched: [Table, string][] = [], ops: NewOp[] = [], photos: { path: string; blob: Blob }[] = [];
      for (const c of changes) {
        if (c.kind === 'insert') { (next[c.table] as Map<string, unknown>).set(c.row.id, c.row); touched.push([c.table, c.row.id]); }
        if (c.kind === 'update') {
          const row = next[c.table].get(c.id);
          if (!row) continue;
          (next[c.table] as Map<string, unknown>).set(c.id, { ...row, ...c.patch });
          touched.push([c.table, c.id]);
        }
        if (c.kind === 'photo') { photos.push({ path: c.path, blob: c.blob }); ops.push({ kind: 'photo', path: c.path, at } as NewOp); } else ops.push({ ...c, at } as NewOp);
      }
      const saved: Op[] = [];
      await this.db.write([...TABLES, 'photos', 'outbox'], (put) => {
        for (const [t, id] of touched) put(t, next[t].get(id));
        for (const p of photos) put('photos', p);
        for (const op of ops) { const r = put('outbox', op); r.onsuccess = () => saved.push({ ...op, n: Number(r.result) } as Op); }
      });
      this.set({ ...next, outbox: [...this.data.outbox, ...saved].sort((a, b) => a.n - b.n) });
      this.channel?.postMessage(0);
      this.onWrite();
    });
  }

  /** Suma lo que llegó del servidor, sin pisar lo que todavía no se envió. */
  merge(c: Changes): Promise<void> {
    return this.serial(async () => {
      const next: Partial<Data> = {};
      const rows: [Table, Tables[Table]][] = [];
      for (const t of TABLES) {
        if (!c[t].length) continue;
        const map = new Map(this.data[t] as ReadonlyMap<string, Tables[Table]>);
        for (const row of c[t]) {
          let merged: Tables[Table] = row;
          for (const op of this.data.outbox) if (op.kind === 'update' && op.table === t && op.id === row.id) merged = { ...merged, ...op.patch } as Tables[Table];
          map.set(row.id, merged);
          rows.push([t, merged]);
        }
        (next as Record<Table, unknown>)[t] = map;
      }
      if (!c.more) next.synced = c.next;
      await this.db.write([...TABLES, 'meta'], (put) => {
        for (const [t, row] of rows) put(t, row);
        put('meta', { key: 'since', value: c.next });
        if (!c.more) put('meta', { key: 'synced', value: c.next });
      });
      this.set(next);
      if (rows.length) this.channel?.postMessage(0);
    });
  }

  /** Ya subió: sale de la cola. */
  finish(ops: readonly Op[]): Promise<void> {
    return this.serial(async () => {
      const gone = new Set(ops.map((o) => o.n));
      await this.db.write(['outbox'], (_, del) => { for (const n of gone) del('outbox', n); });
      this.set({ outbox: this.data.outbox.filter((o) => !gone.has(o.n)) });
      this.channel?.postMessage(0);
    });
  }

  /** El servidor lo rechazó: queda apartado, con el motivo, para que la persona decida. */
  setFailed(op: Op, reason: string | undefined): Promise<void> {
    return this.serial(async () => {
      const { failed: _, ...rest } = op;
      const next = (reason ? { ...rest, failed: reason } : rest) as Op;
      await this.db.write(['outbox'], (put) => { put('outbox', next); });
      this.set({ outbox: this.data.outbox.map((o) => (o.n === op.n ? next : o)) });
      this.channel?.postMessage(0);
    });
  }

  /** Descarta algo que el servidor no aceptó. Lo que se había cambiado vuelve a bajar como está en el servidor. */
  discard(op: Op): Promise<void> {
    return this.serial(async () => {
      const row = op.kind === 'insert' ? { table: op.table, id: op.row.id } : null;
      await this.db.write([...TABLES, 'outbox', 'meta'], (_, del) => {
        del('outbox', op.n);
        if (row) del(row.table, row.id);
        del('meta', 'since');
      });
      const next: Partial<Data> = { outbox: this.data.outbox.filter((o) => o.n !== op.n) };
      if (row) { const map = new Map(this.data[row.table] as ReadonlyMap<string, unknown>); map.delete(row.id); (next as Record<Table, unknown>)[row.table] = map; }
      this.set(next);
      this.channel?.postMessage(0);
      this.onWrite();
    });
  }

  photo = async (path: string): Promise<Blob | undefined> => (await this.db.get<{ blob: Blob }>('photos', path))?.blob;
  keepPhoto = (path: string, blob: Blob): Promise<void> => this.db.write(['photos'], (put) => { put('photos', { path, blob }); });
}

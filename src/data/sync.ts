/**
 * Sube lo pendiente, en orden, y baja lo nuevo.
 * Reintentar siempre es seguro: los identificadores los pone el teléfono y la base ignora los repetidos.
 */
import type { LogEvent } from '../lib/types';
import type { Changes, Op, Store, Table } from './store';

/**
 * offline: no hay conexión. server: el servidor no pudo; se reintenta. auth: hay que volver a entrar.
 * rejected: no lo va a aceptar aunque se insista.
 */
export type FailureKind = 'offline' | 'server' | 'auth' | 'rejected';
export class BackendError extends Error {
  constructor(readonly kind: FailureKind, message: string) { super(message); }
}

export type Interpretation =
  | { ok: true; events: Pick<LogEvent, 'machine_id' | 'type' | 'title' | 'severity' | 'reading' | 'worked' | 'liters' | 'cost' | 'currency'>[] }
  /** off: la IA no está configurada. limit: se llegó al tope del día. unclear: no se pudo leer. */
  | { ok: false; reason: 'off' | 'limit' | 'unclear' };

export interface Backend {
  insert(table: Table, rows: object[]): Promise<void>;
  update(table: Table, id: string, patch: object): Promise<void>;
  upload(path: string, blob: Blob): Promise<void>;
  changes(since: string | null): Promise<Changes>;
  interpret(entry: string): Promise<Interpretation>;
}

export type SyncState = 'inicio' | 'al-dia' | 'trabajando' | 'sin-senal' | 'sin-sesion' | 'error';

export class Sync {
  state: SyncState = 'inicio';
  private running: Promise<void> | null = null;
  private again = false;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: Store,
    private readonly backend: Backend,
    private readonly onInterpreted: (entry: string, r: Interpretation) => Promise<void> = async () => {},
    /** Cada cuánto se busca lo que cargó otro teléfono. */
    private readonly every = 60_000,
  ) {
    store.onWrite = () => { this.tries = 0; void this.run(); };
  }

  readonly subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  readonly current = (): SyncState => this.state;
  private set(s: SyncState): void { if (s !== this.state) { this.state = s; for (const fn of this.listeners) fn(); } }

  stop(): void { this.stopped = true; clearTimeout(this.timer); this.listeners.clear(); this.store.onWrite = () => {}; }

  /** Sincroniza ahora. Si ya está en eso, vuelve a pasar cuando termine. */
  run(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.running) { this.again = true; return this.running; }
    clearTimeout(this.timer);
    this.running = this.loop().finally(() => { this.running = null; });
    return this.running;
  }

  private async loop(): Promise<void> {
    let wait = this.every;
    try {
      do {
        this.again = false;
        await this.locked(async () => { this.set('trabajando'); await this.push(); await this.pull(); await this.interpret(); });
      } while (this.again && !this.stopped);
      this.tries = 0;
      this.set('al-dia');
    } catch (e) {
      const kind = e instanceof BackendError ? e.kind : 'server';
      if (!(e instanceof BackendError)) console.error(e);
      this.set(kind === 'offline' ? 'sin-senal' : kind === 'auth' ? 'sin-sesion' : 'error');
      wait = Math.min(this.every, 2000 * 2 ** this.tries++);
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.run(), wait);
  }

  /** Con varias pestañas abiertas, sube una sola. */
  private locked(fn: () => Promise<void>): Promise<void> {
    const locks = globalThis.navigator?.locks;
    return locks ? locks.request(`sync-${this.store.name}`, fn) as Promise<void> : fn();
  }

  private waiting(kind: 'data' | 'interpret'): Op[] {
    return this.store.snapshot().outbox.filter((o) => !o.failed && (o.kind === 'interpret') === (kind === 'interpret'));
  }

  private async push(): Promise<void> {
    for (;;) {
      const [first, ...rest] = this.waiting('data');
      if (!first) return;
      // Altas seguidas de la misma tabla van en un solo pedido.
      const batch = [first];
      if (first.kind === 'insert') for (const o of rest) { if (o.kind !== 'insert' || o.table !== first.table || batch.length >= 100) break; batch.push(o); }
      try {
        await this.send(batch);
      } catch (e) {
        if (!(e instanceof BackendError) || e.kind !== 'rejected') throw e;
        if (batch.length === 1) { await this.store.setFailed(first, e.message); continue; }
        // Una fila mala no frena a las demás: se mandan de a una.
        for (const op of batch) {
          try { await this.send([op]); await this.store.finish([op]); } catch (x) {
            if (!(x instanceof BackendError) || x.kind !== 'rejected') throw x;
            await this.store.setFailed(op, x.message);
          }
        }
        continue;
      }
      await this.store.finish(batch);
    }
  }

  private async send(batch: Op[]): Promise<void> {
    const op = batch[0]!;
    if (op.kind === 'insert') return this.backend.insert(op.table, batch.map((o) => (o as Extract<Op, { kind: 'insert' }>).row));
    if (op.kind === 'update') return this.backend.update(op.table, op.id, op.patch);
    if (op.kind === 'photo') {
      const blob = await this.store.photo(op.path);
      if (!blob) throw new BackendError('rejected', 'La foto ya no está en el teléfono');
      return this.backend.upload(op.path, blob);
    }
  }

  private async pull(): Promise<void> {
    for (;;) {
      const since = (await this.store.meta<string>('since')) ?? null;
      const c = await this.backend.changes(since);
      await this.store.merge(c);
      if (!c.more) return;
    }
  }

  /** La IA va al final y nunca frena lo demás. */
  private async interpret(): Promise<void> {
    for (const op of this.waiting('interpret')) {
      if (op.kind !== 'interpret') continue;
      if (this.again) return; // hay algo nuevo para subir: primero eso
      let r: Interpretation;
      try { r = await this.backend.interpret(op.entry); } catch (e) {
        if (!(e instanceof BackendError) || e.kind !== 'rejected') throw e;
        r = { ok: false, reason: 'unclear' };
      }
      await this.store.finish([op]);
      await this.onInterpreted(op.entry, r);
    }
  }

  /** Vuelve a intentar lo que el servidor había rechazado. */
  async retryFailed(): Promise<void> {
    for (const op of this.store.snapshot().outbox) if (op.failed) await this.store.setFailed(op, undefined);
    await this.run();
  }
}

/** IndexedDB con promesas: lo mínimo que usa la app. */

export type StoreName = 'machines' | 'tasks' | 'entries' | 'events' | 'photos' | 'outbox' | 'meta';
const KEYS: Record<StoreName, string> = { machines: 'id', tasks: 'id', entries: 'id', events: 'id', photos: 'path', outbox: 'n', meta: 'key' };

const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

export class LocalDb {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name: string): Promise<LocalDb> {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => {
      for (const [store, keyPath] of Object.entries(KEYS)) r.result.createObjectStore(store, { keyPath, autoIncrement: store === 'outbox' });
    };
    const db = await done(r);
    // Otra pestaña borra o actualiza la base: se suelta para no trabarla.
    db.onversionchange = () => db.close();
    return new LocalDb(db);
  }

  static remove(name: string): Promise<unknown> { return done(indexedDB.deleteDatabase(name)); }

  close(): void { this.db.close(); }

  all<T>(store: StoreName): Promise<T[]> { return done(this.db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>); }
  get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> { return done(this.db.transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>); }

  /** Todo o nada: si algo falla, no queda ninguna de las escrituras. */
  write(stores: StoreName[], fn: (put: (s: StoreName, v: unknown) => IDBRequest<IDBValidKey>, del: (s: StoreName, k: IDBValidKey) => void) => void): Promise<void> {
    return new Promise((ok, fail) => {
      const t = this.db.transaction(stores, 'readwrite');
      t.oncomplete = () => ok();
      t.onabort = t.onerror = () => fail(t.error ?? new Error('No se pudo guardar en el teléfono'));
      try { fn((s, v) => t.objectStore(s).put(v), (s, k) => { t.objectStore(s).delete(k); }); } catch (e) { t.abort(); fail(e); }
    });
  }
}

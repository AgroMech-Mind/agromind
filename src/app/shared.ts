/** Lo que se comparte desde WhatsApp u otra app lo recibe el service worker y lo deja acá. */
const NAME = 'agromind-compartido';
export interface Shared { text: string; files: Blob[] }

export function takeShared(): Promise<Shared | null> {
  return new Promise((ok) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { autoIncrement: true });
    r.onerror = () => ok(null);
    r.onsuccess = () => {
      const t = r.result.transaction('items', 'readwrite'), s = t.objectStore('items'), all = s.getAll() as IDBRequest<Shared[]>;
      all.onsuccess = () => s.clear();
      t.oncomplete = () => { r.result.close(); ok(all.result.at(-1) ?? null); };
      t.onerror = () => ok(null);
    };
  });
}

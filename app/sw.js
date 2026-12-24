/* Abre la app sin señal y recibe lo que se comparte desde otras apps. Los datos no pasan por acá: los maneja la app. */
const VERSION = "2f97be6f1e85", FILES = [["./","sha256-5HS+fPuQHwQmg2/f7l+1aQB2XSQqQlwOmsVinQ3VE1I="],["../app/manifest.webmanifest","sha256-UZvBeGMoFT0grykQ8XUmmsSTSBMmjjKct0g3ydBiUuU="],["../icono.svg","sha256-oWYK36ru9G/nm3wTFb22MljySDtTBnI/dVKwpkE31Vo="],["../icono-192.png","sha256-BROam+qUrOk4xxqPvs0llt5W1XQk1xWX8oLHqrvCpxM="],["../assets/app-BRTSJiyC.js","sha256-kWiwWe0qaV35w9sEhZTIhPdFRx0FiofFmaHSnVKFCsY="],["../assets/app-pLqwEMzP.css","sha256-cc6vzuyehOWzRKphiCfUY47Vc+FyqzTN5QSPM/Ee804="],["../assets/archivo-latin-wght-normal-E0tuGl4L.woff2","sha256-j3BIBtvt6q7KM0sR7DSLw6w6Q51kMVRLOvtU9TTuSWc="],["../assets/speech-BeYgpAay.js","sha256-22+Hl2UZsz0Wupc+9vgtGvQQnSueVhmh9kz6VOr0afw="]];
const CACHE = `agromind-${VERSION}`, HOME = new URL('./', self.location).href;

// Cada archivo va con su huella: si justo se está publicando y llega uno de otra versión, no se instala y se prueba de nuevo después.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map(([f, integrity]) => new Request(f, { cache: 'reload', integrity })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('agromind-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') void self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.method === 'POST' && url.href.startsWith(`${HOME}compartir`)) { e.respondWith(receive(request)); return; }
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    const page = url.origin + url.pathname;
    if (page === HOME || page === `${HOME}index.html`) e.respondWith(cached(HOME, request));
    return;
  }
  e.respondWith(cached(request, request));
});

// De cada archivo se guarda una sola versión: si el servidor manda «Vary», no importa.
const cached = async (key, request) => (await (await caches.open(CACHE)).match(key, { ignoreSearch: true, ignoreVary: true })) ?? fetch(request);

/** Guarda lo compartido y abre la app, que lo levanta de ahí. */
async function receive(request) {
  try {
    const form = await request.formData();
    const text = String(form.get('text') || form.get('title') || form.get('url') || '');
    const files = form.getAll('fotos').filter((f) => typeof f !== 'string');
    await new Promise((ok, fail) => {
      const r = indexedDB.open('agromind-compartido', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('items', { autoIncrement: true });
      r.onerror = () => fail(r.error);
      r.onsuccess = () => {
        const t = r.result.transaction('items', 'readwrite');
        t.objectStore('items').add({ text, files });
        t.oncomplete = () => { r.result.close(); ok(); };
        t.onerror = () => fail(t.error);
      };
    });
  } catch (x) { console.error(x); }
  return Response.redirect(`${HOME}#/?compartido=1`, 303);
}

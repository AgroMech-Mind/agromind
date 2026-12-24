/* Abre la app sin señal y recibe lo que se comparte desde otras apps. Los datos no pasan por acá: los maneja la app. */
const VERSION = "5e9e257c0f44", FILES = [["./","sha256-h9zxOg88u5/CjTg1TzNFwJHE1dSliSETCBvSrvJip6E="],["../app/manifest.webmanifest","sha256-UVV9yvLAgzUMwnOleVZDGwfDeu4c7pg/Go/uNJOEs78="],["../icono.svg","sha256-xMWH8hQN5OF3IBM3MITDDbnoq9gSue9eMbjt+aN6QLo="],["../icono-192.png","sha256-eeLW77DVLoT/Sn6IERsLuT+2v1GV9oug1oEtPVcH5BM="],["../assets/app-BgMHfBB3.js","sha256-7vdRxS/Fvw57POFtWmFeqDy0EDQ981VdZC46yKbSZ1E="],["../assets/app-CbWJDg9G.css","sha256-Pl8obqrymGya9WzgzudwwI+q1LVqRJjhmCXPEif759E="],["../assets/archivo-latin-wght-normal-E0tuGl4L.woff2","sha256-j3BIBtvt6q7KM0sR7DSLw6w6Q51kMVRLOvtU9TTuSWc="],["../assets/speech-BDZKN9cm.js","sha256-u78qv1f8htQSAXMMEmcVqZd4WsYoADS+xwecsO4WvOI="]];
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

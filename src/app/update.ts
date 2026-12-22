/** El service worker: abrir sin señal, recibir lo compartido y avisar cuando hay una versión nueva. */
import { useSyncExternalStore } from 'react';

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();

export async function register(): Promise<void> {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  try {
    const r = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    const check = () => { if (r.waiting && navigator.serviceWorker.controller) { waiting = r.waiting; for (const fn of listeners) fn(); } };
    check();
    r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', check));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => {}); });
  } catch (e) { console.warn('Sin service worker:', e); }
}

export const useUpdate = (): boolean => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => waiting !== null);
export function applyUpdate(): void {
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting?.postMessage('skipWaiting');
}

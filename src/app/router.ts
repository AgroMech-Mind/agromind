import { useSyncExternalStore } from 'react';

export const TABS = ['', 'atender', 'maquinas', 'numeros', 'mas'] as const;
export type Tab = (typeof TABS)[number];
export interface Route { tab: Tab; id: string | null; query: URLSearchParams }

function parse(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [tab = '', id = null] = path.split('/');
  return { tab: (TABS as readonly string[]).includes(tab) ? (tab as Tab) : '', id: id || null, query: new URLSearchParams(query) };
}

let current = parse(location.hash);
const subscribe = (fn: () => void) => {
  const change = () => {
    // Los enlaces de correo de Supabase traen la sesión en el hash: no son una pantalla.
    if (location.hash && !location.hash.startsWith('#/')) return;
    const next = parse(location.hash), moved = next.tab !== current.tab || next.id !== current.id;
    current = next;
    fn();
    if (moved) scrollTo(0, 0);
  };
  addEventListener('hashchange', change);
  return () => removeEventListener('hashchange', change);
};
export const useRoute = (): Route => useSyncExternalStore(subscribe, () => current);
export const go = (path: string): void => { location.hash = `#/${path}`; };
/** Cambia la dirección sin sumar un paso al botón «atrás». */
export const swap = (path: string): void => { history.replaceState(null, '', `#/${path}`); dispatchEvent(new HashChangeEvent('hashchange')); };

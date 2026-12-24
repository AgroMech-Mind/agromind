/** Clara, de noche o como esté el teléfono. De noche sirve para la cabina: nada encandila. */
import { useSyncExternalStore } from 'react';

export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'mechagro-tema', listeners = new Set<() => void>();

const read = (): Theme => { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'auto'; };

/** Marca la página con lo elegido. Sin marca, los colores siguen al teléfono. */
export function applyTheme(): void {
  const t = read(), root = document.documentElement;
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t;
}

export function setTheme(t: Theme): void {
  if (t === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t);
  applyTheme();
  for (const f of listeners) f();
}

// La misma app abierta en otra pestaña cambia junto con esta.
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { applyTheme(); for (const f of listeners) f(); } });

export const useTheme = (): Theme => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, read);

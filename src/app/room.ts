/** Cuánto lugar hay para dibujar. */
import { useSyncExternalStore } from 'react';

/** Los mismos cortes están en app.css. Con el menú al costado, a una planilla le quedan 300 px menos. */
const STEPS = [360, 720, 1000, 1080].map((w) => matchMedia(`(min-width: ${w}px)`));
const subscribe = (fn: () => void) => { for (const m of STEPS) m.addEventListener('change', fn); return () => { for (const m of STEPS) m.removeEventListener('change', fn); }; };

/** Un teléfono angosto, un teléfono, una tablet, la computadora con el menú al costado y una pantalla ancha. */
export const NARROW = 0, PHONE = 1, TABLET = 2, SIDE = 3, WIDE = 4;
export const useRoom = (): number => useSyncExternalStore(subscribe, () => STEPS.filter((m) => m.matches).length);

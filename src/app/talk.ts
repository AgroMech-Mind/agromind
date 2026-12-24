/**
 * Empezar a dictar desde otra pantalla. No va por la dirección: hay teléfonos que solo abren el micrófono
 * durante el toque, y al cambiar de pantalla ese momento ya pasó.
 */
import { go } from './router';

type Start = (machine: string | null) => void;
let start: Start | null = null;

/** Registrar avisa que está lista para escuchar. */
export function onTalk(fn: Start): () => void {
  start = fn;
  return () => { if (start === fn) start = null; };
}
export function talk(machine: string | null = null): void {
  go('registrar');
  start?.(machine);
}

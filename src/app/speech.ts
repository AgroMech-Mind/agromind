/** Dictado del navegador. Donde no existe, se usa el micrófono del teclado. */

interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionClass = new () => Recognition;
const find = (): RecognitionClass | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = (): boolean => find() !== undefined;

const REASON: Record<string, string> = {
  'not-allowed': 'El navegador no tiene permiso para usar el micrófono. Dale permiso en el candado de la barra de direcciones, o usá el micrófono del teclado.',
  'service-not-allowed': 'Este navegador no deja dictar acá. Usá el micrófono del teclado.',
  'audio-capture': 'No encontré el micrófono. Escribilo, o usá el micrófono del teclado.',
  network: 'Sin señal, este dictado no funciona. Usá el micrófono del teclado o escribilo: se guarda igual.',
  'language-not-supported': 'Este teléfono no tiene el español para dictar. Usá el micrófono del teclado.',
};

export interface Listening { stop(): void; cancel(): void }

/**
 * Escucha hasta que la persona deja de hablar. `done` recibe todo lo dicho, o el motivo si no se pudo.
 * El teléfono puede dar varias versiones de lo que oyó, de la más a la menos probable: `pick` elige.
 */
export function listen(partial: (text: string) => void, done: (text: string, problem: string | null) => void, pick: (versions: string[]) => string = (v) => v[0]!): Listening | null {
  const Class = find();
  if (!Class) return null;
  const r = new Class();
  let text = '', problem: string | null = null, finished = false;
  const finish = (cancelled = false) => { if (finished) return; finished = true; if (!cancelled) done(text.trim(), text.trim() ? null : problem); };
  r.lang = 'es-AR'; r.continuous = false; r.interimResults = true; r.maxAlternatives = 5;
  r.onresult = (e) => {
    const parts = Array.from(e.results), version = (k: number) => parts.map((x) => (x[k] ?? x[0]!).transcript).join(' ');
    text = parts.every((x) => x.isFinal) ? pick(Array.from({ length: Math.max(1, ...parts.map((x) => x.length)) }, (_, k) => version(k))) : version(0);
    partial(text);
  };
  r.onerror = (e) => { if (e.error !== 'aborted') problem = REASON[e.error] ?? 'No te escuché. Probá de nuevo, un poco más cerca.'; };
  r.onend = () => finish();
  try { r.start(); } catch { return null; }
  return { stop: () => r.stop(), cancel: () => { finish(true); r.abort(); } };
}

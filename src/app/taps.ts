/**
 * Un doble toque vale por uno. En el apuro se toca dos veces, y cuando llega el segundo la pantalla ya cambió: caería en
 * la falla que subió al lugar de la que se acaba de cerrar, o en «Hablar», que aparece donde estaba «Guardar».
 */
const GAP = 400, NEAR = 32; // milisegundos y píxeles entre un toque y el siguiente

export function mergeDoubleTaps(): void {
  let last: { at: number; x: number; y: number } | null = null;
  // Si entre medio se escribió algo, ya es otra cosa.
  addEventListener('input', () => { last = null; }, true);
  addEventListener('click', (e) => {
    // Afuera quedan el teclado y los lectores de pantalla (detail en 0) y el toque que una etiqueta le pasa a su campo.
    if (!e.isTrusted || e.detail === 0 || (e.target instanceof Element && e.target.matches('input, textarea, select'))) return;
    const repeated = last !== null && e.timeStamp - last.at < GAP && Math.hypot(e.clientX - last.x, e.clientY - last.y) < NEAR;
    // Una ráfaga cuenta entera como un toque: se mide contra el anterior, se haya atendido o no.
    last = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    if (repeated) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
}

import { expect, test } from '@playwright/test';
import { alDia, entrar } from './ayuda.ts';
import { campo } from './datos.ts';

/** Un reconocimiento de voz de mentira: dice lo que se le pide y se comporta como el de Chrome. */
async function voz(page: import('@playwright/test').Page, frase: string | null) {
  await page.addInitScript((dicho) => {
    class Falsa extends EventTarget {
      onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null; onstart: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onstart?.();
          if (dicho === null) { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); return; }
          const r = (isFinal: boolean, t: string) => ({ resultIndex: 0, results: [Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal })] });
          this.onresult?.(r(false, dicho.slice(0, 8)));
          setTimeout(() => { this.onresult?.(r(true, dicho)); this.onend?.(); }, 150);
        }, 50);
      }
      stop() { this.onend?.(); } abort() { this.onend?.(); }
    }
    Object.assign(window, { SpeechRecognition: Falsa, webkitSpeechRecognition: Falsa });
  }, frase);
}

test('un toque, hablar y queda guardado', async ({ page }) => {
  await voz(page, 'el Rojo se quedó sin frenos');
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
  await expect(page.getByText('«el Rojo se quedó sin frenos»')).toBeVisible();
  await alDia(page);
  const { data } = await c.db.from('entries').select('text,source').eq('source', 'voz');
  expect(data).toEqual([{ text: 'el Rojo se quedó sin frenos', source: 'voz' }]);
});

test('sin permiso para el micrófono explica qué hacer', async ({ page }) => {
  await voz(page, null);
  await entrar(page, (await campo('Los Álamos', { historia: false })).email);
  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(page.getByText(/micrófono/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hablar' })).toBeVisible();
});

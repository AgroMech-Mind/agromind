import { expect, test } from '@playwright/test';
import { alDia, entrar, hace, ir, mirar } from './ayuda.ts';
import { campo } from './datos.ts';

/** Un reconocimiento de voz de mentira, que se comporta como el de Chrome. Cada vez dice lo que sigue; una lista son sus versiones de lo mismo. */
async function voz(page: import('@playwright/test').Page, ...frases: (string | string[] | null)[]) {
  await page.addInitScript((frases) => {
    let vez = 0;
    class Falsa extends EventTarget {
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null; onend: (() => void) | null = null; onstart: (() => void) | null = null;
      start() {
        setTimeout(() => {
          this.onstart?.();
          const dicho = frases[vez++] ?? null;
          if (dicho === null) { this.onerror?.({ error: 'not-allowed' }); this.onend?.(); return; }
          const versiones = [dicho].flat().slice(0, this.maxAlternatives);
          const r = (isFinal: boolean, t: string[]) => ({ resultIndex: 0, results: [Object.assign(t.map((transcript) => ({ transcript, confidence: 0.9 })), { isFinal })] });
          this.onresult?.(r(false, [versiones[0]!.slice(0, 8)]));
          setTimeout(() => { this.onresult?.(r(true, versiones)); this.onend?.(); }, 150);
        }, 50);
      }
      stop() { this.onend?.(); } abort() { this.onend?.(); }
    }
    Object.assign(window, { SpeechRecognition: Falsa, webkitSpeechRecognition: Falsa });
  }, frases);
}

test('un toque, hablar y queda guardado', async ({ page }) => {
  await voz(page, 'el Rojo se quedó sin frenos');
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await page.getByRole('button', { name: 'Hablar' }).click(); // en el inicio, sin pasar antes por Registrar
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
  await expect(page.getByText('«el Rojo se quedó sin frenos»')).toBeVisible();
  await alDia(page);
  const { data } = await c.db.from('entries').select('text,source').eq('source', 'voz');
  expect(data).toEqual([{ text: 'el Rojo se quedó sin frenos', source: 'voz' }]);
});

test('aunque el dictado escriba mal la marca, va a su máquina y después cierra la falla', async ({ page }) => {
  await voz(page, 'se rompió el embrague del Pawn', 'Hola, cambio de embrague del tractor');
  const c = await campo('Los Álamos', { historia: false }), pauny = { ...c.deere, id: crypto.randomUUID() as string, brand: 'Pauny', model: 'EVO 280', internal_code: null };
  expect((await c.db.from('machines').insert(pauny)).error).toBeNull();
  await entrar(page, c.email);
  const ultimo = page.getByRole('article').first();

  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(ultimo.getByText('«se rompió el embrague del Pawn»')).toBeVisible(); // lo que se oyó queda como se oyó
  await expect(ultimo.getByText('Pauny EVO 280')).toBeVisible();
  await expect(ultimo.getByText('Se rompió el embrague', { exact: true })).toBeVisible();
  await expect(page.getByText('¿Qué máquina es?')).toHaveCount(0);
  await mirar(page);

  // Hay tres tractores, pero uno solo tenía roto el embrague.
  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(ultimo.getByText('Cambio de embrague', { exact: true })).toBeVisible();
  await expect(ultimo.getByText('Pauny EVO 280')).toBeVisible();
  await expect(ultimo.getByText(`Arregla «Se rompió el embrague», del ${hace(0)}`)).toBeVisible();
  await alDia(page);
  const { data } = await c.db.from('events').select('id,type,title,machine_id,resolves_id,doubt').neq('type', 'registro').order('created_at');
  expect(data).toMatchObject([
    { type: 'falla', title: 'Se rompió el embrague', machine_id: pauny.id, resolves_id: null, doubt: false },
    { type: 'mant', title: 'Cambio de embrague', machine_id: pauny.id, resolves_id: data![0]!.id, doubt: false },
  ]);
});

test('en Registrar, el micrófono de la barra también escucha; desde otra pantalla solo lleva', async ({ page }) => {
  await voz(page, 'el Rojo no arranca');
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await ir(page, 'Registrar');
  await expect(page.getByLabel('Contá qué pasó')).toBeVisible();
  await mirar(page);
  await expect(page.getByText('Guardado', { exact: true })).toHaveCount(0);
  await ir(page, 'Registrar');
  await expect(page.getByText('«el Rojo no arranca»')).toBeVisible();
  await alDia(page);
  expect((await c.db.from('entries').select('source').eq('source', 'voz')).data).toHaveLength(1);
});

test('de lo que oyó el teléfono, sirve la versión que nombra una máquina', async ({ page }) => {
  await voz(page, ['se trabó el sinfín de la torva', 'se trabó el sinfín de la tolva']);
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(page.getByText('«se trabó el sinfín de la tolva»')).toBeVisible();
  await alDia(page);
  const { data } = await c.db.from('events').select('machine_id,title').neq('type', 'registro');
  expect(data).toEqual([{ machine_id: c.tolva.id, title: 'Se trabó el sinfín' }]);
});

test('sin permiso para el micrófono explica qué hacer', async ({ page }) => {
  await voz(page, null);
  await entrar(page, (await campo('Los Álamos', { historia: false })).email);
  await page.getByRole('button', { name: 'Hablar' }).click();
  await expect(page.getByText(/micrófono/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hablar' })).toBeVisible();
});

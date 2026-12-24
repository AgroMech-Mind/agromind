import { expect, test, type Page } from '@playwright/test';
import { entrar, inicio, ir } from './ayuda';
import { campo } from './datos';

const CLARO = 'rgb(244, 246, 248)', NOCHE = 'rgb(13, 20, 29)', PIZARRA = 'rgb(24, 37, 54)';
const fondo = (page: Page, donde = 'body') => page.locator(donde).first().evaluate((e) => getComputedStyle(e).backgroundColor);

test('la noche se elige a mano y queda, esté como esté el teléfono', async ({ page }) => {
  const c = await campo('La Noche');
  await page.emulateMedia({ colorScheme: 'light' });
  await entrar(page, c.email);
  await ir(page, 'Más');
  const opcion = (name: string) => page.getByRole('group', { name: 'Apariencia' }).getByRole('button', { name });
  await expect(opcion('Automática')).toHaveAttribute('aria-pressed', 'true');
  expect(await fondo(page)).toBe(CLARO);

  await opcion('Noche').click();
  await expect(opcion('Noche')).toHaveAttribute('aria-pressed', 'true');
  expect(await fondo(page)).toBe(NOCHE);
  await page.reload();
  await expect(opcion('Noche')).toHaveAttribute('aria-pressed', 'true');
  expect(await fondo(page)).toBe(NOCHE);

  await opcion('Automática').click();
  expect(await fondo(page)).toBe(CLARO);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await fondo(page)).toBe(NOCHE);
  await opcion('Clara').click();
  expect(await fondo(page)).toBe(CLARO);
  // Las barras son pizarra siempre.
  expect(await fondo(page, 'nav')).toBe(PIZARRA);
});

test('al abrir, lo primero que se ve es pizarra con el logo, no una pantalla blanca', async ({ page }) => {
  let soltar = () => {};
  const espera = new Promise<void>((listo) => { soltar = listo; });
  await page.route('**/assets/*.js', async (r) => { await espera; await r.continue(); });
  await page.goto('/app/', { waitUntil: 'commit' });
  await expect(page.locator('#app img')).toBeVisible();
  await expect.poll(() => page.locator('#app img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  expect(await fondo(page, '#app > *')).toBe(PIZARRA);
  expect((await page.locator('#app > *').boundingBox())!.height).toBeGreaterThanOrEqual(page.viewportSize()!.height);
  soltar();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(inicio(page)).toHaveCount(0);
});

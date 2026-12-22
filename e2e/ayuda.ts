import { expect, type Page } from '@playwright/test';

export const CLAVE = 'clave-de-prueba';
export const FOTO = 'src/public/icono-512.png';

export async function entrar(page: Page, email: string, clave = CLAVE) {
  await page.goto('/app/');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(clave);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByLabel('Contá qué pasó')).toBeVisible();
}
export async function anotar(page: Page, texto: string) {
  await page.getByLabel('Contá qué pasó').fill(texto);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Guardado', { exact: true }).first()).toBeVisible();
}
export const alDia = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'Al día' })).toBeVisible();
/** La app instalada: con el service worker al mando, abre sin señal. */
export const instalada = (page: Page) => page.waitForFunction(() => navigator.serviceWorker.controller !== null);
export const ir = (page: Page, seccion: string) => page.getByRole('navigation').getByRole('link', { name: seccion }).click();

import { expect, test } from '@playwright/test';
import { alDia, anotar, CLAVE, entrar, hace, inicio, ir, renglon } from './ayuda.ts';

test('de cero a la primera falla anotada, y se ve en otro teléfono @computadora', async ({ page, browser }) => {
  const email = `nuevo-${crypto.randomUUID().slice(0, 8)}@prueba.local`;
  await page.goto('/app/#/crear');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();

  await page.getByLabel(/Nombre del campo/).fill('Don Ramón');
  await page.getByRole('button', { name: 'Seguir' }).click();

  await page.getByLabel('Tus máquinas').fill('John Deere 6155M 2019, 4820 horas\nCase Puma 185, 6120 hs, "El Rojo"');
  await expect(page.getByText('Case IH Puma 185 · Tractor · 6.120 h')).toBeVisible();
  await page.getByRole('button', { name: 'Agregar las 2 y empezar' }).click();
  // Lo primero que se ve es la planilla, con las dos en el orden en que se escribieron.
  await expect(inicio(page)).toBeVisible();
  await expect(page.getByRole('table', { name: `Máquinas al ${hace(0)}` }).locator('tbody a.open')).toHaveText(['John Deere 6155M', 'El Rojo']);

  await anotar(page, 'El 6155 pierde aceite por el cárter, 4830 horas');
  const tarjeta = page.getByRole('article').first();
  await expect(tarjeta.getByText('John Deere 6155M')).toBeVisible();
  await expect(tarjeta.getByText('Falla alta')).toBeVisible();
  await expect(tarjeta.getByText('Pierde aceite por el cárter')).toBeVisible();
  await alDia(page);

  const otro = await browser.newContext(), p2 = await otro.newPage();
  await entrar(p2, email);
  await ir(p2, 'Atender');
  const falla = renglon(p2, 'Fallas sin arreglar', 'Pierde aceite por el cárter');
  for (const x of [`${hace(0)}hoy`, 'John Deere 6155M', 'Alta']) await expect(falla).toContainText(x);
  await ir(p2, 'Máquinas');
  const deere = renglon(p2, /^Máquinas al/, 'John Deere 6155M');
  for (const x of ['Para revisar', `Pierde aceite por el cárterdesde ${hace(0)}`, '4.830\u00a0h']) await expect(deere).toContainText(x);
  await otro.close();
});

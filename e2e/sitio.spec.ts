import { expect, test } from '@playwright/test';
import { hace } from './ayuda.ts';

test('la página lee frases de verdad y lleva a crear la cuenta @computadora', async ({ page }) => {
  await page.goto('/');
  const leido = page.getByRole('list', { name: 'Lo que se anota' });
  await expect(leido).toContainText(new RegExp(`John Deere 6155M.*4\\.830\\sh${hace(0)}`));
  await page.getByLabel('Qué pasó').fill('Engrasé el 6155 y al Rojo le cargué 200 litros de gasoil');
  await expect(leido.getByRole('listitem')).toHaveCount(2);
  await expect(leido).toContainText('200 L');
  await page.getByLabel('Qué pasó').fill('Fuimos a Rosario con la Hilux, 640 km');
  await expect(leido).toContainText(/Toyota Hilux\s*Kilómetros\s*Fuimos a Rosario\s*\+640\skm/);
  await page.getByLabel('Qué pasó').fill('Ayer engrasé el Rojo');
  await expect(leido).toContainText(new RegExp(`El Rojo.*Engrasé.*${hace(1)}`)); // con su fecha, y no la de hoy
  await page.getByLabel('Qué pasó').fill('no arranca');
  await expect(leido).toContainText('¿Qué máquina es?');
  await page.getByRole('link', { name: 'Crear mi cuenta' }).first().click();
  await expect(page.getByRole('heading', { name: 'Creá tu cuenta' })).toBeVisible();
});

test('un enlace de correo que cae en la página sigue a la app', async ({ page }) => {
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  // Sin decir qué pasó, parecería que la app no anda.
  await expect(page.getByRole('status').filter({ hasText: 'venció' })).toContainText('Me olvidé la contraseña');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  await expect(page.getByText('venció')).toBeHidden();
});

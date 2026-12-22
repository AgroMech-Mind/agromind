import { expect, test } from '@playwright/test';
import { alDia, anotar, CLAVE, entrar, instalada, ir } from './ayuda.ts';
import { campo } from './datos.ts';

test('con la contraseña mal, lo dice claro', async ({ page }) => {
  const c = await campo('El Ombú', { historia: false });
  await page.goto('/app/');
  await page.getByLabel('Correo').fill(c.email);
  await page.getByLabel('Contraseña').fill('otra-cosa-9');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/contraseña/i);
});

test('salir con cosas sin enviar avisa antes', async ({ page, context }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page); await instalada(page);
  await context.setOffline(true);
  await anotar(page, 'El Rojo no arranca');
  await ir(page, 'Más');
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('dialog')).toContainText('todavía no');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Enviar y salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  expect((await c.db.from('events').select('id').eq('type', 'falla')).data).toHaveLength(1);
  // En el teléfono no queda nada de esa cuenta.
  expect((await page.evaluate(() => indexedDB.databases())).filter((d) => d.name?.includes(c.org))).toHaveLength(0);
});

test('recuperar la contraseña por correo', async ({ page }) => {
  const c = await campo('El Ombú', { historia: false });
  await page.goto('/app/');
  await page.getByRole('button', { name: 'Me olvidé la contraseña' }).click();
  await page.getByLabel('Correo').fill(c.email);
  await page.getByRole('button', { name: 'Mandarme el enlace' }).click();
  await expect(page.getByText(/te llega un enlace/)).toBeVisible();
  let enlace = '';
  await expect.poll(async () => {
    const r = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${c.email}`)}`)).json() as { messages: { ID: string }[] };
    if (!r.messages[0]) return '';
    const m = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${r.messages[0].ID}`)).json() as { HTML: string };
    return (enlace = (/href="([^"]+)"/.exec(m.HTML)?.[1] ?? '').replaceAll('&amp;', '&'));
  }).toContain('verify');
  await page.goto(enlace);
  await page.getByLabel('Contraseña nueva').fill('una-clave-nueva-7');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(page.getByLabel('Contá qué pasó')).toBeVisible();
  await ir(page, 'Más');
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  await entrar(page, c.email, 'una-clave-nueva-7');
  expect(CLAVE).not.toBe('una-clave-nueva-7');
});

import { expect, test, type Page } from '@playwright/test';
import { alDia, anotar, CLAVE, entrar, inicio, instalada, ir, vencer } from './ayuda.ts';
import { campo } from './datos.ts';

/** Lo que queda en el teléfono después de salir: datos, sesión o algo a medio escribir. */
const rastros = (page: Page) => page.evaluate(async () => [
  ...(await indexedDB.databases()).map((d) => d.name).filter((n) => n !== 'agromind-compartido'), ...Object.keys(localStorage),
]);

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
  await page.getByLabel('Contá qué pasó').fill('esto quedó a medio escribir');
  await ir(page, 'Más');
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('dialog')).toContainText('todavía no');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Enviar y salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  expect((await c.db.from('events').select('id').eq('type', 'falla')).data).toHaveLength(1);
  expect(await rastros(page)).toEqual([]);
});

test('salir mientras se está cargando la cuenta no la vuelve a abrir', async ({ page }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page);
  let llega = () => {};
  const tarde = new Promise<void>((ok) => { llega = ok; });
  await page.route('**/rest/v1/memberships*', async (r) => { await tarde; await r.continue(); });
  await page.reload();
  await ir(page, 'Más');
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  const respuesta = page.waitForResponse('**/rest/v1/memberships*');
  llega();
  expect((await respuesta).status()).toBe(200);
  await page.waitForTimeout(400);
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  expect(await rastros(page)).toEqual([]);
});

/** Pide otra contraseña desde la entrada y devuelve el enlace que llega por correo. */
async function pedirEnlace(page: Page, email: string) {
  await page.getByRole('button', { name: 'Me olvidé la contraseña' }).click();
  await page.getByLabel('Correo').fill(email);
  await page.getByRole('button', { name: 'Mandarme el enlace' }).click();
  await expect(page.getByText(/te llega un enlace/)).toBeVisible();
  let enlace = '';
  await expect.poll(async () => {
    const r = await (await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json() as { messages: { ID: string }[] };
    if (!r.messages[0]) return '';
    const m = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${r.messages[0].ID}`)).json() as { HTML: string };
    return (enlace = (/href="([^"]+)"/.exec(m.HTML)?.[1] ?? '').replaceAll('&amp;', '&'));
  }).toContain('verify');
  return enlace;
}
const claveNueva = (page: Page) => page.getByRole('heading', { name: 'Elegí tu contraseña nueva' });

test('recuperar la contraseña por correo', async ({ page }) => {
  const c = await campo('El Ombú', { historia: false });
  await page.goto('/app/');
  await page.goto(await pedirEnlace(page, c.email));
  await page.getByLabel('Contraseña nueva').fill('una-clave-nueva-7');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(inicio(page)).toBeVisible();
  await ir(page, 'Más');
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  // Se salió desde «Más», pero al volver a entrar lo primero son las máquinas.
  await page.getByLabel('Correo').fill(c.email);
  await page.getByLabel('Contraseña').fill('una-clave-nueva-7');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(inicio(page)).toBeVisible();
});

test('recuperar la contraseña en el teléfono que ya tenía el campo, con el enlace en otra pestaña', async ({ page, context }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page);
  await vencer(page);
  await page.getByRole('button', { name: 'Volvé a entrar' }).click();
  const otra = await context.newPage();
  await otra.goto(await pedirEnlace(page, c.email));
  await expect(claveNueva(otra)).toBeVisible();
  await otra.waitForTimeout(600); // el campo guardado no se abre encima
  await expect(claveNueva(otra)).toBeVisible();
  await otra.getByLabel('Contraseña nueva').fill('una-clave-nueva-7');
  await otra.getByRole('button', { name: 'Guardar y entrar' }).click();
  await expect(inicio(otra)).toBeVisible();
  await expect(inicio(page)).toBeVisible(); // y la pestaña de antes no se queda pidiendo otra contraseña
});

test('si se cancela la contraseña nueva, en la otra pestaña se puede entrar con la de siempre', async ({ page, context }) => {
  const c = await campo('El Ombú', { historia: false });
  await page.goto('/app/');
  const otra = await context.newPage();
  await otra.goto(await pedirEnlace(page, c.email));
  await expect(claveNueva(otra)).toBeVisible();
  await otra.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
  await page.getByLabel('Correo').fill(c.email);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(inicio(page)).toBeVisible();
});

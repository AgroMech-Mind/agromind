import { expect, test, type Page, type Route } from '@playwright/test';
import { alDia, anotar, caja, CLAVE, entrar, inicio, ir, mirar, vencer } from './ayuda';
import { campo } from './datos';

const boton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Lo que se toca está entero en la pantalla y nada lo tapa. */
async function aMano(page: Page, nombres: string[]) {
  for (const name of nombres) {
    const libre = await boton(page, name).evaluate((b) => {
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { entero: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, tapado: !b.contains(document.elementFromPoint(x, y)) };
    });
    expect(libre, name).toEqual({ entero: true, tapado: false });
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no se corre para los costados').toBeLessThanOrEqual(0);
}

test('en un teléfono chico, o con el teclado abierto, el botón de entrar está a la vista', async ({ page }) => {
  await page.goto('/app/');
  await expect(boton(page, 'Entrar')).toBeVisible();
  for (const [width, height] of [[320, 568], [360, 640], [390, 440], [430, 932], [800, 360]] as const) {
    await page.setViewportSize({ width, height });
    await aMano(page, ['Entrar', 'Me olvidé la contraseña', 'Ver']);
  }
  // Con lugar está el dibujo; con el teclado abierto le deja el espacio al formulario.
  const dibujo = page.locator('.gate-t');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(dibujo).toBeVisible();
  await expect(page.getByText('Decí qué pasó con la máquina.')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 440 });
  await expect(dibujo).toBeHidden();
});

test('de una pantalla a otra se llega con un toque, sin perder el correo escrito', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/app/');
  await page.getByLabel('Correo').fill('juana@campo.com');
  await boton(page, 'Crear mi cuenta').click();
  await expect(page.getByRole('heading', { name: 'Creá tu cuenta' })).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveValue('juana@campo.com');
  await mirar(page);
  await aMano(page, ['Crear cuenta']);
  await boton(page, 'Ya tengo cuenta').click();
  await mirar(page);
  await boton(page, 'Me olvidé la contraseña').click();
  await expect(page.getByRole('heading', { name: 'Elegí otra contraseña' })).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveValue('juana@campo.com');
  await aMano(page, ['Mandarme el enlace', 'Volver']);
  await mirar(page);
  await boton(page, 'Volver').click();
  await expect(page.getByRole('heading', { name: 'Entrá a tu campo' })).toBeVisible();
});

test('con teclado y mouse se escribe apenas abre; en el teléfono no salta el teclado @computadora', async ({ page }, { project }) => {
  await page.goto('/app/');
  await expect(boton(page, 'Entrar')).toBeVisible();
  if (project.name === 'computadora') await expect(page.getByLabel('Correo')).toBeFocused();
  else await expect(page.getByLabel('Correo')).not.toBeFocused();
  await aMano(page, ['Entrar', 'Crear mi cuenta', 'Me olvidé la contraseña']);
});

/** Entra con su cuenta mientras el pedido de sus datos queda en manos de la prueba. */
async function conCuenta(page: Page, memberships: (r: Route) => Promise<void>) {
  const c = await campo('El Ombú', { historia: false });
  await page.route('**/rest/v1/memberships*', memberships);
  await page.goto('/app/');
  await llenar(page, c.email);
  return c;
}
async function llenar(page: Page, email: string) {
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(CLAVE);
  await boton(page, 'Entrar').click();
}
const noContesta = () => new Promise<void>(() => {});

test('con poca señal, al entrar se ve que está trabajando', async ({ page }) => {
  let llega = () => {};
  const tarde = new Promise<void>((ok) => { llega = ok; });
  await conCuenta(page, async (r) => { await tarde; await r.continue(); });
  await expect(boton(page, 'Abriendo tu campo…')).toBeDisabled();
  await page.waitForTimeout(500);
  await expect(boton(page, 'Entrar')).toBeHidden(); // si volviera a decir «Entrar», parecería que no pasó nada
  llega();
  await expect(inicio(page)).toBeVisible();
});

test('la primera vez sin señal lo dice, y sigue cuando vuelve', async ({ page }) => {
  let sinSenal = true;
  await page.clock.install(); // la app insiste unos segundos antes de avisar: acá se adelanta el reloj
  await conCuenta(page, (r) => (sinSenal ? r.abort() : r.continue()));
  const avisa = () => expect(async () => { await page.clock.runFor(4000); await expect(page.getByRole('heading', { name: 'No hay conexión' })).toBeVisible({ timeout: 200 }); }).toPass({ timeout: 6000 });
  await avisa();
  await boton(page, 'Probar de nuevo').click();
  await expect(page.getByRole('heading', { name: 'No hay conexión' })).toBeHidden();
  await avisa();
  sinSenal = false;
  await boton(page, 'Probar de nuevo').click();
  await expect(inicio(page)).toBeVisible();
});

test('si venció la sesión, al volver a entrar el campo abre sin esperar a la red y lo anotado se envía', async ({ page }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page);
  await vencer(page);
  await anotar(page, 'El Rojo no arranca');
  await boton(page, 'Volvé a entrar').click();
  await expect(page.getByText('No se perdió nada')).toBeVisible();
  await page.reload(); // abrirla de nuevo explica lo mismo, con el correo ya escrito
  await expect(page.getByText('No se perdió nada')).toBeVisible();
  await expect(page.getByLabel('Correo')).toHaveValue(c.email);
  await page.route('**/rest/v1/memberships*', noContesta);
  await llenar(page, c.email);
  await expect(caja(page)).toBeVisible(); // sigue donde estaba, en Registrar
  await alDia(page);
  expect((await c.db.from('events').select('id').eq('type', 'falla')).data).toHaveLength(1);
});

test('si se sale desde otra pestaña mientras acá está abriendo, se puede volver a entrar', async ({ page, context }) => {
  const otra = await context.newPage();
  await otra.goto('/app/');
  await conCuenta(page, noContesta);
  await expect(boton(page, 'Abriendo tu campo…')).toBeDisabled();
  await ir(otra, 'Más');
  await boton(otra, 'Salir').click();
  await otra.getByRole('dialog').getByRole('button', { name: 'Salir' }).click();
  await expect(boton(page, 'Entrar')).toBeEnabled();
});

test('si el teléfono no deja abrir lo guardado, lo dice y se puede probar de nuevo', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('anda')) IDBFactory.prototype.open = () => { throw new DOMException('Connection to Indexed Database server lost', 'UnknownError'); }; });
  await conCuenta(page, (r) => r.continue());
  await expect(page.getByRole('heading', { name: 'No se pudo abrir lo guardado' })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('anda', 'sí'));
  await boton(page, 'Probar de nuevo').click();
  await expect(inicio(page)).toBeVisible();
});

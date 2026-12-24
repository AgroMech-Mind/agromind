import { expect, type Locator, type Page } from '@playwright/test';

export const CLAVE = 'clave-de-prueba';
export const FOTO = 'src/public/icono-512.png';

export async function entrar(page: Page, email: string, clave = CLAVE) {
  await page.goto('/app/');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(clave);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(caja(page)).toBeVisible();
  await mirar(page);
}
/** Lo que tarda una persona en ver que la pantalla cambió: antes, otro toque en el mismo lugar cuenta como doble. */
export const mirar = (page: Page) => page.waitForTimeout(400);
export async function anotar(page: Page, texto: string) {
  await caja(page).fill(texto);
  await guardar(page).click();
  await expect(caja(page)).toHaveValue(''); // se vacía recién al quedar guardado: el «Guardado» a la vista puede ser del anterior
  await expect(page.getByText('Guardado', { exact: true }).first()).toBeVisible();
}
export const caja = (page: Page) => page.getByLabel('Contá qué pasó');
export const guardar = (page: Page) => page.getByRole('button', { name: 'Guardar', exact: true });
/** Dos toques seguidos en el mismo lugar, sin mirar qué hay cuando llega el segundo. */
export async function dobleToque(page: Page, boton: Locator, { pausa = 120, alto = 0.5 } = {}) {
  const q = (await boton.boundingBox())!, toque = () => page.touchscreen.tap(q.x + q.width / 2, q.y + q.height * alto);
  const primero = toque();
  if (pausa) { await primero; await page.waitForTimeout(pausa); }
  await Promise.all([primero, toque()]);
  await mirar(page); // y que se vea lo que haya hecho el segundo
}
/** El teléfono ocupado: lo que se guarda queda esperando. Devuelve cómo soltarlo. */
export async function trabar(page: Page) {
  await page.evaluate(async () => {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.startsWith('agromind-'))!;
    await new Promise<void>((listo) => {
      const pedido = indexedDB.open(name);
      pedido.onsuccess = () => {
        const db = pedido.result, meta = db.transaction([...db.objectStoreNames], 'readwrite').objectStore('meta');
        const seguir = () => { if ('soltar' in window) db.close(); else meta.get('nada').onsuccess = seguir; };
        delete (window as { soltar?: true }).soltar;
        seguir();
        listo();
      };
    });
  });
  return () => page.evaluate(() => { (window as { soltar?: true }).soltar = true; });
}
/** La sesión guardada deja de servir, como después de mucho tiempo sin abrir la app. */
export async function vencer(page: Page) {
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.endsWith('-auth-token'))!;
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!) as object, expires_at: 1, refresh_token: 'ya-no-sirve' }));
  });
  await page.reload();
}
export const alDia = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'Al día' })).toBeVisible();
/** La app instalada: con el service worker al mando, abre sin señal. */
export const instalada = (page: Page) => page.waitForFunction(() => navigator.serviceWorker.controller !== null);
export const ir = (page: Page, seccion: string) => page.getByRole('navigation').getByRole('link', { name: seccion }).click();

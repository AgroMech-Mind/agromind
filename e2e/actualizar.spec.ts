import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { alDia, entrar, instalada, ir, mirar } from './ayuda.ts';
import { campo } from './datos.ts';

const TIPOS: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/** La versión siguiente: la misma página con algo distinto, y su lista de archivos al día. */
const otraPagina = (html: Buffer) => Buffer.concat([html, Buffer.from('<!-- otra -->')]);
const huella = (x: Buffer) => `sha256-${createHash('sha256').update(x).digest('base64')}`;
const otraLista = async (sw: Buffer) => {
  const html = await readFile('dist-e2e/app/index.html');
  return Buffer.from(sw.toString().replace('`agromind-${VERSION}`', "'agromind-nueva'").replace(huella(html), huella(otraPagina(html))));
};

/** La app compilada en un servidor propio, donde se puede publicar otra versión en medio de la prueba, completa o a medias. */
const test = base.extend<{ sitio: { url: string; publicar: (cuanto?: 'a medias') => void } }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright pide que el primer parámetro se escriba así
  sitio: async ({}, use) => {
    let lista = false, pagina = false;
    const s = createServer((q, r) => void (async () => {
      const ruta = new URL(q.url!, 'http://x').pathname.replace(/\/$/, '/index.html');
      try {
        let archivo = await readFile(join('dist-e2e', normalize(ruta)));
        if (lista && ruta === '/app/sw.js') archivo = await otraLista(archivo);
        if (pagina && ruta === '/app/index.html') archivo = otraPagina(archivo);
        r.writeHead(200, { 'content-type': TIPOS[extname(ruta)] ?? 'application/octet-stream' }).end(archivo);
      } catch { r.writeHead(404).end(); }
    })());
    await new Promise<void>((ok) => { s.listen(0, '127.0.0.1', ok); });
    await use({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, publicar: (cuanto) => { lista = true; pagina = !cuanto; } });
    s.closeAllConnections(); s.close();
  },
  baseURL: async ({ sitio }, use) => use(sitio.url),
});

/** La app busca otra versión cada vez que se la vuelve a mirar. */
const volver = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const versiones = (page: Page) => page.evaluate(() => caches.keys()).catch(() => []); // mientras se vuelve a abrir no hay a quién preguntar

test('si hay otra versión, avisa también antes de entrar', async ({ page, sitio }) => {
  await page.goto('/app/'); await instalada(page);
  const aviso = page.getByText('Hay una versión nueva');
  await volver(page); await expect(aviso).toBeHidden();
  sitio.publicar(); await volver(page);
  await expect(aviso).toBeVisible();
  // Ni en el teléfono más chico tapa algo que haya que tocar.
  await page.setViewportSize({ width: 320, height: 568 });
  await mirar(page);
  expect(await page.evaluate(() => {
    const t = document.querySelector('.toast')!.getBoundingClientRect();
    return [...document.querySelectorAll('form input, form button, form ~ button')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > t.top && r.top < t.bottom; }).length;
  })).toBe(0);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(() => versiones(page)).toEqual(['agromind-nueva']);
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(aviso).toBeHidden();
});

test('actualizar no pierde lo que se estaba escribiendo', async ({ page, sitio }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page); await instalada(page);
  await ir(page, 'Registrar');
  await page.getByLabel('Contá qué pasó').fill('el Rojo pierde');
  sitio.publicar(); await volver(page);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(() => versiones(page)).toEqual(['agromind-nueva']);
  await expect(page.getByLabel('Contá qué pasó')).toHaveValue('el Rojo pierde');
  await expect(page.getByText('Hay una versión nueva')).toBeHidden();
});

test('si justo se está publicando, espera a que esté completa', async ({ page, context, sitio }) => {
  await page.goto('/app/'); await instalada(page);
  const aviso = page.getByText('Hay una versión nueva');
  // Llega la lista nueva con la página anterior: guardarlas juntas dejaría la app sin poder abrir sin señal.
  sitio.publicar('a medias'); await volver(page);
  await expect.poll(() => versiones(page)).toContain('agromind-nueva');
  await expect.poll(() => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r?.installing; })).toBe(false);
  await expect(aviso).toBeHidden();
  sitio.publicar(); await volver(page);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(() => versiones(page)).toEqual(['agromind-nueva']);
  await context.setOffline(true); await page.reload();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  expect(await page.evaluate(async () => (await fetch('./')).text())).toContain('<!-- otra -->');
});

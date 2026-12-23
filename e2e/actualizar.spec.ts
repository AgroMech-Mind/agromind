import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { alDia, entrar, instalada } from './ayuda.ts';
import { campo } from './datos.ts';

const TIPOS: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/** La app compilada en un servidor propio, donde se puede publicar otra versión en medio de la prueba. */
const test = base.extend<{ sitio: { url: string; publicar: () => void } }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright pide que el primer parámetro se escriba así
  sitio: async ({}, use) => {
    let otra = false;
    const s = createServer((q, r) => void (async () => {
      const ruta = new URL(q.url!, 'http://x').pathname.replace(/\/$/, '/index.html');
      try {
        const archivo = await readFile(join('dist-e2e', normalize(ruta)));
        r.writeHead(200, { 'content-type': TIPOS[extname(ruta)] ?? 'application/octet-stream' });
        r.end(otra && ruta === '/app/sw.js' ? archivo.toString().replace('`agromind-${VERSION}`', "'agromind-nueva'") : archivo);
      } catch { r.writeHead(404).end(); }
    })());
    await new Promise<void>((ok) => { s.listen(0, '127.0.0.1', ok); });
    await use({ url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, publicar: () => { otra = true; } });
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
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(() => versiones(page)).toEqual(['agromind-nueva']);
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await expect(aviso).toBeHidden();
});

test('actualizar no pierde lo que se estaba escribiendo', async ({ page, sitio }) => {
  const c = await campo('El Ombú', { historia: false });
  await entrar(page, c.email); await alDia(page); await instalada(page);
  await page.getByLabel('Contá qué pasó').fill('el Rojo pierde');
  sitio.publicar(); await volver(page);
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await expect.poll(() => versiones(page)).toEqual(['agromind-nueva']);
  await expect(page.getByLabel('Contá qué pasó')).toHaveValue('el Rojo pierde');
  await expect(page.getByText('Hay una versión nueva')).toBeHidden();
});

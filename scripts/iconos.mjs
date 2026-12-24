/** Dibuja los íconos PNG a partir de icono.svg. Solo hace falta correrlo si cambia la marca. */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const dir = new URL('../src/public/', import.meta.url), svg = readFileSync(new URL('icono.svg', dir), 'utf8');
const square = svg.replace('rx="14"', '');
const browser = await chromium.launch(), page = await browser.newPage();
async function draw(name, size, body, scale = 1) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}body{width:${size}px;height:${size}px;display:grid;place-items:center;background:${scale < 1 ? '#182536' : 'transparent'}}svg{width:${size * scale}px;height:${size * scale}px}</style>${body}`);
  await page.screenshot({ path: new URL(name, dir).pathname, omitBackground: scale === 1 });
}
await draw('icono-192.png', 192, svg);
await draw('icono-512.png', 512, svg);
await draw('icono-180.png', 180, square, 0.92); // iPhone redondea solo
await draw('icono-maskable-512.png', 512, square, 0.74); // Android puede recortar en círculo
await browser.close();

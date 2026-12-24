import { expect, test } from '@playwright/test';
import { entrar, ir, mirar } from './ayuda.ts';
import { campo } from './datos.ts';

test('cada tipo de máquina tiene su propio dibujo, y entra entero', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await ir(page, 'Máquinas');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await page.getByRole('button', { name: 'Con formulario' }).click();
  const tipo = page.getByLabel('Qué es'), tipos = await tipo.locator('option').allTextContents(), dibujos = new Set<string>();
  for (const t of tipos) {
    await tipo.selectOption(t);
    const [dibujo, izquierda, arriba, derecha, abajo] = await page.getByRole('dialog').locator('svg.maq').evaluate((s: SVGSVGElement) => { const b = s.getBBox(); const cerca = (n: number) => Math.round(n * 100) / 100; return [s.innerHTML, cerca(b.x), cerca(b.y), cerca(b.x + b.width), cerca(b.y + b.height)] as const; });
    dibujos.add(dibujo);
    // La grilla es de 32 y el trazo, de 2: con uno de margen no se corta ningún borde.
    expect(Math.min(izquierda, arriba), t).toBeGreaterThanOrEqual(1);
    expect(Math.max(derecha, abajo), t).toBeLessThanOrEqual(31);
  }
  expect(tipos.length).toBeGreaterThan(10);
  expect(dibujos.size).toBe(tipos.length);
});

test('la lista dice de un vistazo cuál tiene problemas, y la ficha entra en un teléfono angosto', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const c = await campo('La Paz');
  await entrar(page, c.email);
  await ir(page, 'Máquinas');
  const color = (nombre: RegExp) => page.getByRole('link', { name: nombre }).locator('.ti').evaluate((e) => getComputedStyle(e).backgroundColor);
  await expect(page.getByRole('link', { name: /New Holland CR 7\.90/ })).toContainText('Falla crítica');
  expect(new Set([await color(/New Holland/), await color(/El Rojo/), await color(/John Deere/)]).size, 'crítica, para revisar y operativa').toBe(3);
  expect(await color(/John Deere/)).toBe(await color(/Metalfor/));

  // Con apodo, el texto no dice qué es: se lo dice el dibujo, y a quien no lo ve, el lector de pantalla.
  await page.getByRole('link', { name: /Tractor.*El Rojo.*Case IH Puma 185/ }).click();
  await expect(page.getByRole('heading', { name: 'El Rojo' })).toBeVisible();
  await mirar(page);
  const { horas, boton, titulo, corrida } = await page.evaluate(() => {
    const r = document.createRange(), t = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Mantenimiento')!;
    r.selectNodeContents(document.querySelector('.hero-h b')!);
    return { horas: r.getBoundingClientRect().right, boton: document.querySelector('.hero .btn')!.getBoundingClientRect().left, titulo: t.getBoundingClientRect().height, corrida: document.documentElement.scrollWidth - innerWidth };
  });
  expect(horas, 'las horas no quedan debajo del botón').toBeLessThanOrEqual(boton);
  expect(titulo, 'el título va en un renglón').toBeLessThan(30);
  expect(corrida).toBe(0);
  await expect(page.locator('.hero')).toContainText(/Gastado en 12 meses\$\s[\d.]+Gasoil en 12 meses[\d.]+\sLConsumo[\d,]+\sL\/h/);
});

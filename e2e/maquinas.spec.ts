import { expect, test } from '@playwright/test';
import { alDia, anotar, entrar, ir, mirar } from './ayuda.ts';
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

test('una camioneta va en kilómetros desde que se carga', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await ir(page, 'Máquinas');
  await page.getByRole('button', { name: 'Agregar' }).click();
  await page.getByLabel('Una por renglón').fill('Toyota Hilux 2019, 184.900 km');
  await expect(page.getByRole('dialog')).toContainText(/Toyota Hilux\s*Camioneta · 2019 · 184\.900\skm/);
  await page.getByRole('dialog').getByRole('button', { name: /^Agregar/ }).click();
  await expect(page.getByRole('heading', { name: 'Toyota Hilux' })).toBeVisible();

  // Seis cifras no entran al lado del botón en un teléfono angosto: el botón pasa abajo, no encima.
  const ficha = page.locator('.hero'), encima = () => ficha.evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h.querySelector('.hero-h b')!); const a = r.getBoundingClientRect(), b = h.querySelector('.btn')!.getBoundingClientRect(); return a.right > b.left && a.bottom > b.top && a.top < b.bottom; });
  await expect(ficha).toContainText(/184\.900\skm/);
  expect(await encima()).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);

  await mirar(page);
  await page.getByRole('button', { name: 'Programar' }).click();
  const hoja = page.getByRole('dialog');
  await hoja.getByRole('button', { name: 'Service (aceite y filtros)' }).click();
  await expect(hoja.getByLabel('Cada cuántos kilómetros')).toHaveValue('10000');
  await expect(hoja).toContainText(/El próximo, a los 194\.900\skm/);
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(/Faltan 10\.000\skm/)).toBeVisible();

  await mirar(page);
  await page.getByRole('button', { name: /184\.900\skm/ }).click();
  await hoja.getByLabel('¿Qué marca el cuentakilómetros?').fill('185300');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await expect(ficha).toContainText(/185\.300\skm/);
  await expect(page.getByText(/Faltan 9\.600\skm/)).toBeVisible();

  await mirar(page);
  await ir(page, 'Máquinas');
  await expect(page.getByRole('link', { name: /Toyota Hilux.*Camioneta.*185\.300\skm/ })).toBeVisible();

  // Y al hablar: el service cierra lo programado, y el viaje suma.
  await ir(page, 'Registrar');
  await anotar(page, 'Le hice el service a la camioneta a los 186 mil km, 210 mil pesos');
  await expect(page.getByRole('article').first()).toContainText(/186\.000\skm · \$\s210\.000.*El próximo, a los 196\.000\skm/s);
  await anotar(page, 'Fuimos a Rosario con la Hilux, 1.240 km');
  await expect(page.getByRole('article').first()).toContainText(/\+1\.240\skm.*Fuimos a Rosario/s);
  await alDia(page);
  await expect.poll(async () => Number((await c.db.from('machines').select('hours').eq('category', 'Camioneta').single()).data!.hours)).toBe(187240);
});

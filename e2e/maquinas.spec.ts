import { expect, test } from '@playwright/test';
import { alDia, ancho, anotar, entrar, hace, hoja, ir, mirar, renglon } from './ayuda.ts';
import { campo } from './datos.ts';

test('cada tipo de máquina tiene su propio dibujo, y entra entero', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await page.getByRole('button', { name: 'Agregar máquina' }).click();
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

test('el inicio muestra toda la maquinaria: cómo está cada una, desde cuándo y qué le toca', async ({ page }) => {
  const c = await campo('La Paz');
  await entrar(page, c.email);
  const planilla = page.getByRole('table', { name: `Máquinas al ${hace(0)}` }), nombres = planilla.locator('tbody a.open'), de = (m: string) => renglon(page, /^Máquinas al/, m);
  // Arriba lo que tiene problemas; lo demás, siempre en el orden en que se cargó.
  await expect(nombres).toHaveText(['New Holland CR 7.90', 'El Rojo', 'John Deere 6155M', 'Metalfor 3200', 'Cestari']);
  for (const x of ['Falla crítica', `Levanta temperaturadesde ${hace(1)}`, 'Revisar correas']) await expect(de('New Holland CR 7.90')).toContainText(x);
  for (const x of ['Para revisar', `Hace ruido la caja en sextadesde ${hace(3)}`, 'Engrase general']) await expect(de('El Rojo')).toContainText(x);
  await expect(de('John Deere 6155M')).toContainText(/[\d.]+\sh.*al \d\d\/\d\d\/\d{4}.*Operativa.*Service/);
  await expect(de('Cestari')).toContainText('Operativa');

  // Cuántas hay de cada una, y tocando se ven solo esas.
  const estados = page.getByRole('group', { name: 'Ver según el estado' }).getByRole('button');
  await expect(estados).toHaveText(['1Falla crítica', '1Para revisar', '3Operativas']);
  await estados.nth(1).click();
  await expect(nombres).toHaveText(['El Rojo']);
  await mirar(page);
  await estados.nth(1).click();
  await expect(nombres).toHaveCount(5);

  // Tocando el renglón en cualquier parte se abre su hoja, y con las solapas se pasa de una a otra.
  await de('El Rojo').getByText('Para revisar').click();
  const titulo = page.getByRole('heading', { level: 1 }).last(), solapas = page.getByRole('navigation', { name: 'Hojas' }).getByRole('link');
  await expect(titulo).toHaveText('El Rojo');
  await expect(page.locator('.who')).toContainText(`Para revisardesde ${hace(3)}`);
  await expect(solapas).toHaveText(['Todas', 'John Deere 6155M', 'El Rojo, para revisar', 'New Holland CR 7.90, falla crítica', 'Metalfor 3200', 'Cestari']);
  await expect(hoja(page, 'El Rojo')).toHaveAttribute('aria-current', 'page');
  await hoja(page, 'Metalfor 3200').click();
  await expect(titulo).toHaveText('Metalfor 3200');
  await hoja(page, 'Todas').click();
  await expect(nombres).toHaveCount(5);
});

test('en la computadora la planilla tiene todas las columnas y se ordena tocando el título', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const c = await campo('La Paz');
  await entrar(page, c.email);
  const planilla = page.getByRole('table', { name: /^Máquinas al/ }), nombres = planilla.locator('tbody a.open'), titulo = (name: string) => planilla.getByRole('button', { name, exact: true });
  await expect(planilla.getByRole('columnheader')).toHaveText(['Máquina', 'Estado', 'Próximo mantenimiento', 'Horas', 'Último registro', 'Gastado en 12 meses']);
  await titulo('Horas').click();
  await expect(nombres).toHaveText(['El Rojo', 'John Deere 6155M', 'New Holland CR 7.90', 'Metalfor 3200', 'Cestari']);
  await titulo('Máquina').click();
  await expect(nombres).toHaveText(['Cestari', 'El Rojo', 'John Deere 6155M', 'Metalfor 3200', 'New Holland CR 7.90']);
  await titulo('Próximo mantenimiento').click();
  await expect(nombres.first()).toHaveText('El Rojo'); // el engrase está vencido
  // Las horas y lo gastado, tal como están en la base.
  const { data: m } = await c.db.from('machines').select('hours').eq('id', c.deere.id).single(), hace12 = new Date(Date.now() - 365 * 864e5).toISOString();
  const { data: g } = await c.db.from('events').select('cost').eq('machine_id', c.deere.id).eq('currency', 'ARS').gte('occurred_at', hace12);
  const fila = renglon(page, /^Máquinas al/, 'John Deere 6155M');
  await expect(fila).toContainText(`${Number(m!.hours).toLocaleString('es-AR')}\u00a0h`);
  await expect(fila).toContainText(`$\u00a0${g!.reduce((a, e) => a + Number(e.cost ?? 0), 0).toLocaleString('es-AR')}`);
});

test('de un vistazo se ve cuál tiene problemas, y la hoja entra en un teléfono angosto', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const c = await campo('La Paz');
  await entrar(page, c.email);
  const color = (m: string) => renglon(page, /^Máquinas al/, m).locator('.st').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(new Set([await color('New Holland'), await color('El Rojo'), await color('John Deere')]).size, 'crítica, para revisar y operativa').toBe(3);
  expect(await color('John Deere')).toBe(await color('Metalfor'));

  await page.getByRole('link', { name: 'El Rojo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'El Rojo' })).toBeVisible();
  // Con apodo, el texto no dice qué es: se lo dice el dibujo, y a quien no lo ve, el lector de pantalla.
  await expect(page.locator('.who')).toContainText(/Tractor.*El Rojo.*Case IH Puma 185/);
  await mirar(page);
  const { horas, boton, titulo } = await page.evaluate(() => {
    const r = document.createRange(), t = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Mantenimiento')!;
    r.selectNodeContents(document.querySelector('.hero-h b')!);
    return { horas: r.getBoundingClientRect().right, boton: document.querySelector('.hero .btn')!.getBoundingClientRect().left, titulo: t.getBoundingClientRect().height };
  });
  expect(horas, 'las horas no quedan debajo del botón').toBeLessThanOrEqual(boton);
  expect(titulo, 'el título va en un renglón').toBeLessThan(30);
  await expect(page.locator('.hero')).toContainText(/En los últimos 12 mesesGastado\$\s[\d.]+Gasoil[\d.]+\sLConsumo[\d,]+\sL\/h/);
});

test('las planillas entran enteras en cualquier pantalla: nada se corre ni se corta, y ninguna palabra queda partida', async ({ page }) => {
  test.slow(); // son todas las vistas, en cada ancho
  const c = await campo('La Paz');
  await entrar(page, c.email);
  const medir = () => page.evaluate(() => {
    const partidas = new Set<string>(), r = document.createRange(), textos = [...document.querySelectorAll('.pl')].flatMap((t) => { const w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT), todos: Text[] = []; while (w.nextNode()) todos.push(w.currentNode as Text); return todos; });
    for (const t of textos) if (!t.parentElement!.closest('.sr')) for (const { 0: palabra, index } of t.data.matchAll(/[^\s\u00a0]+/g)) {
      r.setStart(t, index); r.setEnd(t, index + palabra.length);
      if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) partidas.add(palabra);
    }
    return {
      corrida: document.documentElement.scrollWidth - innerWidth, partidas: [...partidas],
      cortadas: [...document.querySelectorAll('.pl')].filter((p) => p.scrollWidth > p.clientWidth + 1).map((p) => p.querySelector('caption')!.textContent),
      encimadas: [...document.querySelectorAll('.pl td, .pl th, .home button')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent),
    };
  });
  const pantallas = [['maquinas', 'Máquinas'], [`maquinas/${c.rojo.id}`, 'El Rojo'], [`maquinas/${c.cosechadora.id}`, 'New Holland CR 7.90'], ['atender', 'Para atender'], ['registrar', 'Registrar'], ['numeros', 'Números']] as const;
  for (const width of [320, 360, 390, 720, 960, 1000, 1280]) {
    await ancho(page, width);
    for (const [ruta, titulo] of pantallas) {
      await page.goto(`/app/#/${ruta}`);
      await expect(page.getByRole('heading', { name: titulo, level: 1 })).toBeVisible();
      await expect(page.getByRole('table').last()).toBeVisible();
      const vistas = page.getByRole('group', { name: 'Qué ver' }).getByRole('button'), cuantas = ruta.includes('/') ? await vistas.count() : 0;
      if (ruta.includes('/')) expect(cuantas).toBeGreaterThan(3);
      for (let k = 0; k < Math.max(1, cuantas); k++) {
        if (cuantas) { await vistas.nth(k).click(); await expect(vistas.nth(k)).toHaveAttribute('aria-pressed', 'true'); }
        expect(await medir(), `${ruta.split('/')[0]} (${k}) a ${width}`).toEqual({ corrida: 0, partidas: [], cortadas: [], encimadas: [] });
      }
    }
  }
});

test('el Excel de todo el campo se baja desde el inicio; en un iPhone con la app instalada, se elige qué hacer con él', async ({ page }) => {
  // Ahí una descarga puede dejar la pantalla sin forma de volver, así que se abre el menú de compartir.
  type Prueba = { instalada: boolean; fallas: string[]; compartidos: string[] };
  await page.addInitScript(() => {
    const w = Object.assign(window as unknown as Prueba, { instalada: false, fallas: [], compartidos: [] });
    Object.defineProperty(navigator, 'standalone', { get: () => w.instalada });
    navigator.canShare = (d) => d?.files?.length === 1;
    navigator.share = async (d) => { w.compartidos.push(d!.files![0]!.name); const x = w.fallas.shift(); if (x) throw new DOMException(x, x); };
  });
  const c = await campo('La Paz'), nombre = `mechagro-la-paz-${hace(0).replaceAll('/', '-')}.xlsx`;
  await entrar(page, c.email);
  const boton = page.getByRole('button', { name: 'Excel' }), aviso = page.getByRole('button', { name: 'Guardar o mandar' });
  const tocar = async (instalada: boolean, ...fallas: string[]) => { await mirar(page); await page.evaluate((x) => { Object.assign(window, x); }, { instalada, fallas }); await boton.click(); };
  const comparte = (veces: number) => expect.poll(() => page.evaluate(() => (window as unknown as Prueba).compartidos)).toEqual(Array.from({ length: veces }, () => nombre));

  let baja = page.waitForEvent('download');
  await tocar(false);
  expect((await baja).suggestedFilename()).toBe(nombre);
  await comparte(0);

  let bajadas = 0;
  page.on('download', () => { bajadas++; });
  await tocar(true);
  await comparte(1);
  // Si cierra el menú sin elegir nada, no pasa nada más.
  await tocar(true, 'AbortError');
  await comparte(2);
  // El menú se abre solo enseguida de un toque: si el archivo tardó más, se pide otro.
  await tocar(true, 'NotAllowedError');
  await aviso.click();
  await comparte(4);
  await expect(boton).toBeEnabled();
  expect(bajadas).toBe(0);
  // Y si ni así se puede, se baja.
  await page.reload();
  baja = page.waitForEvent('download');
  await tocar(true, 'NotAllowedError', 'NotAllowedError');
  await aviso.click();
  expect((await baja).suggestedFilename()).toBe(nombre);
});

test('una camioneta va en kilómetros desde que se carga', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await page.getByRole('button', { name: 'Agregar máquina' }).click();
  await page.getByLabel('Una por renglón').fill('Toyota Hilux 2019, 184.900 km');
  await expect(page.getByRole('dialog')).toContainText(/Toyota Hilux\s*Camioneta · 2019 · 184\.900\skm/);
  await page.getByRole('dialog').getByRole('button', { name: /^Agregar/ }).click();
  await expect(page.getByRole('heading', { name: 'Toyota Hilux' })).toBeVisible();

  // Seis cifras no entran al lado del botón en un teléfono angosto: el botón pasa abajo, no encima.
  const hojaH = page.locator('.hero'), encima = () => hojaH.evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h.querySelector('.hero-h b')!); const a = r.getBoundingClientRect(), b = h.querySelector('.btn')!.getBoundingClientRect(); return a.right > b.left && a.bottom > b.top && a.top < b.bottom; });
  await expect(hojaH).toContainText(/184\.900\skm/);
  expect(await encima()).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);

  await mirar(page);
  await page.getByRole('button', { name: 'Programar' }).click();
  const d = page.getByRole('dialog');
  await d.getByRole('button', { name: 'Service (aceite y filtros)' }).click();
  await expect(d.getByLabel('Cada cuántos kilómetros')).toHaveValue('10000');
  await expect(d).toContainText(/El próximo, a los 194\.900\skm o el \d\d\/\d\d\/\d{4}/);
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(/Faltan 10\.000\skm/)).toBeVisible();

  await mirar(page);
  await page.getByRole('button', { name: /184\.900\skm/ }).click();
  await d.getByLabel('¿Qué marca el cuentakilómetros?').fill('185300');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(hojaH).toContainText(/185\.300\skm/);
  await expect(page.getByText(/Faltan 9\.600\skm/)).toBeVisible();

  await mirar(page);
  await ir(page, 'Máquinas');
  await expect(renglon(page, /^Máquinas al/, 'Toyota Hilux')).toContainText(new RegExp(`185\\.300\\skmal ${hace(0)}.*Service.*Faltan 9\\.600\\skm`));

  // Y al hablar: el service cierra lo programado, y el viaje suma.
  await anotar(page, 'Le hice el service a la camioneta a los 186 mil km, 210 mil pesos');
  await expect(page.getByRole('article').first()).toContainText(/186\.000\skm · \$\s210\.000.*El próximo, a los 196\.000\skm/s);
  await anotar(page, 'Fuimos a Rosario con la Hilux, 1.240 km');
  await expect(page.getByRole('article').first()).toContainText(/\+1\.240\skm.*Fuimos a Rosario/s);
  await alDia(page);
  await expect.poll(async () => Number((await c.db.from('machines').select('hours').eq('category', 'Camioneta').single()).data!.hours)).toBe(187240);
});

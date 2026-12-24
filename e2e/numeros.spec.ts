import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { alDia, anotar, entrar, hace, ir } from './ayuda.ts';
import { campo } from './datos.ts';

test('los números coinciden con la base, también lo que no tiene máquina, y la planilla sale completa', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await anotar(page, 'Compré 5000 litros de gasoil para el tanque, 6.500.000 pesos');
  await alDia(page);
  await ir(page, 'Números');
  await page.getByRole('button', { name: 'Todo', exact: true }).click();
  const { data } = await c.db.from('events').select('cost,currency,liters,type,machine_id').neq('type', 'registro');
  expect(data!.filter((e) => !e.machine_id)).toMatchObject([{ cost: 6500000, liters: 5000 }]);
  const suma = (f: (e: NonNullable<typeof data>[number]) => number | null) => data!.reduce((a, e) => a + Number(f(e) ?? 0), 0);
  const es = (n: number) => n.toLocaleString('es-AR'), pesos = suma((e) => (e.currency === 'ARS' ? e.cost : 0));
  const tablero = page.locator('section', { has: page.getByRole('heading', { name: 'Gastado en total' }) });
  await expect(tablero.getByRole('heading')).toHaveText(new RegExp(`^Gastado en total del \\d\\d/\\d\\d/\\d{4} al ${hace(0)}$`));
  await expect(tablero.locator('p b')).toHaveText([`$ ${es(pesos)}`, `US$ ${es(suma((e) => (e.currency === 'USD' ? e.cost : 0)))}`]);
  await expect(tablero.locator('div', { hasText: 'Gasoil' }).locator('dd')).toHaveText(`${es(suma((e) => (e.type === 'comb' ? e.liters : 0)))} L`);

  // Las barras suman lo mismo que el total: lo que no tiene máquina está aparte, y tocándolo se completa.
  const barras = page.getByRole('figure', { name: 'Gasto por máquina, en pesos' });
  expect((await barras.locator('b').allTextContents()).reduce((a, t) => a + Number(t.replace(/\D/g, '')), 0)).toBe(pesos);
  await barras.getByRole('button', { name: /Sin máquina.*6\.500\.000/ }).click();
  await expect(page.getByRole('heading', { name: 'Falta completar' })).toBeVisible();
  await ir(page, 'Números');

  // Cada moneda por su lado.
  await page.getByRole('group', { name: 'Moneda' }).getByRole('button', { name: 'Dólares' }).click();
  await expect(page.getByRole('figure', { name: 'Gasto por mes, en dólares' })).toBeVisible();
  await expect(page.getByRole('row', { name: /New Holland CR 7\.90/ })).toContainText('US$ 1,');

  const baja = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  const texto = readFileSync(await (await baja).path(), 'utf8'), filas = texto.trim().split('\r\n');
  expect(texto.charCodeAt(0)).toBe(0xfeff);
  expect(filas[0]).toContain('Fecha;Hora;Máquina');
  // Cada rotura dice cuándo se arregló, cuánto llevó y con qué.
  const k = (x: string) => filas[0]!.split(';').indexOf(x), rota = filas.map((f) => f.split(';')).find((f) => f[k('Detalle')] === 'Se cortó la correa de la noria')!;
  expect([rota[0], rota[k('Se arregló o se hizo')], rota[k('Días que llevó')], rota[k('Con qué')]]).toEqual([hace(260), hace(258), '2', 'Correa nueva']);
  expect(filas).toHaveLength(data!.length + 1 + 5); // más el alta de cada máquina
});

/** Una camioneta que en el último mes anduvo mil kilómetros con 102 litros. */
async function camioneta(c: Awaited<ReturnType<typeof campo>>) {
  const machine_id = crypto.randomUUID(), at = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
  for (const r of [await c.db.from('machines').insert({ id: machine_id, org_id: c.org, category: 'Camioneta', brand: 'Toyota', model: 'Hilux', base_hours: 84900, hours: 84900, created_at: at(40) }),
    await c.db.from('events').insert([[20, 85300, 50], [5, 85900, 52]].map(([d, reading, liters]) => ({ id: crypto.randomUUID(), org_id: c.org, machine_id, type: 'comb', title: 'Carga de combustible', reading, liters, cost: 85000, currency: 'ARS', occurred_at: at(d!), created_at: at(d!) })))])
    if (r.error) throw r.error;
}

test('las horas y los kilómetros no se mezclan', async ({ page }) => {
  const c = await campo('Las Marías');
  await camioneta(c);
  await entrar(page, c.email);
  await ir(page, 'Números');
  await expect(page.locator('.total')).toContainText(/Combustible[\d.]+\sLHoras y km[\d.,]+\sh1\.000\skmFallas\d/);
  const tractores = page.getByRole('table', { name: 'Máquina por máquina' }), camionetas = page.getByRole('table', { name: 'Camioneta' });
  await expect(tractores.getByRole('row', { name: /John Deere 6155M/ })).toBeVisible();
  await expect(tractores.getByRole('row', { name: /Toyota Hilux/ })).toHaveCount(0);
  await expect(camionetas.getByRole('row', { name: /Toyota Hilux/ })).toContainText(/\$\s17010,21\.000/); // $ 170 por kilómetro, 10,2 litros cada 100, 1.000 km
  await expect(camionetas.getByRole('columnheader')).toContainText(['Camioneta', 'Costo/km', 'L/100 km', 'Km']);

  const baja = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  const filas = readFileSync(await (await baja).path(), 'utf8').trim().split('\r\n').map((f) => f.split(';')), k = filas[0]!.indexOf('Cuentakilómetros');
  expect(filas.filter((f) => f[k]).slice(1).map((f) => [f[2], f[k]])).toEqual([['Toyota Hilux', '85300'], ['Toyota Hilux', '85900']]);
});

test('los números entran enteros en cualquier pantalla, sin nada colgado ni encimado', async ({ page }) => {
  const c = await campo('Las Marías');
  await camioneta(c);
  await entrar(page, c.email);
  await ir(page, 'Números');
  for (const width of [320, 360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole('table').last()).toBeVisible();
    expect(await page.evaluate(() => {
      const cajas = (q: string) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()), renglones = (q: string) => new Set(cajas(q).map((r) => Math.round(r.top))).size;
      const letras = (q: string) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); });
      const meses = letras('.cols-p small'), [tarjeta] = cajas('.by .pl'), [tabla] = cajas('.by .pl table');
      return {
        corrida: document.documentElement.scrollWidth - innerWidth, periodos: renglones('[aria-label="Período"] button'), datos: renglones('.total .facts > div'),
        encimados: meses.filter((r, i) => i && r.left < meses[i - 1]!.right + 2).length, escala: letras('.cols-y span').filter((r) => r.height > 20).length, tabla: tabla!.right <= tarjeta!.right,
      };
    }), `a ${width}`).toEqual({ corrida: 0, periodos: 1, datos: 1, encimados: 0, escala: 0, tabla: true });
  }
});

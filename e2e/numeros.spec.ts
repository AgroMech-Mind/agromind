import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { alDia, anotar, entrar, ir } from './ayuda.ts';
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
  expect(filas).toHaveLength(data!.length + 1 + 5); // más el alta de cada máquina
});

test('los números entran enteros en cualquier pantalla, sin nada colgado ni encimado', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await ir(page, 'Números');
  for (const width of [320, 360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole('table').last()).toBeVisible();
    expect(await page.evaluate(() => {
      const cajas = (q: string) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()), renglones = (q: string) => new Set(cajas(q).map((r) => Math.round(r.top))).size;
      const letras = (q: string) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).visibility === 'visible').map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); });
      const meses = letras('.cols-p small'), [tarjeta] = cajas('.table'), [tabla] = cajas('.table table');
      return {
        corrida: document.documentElement.scrollWidth - innerWidth, periodos: renglones('[aria-label="Período"] button'), datos: renglones('.total .facts > div'),
        encimados: meses.filter((r, i) => i && r.left < meses[i - 1]!.right + 2).length, escala: letras('.cols-y span').filter((r) => r.height > 20).length, tabla: tabla!.right <= tarjeta!.right - 16,
      };
    }), `a ${width}`).toEqual({ corrida: 0, periodos: 1, datos: 1, encimados: 0, escala: 0, tabla: true });
  }
});

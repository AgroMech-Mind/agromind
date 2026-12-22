import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { entrar, ir } from './ayuda.ts';
import { campo } from './datos.ts';

test('los números coinciden con la base y la planilla sale completa', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await ir(page, 'Números');
  await page.getByRole('button', { name: 'Todo', exact: true }).click();
  const { data } = await c.db.from('events').select('cost,currency,liters,type').neq('type', 'registro');
  const suma = (f: (e: NonNullable<typeof data>[number]) => number | null) => data!.reduce((a, e) => a + Number(f(e) ?? 0), 0);
  const es = (n: number) => n.toLocaleString('es-AR');
  const mosaico = (nombre: string) => page.locator('.tiles div', { hasText: nombre }).locator('dd');
  await expect(mosaico('Gastado en pesos')).toHaveText(`$ ${es(suma((e) => (e.currency === 'ARS' ? e.cost : 0)))}`);
  await expect(mosaico('Gastado en dólares')).toHaveText(`US$ ${es(suma((e) => (e.currency === 'USD' ? e.cost : 0)))}`);
  await expect(mosaico('Gasoil')).toHaveText(`${es(suma((e) => (e.type === 'comb' ? e.liters : 0)))} L`);

  const baja = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  const texto = readFileSync(await (await baja).path(), 'utf8'), filas = texto.trim().split('\r\n');
  expect(texto.charCodeAt(0)).toBe(0xfeff);
  expect(filas[0]).toContain('Fecha;Hora;Máquina');
  expect(filas).toHaveLength(data!.length + 1 + 5); // más el alta de cada máquina
});

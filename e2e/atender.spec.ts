import { expect, test } from '@playwright/test';
import { alDia, anotar, dobleToque, entrar, ir } from './ayuda.ts';
import { campo } from './datos.ts';

test('una falla se resuelve con un toque y se le suma el costo', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'Al Rojo se le rompió la correa del alternador');
  await ir(page, 'Atender');
  await page.getByRole('button', { name: 'Resuelta' }).click();
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
  await page.getByRole('button', { name: /costo/i }).click();
  await page.getByRole('dialog').getByLabel('Costo').fill('45.000');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await alDia(page);
  await expect.poll(async () => (await c.db.from('events').select('type,cost,resolves_id').eq('type', 'mant')).data).toMatchObject([{ cost: 45000, resolves_id: expect.any(String) }]);
});

test('un doble toque resuelve una sola falla, aunque la siguiente suba a ese lugar', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'El Rojo no arranca');
  await anotar(page, 'El 6155 pierde aceite');
  await ir(page, 'Atender');
  const resuelta = page.getByRole('button', { name: 'Resuelta' });
  await expect(resuelta).toHaveCount(2);
  await dobleToque(page, resuelta.first());
  await expect(resuelta).toHaveCount(1);
  await alDia(page);
  expect((await c.db.from('events').select('resolves_id').not('resolves_id', 'is', null)).data).toHaveLength(1);
  // Con calma, la otra se resuelve igual que siempre.
  await resuelta.click();
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
});

test('contar el arreglo cierra la falla sola', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'Al Rojo se le rompió la correa del alternador');
  await anotar(page, 'Le cambié la correa del alternador al Rojo, 45 mil pesos');
  await expect(page.getByRole('article').first().getByText(/Resuelve «.*correa del alternador/)).toBeVisible();
  await ir(page, 'Atender');
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
});

test('se programa un service, avisa cuando se acerca y se cumple hablando', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await page.goto(`/app/#/maquinas/${c.deere.id}`);
  await page.getByRole('button', { name: 'Programar' }).click();
  const d = page.getByRole('dialog');
  await d.getByRole('button', { name: 'Service (aceite y filtros)' }).click();
  await expect(d.getByText('El próximo, a las 4.350')).toBeVisible();
  await d.getByRole('button', { name: 'Guardar' }).click();

  await ir(page, 'Registrar');
  await anotar(page, 'El 6155 tiene 4310 horas');
  await ir(page, 'Atender');
  await expect(page.getByText(/Faltan 40/)).toBeVisible();

  await ir(page, 'Registrar');
  await anotar(page, 'Le hice el service al 6155, 4340 horas');
  await expect(page.getByRole('article').first().getByText(/Cumple «Service.*El próximo, a las 4\.590/)).toBeVisible();
  await ir(page, 'Atender');
  await expect(page.getByRole('heading', { name: 'Más adelante' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mantenimiento' })).toBeHidden();
});

import { expect, test } from '@playwright/test';
import { alDia, anotar, entrar, FOTO, instalada, ir } from './ayuda.ts';
import { campo } from './datos.ts';

test('sin señal abre, anota con foto y no pierde nada; cuando vuelve la señal, sube solo', async ({ page, context }) => {
  const c = await campo('La Loma', { historia: false });
  await entrar(page, c.email);
  await alDia(page);
  await instalada(page);

  await context.setOffline(true);
  await page.reload();
  await page.getByLabel(/Elegir de la galería/).locator('input').setInputFiles(FOTO);
  await expect(page.getByAltText('Foto para guardar')).toBeVisible();
  await anotar(page, 'El Rojo no arranca');
  await anotar(page, 'Cargué 200 litros de gasoil al 6155');
  await expect(page.getByText(/Sin señal · \d por enviar/)).toBeVisible();

  // Se cierra y se vuelve a abrir, todavía sin señal.
  await page.reload();
  await expect(page.getByRole('button', { name: /No arranca/ })).toBeVisible();
  await ir(page, 'Atender');
  await expect(page.getByRole('article').filter({ hasText: /No arranca.*El Rojo.*hoy · 1 foto/ })).toBeVisible();
  expect((await c.db.from('events').select('id').neq('type', 'registro')).data).toHaveLength(0);

  await context.setOffline(false);
  await alDia(page);
  const { data } = await c.db.from('events').select('title,type,machine_id,entry_id').neq('type', 'registro').order('created_at');
  expect(data).toMatchObject([{ title: 'No arranca', type: 'falla', machine_id: c.rojo.id }, { title: 'Cargué 200 litros de gasoil', type: 'comb', machine_id: c.deere.id }]);
  const entry = (await c.db.from('entries').select('photos').eq('id', data![0]!.entry_id).single()).data!;
  expect((await c.db.storage.from('fotos').download(entry.photos[0])).data!.size).toBeGreaterThan(0);
});

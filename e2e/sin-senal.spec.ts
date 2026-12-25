import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { abrir } from '../tests/unidad/excel.ts';
import { alDia, anotar, entrar, FOTO, hace, inicio, instalada, ir, renglon } from './ayuda.ts';
import { campo } from './datos.ts';

test('sin señal abre, anota con foto y no pierde nada; cuando vuelve la señal, sube solo', async ({ page, context }) => {
  const c = await campo('La Loma', { historia: false });
  await entrar(page, c.email);
  await alDia(page);
  await instalada(page);

  await context.setOffline(true);
  await page.reload();
  await expect(inicio(page)).toBeVisible();
  await expect(renglon(page, /^Máquinas al/, 'El Rojo')).toContainText('Operativa');
  await ir(page, 'Registrar');
  await page.getByLabel(/Elegir de la galería/).locator('input').setInputFiles(FOTO);
  await expect(page.getByAltText('Foto para guardar')).toBeVisible();
  await anotar(page, 'El Rojo no arranca');
  await anotar(page, 'Cargué 200 litros de gasoil al 6155');
  await expect(page.getByText(/Sin señal · \d por enviar/)).toBeVisible();

  // Se cierra y se vuelve a abrir, todavía sin señal.
  await page.reload();
  await expect(page.getByRole('button', { name: /No arranca/ })).toBeVisible();
  await ir(page, 'Atender');
  await expect(renglon(page, 'Fallas sin arreglar', 'No arranca')).toContainText(new RegExp(`${hace(0)}hoy.*El Rojo.*1 foto`));
  await ir(page, 'Máquinas');
  await expect(renglon(page, /^Máquinas al/, 'El Rojo')).toContainText(`Falla críticaNo arrancadesde ${hace(0)}`);
  // El Excel se arma en el teléfono, así que también se baja, con lo recién anotado.
  const baja = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect(abrir(readFileSync(await (await baja).path())).find((h) => h.nombre === 'El Rojo')!.filas[0]).toMatchObject({ Fecha: hace(0), 'Qué pasó': 'No arranca', 'Se arregló o se hizo': 'Sin arreglar' });
  expect((await c.db.from('events').select('id').neq('type', 'registro')).data).toHaveLength(0);

  await context.setOffline(false);
  await alDia(page);
  const { data } = await c.db.from('events').select('title,type,machine_id,entry_id').neq('type', 'registro').order('created_at');
  expect(data).toMatchObject([{ title: 'No arranca', type: 'falla', machine_id: c.rojo.id }, { title: 'Cargué 200 litros de gasoil', type: 'comb', machine_id: c.deere.id }]);
  const entry = (await c.db.from('entries').select('photos').eq('id', data![0]!.entry_id).single()).data!;
  expect((await c.db.storage.from('fotos').download(entry.photos[0])).data!.size).toBeGreaterThan(0);
});

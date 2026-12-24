import { expect, test } from '@playwright/test';
import { alDia, anotar, entrar, FOTO, ir } from './ayuda.ts';
import { campo } from './datos.ts';

// La IA la hace tests/claude-falso.mjs, a través de la función real.

test('lo dudoso se guarda al toque y la IA lo completa después', async ({ page }) => {
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'la del flaco quedó tirada en el lote 8');
  const tarjeta = page.locator('article.saved');
  await expect(tarjeta).toContainText('John Deere 6155M');
  await expect(tarjeta).toContainText('Quedó tirada en el lote 8');
  await expect(tarjeta).toContainText(/crítica/i);
  await expect(tarjeta).toContainText('«la del flaco quedó tirada en el lote 8»');
  await alDia(page);
  await expect.poll(async () => (await c.db.from('events').select('type, reader, machine_id').is('voided_at', null).not('entry_id', 'is', null)).data)
    .toEqual([{ type: 'falla', reader: 'ia', machine_id: c.deere.id }]);
  await tarjeta.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByText('Registro anulado')).toBeVisible();
});

test('la foto del horómetro actualiza las horas de la máquina', async ({ page }) => {
  const c = await campo('Los Álamos', { historia: false });
  await entrar(page, c.email);
  await ir(page, 'Registrar');
  await page.getByRole('button', { name: 'El Rojo', exact: true }).click();
  await page.getByLabel(/Elegir de la galería/).locator('input').setInputFiles(FOTO);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.locator('article.saved')).toContainText('El Rojo');
  await expect.poll(async () => (await c.db.from('events').select('type, reading, reader, machine_id').is('voided_at', null).not('entry_id', 'is', null)).data)
    .toEqual([{ type: 'horas', reading: 5012, reader: 'ia', machine_id: c.rojo.id }]);
});

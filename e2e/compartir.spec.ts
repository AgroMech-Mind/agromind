import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { alDia, entrar, FOTO, hoja, instalada, renglon } from './ayuda.ts';
import { campo } from './datos.ts';

test('un mensaje con foto compartido desde WhatsApp queda en el historial y se ve en otro teléfono', async ({ page, browser }) => {
  const c = await campo('Santa Rita', { historia: false });
  await entrar(page, c.email);
  await instalada(page);
  // Lo mismo que hace Android al compartir: un formulario enviado a la app.
  await page.evaluate((foto) => {
    const f = document.createElement('form');
    f.method = 'POST'; f.enctype = 'multipart/form-data'; f.action = './compartir';
    const t = document.createElement('input'); t.name = 'text'; t.value = 'Jefe el 6155 pierde líquido hidráulico'; f.append(t);
    const i = document.createElement('input'); i.type = 'file'; i.name = 'fotos';
    const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(foto), (x) => x.charCodeAt(0))], 'foto.png', { type: 'image/png' })); i.files = d.files; f.append(i);
    document.body.append(f); f.submit();
  }, readFileSync(FOTO).toString('base64'));
  await expect(page.getByLabel('Contá qué pasó')).toHaveValue('Jefe el 6155 pierde líquido hidráulico');
  await expect(page.getByAltText('Foto para guardar')).toBeVisible();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Guardado', { exact: true })).toBeVisible();
  await alDia(page);
  expect((await c.db.from('entries').select('source,photos').neq('text', '')).data).toMatchObject([{ source: 'compartido', photos: [expect.stringContaining(c.org)] }]);

  const otro = await browser.newContext(), p2 = await otro.newPage();
  await entrar(p2, c.email);
  await hoja(p2, 'John Deere 6155M').click();
  await expect(renglon(p2, 'Historial de John Deere 6155M', /líquido hidráulico/)).toContainText('1 foto');
  await p2.getByRole('table', { name: /^Historial/ }).getByRole('button', { name: /líquido hidráulico/ }).click();
  await expect(p2.getByRole('dialog').getByAltText('Foto del registro')).toBeVisible();
  await otro.close();
});

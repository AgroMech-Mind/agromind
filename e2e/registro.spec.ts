import { expect, test } from '@playwright/test';
import { alDia, anotar, caja, dobleToque, elegir, entrar, guardadoEl, guardar, hace, ir, mirar, renglon, trabar } from './ayuda.ts';
import { campo } from './datos.ts';

let c: Awaited<ReturnType<typeof campo>>;
test.beforeEach(async ({ page }) => { c = await campo('El Trébol', { historia: false }); await entrar(page, c.email); await ir(page, 'Registrar'); });
const guardados = async () => (await c.db.from('events').select('*').neq('type', 'registro').is('voided_at', null).order('created_at')).data!;

test('si falta la máquina, se guarda igual y se completa con un toque', async ({ page }) => {
  await anotar(page, 'no arranca');
  const t = page.getByRole('article').first();
  await expect(t.getByText('Falta la máquina')).toBeVisible();
  await expect(t.getByText('¿Qué máquina es?')).toHaveCSS('border-top-width', '0px'); // una pregunta, no un campo para escribir
  await t.getByRole('button', { name: 'El Rojo' }).click();
  await expect(t.getByText('Falta la máquina')).toBeHidden();
  await alDia(page);
  expect(await guardados()).toMatchObject([{ machine_id: c.rojo.id, type: 'falla', severity: 3 }]);
});

test('entre dos tractores se elige cuál con un toque, y el título no lo repite', async ({ page }) => {
  await anotar(page, 'cambio de correa del tractor');
  const t = page.getByRole('article').first();
  await expect(t.getByText('Cambio de correa del tractor', { exact: true })).toBeVisible();
  await expect(t.locator('.ask').getByRole('button')).toHaveText([/6155M/, /El Rojo/]); // los tractores, no las cinco máquinas
  await t.getByRole('button', { name: 'El Rojo' }).click();
  await expect(t.getByText('Cambio de correa', { exact: true })).toBeVisible();
  await alDia(page);
  expect(await guardados()).toMatchObject([{ machine_id: c.rojo.id, type: 'mant', title: 'Cambio de correa', doubt: false }]);
});

test('deshacer y recuperar', async ({ page }) => {
  await anotar(page, 'El Rojo pinchó una rueda');
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(page.getByText('Registro anulado')).toBeVisible();
  await alDia(page);
  expect(await guardados()).toHaveLength(0);
  await mirar(page);
  await page.getByRole('button', { name: 'Recuperar' }).click();
  await alDia(page);
  await expect.poll(async () => (await guardados()).length).toBe(1);
});

test('una lectura imposible no cambia las horas hasta que se confirma', async ({ page }) => {
  await anotar(page, 'El 6155 pierde agua, 48300 horas');
  const t = page.getByRole('article').first();
  await expect(t.getByText(/es un salto muy grande/)).toBeVisible();
  await t.getByRole('button', { name: 'Corregir el número' }).click();
  await page.getByRole('dialog').getByLabel('Horómetro').fill('4130');
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
  await expect(t.getByText(/es un salto muy grande/)).toBeHidden();
  await ir(page, 'Máquinas');
  await expect(renglon(page, /^Máquinas al/, 'John Deere 6155M')).toContainText('4.130\u00a0h');
  await alDia(page);
  await expect.poll(async () => Number((await c.db.from('machines').select('hours').eq('id', c.deere.id).single()).data!.hours)).toBe(4130);
});

test('en una camioneta, «95 mil» puede ser plata o kilómetros: se pregunta con dos botones', async ({ page }) => {
  const hilux = crypto.randomUUID();
  await c.db.from('machines').insert({ id: hilux, org_id: c.org, category: 'Camioneta', brand: 'Toyota', model: 'Hilux', base_hours: 84900, hours: 84900, created_at: new Date(Date.now() - 864e5).toISOString() });
  await page.reload();
  await expect(page.getByRole('button', { name: /Toyota Hilux/ })).toBeVisible();
  await caja(page).fill('Le cambié la batería a la Hilux, 95 mil');
  await expect(page.getByText(/¿95\.000 pesos o kilómetros\?/)).toBeVisible(); // antes de guardar ya se ve
  await guardar(page).click();
  const t = page.getByRole('article').first();
  await expect(t.getByText('¿95.000 son pesos o kilómetros?')).toBeVisible();
  await t.getByRole('button', { name: 'Pesos' }).click();
  await expect(t.getByText(/\$\s95\.000/)).toBeVisible();
  await expect(t.getByText('Le cambié la batería', { exact: true })).toBeVisible();
  await expect(t.getByText('¿95.000 son pesos o kilómetros?')).toBeHidden();

  // «Hilux 60»: litros o kilómetros.
  await anotar(page, 'Hilux 60');
  await t.getByRole('button', { name: 'Kilómetros' }).click();
  await expect(t.getByText(/\+60\skm/)).toBeVisible();

  // Lo que marca, puesto donde va lo que anduvo: avisa antes de guardar.
  await mirar(page);
  await t.getByRole('button', { name: 'Corregir' }).click();
  const hoja = page.getByRole('dialog');
  await hoja.getByLabel('Kilómetros recorridos').fill('85200');
  await hoja.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(/85\.200\skm es mucho para un solo registro/)).toBeVisible();
  // Y si era de otra máquina, los kilómetros no pasan como horas.
  await hoja.getByLabel('Máquina').selectOption(c.deere.id);
  await expect(hoja.getByLabel('Horas trabajadas')).toHaveValue('');
  await hoja.getByLabel('Máquina').selectOption(hilux);
  await expect(hoja.getByLabel('Kilómetros recorridos')).toHaveValue('60');
  await hoja.getByRole('button', { name: 'Cerrar' }).click();
  await alDia(page);
  const e = (await guardados()).map((x) => [x.type, x.title, Number(x.cost), Number(x.worked), x.liters, x.doubt]);
  expect(e).toHaveLength(2);
  expect(e).toEqual(expect.arrayContaining([['mant', 'Le cambié la batería', 95000, 0, null, false], ['horas', 'Hilux 60', 0, 60, null, false]]));
});

test('varias cosas en una frase', async ({ page }) => {
  await anotar(page, 'Engrasé el 6155 y al Rojo le cargué 150 litros de gasoil');
  const t = page.getByRole('article').first();
  await expect(t.getByText('John Deere 6155M')).toBeVisible();
  await expect(t.getByText('150 L', { exact: true })).toBeVisible();
  await alDia(page);
  const e = await guardados();
  expect(e.map((x) => [x.machine_id, x.type])).toEqual(expect.arrayContaining([[c.deere.id, 'mant'], [c.rojo.id, 'comb']]));
});

test('en el apuro: varias máquinas y la plata sin decir «pesos»', async ({ page }) => {
  await anotar(page, 'cargué 180 litros al 6155, 200 al Rojo');
  const t = page.getByRole('article').first();
  for (const litros of ['180 L', '200 L']) await expect(t.getByText(litros, { exact: true })).toBeVisible();
  await anotar(page, 'cambié filtros al 6155 180 mil');
  await expect(page.getByRole('article').first().getByText('$ 180.000')).toBeVisible();
  await alDia(page);
  const e = (await guardados()).map((x) => [x.machine_id, x.type, Number(x.liters), Number(x.cost), x.doubt]);
  expect(e).toHaveLength(3);
  expect(e).toEqual(expect.arrayContaining([[c.deere.id, 'comb', 180, 0, false], [c.rojo.id, 'comb', 200, 0, false], [c.deere.id, 'mant', 0, 180000, false]]));
});

test('dictado sin comas: cada falla va a su máquina', async ({ page }) => {
  await anotar(page, 'el 6155 pierde aceite el Rojo no arranca');
  const t = page.getByRole('article').first();
  for (const x of ['Pierde aceite', 'No arranca']) await expect(t.getByText(x, { exact: true })).toBeVisible();
  await alDia(page);
  const e = (await guardados()).map((x) => [x.machine_id, x.type, x.title, x.severity]);
  expect(e).toHaveLength(2);
  expect(e).toEqual(expect.arrayContaining([[c.deere.id, 'falla', 'Pierde aceite', 2], [c.rojo.id, 'falla', 'No arranca', 3]]));
});

test('dos toques: la máquina y lo que pasó', async ({ page }) => {
  await page.getByRole('group', { name: 'Elegí la máquina' }).getByRole('button', { name: 'New Holland CR 7.90' }).click();
  await page.getByRole('button', { name: 'Levanta temperatura' }).click();
  await expect(page.getByRole('article').first().getByText('Falla crítica')).toBeVisible();
  await alDia(page);
  expect(await guardados()).toMatchObject([{ machine_id: c.cosechadora.id, title: 'Levanta temperatura', reader: 'persona' }]);
});

test('lo que se estaba escribiendo no se pierde al cambiar de pantalla ni al cerrar', async ({ page }) => {
  await page.getByLabel('Contá qué pasó').fill('El 6155 hace un ruido');
  await ir(page, 'Máquinas'); await ir(page, 'Registrar');
  await expect(page.getByLabel('Contá qué pasó')).toHaveValue('El 6155 hace un ruido');
  await page.reload();
  await expect(page.getByLabel('Contá qué pasó')).toHaveValue('El 6155 hace un ruido');
});

test('un doble toque en «Guardar» anota una sola vez y no prende el micrófono', async ({ page }) => {
  await page.evaluate(() => { const w = window as unknown as { webkitSpeechRecognition: { prototype: { start(): void } }; escuchó: number }; w.escuchó = 0; w.webkitSpeechRecognition.prototype.start = () => { w.escuchó++; }; });
  for (const [i, pausa] of [0, 120, 300].entries()) {
    await caja(page).fill(`El Rojo pierde aceite ${'otra vez '.repeat(i)}`);
    await dobleToque(page, guardar(page), { pausa, alto: 0.2 }); // ahí arriba, al guardar, queda «Hablar»
    await expect(caja(page)).toHaveValue('');
    await alDia(page);
    expect(await guardados(), `con ${pausa} ms entre toques`).toHaveLength(i + 1);
    expect(await page.evaluate(() => (window as unknown as { escuchó: number }).escuchó), `con ${pausa} ms entre toques`).toBe(0);
  }
});

test('con el teléfono lento, insistir no anota dos veces, y cerrar no pierde lo escrito', async ({ page }) => {
  const soltar = await trabar(page);
  await caja(page).fill('El Rojo no arranca ');
  for (let i = 0; i < 3; i++) { await guardar(page).click(); await page.waitForTimeout(450); }
  await soltar();
  await expect(caja(page)).toHaveValue('');
  await alDia(page);
  expect(await guardados()).toHaveLength(1);

  await trabar(page);
  await caja(page).fill('El 6155 pierde aceite');
  await guardar(page).click();
  await page.reload();
  await expect(caja(page)).toHaveValue('El 6155 pierde aceite');
  await guardar(page).click();
  await expect(caja(page)).toHaveValue('');
  await alDia(page);
  expect(await guardados()).toHaveLength(2);
});

test('si fue otro día, alcanza con decirlo; y si no se dijo, se toca la fecha', async ({ page }) => {
  const cuando = page.getByLabel('¿Cuándo pasó?'), t = page.getByRole('article').first();
  await expect(page.locator('.cap-d')).toContainText(`Hoy, ${hace(0)}`);
  await caja(page).fill('Ayer al Rojo se le rompió la correa del alternador');
  await expect(cuando).toHaveValue(elegir(1)); // antes de guardar ya se ve
  await guardar(page).click();
  await expect(t).toContainText(`${hace(1)} (ayer)`);
  await expect(t.getByText('Se le rompió la correa del alternador', { exact: true })).toBeVisible(); // la fecha va en su lugar, no en el título

  await caja(page).fill('El 6155 pierde aceite');
  await expect(cuando).toHaveValue(elegir(0));
  await cuando.fill(elegir(5));
  await guardar(page).click();
  await expect(t).toContainText(`${hace(5)} (hace 5 días)`);
  await expect(cuando).toHaveValue(elegir(0)); // el siguiente vuelve a ser de hoy
  await alDia(page);
  expect((await guardados()).map((e) => [e.title, guardadoEl(e.occurred_at), guardadoEl(e.created_at)])).toEqual([['Se le rompió la correa del alternador', hace(1), hace(0)], ['Pierde aceite', hace(5), hace(0)]]);
});

test('la rotura un día y el arreglo otro, contados de una: dos registros, cada uno con su fecha', async ({ page }) => {
  const dia = (n: number) => hace(n).slice(0, 5);
  await caja(page).fill(`Al Rojo se le rompió la correa el ${dia(6)} y la cambiamos el ${dia(2)}, 95 mil pesos`);
  await expect(page.getByRole('list', { name: 'Lo que entendí' }).getByRole('listitem')).toHaveText([new RegExp(`El Rojo.*${hace(6)}`), new RegExp(`El Rojo.*\\$\\s95\\.000.*${hace(2)}.*arregla una falla`)]);
  await guardar(page).click();
  const t = page.getByRole('article').first();
  for (const x of [`${hace(6)} (hace 6 días)`, `${hace(2)} (hace 2 días)`, `Arregla «Se le rompió la correa», del ${hace(6)}`]) await expect(t).toContainText(x);
  await alDia(page);
  const e = (await guardados()).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  expect(e.map((x) => [x.type, x.machine_id, x.cost, guardadoEl(x.occurred_at)])).toEqual([['falla', c.rojo.id, null, hace(6)], ['mant', c.rojo.id, 95000, hace(2)]]);
  expect(e[1].resolves_id).toBe(e[0].id);
  await ir(page, 'Máquinas');
  await expect(renglon(page, /^Máquinas al/, 'El Rojo')).toContainText('Operativa');
});

test('si no se sabe si el trabajo arregló la falla, se pregunta con su fecha', async ({ page }) => {
  await anotar(page, `El 6155 perdía aceite el ${hace(4).slice(0, 5)} y ayer le cambiamos el retén`);
  const t = page.getByRole('article').first();
  await expect(t.getByText(new RegExp(`¿Quedó arreglada «Perdía aceite», del ${hace(4)}\\?`))).toBeVisible();
  await t.getByRole('button', { name: 'Sí, arreglada' }).click();
  await expect(t).toContainText(`Arregla «Perdía aceite», del ${hace(4)}`);
  await ir(page, 'Atender');
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
});

test('corregir y sumar el costo', async ({ page }) => {
  await anotar(page, 'Le cambié la batería al 6155');
  await page.getByRole('button', { name: 'Agregar costo' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Costo').fill('180.000');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('article').first().getByText('$ 180.000')).toBeVisible();
  await alDia(page);
  await expect.poll(async () => (await guardados())[0]).toMatchObject({ type: 'mant', cost: 180000, title: 'Le cambié la batería' });
});

test('«Guardar» entra en su botón en un teléfono angosto', async ({ page }) => {
  const seSale = () => page.getByRole('button', { name: 'Guardar', exact: true }).evaluate((b) => b.scrollWidth - b.clientWidth);
  await page.getByLabel('Contá qué pasó').fill('El Rojo no arranca');
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await seSale(), `con ${width} de ancho`).toBe(0);
  }
  await expect(page.getByLabel('Foto', { exact: true })).toBeAttached(); // sin el texto a la vista, sigue teniendo nombre
});

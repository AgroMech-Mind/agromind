import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { abrir } from '../tests/unidad/excel.ts';
import { alDia, elegir, entrar, guardadoEl, hace, hoja, mirar, renglon } from './ayuda.ts';
import { campo } from './datos.ts';

const qué = (page: Page) => page.getByRole('group', { name: 'Qué ver' });
const es = (n: number) => n.toLocaleString('es-AR');

test('el historial va por tema y por mes, con los totales de cada uno', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await hoja(page, 'John Deere 6155M').click();
  const { data } = await c.db.from('events').select('type,reading,liters,cost').eq('machine_id', c.deere.id), son = (t: string) => data!.filter((e) => e.type === t);
  // Cada tema dice cuántos registros tiene; los que no tienen nada, como las notas, no aparecen.
  await expect(qué(page).getByRole('button')).toHaveText([`Todo ${data!.length}`, `Roturas ${son('falla').length}`, `Arreglos y services ${son('mant').length}`, `Combustible ${son('comb').length}`, `Horas ${data!.filter((e) => e.reading != null).length}`]);

  const planilla = page.getByRole('table', { name: 'Historial de John Deere 6155M' }), fechas = planilla.locator('tr.row td.date');
  await expect(planilla).toBeVisible();
  // Lo último a la vista y lo viejo plegado, para llegar a cualquier mes sin deslizar de más.
  const abiertas = await fechas.count(), meses = planilla.locator('.grp button');
  expect(abiertas).toBeLessThan(data!.length / 2);
  await expect(meses.first()).toHaveAttribute('aria-expanded', 'true');
  await expect(meses.last()).toHaveAttribute('aria-expanded', 'false');
  await meses.last().click();
  await expect(planilla.getByRole('row', { name: /Cargada en Mechagro/ })).toBeVisible();
  await page.getByRole('button', { name: `Abrir todo (${data!.length} registros)` }).click();
  await expect(fechas).toHaveCount(data!.length);
  // Todas con día, mes y año, de la más nueva a la más vieja.
  const dias = (await fechas.allInnerTexts()).map((x) => /^\d\d\/\d\d\/\d{4}/.exec(x)?.[0]);
  expect(dias.filter((x) => !x)).toEqual([]);
  const orden = dias.map((x) => x!.split('/').reverse().join('-'));
  expect(orden).toEqual([...orden].sort().reverse());

  await mirar(page);
  await qué(page).getByRole('button', { name: /^Combustible/ }).click();
  const total = page.getByRole('table', { name: 'Combustible de John Deere 6155M' }).locator('.tot'), suma = (k: 'liters' | 'cost') => son('comb').reduce((a, e) => a + Number(e[k]), 0);
  await expect(total).toContainText(`${son('comb').length} registros`);
  await expect(total).toContainText(es(suma('liters')));
  await expect(total).toContainText(`$\u00a0${es(suma('cost'))}`);
});

test('cada rotura dice cuándo fue, cuándo se arregló, con qué y cuánto llevó', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await hoja(page, /^New Holland/).click();
  await qué(page).getByRole('button', { name: /^Roturas/ }).click();
  const de = (dice: string) => renglon(page, 'Roturas de New Holland CR 7.90', dice);
  for (const x of [hace(260), 'Crítica', 'Correa nueva', 'US$\u00a01.150', `${hace(258)}2 días`]) await expect(de('Se cortó la correa de la noria')).toContainText(x);
  for (const x of [hace(1), 'Crítica', 'Sin arreglar1 día']) await expect(de('Levanta temperatura')).toContainText(x);

  // En la computadora, cada cosa tiene su columna.
  await page.setViewportSize({ width: 1280, height: 860 });
  await expect(page.getByRole('table', { name: /^Roturas de/ }).getByRole('columnheader')).toHaveText(['Se rompió', 'Qué se rompió', 'Gravedad', 'Se arregló', 'Qué se le hizo', 'Costo']);
  await expect(de('Se cortó la correa de la noria').getByRole('cell')).toHaveText([new RegExp(`^${hace(260)}`), 'Se cortó la correa de la noria', 'Crítica', `${hace(258)}2 días`, 'Correa nueva', 'US$\u00a01.150']);
  // Y desde la rotura se abre su arreglo.
  await page.getByRole('button', { name: 'Correa nueva' }).click();
  await expect(page.getByRole('dialog').getByLabel('Se hizo el')).toHaveValue(elegir(258));
});

test('se busca por lo que pasó o por la fecha', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await hoja(page, 'John Deere 6155M').click();
  const buscar = page.getByLabel('Buscar en el historial'), filas = page.getByRole('table', { name: /^Historial/ }).locator('tr.row');
  await buscar.fill('bateria');
  await expect(filas).toHaveCount(2); // la batería nueva, y la rotura que arregló
  await expect(filas.nth(0)).toContainText(new RegExp(`${hace(178)}.*Batería nueva.*Arregla: No arranca \\(${hace(180)}\\)`));
  await expect(filas.nth(1)).toContainText(new RegExp(`${hace(180)}.*No arranca.*Arreglada el ${hace(178)} · 2 días`));
  await buscar.fill(hace(180));
  await expect(filas.filter({ hasText: 'Arreglada el' })).toHaveCount(1);
  for (const x of await filas.locator('td.date').allInnerTexts()) expect(x).toContain(hace(180));
  await buscar.fill('esto no está');
  await expect(page.getByText('No hay nada que diga «esto no está».')).toBeVisible();
});

test('lo de antes se carga a mano en su hoja: la rotura y el arreglo, cada uno con su fecha', async ({ page }) => {
  const c = await campo('Las Marías', { historia: false });
  await entrar(page, c.email);
  await hoja(page, 'John Deere 6155M').click();
  await page.getByRole('button', { name: 'Cargar', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Cargar en John Deere 6155M' });
  await d.getByLabel('Se rompió el').fill(elegir(20));
  await d.getByLabel('¿Qué se rompió?').fill('Se rompió la bomba de agua');
  await d.getByRole('button', { name: 'Alta' }).click();
  await d.getByRole('button', { name: 'Sí, ya se arregló' }).click();
  await expect(d.getByLabel('Se arregló el')).toHaveAttribute('min', elegir(20));
  await d.getByLabel('Se arregló el').fill(elegir(17));
  await d.getByLabel('¿Qué se le hizo?').fill('Bomba nueva');
  await d.getByLabel('¿Cuánto costó arreglarla?').fill('380.000');
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(`Anotado el ${hace(20)}`)).toBeVisible();
  const planilla = 'Historial de John Deere 6155M';
  await expect(renglon(page, planilla, 'Arreglada el')).toContainText(new RegExp(`${hace(20)}.*Arreglada el ${hace(17)} · 3 días`));
  await expect(renglon(page, planilla, 'Bomba nueva')).toContainText(new RegExp(`${hace(17)}.*Arregla: Se rompió la bomba de agua \\(${hace(20)}\\).*\\$\\s380\\.000`));
  await expect(page.locator('.who')).toContainText('Operativa');
  await alDia(page);
  const { data } = await c.db.from('events').select('id,type,title,severity,cost,resolves_id,occurred_at').neq('type', 'registro').order('occurred_at');
  expect(data!.map((e) => [e.type, e.title, e.severity, e.cost, guardadoEl(e.occurred_at)])).toEqual([['falla', 'Se rompió la bomba de agua', 2, null, hace(20)], ['mant', 'Bomba nueva', null, 380000, hace(17)]]);
  expect(data![1]!.resolves_id).toBe(data![0]!.id);
});

test('la fecha de algo ya anotado se corrige, y la planilla lo pone en su lugar', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await hoja(page, /^New Holland/).click();
  await page.getByRole('table', { name: /^Historial/ }).getByRole('button', { name: 'Levanta temperatura' }).click();
  const d = page.getByRole('dialog', { name: 'Corregir' });
  await expect(d.getByLabel('Se rompió el')).toHaveValue(elegir(1));
  await d.getByLabel('Se rompió el').fill(elegir(4));
  await d.getByRole('button', { name: 'Guardar' }).click();
  await expect(renglon(page, /^Sin arreglar en/, 'Levanta temperatura')).toContainText(`${hace(4)}hace 4 días`);
  await expect(renglon(page, /^Historial/, 'Levanta temperatura')).toContainText(new RegExp(`${hace(4)}.*Sin arreglar · 4 días`));
  await alDia(page);
  await expect.poll(async () => guardadoEl((await c.db.from('events').select('occurred_at').eq('title', 'Levanta temperatura').single()).data!.occurred_at)).toBe(hace(4));
});

test('el Excel de una máquina se baja con su nombre y su fecha, y con cada arreglo al lado de su rotura', async ({ page }) => {
  const c = await campo('Las Marías');
  await entrar(page, c.email);
  await hoja(page, 'El Rojo').click();
  const baja = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  const archivo = await baja, hojas = abrir(readFileSync(await archivo.path())), { filas, celdas } = hojas[0]!;
  expect(archivo.suggestedFilename()).toBe(`mechagro-las-marias-el-rojo-${hace(0).replaceAll('/', '-')}.xlsx`);
  expect(hojas.map((h) => h.nombre)).toEqual(['El Rojo', 'Mantenimiento']);
  expect(celdas[0]![0]!.v).toBe('El Rojo');
  expect(filas.find((f) => f['Qué pasó'] === 'Pinchó una rueda')).toMatchObject({ Fecha: hace(40), Tipo: 'Falla', 'Se arregló o se hizo': hace(38), Días: 2, Detalle: 'Emparche' });
  // Tiene los mismos registros que la planilla de la pantalla.
  await expect(page.getByRole('row', { name: new RegExp(`^${filas.length} registros`) })).toBeVisible();
});

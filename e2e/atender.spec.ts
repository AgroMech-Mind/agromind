import { expect, test, type Page } from '@playwright/test';
import { alDia, anotar, dobleToque, elegir, entrar, guardadoEl, hace, hoja, ir, mirar, renglon } from './ayuda.ts';
import { campo } from './datos.ts';

const arreglada = (page: Page) => page.getByRole('button', { name: /^Arreglada: / });
const cierre = (page: Page, titulo = 'Ya se arregló') => page.getByRole('dialog', { name: titulo });

test('una falla se da por arreglada con dos toques, con la fecha de hoy ya puesta, y se le suma el costo', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'Al Rojo se le rompió la correa del alternador');
  await ir(page, 'Atender');
  await arreglada(page).click();
  await expect(cierre(page)).toContainText(`El Rojo · se rompió el ${hace(0)} (hoy)`);
  await expect(cierre(page).getByLabel('Se arregló el')).toHaveValue(elegir(0));
  await cierre(page).getByLabel('¿Cuánto costó?').fill('45.000');
  await cierre(page).getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(`Arreglada el ${hace(0)}`)).toBeVisible();
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
  await alDia(page);
  await expect.poll(async () => (await c.db.from('events').select('type,cost,resolves_id').eq('type', 'mant')).data).toMatchObject([{ cost: 45000, resolves_id: expect.any(String) }]);
});

test('si se arregló otro día, queda con esa fecha y con lo que se le hizo', async ({ page }) => {
  const c = await campo('La Paz');
  await entrar(page, c.email);
  await hoja(page, 'El Rojo').click();
  await expect(renglon(page, 'Sin arreglar en El Rojo', 'Hace ruido la caja en sexta')).toContainText(`${hace(3)}hace 3 días`);
  await arreglada(page).click();
  const cuando = cierre(page).getByLabel('Se arregló el');
  await expect(cuando).toHaveAttribute('min', elegir(3)); // antes de romperse no se puede haber arreglado
  await cierre(page).getByRole('button', { name: 'Ayer' }).click();
  await expect(cuando).toHaveValue(elegir(1));
  await cierre(page).getByLabel('¿Qué se le hizo?').fill('Rodamiento nuevo');
  await cierre(page).getByLabel('¿Cuánto costó?').fill('120000');
  await cierre(page).getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('heading', { name: 'Sin arreglar' })).toBeHidden();

  await page.getByRole('group', { name: 'Qué ver' }).getByRole('button', { name: /^Roturas/ }).click();
  const rota = renglon(page, 'Roturas de El Rojo', 'Hace ruido la caja en sexta');
  for (const x of [hace(3), 'Rodamiento nuevo', '$\u00a0120.000', `${hace(1)}2 días`]) await expect(rota).toContainText(x);
  await alDia(page);
  await expect.poll(async () => (await c.db.from('events').select('occurred_at,cost').eq('title', 'Rodamiento nuevo')).data?.map((e) => [guardadoEl(e.occurred_at), e.cost])).toEqual([[hace(1), 120000]]);

  // Y si fue un error, se deshace: vuelve a estar rota.
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(renglon(page, 'Sin arreglar en El Rojo', 'Hace ruido la caja en sexta')).toBeVisible();
});

test('un doble toque da por arreglada una sola falla, aunque la siguiente suba a ese lugar', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'El Rojo no arranca');
  await anotar(page, 'El 6155 pierde aceite');
  await ir(page, 'Atender');
  await expect(arreglada(page)).toHaveCount(2);
  await dobleToque(page, arreglada(page).first());
  await expect(cierre(page)).toBeVisible();
  await dobleToque(page, cierre(page).getByRole('button', { name: 'Guardar' }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(arreglada(page)).toHaveCount(1);
  await alDia(page);
  expect((await c.db.from('events').select('resolves_id').not('resolves_id', 'is', null)).data).toHaveLength(1);
  // Con calma, la otra se cierra igual que siempre.
  await arreglada(page).click();
  await cierre(page).getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('No hay nada abierto')).toBeVisible();
});

test('contar el arreglo cierra la falla sola', async ({ page }) => {
  const c = await campo('La Paz', { historia: false });
  await entrar(page, c.email);
  await anotar(page, 'Al Rojo se le rompió la correa del alternador');
  await anotar(page, 'Le cambié la correa del alternador al Rojo, 45 mil pesos');
  await expect(page.getByRole('article').first()).toContainText(new RegExp(`Arregla «.*correa del alternador», del ${hace(0)}`));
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
  await expect(d).toBeHidden();
  await mirar(page);

  await anotar(page, 'El 6155 tiene 4310 horas');
  await ir(page, 'Atender');
  await expect(renglon(page, 'Mantenimiento que toca', 'Service (aceite y filtros)')).toContainText(/John Deere 6155M.*Faltan 40\sh/);
  // En el inicio se ve sin abrir nada.
  await ir(page, 'Máquinas');
  await expect(renglon(page, /^Máquinas al/, 'John Deere 6155M')).toContainText(/Service.*Faltan 40\sh/);

  await anotar(page, 'Le hice el service al 6155, 4340 horas');
  await expect(page.getByRole('article').first().getByText(/Cumple «Service.*El próximo, a las 4\.590/)).toBeVisible();
  await ir(page, 'Atender');
  await expect(page.getByRole('heading', { name: 'Más adelante' })).toBeVisible();
  await expect(renglon(page, 'Más adelante', 'Service (aceite y filtros)')).toContainText(`Último: ${hace(0)}`);
  await expect(page.getByRole('heading', { name: 'Mantenimiento que toca' })).toBeHidden();
});

test('en un teléfono angosto el renglón se lee entero y se abre tocándolo en cualquier parte', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const c = await campo('La Paz', { historia: false });
  const { error } = await c.db.from('maintenance_tasks').insert({ id: crypto.randomUUID(), machine_id: c.cosechadora.id, title: 'Cambiar aceite del motor y filtros', due_date: elegir(12), every_days: 180 });
  expect(error).toBeNull();
  await entrar(page, c.email);
  await ir(page, 'Atender');
  const fila = renglon(page, 'Mantenimiento que toca', 'Cambiar aceite del motor y filtros'), boton = fila.getByRole('button', { name: 'Hecho: Cambiar aceite del motor y filtros' });
  await expect(fila).toContainText(new RegExp(`${hace(12)}vencido.*New Holland CR 7\\.90`));
  const [derecha, alto, cortado] = await fila.evaluate((t) => [t.querySelector('.btn')!.getBoundingClientRect().right, t.getBoundingClientRect().height, [...t.querySelectorAll('td')].some((x) => x.scrollWidth > x.clientWidth + 1)] as const);
  expect(derecha, 'el botón entra en la pantalla').toBeLessThanOrEqual(320);
  expect(alto, 'el texto no queda apretado en una columna').toBeLessThan(170);
  expect(cortado, 'nada se sale de su celda').toBe(false);
  await expect(boton).toBeVisible();
  // Tocando la fecha, lejos del título, también abre.
  await fila.click({ position: { x: 20, y: alto - 12 } });
  await expect(page.getByRole('heading', { name: 'New Holland CR 7.90', level: 1 })).toBeVisible();
  // Desde la hoja de la máquina se cierra igual, y el botón dice qué cierra para quien no ve la pantalla.
  await mirar(page);
  await page.getByRole('button', { name: 'Hecho: Cambiar aceite del motor y filtros' }).click();
  await cierre(page, 'Ya se hizo').getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText(`Cambiar aceite del motor y filtros: hecho el ${hace(0)}`)).toBeVisible();
  await alDia(page);
  await expect.poll(async () => (await c.db.from('events').select('type').not('task_id', 'is', null)).data).toEqual([{ type: 'mant' }]);
});

/** El archivo de Excel: que lo abra cualquier programa y que cada dato llegue tal cual. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { letter, serial, tabName, xlsx, type Cell, type Tab } from '../../src/lib/xlsx';
import { abrir, partes } from './excel';

const hoja = (name: string, valores: Cell['v'][], x: Partial<Tab> = {}): Tab => ({ name, widths: [20], head: 1, rows: [[{ v: 'Dato' }], ...valores.map((v): Cell[] => [{ v }])], ...x });
const vuelve = async (...valores: Cell['v'][]) => abrir(await xlsx([hoja('Uno', valores)]))[0]!.celdas.slice(1).map((f) => f[0]?.v);

afterEach(() => { vi.unstubAllGlobals(); });

describe('lo que se escribe es lo que se lee', () => {
  it('los textos con cualquier signo, también los que en un XML quieren decir otra cosa', async () => {
    const raros = ['<b>5" & 7\'</b>', '  con aire  ', 'dos\nrenglones', 'Ñandú 🚜 ½', '_x0041_ tal cual', ']]>', 'Se rompió'];
    expect(await vuelve(...raros)).toEqual(raros);
  });
  it('un texto que parece una cuenta sigue siendo un texto', async () => {
    const [h] = abrir(await xlsx([hoja('Uno', ['=1+1', '=HYPERLINK("http://malo","tocá")', '+54 9 341', '-5', '@SUM(A1)'])]));
    expect(h!.celdas.slice(1).map((f) => [f[0]!.v, f[0]!.f])).toEqual([['=1+1', undefined], ['=HYPERLINK("http://malo","tocá")', undefined], ['+54 9 341', undefined], ['-5', undefined], ['@SUM(A1)', undefined]]);
  });
  it('lo que no puede ir en un XML se saca, sin perder el resto', async () => expect(await vuelve('a\u0000b\u0008c\uffff\ud800d')).toEqual(['abcd']));
  it('los números van enteros, sin redondear', async () => expect(await vuelve(0, 1250.5, 95_298_000, 0.1 + 0.2)).toEqual([0, 1250.5, 95_298_000, 0.1 + 0.2]));
  it('una cuenta va con lo que da, para el que no la hace', async () => {
    const [h] = abrir(await xlsx([hoja('Uno', [], { rows: [[{ v: 'Dato' }], [{ v: 7, f: 'SUBTOTAL(109,A3:A4)' }]] })]));
    expect(h!.celdas[1]![0]).toMatchObject({ v: 7, f: 'SUBTOTAL(109,A3:A4)' });
  });
});

it('las fechas son las del teléfono, a cualquier hora', () => {
  expect(serial(new Date(2026, 11, 24, 0, 5))).toBe(46_380);
  expect(serial(new Date(2026, 11, 24, 23, 55))).toBe(46_380);
  expect(serial(new Date(2000, 0, 1))).toBe(36_526);
});
it('las columnas siguen después de la Z', () => expect([0, 25, 26, 51, 52, 701, 702].map(letter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']));

describe('el nombre de una hoja', () => {
  const nombres = (...l: string[]) => { const t = new Set<string>(); return l.map((n) => tabName(n, t)); };
  it('no lleva lo que Excel no acepta', () => expect(nombres('Pala 1/2 [vieja]: ¿*?', "'El Rojo'", '  ', '\\', "D'Angelo")).toEqual(['Pala 1 2 vieja ¿', 'El Rojo', 'Hoja', 'Hoja (2)', "D'Angelo"]));
  it('entra en 31 letras, sin cortar un dibujo por la mitad', () => {
    const [largo, otro, tractores] = nombres('Cosechadora New Holland CR 7.90 Elevation', 'Cosechadora New Holland CR 7.90 Elevation', `Pala ${'🚜'.repeat(20)}`);
    expect([largo, otro]).toEqual(['Cosechadora New Holland CR 7.90', 'Cosechadora New Holland CR (2)']);
    expect(tractores).toBe(`Pala ${'🚜'.repeat(13)}`);
  });
  it('no se repite, aunque cambien las mayúsculas o los acentos', () => expect(nombres('Tolva', 'TOLVA', 'Tólva', 'Tolva (2)')).toEqual(['Tolva', 'TOLVA (2)', 'Tólva (3)', 'Tolva (2) (2)']));
  it('un enlace la encuentra aunque tenga un apóstrofo', async () => {
    const l = abrir(await xlsx([hoja('Uno', [], { rows: [[{ v: 'Dato' }], [{ v: 'Ir', to: "D'Angelo" }]] }), hoja("D'Angelo", [1])]));
    expect([l[0]!.celdas[1]![0]!.a, l[1]!.nombre]).toEqual(["D'Angelo", "D'Angelo"]);
  });
});

describe('el archivo', () => {
  const dos = [hoja('Uno', ['a', 1], { color: '#B3222B', print: 1 }), hoja('Dos', ['a'], { rows: [[{ v: 'Dato' }], [{ v: 'Ir', to: 'Uno' }]] })];
  it('declara cada parte y las pone en el orden que pide Excel', async () => {
    const p = partes(await xlsx(dos)), tipos = p.get('[Content_Types].xml')!;
    expect([...p.keys()]).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
    for (const k of p.keys()) if (k.startsWith('xl/') && !k.endsWith('.rels')) expect(tipos).toContain(`PartName="/${k}"`);
    const orden = (xml: string) => [...xml.matchAll(/<(\w+)[\s>]/g)].map((m) => m[1]!).filter((t) => ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'hyperlinks', 'pageMargins', 'pageSetup', 'headerFooter'].includes(t));
    expect(orden(p.get('xl/worksheets/sheet2.xml')!)).toEqual(['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'hyperlinks', 'pageMargins', 'pageSetup', 'headerFooter']);
  });
  it('un teléfono que no sabe comprimir lo guarda igual', async () => {
    const chico = await xlsx(dos);
    vi.stubGlobal('CompressionStream', undefined);
    const entero = await xlsx(dos);
    expect(partes(entero)).toEqual(partes(chico));
    expect(entero.length).toBeGreaterThan(chico.length);
  });
  it('con los mismos datos sale siempre igual', async () => expect(await xlsx(dos)).toEqual(await xlsx(dos)));
});

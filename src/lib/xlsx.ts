/**
 * Escribe un archivo de Excel (.xlsx) sin bibliotecas y sin señal: es un zip con unos pocos XML adentro.
 * Sabe solo lo que hace falta acá: textos, números, fechas, totales, colores, filtros y enlaces entre hojas.
 */
import { plain } from './text';

export interface Look {
  /** Como se escribe en Excel: «dd/mm/yyyy», «#,##0». */
  format?: string;
  bold?: boolean;
  underline?: boolean;
  size?: number;
  ink?: string;
  fill?: string;
  /** El color de las líneas alrededor de la celda. */
  line?: string;
  /** De qué lado va. A la izquierda lleva un poco de aire, que la separa del número de al lado. */
  align?: 'left' | 'right';
  top?: boolean;
  wrap?: boolean;
}
export interface Cell {
  v: string | number | Date | null;
  look?: Look;
  /** Una cuenta. `v` es lo que da ahora, para los programas que no las hacen. */
  f?: string;
  /** La hoja que se abre al tocarla. */
  to?: string;
}
export interface Tab {
  /** Sale de `tabName`: Excel no acepta cualquier nombre. */
  name: string;
  color?: string;
  widths: readonly number[];
  rows: readonly (readonly Cell[])[];
  /** El renglón de los títulos, contando desde 1: queda fijo con lo de arriba, se repite en cada hoja impresa y filtra lo de abajo. */
  head: number;
  /** Cuántas columnas se imprimen. */
  print?: number;
}

const NS = 'http://schemas.openxmlformats.org', MAIN = `${NS}/spreadsheetml/2006/main`, REL = `${NS}/officeDocument/2006/relationships`, PACK = `${NS}/package/2006`, KIND = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
export const XLSX_TYPE = `${KIND}.sheet`;

/** Lo que no puede ir en un XML. */
const BAD = /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
/** «_x0041_» es una clave de Excel: se escribe de otra manera para que salga tal cual. */
const esc = (s: string): string => s.replace(BAD, '').replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const argb = (hex: string): string => `rgb="FF${hex.slice(1)}"`;
const quote = (name: string): string => `'${name.replace(/'/g, "''")}'`;

/** 0 → «A», 26 → «AA». */
export const letter = (i: number): string => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** Excel cuenta los días desde el 30/12/1899. Va el día del teléfono, que es el que se ve en la app. */
export const serial = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5 + 25_569;

/** El nombre de una hoja: hasta 31 letras, sin los signos que Excel no acepta y sin repetir. */
export function tabName(name: string, taken: Set<string>): string {
  const clean = name.replace(BAD, '').replace(/[\\/?*[\]:\s]+/g, ' ').replace(/^[' ]+/, '');
  for (let n = 1; ; n++) {
    const end = n > 1 ? ` (${n})` : '';
    let out = '';
    for (const c of clean) { if (out.length + c.length + end.length > 31) break; out += c; } // de a una letra: un emoji son dos lugares
    out = (out.replace(/[' ]+$/, '') || 'Hoja') + end;
    if (!taken.has(plain(out))) { taken.add(plain(out)); return out; }
  }
}

/** Una lista sin repetidos, en la que cada cosa se nombra por su lugar. */
function unique(...first: string[]) {
  const at = new Map(first.map((x, i) => [x, i]));
  return { at: (x: string): number => at.get(x) ?? (at.set(x, at.size), at.size - 1), all: () => [...at.keys()] };
}
const listed = (tag: string, all: string[]): string => (all.length ? `<${tag} count="${all.length}">${all.join('')}</${tag}>` : '');

function stylist() {
  const formats = unique(), fonts = unique(), fills = unique('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>');
  const lines = unique('<border><left/><right/><top/><bottom/><diagonal/></border>'), looks = unique();
  const known = new Map<string, number>(); // son miles de celdas y unos pocos formatos
  const look = (l: Look = {}): number => {
    const key = `${l.format}|${l.bold}|${l.underline}|${l.size}|${l.ink}|${l.fill}|${l.line}|${l.align}|${l.top}|${l.wrap}`, at = known.get(key);
    if (at != null) return at;
    const font = fonts.at(`<font>${l.bold ? '<b/>' : ''}${l.underline ? '<u/>' : ''}<sz val="${l.size ?? 10}"/><color ${argb(l.ink ?? '#000000')}/><name val="Arial"/><family val="2"/></font>`);
    const fill = l.fill ? fills.at(`<fill><patternFill patternType="solid"><fgColor ${argb(l.fill)}/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const line = l.line ? lines.at(`<border>${['left', 'right', 'top', 'bottom'].map((s) => `<${s} style="thin"><color ${argb(l.line!)}/></${s}>`).join('')}<diagonal/></border>`) : 0;
    const align = [l.align && ` horizontal="${l.align}"${l.align === 'left' ? ' indent="1"' : ''}`, l.top && ' vertical="top"', l.wrap && ' wrapText="1"'].filter(Boolean).join('');
    const id = looks.at(`<xf numFmtId="${l.format ? 164 + formats.at(l.format) : 0}" fontId="${font}" fillId="${fill}" borderId="${line}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align && `<alignment${align}/>`}</xf>`);
    known.set(key, id);
    return id;
  };
  look(); // la primera es la de las celdas que no dicen nada
  return { look, xml: () => `<styleSheet xmlns="${MAIN}">${listed('numFmts', formats.all().map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`))}${listed('fonts', fonts.all())}${listed('fills', fills.all())}${listed('borders', lines.all())}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${listed('cellXfs', looks.all())}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` };
}

function sheetXml(t: Tab, first: boolean, look: (l?: Look) => number, text: (s: string) => number): string {
  const links: string[] = [], corner = `${letter(t.widths.length - 1)}${t.rows.length}`, start = `B${t.head + 1}`;
  // Los títulos tienen lugar para dos renglones: abajo a la derecha va la flecha del filtro. El resto toma el alto de lo que dice.
  const rows = t.rows.map((cells, y) => `<row r="${y + 1}"${y + 1 === t.head ? ' ht="32" customHeight="1"' : ''}>${cells.map((c, x) => {
    const at = `${letter(x)}${y + 1}`, open = `<c r="${at}" s="${look(c.look)}"`;
    if (c.to) links.push(`<hyperlink ref="${at}" location="${esc(`${quote(c.to)}!A1`)}"/>`);
    if (c.v == null || c.v === '') return c.look ? `${open}/>` : '';
    if (typeof c.v === 'string') return `${open} t="s"><v>${text(c.v)}</v></c>`;
    return `${open}>${c.f ? `<f>${esc(c.f)}</f>` : ''}<v>${typeof c.v === 'number' ? c.v : serial(c.v)}</v></c>`;
  }).join('')}</row>`).join('');
  // El orden de las partes lo fija el formato: con una fuera de lugar, Excel dice que el archivo está dañado.
  return `<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr>${t.color ? `<tabColor ${argb(t.color)}/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${corner}"/>`
    + `<sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0"><pane xSplit="1" ySplit="${t.head}" topLeftCell="${start}" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="${start}" sqref="${start}"/></sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="15"/><cols>${t.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>`
    + `${t.rows.length > t.head ? `<autoFilter ref="A${t.head}:${corner}"/>` : ''}${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}`
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L&amp;A&amp;RPágina &amp;P de &amp;N</oddFooter></headerFooter></worksheet>';
}

/** Los nombres con los que Excel guarda el filtro, lo que se imprime (sin el enlace de arriba) y los títulos que se repiten en cada hoja impresa. */
const namesOf = (t: Tab, i: number): string => {
  const name = quote(t.name), area = (cols: number, from: number) => `${name}!$A$${from}:$${letter(cols - 1)}$${t.rows.length}`, def = (key: string, value: string, extra = '') => `<definedName name="_xlnm.${key}" localSheetId="${i}"${extra}>${esc(value)}</definedName>`;
  return (t.rows.length > t.head ? def('_FilterDatabase', area(t.widths.length, t.head), ' hidden="1"') : '') + def('Print_Area', area(t.print ?? t.widths.length, t.rows[0]?.[0]?.to ? 2 : 1)) + def('Print_Titles', `${name}!$${t.head}:$${t.head}`);
};

export async function xlsx(tabs: readonly Tab[]): Promise<Uint8Array<ArrayBuffer>> {
  const texts = unique(), { look, xml } = stylist();
  let used = 0;
  const sheets = tabs.map((t, i) => sheetXml(t, !i, look, (s) => (used++, texts.at(s)))), n = tabs.length;
  const rels = (list: [string, string][]) => `<Relationships xmlns="${PACK}/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const parts: [string, string][] = [
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${tabs.map((t, i) => `<sheet name="${esc(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${tabs.map(namesOf).join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([...tabs.map((_, i): [string, string] => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']])],
    ['xl/styles.xml', xml()],
    ['xl/sharedStrings.xml', `<sst xmlns="${MAIN}" count="${used}" uniqueCount="${texts.all().length}">${texts.all().map((s) => `<si><t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${esc(s)}</t></si>`).join('')}</sst>`],
    ...sheets.map((s, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, s]),
  ];
  const type = (name: string, kind: string) => `<Override PartName="/xl/${name}.xml" ContentType="${KIND}.${kind}+xml"/>`;
  const types = `<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('workbook', 'sheet.main')}${type('styles', 'styles')}${type('sharedStrings', 'sharedStrings')}${Array.from({ length: n }, (_, i) => type(`worksheets/sheet${i + 1}`, 'worksheet')).join('')}</Types>`;
  return zip([['[Content_Types].xml', types], ...parts]);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const b of data) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}
/** Números de dos o de cuatro bytes, uno atrás del otro. */
function bytes(...list: [n: number, size: 2 | 4][]): Uint8Array {
  const view = new DataView(new ArrayBuffer(list.reduce((a, [, size]) => a + size, 0)));
  let at = 0;
  for (const [n, size] of list) { if (size === 2) view.setUint16(at, n, true); else view.setUint32(at, n, true); at += size; }
  return new Uint8Array(view.buffer);
}

/** Comprimido pesa diez veces menos, y se manda con poca señal. Un teléfono viejo que no sepa hacerlo lo guarda tal cual: Excel abre los dos. */
async function squeeze(data: Uint8Array<ArrayBuffer>): Promise<[method: number, data: Uint8Array]> {
  try { return [8, new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())]; } catch { return [0, data]; }
}

async function zip(files: [name: string, text: string][]): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder(), body: Uint8Array[] = [], index: Uint8Array[] = [], size = (l: Uint8Array[]) => l.reduce((a, x) => a + x.length, 0);
  for (const [name, text] of files) {
    const key = encoder.encode(name), data = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${text}`), [method, small] = await squeeze(data), at = size(body);
    // Versión 2.0, sin marcas y con fecha fija (1/1/1980): los mismos datos dan siempre el mismo archivo.
    const info: [number, 2 | 4][] = [[20, 2], [0, 2], [method, 2], [0, 2], [0x21, 2], [crc32(data), 4], [small.length, 4], [data.length, 4], [key.length, 2], [0, 2]];
    body.push(bytes([0x04034b50, 4], ...info), key, small);
    index.push(bytes([0x02014b50, 4], [20, 2], ...info, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), key);
  }
  const all = [...body, ...index, bytes([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size(index), 4], [size(body), 4], [0, 2])];
  const out = new Uint8Array(size(all));
  let at = 0;
  for (const x of all) { out.set(x, at); at += x.length; }
  return out;
}

/** Abre un .xlsx como lo haría Excel, para poder mirar qué quedó en cada celda. */
import { crc32, inflateRawSync } from 'node:zlib';

export interface Celda { v: string | number | null; f?: string; formato?: string; a?: string; tinta?: string; fondo?: string; negrita: boolean }
export interface Hoja { nombre: string; color?: string; celdas: Celda[][]; titulos: string[]; filas: Record<string, string | number>[]; totales: Record<string, string | number> }

const sin = (s: string) => s.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/_x005F_/g, '_');
const dato = (tag: string, k: string) => { const x = new RegExp(`\\s${k}="([^"]*)"`).exec(tag); return x ? sin(x[1]!) : undefined; };

/** Las partes del archivo, buscadas por el índice que va al final. Si algo no cierra (el tamaño, la suma de control), avisa. */
export function partes(b: Uint8Array): Map<string, string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), fin = b.length - 22, texto = new TextDecoder('utf-8', { fatal: true }), out = new Map<string, string>();
  if (v.getUint32(fin, true) !== 0x06054b50) throw new Error('no es un zip');
  let i = v.getUint32(fin + 16, true);
  if (i + v.getUint32(fin + 12, true) !== fin) throw new Error('el índice no llega hasta el final');
  for (let n = v.getUint16(fin + 10, true); n > 0; n--) {
    if (v.getUint32(i, true) !== 0x02014b50) throw new Error('falta un renglón del índice');
    const metodo = v.getUint16(i + 10, true), suma = v.getUint32(i + 16, true), chico = v.getUint32(i + 20, true), entero = v.getUint32(i + 24, true), k = v.getUint16(i + 28, true), at = v.getUint32(i + 42, true);
    const nombre = texto.decode(b.subarray(i + 46, i + 46 + k)), desde = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), crudo = b.subarray(desde, desde + chico);
    if (v.getUint32(at, true) !== 0x04034b50 || texto.decode(b.subarray(at + 30, at + 30 + k)) !== nombre) throw new Error(`${nombre}: el índice apunta a otro lado`);
    const datos = metodo === 8 ? inflateRawSync(crudo) : crudo;
    if (datos.length !== entero || crc32(datos) !== suma) throw new Error(`${nombre}: llegó mal`);
    out.set(nombre, texto.decode(datos));
    i += 46 + k;
  }
  return out;
}

/** Cada hoja, con sus títulos y sus renglones. Las fechas, como se ven: «24/12/2026». */
export function abrir(b: Uint8Array): Hoja[] {
  const p = partes(b), libro = p.get('xl/workbook.xml')!, estilos = p.get('xl/styles.xml')!, lista = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*?)?(?:/>|>.*?</${tag}>)`, 'gs'))].map((x) => x[0]);
  const textos = lista(p.get('xl/sharedStrings.xml')!, 'si').map((s) => sin(/<t[^>]*>(.*)<\/t>/s.exec(s)![1]!)), trozo = (tag: string) => new RegExp(`<${tag} .*?</${tag}>`, 's').exec(estilos)?.[0] ?? '';
  const formatos = new Map(lista(trozo('numFmts'), 'numFmt').map((x) => [dato(x, 'numFmtId'), dato(x, 'formatCode')!])), letras = lista(trozo('fonts'), 'font'), fondos = lista(trozo('fills'), 'fill'), color = (x: string, tag: string) => new RegExp(`<${tag} rgb="FF(\\w{6})"`).exec(x)?.[1];
  const looks = lista(trozo('cellXfs'), 'xf').map((x) => ({ formato: formatos.get(dato(x, 'numFmtId')), letra: letras[Number(dato(x, 'fontId'))]!, fondo: color(fondos[Number(dato(x, 'fillId'))]!, 'fgColor') }));
  return lista(libro, 'sheet').map((s, n) => {
    const xml = p.get(`xl/worksheets/sheet${n + 1}.xml`)!, enlaces = new Map(lista(xml, 'hyperlink').map((x) => [dato(x, 'ref'), dato(x, 'location')!.replace(/^'(.*)'!A1$/, '$1').replace(/''/g, "'")]));
    const celdas = lista(xml, 'row').map((r) => {
      const fila: Celda[] = [];
      for (const c of lista(r, 'c')) {
        const ref = dato(c, 'r')!, look = looks[Number(dato(c, 's'))]!, crudo = /<v>(.*)<\/v>/.exec(c)?.[1], formato = look.formato, dia = formato?.startsWith('dd/mm/yyyy');
        const v = crudo == null ? null : dato(c, 't') === 's' ? textos[Number(crudo)]! : dia ? new Date((Number(crudo) - 25_569) * 864e5).toISOString().slice(0, 10).split('-').reverse().join('/') + (/"(.*)"/.exec(formato!)?.[1] ?? '') : Number(crudo);
        const f = /<f>(.*)<\/f>/.exec(c)?.[1];
        fila[[...ref.replace(/\d/g, '')].reduce((a, l) => a * 26 + l.charCodeAt(0) - 64, 0) - 1] = { v, formato, negrita: look.letra.includes('<b/>'), tinta: color(look.letra, 'color'), ...(look.fondo && { fondo: look.fondo }), ...(f && { f: sin(f) }), ...(enlaces.has(ref) && { a: enlaces.get(ref) }) };
      }
      return fila;
    });
    const head = Number(dato(/<pane [^>]*>/.exec(xml)![0], 'ySplit')), titulos = celdas[head - 1]!.map((c) => String(c.v)), nombrar = (fila: Celda[]) => Object.fromEntries(fila.flatMap((c, i) => (c.v == null ? [] : [[titulos[i]!, c.v]])));
    return { nombre: dato(s, 'name')!, color: /<tabColor rgb="FF(\w{6})"/.exec(xml)?.[1], celdas, titulos, filas: celdas.slice(head).map(nombrar), totales: celdas.length > head ? nombrar(celdas[head - 2] ?? []) : {} };
  });
}

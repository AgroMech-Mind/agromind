/** Los colores: que todo se lea, de día y de noche, y que la marca sea la misma en todos lados. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAPER } from '../../src/lib/workbook';

const file = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const css = file('src/styles/base.css');
const block = (start: string) => { const i = css.indexOf(start); if (i < 0) throw new Error(`No está ${start}`); return css.slice(css.indexOf('{', i + start.length - 1) + 1, css.indexOf('}', i)); };
const tokens = (body: string) => Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));

const day = tokens(block(':root {')), chosen = tokens(block(":root[data-theme='dark'], .night {")), automatic = tokens(block(":root:not([data-theme='light']) {"));
const night = { ...day, ...chosen };

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

/** Texto, fondo y cuánto contraste hace falta: 4,5 para leer y 3 para ver un borde o una barra (WCAG AA). */
const PAIRS: [string, string, number][] = [
  ['tx', 'bg', 7], ['tx', 'sf', 7], ['mu', 'bg', 4.5], ['mu', 'sf', 4.5], ['on', 'ac', 7], ['lk', 'bg', 4.5], ['lk', 'sf', 4.5],
  ...['ok', 'wn', 'av', 'er'].flatMap((t): [string, string, number][] => [[t, `${t}-bg`, 4.5], [t, 'sf', 4.5], [t, 'bg', 4.5]]),
  ['az', 'sf', 3], ['gr', 'sf', 3], ['bc', 'sf', 3],
];

describe('los colores', () => {
  it('son los mismos si la noche se elige o si la trae el teléfono', () => {
    expect(automatic).toEqual(chosen);
    expect(Object.keys(chosen).length).toBeGreaterThan(15);
  });
  it.each([['de día', day], ['de noche', night]])('se leen %s', (_, t) => {
    const short = PAIRS.map(([a, b, min]) => ({ par: `${a} sobre ${b}`, da: Math.round(contrast(t[a]!, t[b]!) * 100) / 100, min })).filter((x) => x.da < x.min);
    expect(short).toEqual([]);
  });
  it('en el Excel son los de la app, de día', () => expect(PAPER).toEqual(Object.fromEntries(Object.keys(PAPER).map((k) => [k, day[k]]))));
  it('se leen sobre las barras pizarra', () => {
    for (const [name, min] of [['tx', 7], ['mu', 4.5], ['ac', 4.5], ['wn', 4.5], ['er', 4.5], ['bc', 3]] as const) expect(contrast(night[name]!, day['deep']!), name).toBeGreaterThanOrEqual(min);
  });
});

describe('la marca', () => {
  const svg = file('src/public/icono.svg'), mark = file('src/app/parts/icons.tsx'), page = file('src/index.html');
  it('es el mismo dibujo en el ícono, en la app y en la página', () => {
    const shapes = [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);
    expect(shapes).toHaveLength(3);
    for (const source of [mark, page]) for (const d of shapes) expect(source).toContain(`d="${d}"`);
  });
  it('la escena de la entrada es la de la portada', () => {
    const gate = file('src/app/parts/gate.tsx'), shapes = (s: string) => [...s.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);
    const tractor = shapes(page.slice(page.indexOf('<g id="tractor"'), page.indexOf('</svg>', page.indexOf('<g id="tractor"'))));
    expect(tractor.length).toBeGreaterThan(12);
    for (const d of tractor) expect(gate).toContain(`d="${d}"`);
    const trees = shapes(page).find((d) => d.startsWith('M0 580q'))!;
    expect(gate).toContain(`d="${trees}"`);
    for (const id of ['sol', 'tierra', 'planta', 'vidrio']) {
      const stops = (s: string) => [...s.slice(s.indexOf(`id="${id}"`)).split('Gradient>')[0]!.matchAll(/stop-?color="(#\w+)"/gi)].map((m) => m[1]);
      expect(stops(gate), id).toEqual(stops(page));
      expect(stops(gate).length, id).toBeGreaterThan(1);
    }
  });
  it('usa la pizarra y el ámbar de la paleta', () => {
    for (const source of [svg, mark]) { expect(source).toContain(day['deep']); expect(source).toContain(day['ac']); }
    expect(file('src/app/index.html')).toContain(`<meta name="theme-color" content="${day['deep']}">`);
    const manifest = JSON.parse(file('src/public/app/manifest.webmanifest')) as Record<string, string>;
    expect([manifest['theme_color'], manifest['background_color']]).toEqual([day['deep'], day['deep']]);
    expect(file('scripts/iconos.mjs')).toContain(day['deep']);
  });
});

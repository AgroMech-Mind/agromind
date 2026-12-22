/**
 * Deja la web lista para GitHub Pages, que sirve la raíz de la rama main: copia dist/ a la raíz del repositorio.
 * Guarda en .publicado.json qué archivos puso. Los de la versión anterior se conservan una vuelta más, por si
 * alguien tiene la página abierta o guardada en el navegador; los más viejos se borran.
 */
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = join(raiz, 'dist'), lista = join(raiz, '.publicado.json');
const recorrer = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? recorrer(p) : [relative(dist, p)]; });

const nuevos = recorrer(dist).sort();
const PROPIOS = ['src', 'supabase', 'tests', 'e2e', 'scripts', 'node_modules', '.github', 'package.json', 'README.md'];
const pisa = nuevos.find((f) => PROPIOS.includes(f.split('/')[0]));
if (pisa) throw new Error(`La web no puede tener «${pisa}»: pisaría el código`);

const antes = existsSync(lista) ? JSON.parse(readFileSync(lista, 'utf8')) : { actual: [], anterior: [] };
const quedan = new Set([...nuevos, ...antes.actual]);
const viejos = antes.anterior.filter((f) => !quedan.has(f));
for (const f of viejos) rmSync(join(raiz, f), { force: true });
for (const f of nuevos) cpSync(join(dist, f), join(raiz, f));
writeFileSync(join(raiz, '.nojekyll'), '');
// Publicar dos veces lo mismo no hace perder la versión anterior.
const igual = JSON.stringify(antes.actual) === JSON.stringify(nuevos);
writeFileSync(lista, `${JSON.stringify({ actual: nuevos, anterior: igual ? antes.anterior : antes.actual }, null, 1)}\n`);
console.log(`${nuevos.length} archivos copiados, ${viejos.length} viejos borrados. Falta: git add -A && git commit && git push`);

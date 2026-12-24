/** La página: la prueba usa el mismo lector de frases que la app. */
import { amountsOf, date, machineName, unitIn } from '../lib/format';
import { typeLabel } from '../lib/meter';
import { bestHeard, readPhrase, tellsMore, type ReaderMachine } from '../lib/reader';
import { SEVERITY } from '../lib/types';
import { canListen, listen, type Listening } from '../app/speech';

const $ = <T extends Element = HTMLElement>(id: string): T => document.getElementById(id) as unknown as T;

// Los enlaces de los correos (confirmar cuenta, cambiar contraseña) pueden caer acá: los atiende la app.
if (/[#&](access_token|error_code)=/.test(location.hash)) location.replace(`./app/${location.hash}`);
if (localStorage.getItem('agromind-perfil')) for (const a of document.querySelectorAll('[data-app]')) a.textContent = 'Abrir mi campo';

// ---------- Los surcos se juntan en el horizonte ----------
const X = 960, Y = 604;
$('surcos').innerHTML = Array.from({ length: 44 }, (_, k) => {
  const x = X + (k - 22) * 150;
  return `<path d="M${X} ${Y}L${x - 24} 900h48z"/>`;
}).join('');

// ---------- La prueba ----------
const M = (id: string, category: string, brand: string, model: string, hours: number, nickname: string | null = null): ReaderMachine => ({ id, category, brand, model, hours, nickname, internal_code: null });
const fleet = [M('1', 'Tractor', 'John Deere', '6155M', 4820), M('2', 'Tractor', 'Case IH', 'Puma 185', 6120, 'El Rojo'), M('3', 'Cosechadora', 'New Holland', 'CR 7.90', 3100), M('4', 'Camioneta', 'Toyota', 'Hilux', 85200)];
const PHRASES = ['Ayer le cambié aceite y filtros al Rojo, 180 mil pesos', 'La cosechadora levanta temperatura', 'Engrasé el 6155 y al Rojo le cargué 200 litros de gasoil'];

const box = $<HTMLTextAreaElement>('frase'), list = $('leido'), notice = $('aviso'), mic = $<HTMLButtonElement>('hablar'), chips = $('frases');

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}
function icon(name: string): SVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', `#i-${name}`);
  s.append(u);
  return s;
}

function show(): void {
  const text = box.value.trim(), { events } = readPhrase(text, fleet);
  for (const b of chips.children) b.setAttribute('aria-pressed', String(b.textContent === `«${text}»`));
  if (!text || !events.length) { list.replaceChildren(el('li', 'vacio', 'Escribí o decí qué pasó con una de las máquinas.')); return; }
  list.replaceChildren(...events.slice(0, 3).map((e) => {
    const m = fleet.find((x) => x.id === e.machine_id), u = unitIn(e, m), level = e.severity ?? 0;
    const tone = e.type === 'falla' ? (level >= 2 ? 'er' : 'wn') : e.type === 'mant' ? 'ok' : e.type === 'pend' ? 'wn' : 'mu';
    const kind = e.type === 'falla' ? `Falla ${SEVERITY[level]!.toLowerCase()}` : typeLabel(e.type, u);
    return el('li', '', el('span', `t ${tone}`, icon(e.type)), el('b', '', m ? machineName(m) : '¿Qué máquina es?'),
      el('p', '', el('span', '', e.doubt ? `¿${kind}?` : kind), ...(e.type === 'horas' && !tellsMore(e.title, m) ? [] : [e.title]), ...[...amountsOf(e, u), date(e.when ?? new Date())].map((a) => el('span', '', a))));
  }));
}
box.addEventListener('input', show);
chips.append(...PHRASES.map((t) => {
  const b = el('button', '', `«${t}»`) as HTMLButtonElement;
  b.type = 'button';
  b.addEventListener('click', () => { box.value = t; notice.textContent = ''; show(); });
  return b;
}));
show();

if (canListen()) {
  let ear: Listening | null = null;
  mic.hidden = false;
  mic.addEventListener('click', () => {
    if (ear) { ear.stop(); return; }
    notice.textContent = 'Te escucho…';
    ear = listen((t) => { box.value = t; show(); }, (t, problem) => {
      ear = null; mic.classList.remove('oye');
      notice.textContent = t ? '' : problem ?? 'No te escuché. Probá de nuevo, un poco más cerca.';
      if (t) { box.value = t; show(); }
    }, (versions) => bestHeard(versions, fleet));
    mic.classList.toggle('oye', ear !== null);
  });
}

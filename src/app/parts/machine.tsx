/** Las máquinas de un vistazo: un dibujo por tipo, para encontrarlas sin leer. */
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { machineName } from '../../lib/format';
import { inOrder } from '../../lib/sheet';
import type { CATEGORIES, Machine } from '../../lib/types';
import { useApp } from '../context';
import { Chip } from './kit';

/** Cómo está una máquina: su color, cómo se dice y cómo se dice de varias. */
export const STATE = { critica: ['er', 'Falla crítica', 'Con falla crítica'], revisar: ['wn', 'Para revisar', 'Para revisar'], operativa: ['ok', 'Operativa', 'Operativas'] } as const;

type Category = (typeof CATEGORIES)[number];

/** Todas miran a la derecha y apoyan en el mismo suelo. */
const wheel = (cx: number, r: number) => <circle cx={cx} cy={27 - r} r={r} />;
const dots = (...at: [number, number][]) => <path d={at.map(([x, y]) => `M${x} ${y}v.01`).join('')} strokeWidth="2.8" />;

const DRAWINGS: Record<Category, ReactNode> = {
  Tractor: <><path d="M7 15.2V6.5h8.6l2.9 8.3h7.7a2 2 0 0 1 2 2v3.4M16.3 20.3h5.4M22.8 14.8V9" />{wheel(10, 6.2)}{wheel(25, 3.6)}</>,
  Cosechadora: <><path d="M2.6 20.6v-8.8h9V6.2h6l2.2 8.3v5.2M11.2 11.6 4 7.4M20 15.4l3.6 5.6v6H31" />{wheel(5.4, 3)}{wheel(14.6, 4.8)}<circle cx="28" cy="20.6" r="2.6" /></>,
  Pulverizadora: <><path d="M11 13.6V7a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 1 21 7v6.6M1.6 13.6h28.8M9.4 13.6v4M22.6 13.6v4" /><rect x="7.4" y="17.6" width="4" height="9.4" rx="1.6" /><rect x="20.6" y="17.6" width="4" height="9.4" rx="1.6" />{dots([2.8, 18.4], [2.8, 23], [16, 18.4], [16, 23], [29.2, 18.4], [29.2, 23])}</>,
  Sembradora: <><path d="M3.6 6.5h20l-3.2 7.6H6.8zM2.4 18.4H31M9 14.1v4.3M18.2 14.1v4.3" />{wheel(6, 3)}{wheel(13.6, 3)}{wheel(21.2, 3)}</>,
  Fertilizadora: <><path d="M7.4 6.5h18.2l-5.4 10.1h-7.4zM16.5 16.6v1.8M22 21.6h9" />{wheel(17, 4.2)}{dots([8.6, 18], [4.6, 16.4], [6.4, 21.8], [2.4, 20.6], [4.4, 25.6], [8.8, 25.6])}</>,
  Tolva: <><path d="M2.4 9.5h17.4v5.3l-4.2 4.8H6.6l-4.2-4.8zM18.2 17l6-11.4h4.6M15.8 23.2H31" />{wheel(11.2, 4.1)}</>,
  Mixer: <><path d="M3 6h20.4l-2.6 14.2H5.6zM9.4 16.6l7.8-1.7-6.4-2.4 5-1.4-3.6-1.6M20 20.2h11" />{wheel(13.2, 3.4)}</>,
  Enfardadora: <><path d="M10.2 20.8a2.4 2.4 0 1 0-2.4 2.4M16.4 19.4V9.2a3 3 0 0 1 3-3h2.4a3 3 0 0 1 2.4 1.2l3.4 4.6a3 3 0 0 1 .6 1.8v5.6zM27.8 19.4H31" />{wheel(7.8, 6.2)}{wheel(21.8, 3.8)}</>,
  Embolsadora: <><path d="M17.5 27H5.4a3.6 3.6 0 0 1-3.6-3.6c0-5.8 3.6-9.6 9-9.6h6.7zM8.2 14.6V27M12.9 13.8V27M19.6 6.5h11l-2.9 6.2h-5.2zM25.1 12.7v3M17.5 15.8h9.2a2 2 0 0 1 2 2v2.6" />{wheel(25.4, 3.3)}</>,
  'Pala cargadora': <><path d="M1.6 19.4v-5.2H8V6.5h6.8l2 7.9v4.4M16.2 11.8l7.6 5M23.8 15.4v9l6.8 2.4-2-5.4z" />{wheel(6, 4)}{wheel(15.6, 4)}</>,
  Camioneta: <><path d="M4 22.4H1.8v-9h10.4V6.8h6.2l4.2 6.6h4.6a3 3 0 0 1 3 3v6h-2.2M11.2 22.4h9.4M12.2 13.4h10.4" />{wheel(7.6, 3.8)}{wheel(24.2, 3.8)}</>,
  Acoplado: <><path d="M2.4 8.5h21.8v11H2.4zM9.7 8.5v11M17 8.5v11M24.2 19.5H31" />{wheel(7.8, 3.7)}{wheel(18.8, 3.7)}</>,
  Implemento: <path d="M2.6 7.5h20.8v4.4H2.6zM23.4 9.7h2.4l5.2 4M7.4 11.9C2.2 15.5 2.4 21.5 8.2 26M14.8 11.9c-5.2 3.6-5 9.6.8 14.1M22.2 11.9c-5.2 3.6-5 9.6.8 14.1" />,
  Otra: <><path d="m16 4.6 9.9 5.7v11.4L16 27.4l-9.9-5.7V10.3z" /><circle cx="16" cy="16" r="4.2" /></>,
};

export const MachineIcon = ({ category }: { category: string }) => <svg className="ico maq" viewBox="0 0 32 32" aria-hidden="true">{DRAWINGS[category as Category] ?? DRAWINGS.Otra}</svg>;

/** El dibujo en su cuadrito, que además dice cómo está: rojo, ámbar o, si anda bien, sin color. Con apodo el texto no dice qué es, y se lo dice a quien no ve el dibujo. */
export const MachineTile = ({ m, tone }: { m: Pick<Machine, 'category' | 'nickname'>; tone: string }) => (
  <span className={`ti maq ${tone === 'ok' ? 'mu' : tone}`}><MachineIcon category={m.category} />{m.nickname && <span className="sr">{m.category}</span>}</span>
);

export const MachineChip = ({ m, on, onClick }: { m: Machine; on?: boolean; onClick: () => void }) => <Chip className="maq" on={on} onClick={onClick}><MachineIcon category={m.category} />{machineName(m)}</Chip>;

/** Como las hojas de un libro de Excel: la primera tiene todas las máquinas y después hay una para cada una, siempre en el mismo lugar. */
export function MachineTabs({ current }: { current: string | null }) {
  const { view } = useApp(), box = useRef<HTMLElement>(null), open = current ? view.data.machines.get(current) : undefined;
  const list = inOrder(view.machines);
  useLayoutEffect(() => {
    const here = box.current?.querySelector<HTMLElement>('[aria-current]');
    if (here) box.current!.scrollLeft = here.offsetLeft - (box.current!.clientWidth - here.offsetWidth) / 2;
  }, [current, view.machines.length]);
  return (
    <nav className="tabs" aria-label="Hojas" ref={box}>
      <a href="#/maquinas" aria-current={current ? undefined : 'page'}>Todas</a>
      {[...list, ...(open?.archived ? [open] : [])].map((m) => { const [tone, label] = STATE[view.state.get(m.id) ?? 'operativa']; return (
        <a key={m.id} href={`#/maquinas/${m.id}`} aria-current={m.id === current ? 'page' : undefined}>
          <MachineIcon category={m.category} />{machineName(m)}{!m.archived && tone !== 'ok' && <><i className={tone} /><span className="sr">, {label.toLowerCase()}</span></>}
        </a>); })}
    </nav>
  );
}

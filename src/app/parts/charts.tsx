/** Dos gráficos de una sola serie: barras por máquina y columnas por mes. */
import { useId, useState, type ReactNode } from 'react';
import { Button } from './kit';

export interface Mark { key: string; label: string; value: number; icon?: ReactNode }

const FEW = 8;

/** Barras de mayor a menor, con el valor al final de cada una. Si son muchas, primero las que más pesan. */
export function Bars({ title, marks, format, onPick }: { title: string; marks: Mark[]; format: (n: number) => string; onPick: (key: string) => void }) {
  const id = useId(), max = Math.max(...marks.map((m) => m.value)), [open, setOpen] = useState(false);
  return (
    <figure className="card chart" aria-labelledby={id}>
      <figcaption id={id}>{title}</figcaption>
      <ul className="bars">{(open ? marks : marks.slice(0, FEW)).map((m) => (
        <li key={m.key}><button type="button" onClick={() => onPick(m.key)}>
          {m.icon}<span className="bars-n">{m.label}</span>
          <span className="bars-b"><i style={{ width: `${Math.max(1, (m.value / max) * 100)}%` }} /><b>{format(m.value)}</b></span>
        </button></li>))}</ul>
      {marks.length > FEW && <Button kind="link" onClick={() => setOpen(!open)}>{open ? 'Ver menos' : `Ver las ${marks.length}`}</Button>}
    </figure>
  );
}

/** Un tope redondo para el eje: 1, 2, 2,5 o 5 por una potencia de diez. */
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= n) ?? 10) * p;
}

export function Columns({ title, marks, format, compact }: { title: string; marks: Mark[]; format: (n: number) => string; compact: (n: number) => string }) {
  const id = useId(), [on, setOn] = useState<number | null>(null);
  const max = niceMax(Math.max(...marks.map((m) => m.value))), top = marks.reduce((a, m, i) => (m.value > marks[a]!.value ? i : a), 0);
  return (
    <figure className="card chart" aria-labelledby={id}>
      <figcaption id={id}>{title}</figcaption>
      <div className="cols" onPointerLeave={() => setOn(null)}>
        <div className="cols-y" aria-hidden="true">{[max, max / 2, 0].map((n) => <span key={n}>{compact(n)}</span>)}</div>
        <div className={marks.length > 6 ? 'cols-p many' : 'cols-p'}>
          {marks.map((m, i) => (
            <button type="button" key={m.key} aria-label={`${m.label}: ${format(m.value)}`} className={on === i ? 'on' : ''} onPointerEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)}>
              <span className="cols-a"><i style={{ height: `${(m.value / max) * 100}%` }}>{i === top && on === null && <b>{compact(m.value)}</b>}</i></span>
              <small>{m.label.split(' ')[0]}</small>
              {on === i && <span className={`tip ${i < marks.length / 3 ? 'l' : i > (marks.length * 2) / 3 ? 'r' : ''}`}><b>{format(m.value)}</b>{m.label}</span>}
            </button>
          ))}
        </div>
      </div>
      <details><summary>Ver como tabla</summary><table><tbody>{marks.map((m) => <tr key={m.key}><th scope="row">{m.label}</th><td>{format(m.value)}</td></tr>)}</tbody></table></details>
    </figure>
  );
}

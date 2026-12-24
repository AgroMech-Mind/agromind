/** Una planilla: los títulos arriba, una cosa por renglón, y los totales a la vista. */
import type { ReactNode } from 'react';
import { NARROW, useRoom } from '../room';
import { Icon } from './icons';

export interface Col<R, G = unknown> {
  head: string;
  cell: (r: R) => ReactNode;
  /** El subtotal de cada grupo, en su columna. */
  sum?: (g: G) => ReactNode;
  /** Cifras a la derecha, fechas sin cortar, lo principal con todo el lugar que sobre (si son dos, se lo reparten), o un botón. */
  kind?: 'num' | 'date' | 'main' | 'act';
  /** Desde cuánto lugar se dibuja. Lo que no entra no queda escondido a un costado: se dice en otra columna del mismo renglón. */
  from?: number;
  tone?: (r: R) => string | false | undefined;
  /** Ancho fijo, para que las columnas no cambien de tamaño según lo que digan. */
  w?: string;
  sort?: { on: boolean; run: () => void };
}
/** `toggle` cierra y abre el grupo: el título y su subtotal quedan siempre a la vista. */
export interface Group<R> { key: string; name?: ReactNode; rows: readonly R[]; shut?: boolean; toggle?: () => void }

interface Props<R, G extends Group<R>> {
  label: string;
  cols: Col<R, G>[];
  groups: readonly G[];
  /** Los totales, arriba de todo. */
  total?: G;
  id: (r: R) => string;
  /**
   * Tocar el renglón en cualquier parte. En la columna principal va además un botón `open` o un enlace de verdad,
   * para el teclado y los lectores de pantalla: el toque en el botón también le llega al renglón.
   */
  onOpen?: (r: R) => void;
  /** Lo que ocupa como mucho, si va al lado de otra. */
  most?: number;
}

export function Grid<R, G extends Group<R> = Group<R>>({ label, cols, groups, total, id, onOpen, most = 9 }: Props<R, G>) {
  const room = Math.min(useRoom(), most), shown = cols.filter((c) => room >= (c.from ?? NARROW)), first = shown.findIndex((c) => c.sum), lead = Math.max(1, first);
  const name = (g: G) => (g.toggle ? <button type="button" aria-expanded={!g.shut} onClick={g.toggle}><Icon name="next" />{g.name}</button> : g.name);
  const scope = (g: G) => (g === total ? 'row' : 'rowgroup');
  const sums = (g: G) => (first < 0 ? <th scope={scope(g)} colSpan={shown.length}>{name(g)}</th>
    : <><th scope={scope(g)} colSpan={lead}>{name(g)}</th>{shown.slice(lead).map((c) => <td key={c.head} className={c.kind}>{c.sum?.(g)}</td>)}</>);
  return (
    <div className="pl">
      <table className={shown.some((c) => c.w) ? 'fixed' : shown.filter((c) => c.kind === 'main').length > 1 ? 'duo' : undefined}>
        <caption className="sr">{label}</caption>
        <thead className="night"><tr>{shown.map((c) => (
          <th key={c.head} scope="col" className={c.kind} style={c.w ? { width: c.w } : undefined} aria-sort={c.sort ? (c.sort.on ? 'other' : 'none') : undefined}>
            {c.sort ? <button type="button" onClick={c.sort.run}>{c.head}</button> : c.kind === 'act' ? <span className="sr">{c.head}</span> : c.head}
          </th>))}</tr></thead>
        {total && <tbody className="tot"><tr>{sums(total)}</tr></tbody>}
        {groups.map((g) => (
          <tbody key={g.key}>
            {g.name != null && <tr className="grp">{sums(g)}</tr>}
            {!g.shut && g.rows.map((r) => (
              <tr key={id(r)} className={onOpen && 'row'} onClick={onOpen && ((ev) => { if (!(ev.target as Element).closest('.btn, .chip, a') && !getSelection()?.toString()) onOpen(r); })}>
                {shown.map((c) => <td key={c.head} className={[c.kind, c.tone?.(r)].filter(Boolean).join(' ') || undefined}>{c.cell(r)}</td>)}
              </tr>))}
          </tbody>))}
      </table>
    </div>
  );
}
/** Una sola tanda de renglones, sin títulos en el medio. */
export const all = <R,>(rows: readonly R[]): Group<R>[] => [{ key: '', rows }];

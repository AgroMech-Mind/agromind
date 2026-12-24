import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { addDays, dateKey } from '../../lib/derive';
import { amountsOf, date } from '../../lib/format';
import { parseNumber } from '../../lib/text';
import { typeLabel, type Unit } from '../../lib/meter';
import { SEVERITY, type EventType, type LogEvent } from '../../lib/types';
import { Icon, type IconName } from './icons';

export function Button({ kind = 'main', icon, className = '', children, ...rest }: ComponentProps<'button'> & { kind?: 'main' | 'soft' | 'ghost' | 'danger' | 'link'; icon?: IconName }) {
  return <button type="button" {...rest} className={`btn ${kind} ${className}`}>{icon && <Icon name={icon} />}{children}</button>;
}

/** Mientras la acción está en curso, repetirla no hace nada: con el teléfono lento, insistir no anota dos veces. */
export function useOnce(): (action: () => Promise<unknown>) => Promise<void> {
  const busy = useRef(false);
  return async (action) => {
    if (busy.current) return;
    busy.current = true;
    try { await action(); } finally { busy.current = false; }
  };
}

/** Botón que se apaga mientras la acción está en curso. */
export function AsyncButton({ run, children, disabled, ...rest }: Omit<ComponentProps<typeof Button>, 'onClick'> & { run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  return <Button {...rest} disabled={disabled || busy} aria-busy={busy} onClick={() => { setBusy(true); void run().finally(() => setBusy(false)); }}>{children}</Button>;
}

export function Chip({ on, className = '', ...rest }: ComponentProps<'button'> & { on?: boolean }) {
  return <button type="button" {...rest} aria-pressed={on} className={`chip ${on ? 'on' : ''} ${className}`} />;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}

/** Número escrito como se escribe acá: «1.250,5». */
export function NumberInput({ value, onChange, unit, ...rest }: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: number | null; onChange: (n: number | null) => void; unit?: string }) {
  const show = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
  const [text, setText] = useState(show(value));
  const last = useRef(value);
  // Si el valor cambió desde afuera se muestra ese; si no, se respeta lo que se está escribiendo.
  useEffect(() => { if (value !== last.current) { last.current = value; setText(show(value)); } }, [value]);
  return (
    <span className="unit">
      <input {...rest} type="text" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,]/g, '');
        setText(t);
        const n = t ? parseNumber(t) : NaN;
        last.current = Number.isFinite(n) ? n : null;
        onChange(last.current);
      }} />
      {unit && <i>{unit}</i>}
    </span>
  );
}

/** Una fecha. Se ve siempre como día, mes y año, tenga el teléfono el idioma que tenga; el calendario que se abre es el suyo. */
export function DateInput({ value, onChange, empty = 'Elegí la fecha', children, className = '', ...rest }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & { value: string; onChange: (key: string) => void; empty?: string }) {
  return (
    <span className={`date-in ${className}`}>
      <span aria-hidden="true">{children ?? (value ? date(value) : empty)}</span><Icon name="calendar" />
      <input {...rest} type="date" value={value} onChange={(e) => onChange(e.target.value)}
        // Con el mouse el calendario se abre desde cualquier parte, y no solo desde el dibujito.
        onClick={(e) => { if (matchMedia('(pointer: fine)').matches) try { e.currentTarget.showPicker?.(); } catch { /* se escribe */ } }} />
    </span>
  );
}

/** Cuándo pasó: hoy, ayer o cualquier otro día. */
export function WhenField({ label, value, onChange, min, hint }: { label: string; value: string; onChange: (key: string) => void; min?: string; hint?: ReactNode }) {
  const now = new Date(), today = dateKey(now), yesterday = dateKey(addDays(now, -1));
  return <Field label={label} hint={hint}>{(id) => (
    <span className="when">
      <DateInput id={id} value={value} min={min} max={today} required onChange={(k) => { if (k) onChange(k); }} />
      <Chip on={value === today} onClick={() => onChange(today)}>Hoy</Chip>
      {(!min || min <= yesterday) && <Chip on={value === yesterday} onClick={() => onChange(yesterday)}>Ayer</Chip>}
    </span>)}</Field>;
}

/** Ventana que sube desde abajo en el teléfono y va al centro en pantallas grandes. */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), outside = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    document.documentElement.classList.add('locked');
    return () => document.documentElement.classList.remove('locked');
  }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      // Se cierra tocando afuera, salvo que el toque haya empezado adentro, como al seleccionar un texto.
      onMouseDown={(e) => { outside.current = e.target === ref.current; }}
      onClick={(e) => { if (outside.current && e.target === ref.current) onClose(); }}>
      <div className="sheet-in">
        <header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button></header>
        <div className="sheet-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

const TYPE_ICON: Record<EventType, IconName> = { falla: 'alert', mant: 'wrench', comb: 'fuel', horas: 'clock', nota: 'note', pend: 'flag', registro: 'plus', orden: 'list', diag: 'search', rep: 'wrench' };
export const severityTone = (s: number | null): string => ((s ?? 0) >= 2 ? 'er' : s === 1 ? 'wn' : 'mu');
export const typeTone = (e: Pick<LogEvent, 'type' | 'severity'>): string => (e.type === 'falla' ? severityTone(e.severity) : e.type === 'mant' || e.type === 'rep' ? 'ok' : e.type === 'pend' ? 'wn' : 'mu');

export const TypeIcon = ({ e }: { e: Pick<LogEvent, 'type' | 'severity'> }) => <span className={`ti ${typeTone(e)}`}><Icon name={TYPE_ICON[e.type]} /></span>;
export const typeText = (e: Pick<LogEvent, 'type' | 'severity'>, u: Unit): string =>
  (e.type === 'falla' && e.severity != null ? `Falla ${SEVERITY[e.severity]!.toLowerCase()}` : typeLabel(e.type, u));
export const Badge = ({ tone, icon, children }: { tone: string; icon?: IconName; children: ReactNode }) => <span className={`badge ${tone}`}>{icon && <Icon name={icon} />}{children}</span>;

export function Amounts({ e, u }: { e: LogEvent; u: Unit }) {
  const list = amountsOf(e, u);
  return list.length ? <span className={`amounts ${e.reading_ok ? '' : 'off'}`}>{list.join(' · ')}</span> : null;
}

/** Datos en renglones, sin recuadros: no queda ninguno colgado cuando no entran todos en el ancho. */
export const Facts = ({ list }: { list: [label: string, ...values: string[]][] }) => <dl className="facts">{list.map(([k, ...v]) => <div key={k}><dt>{k}</dt>{v.map((x) => <dd key={x}>{x}</dd>)}</div>)}</dl>;

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={34} /><h3>{title}</h3>{children && <div>{children}</div>}</div>;
}

export function Section({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return <section className="sec"><div className="sec-h"><h2>{title}{count != null && <span className="count">{count}</span>}</h2>{action}</div>{children}</section>;
}

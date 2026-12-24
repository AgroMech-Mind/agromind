import type { Currency, LogEvent, Machine } from './types';
import { dateKey, type TaskStatus } from './derive';
import { unitOf, type Unit } from './meter';

const N0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const N1 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
const N2 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const CENTS = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const number = (n: number, decimals: 0 | 1 | 2 = 1): string => (decimals === 0 ? N0 : decimals === 1 ? N1 : N2).format(n);
/** Lo que marca o lo que anduvo: «4.830 h», «85.200 km». */
export const meter = (n: number, u: Unit): string => `${N1.format(n)}\u00a0${u}`;
export const liters = (n: number): string => `${N1.format(n)}\u00a0L`;
/** Con centavos solo si los tiene, y siempre los dos: «US$ 4.380,50». */
export const money = (n: number, c: Currency): string => `${c === 'USD' ? 'US$' : '$'}\u00a0${(Math.round(n * 100) % 100 ? CENTS : N0).format(n)}`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${N0.format(n)} ${n === 1 ? one : many}`;

/** El interno, si es uno de verdad: muchos ponen «-» para no dejarlo vacío. */
export const internal = (m: Pick<Machine, 'internal_code'>): string => (/[\p{L}\d]/u.test(m.internal_code ?? '') ? m.internal_code! : '');
/** Nombre corto: el apodo, o marca y modelo. */
export function machineName(m: Pick<Machine, 'nickname' | 'brand' | 'model' | 'category' | 'internal_code'>): string {
  if (m.nickname) return m.nickname;
  return [m.brand, m.model].filter(Boolean).join(' ') || [m.category, internal(m)].filter(Boolean).join(' ');
}
/** «al Rojo», «a John Deere 6155M». */
export const toMachine = (m: Parameters<typeof machineName>[0]): string => `a ${machineName(m)}`.replace(/^a el /i, 'al ');
/** Lo que completa al nombre: si hay apodo, marca y modelo; si no, la categoría. Más el interno. */
export function machineDetail(m: Pick<Machine, 'nickname' | 'brand' | 'model' | 'category' | 'internal_code'>): string {
  const model = [m.brand, m.model].filter(Boolean).join(' ');
  return [m.nickname && model ? model : model ? m.category : '', internal(m)].filter(Boolean).join(' · ');
}

const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MONTH = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const parse = (d: string | Date): Date => {
  if (d instanceof Date) return d;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); // una fecha sola es local, no UTC
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(d);
};

export function day(value: string | Date, now = new Date()): string {
  const d = parse(value), key = dateKey(d);
  if (key === dateKey(now)) return 'Hoy';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (key === dateKey(y)) return 'Ayer';
  const days = Math.abs(+now - +d) / 864e5;
  // El año sólo hace falta cuando es otro y queda lejos: en Nochebuena, «2 ene» se entiende solo.
  return `${days < 6 ? `${WEEKDAY[d.getDay()]} ` : ''}${d.getDate()} ${MONTH[d.getMonth()]}${d.getFullYear() === now.getFullYear() || days < 60 ? '' : ` ${d.getFullYear()}`}`;
}
export const time = (value: string | Date): string => {
  const d = parse(value);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const dayTime = (value: string | Date, now = new Date()): string => `${day(value, now)}, ${time(value)}`;

export function ago(value: string | Date, now = new Date()): string {
  const days = Math.round((+parse(dateKey(now)) - +parse(dateKey(parse(value)))) / 864e5);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 60) return `hace ${days} días`;
  return `hace ${plural(Math.round(days / 30), 'mes', 'meses')}`;
}

/** Cómo viene un mantenimiento: lo que manda, para la etiqueta, y lo demás, para leer al lado. */
export function dueText(t: TaskStatus, now = new Date()): { main: string; rest: string } {
  const h = t.hoursLeft, d = t.daysLeft;
  const byHours = h == null ? [] : h < 0 ? [`Pasado por ${meter(-h, t.unit)}`] : h === 0 ? ['Toca ahora']
    : [`${h === 1 ? 'Falta' : 'Faltan'} ${meter(h, t.unit)}`, t.estimate ? `${t.estimate === 1 ? 'un día' : `unos ${plural(t.estimate, 'día')}`} a este ritmo` : ''];
  const byDate = d == null ? [] : d < 0 ? [`Venció ${ago(t.dueDate!, now)}`] : d === 0 ? ['Vence hoy'] : d === 1 ? ['Vence mañana'] : [`Vence en ${d} días`, day(t.dueDate!, now)];
  const [[main = '', detail], [other, more]] = t.by === 'horas' ? [byHours, byDate] : [byDate, byHours];
  return { main, rest: [detail, more ? `${other} (${more})` : other].filter(Boolean).join(' · ') };
}

/** En qué se mide lo que dice un registro. Mientras falte saber de qué máquina es, en lo que se dijo: «a los 86 mil km». */
export const unitIn = (e: Pick<LogEvent, 'title'>, m: Pick<Machine, 'category'> | undefined): Unit => (m ? unitOf(m) : /\bkms?\b|kil[oó]metro|\ba los \d/i.test(e.title) ? 'km' : 'h');

/** Cantidades de un evento, para mostrar juntas: «4.830 h · 200 L · US$ 420». */
export function amountsOf(e: Pick<LogEvent, 'reading' | 'worked' | 'liters' | 'cost' | 'currency'>, u: Unit): string[] {
  return [
    e.reading != null && meter(Number(e.reading), u),
    e.worked != null && `+${meter(Number(e.worked), u)}`,
    e.liters != null && liters(Number(e.liters)),
    e.cost != null && Number(e.cost) > 0 && money(Number(e.cost), e.currency),
  ].filter((x): x is string => Boolean(x));
}

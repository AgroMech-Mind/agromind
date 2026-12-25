import type { Currency, LogEvent, Machine } from './types';
import { addDays, dateKey, type TaskStatus } from './derive';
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

const MONTH = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const two = (n: number): string => String(n).padStart(2, '0');
export const parse = (d: string | Date): Date => {
  if (d instanceof Date) return d;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d); // una fecha sola es local, no UTC
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(d);
};

/** Día, mes y año, siempre igual: «24/12/2026». */
export const date = (value: string | Date): string => { const d = parse(value); return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const time = (value: string | Date): string => { const d = parse(value); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const dateTime = (value: string | Date): string => `${date(value)}, ${time(value)}`;
/** «2026-12» → «Diciembre 2026», «2026» → «2026». */
export const monthName = (key: string): string => (key.length > 4 ? `${MONTH[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : key);

/** Días de calendario entre una fecha y otra: de anoche a hoy a la mañana es uno. */
export const daysBetween = (a: string | Date, b: string | Date): number => Math.round((+parse(dateKey(parse(b))) - +parse(dateKey(parse(a)))) / 864e5);

/** Hace cuánto, para acompañar a la fecha: «hace 3 días». */
export function ago(value: string | Date, now = new Date()): string {
  const days = daysBetween(value, now);
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days < 60) return `hace ${days} días`;
  if (days < 730) return `hace ${plural(Math.round(days / 30.4), 'mes', 'meses')}`;
  return `hace ${Math.floor(days / 365)} años`;
}

/** Cuándo toca: el día en que vence o, si es por horas, cerca de cuándo se llega a este ritmo. Pasado por horas no tiene fecha. */
export function dueOn(t: TaskStatus, now = new Date()): { day: Date; date: string; about: boolean } | null {
  const on = (day: Date, about = false) => ({ day, date: date(day), about });
  if (t.by === 'fecha' && t.dueDate) return on(parse(t.dueDate));
  if (t.estimate != null) return on(addDays(now, t.estimate), true);
  return t.dueDate && t.hoursLeft == null ? on(parse(t.dueDate)) : null;
}
/** Cómo viene un mantenimiento: lo que manda, para la etiqueta, y lo demás, para leer al lado. */
export function dueText(t: TaskStatus, now = new Date()): { main: string; rest: string } {
  const h = t.hoursLeft, d = t.daysLeft, on = t.dueDate ? date(t.dueDate) : '';
  const byHours = h == null ? [] : h < 0 ? [`Pasado por ${meter(-h, t.unit)}`] : h === 0 ? ['Toca ahora']
    : [`${h === 1 ? 'Falta' : 'Faltan'} ${meter(h, t.unit)}`, t.estimate ? `cerca del ${date(addDays(now, t.estimate))}` : ''];
  const byDate = d == null ? [] : d < 0 ? [`Venció el ${on}`, ago(t.dueDate!, now)] : d === 0 ? ['Vence hoy', on] : d === 1 ? ['Vence mañana', on] : [`Vence el ${on}`, `en ${d} días`];
  const [[main = '', detail], [other, more]] = t.by === 'horas' ? [byHours, byDate] : [byDate, byHours];
  return { main, rest: [detail, more ? `${other} (${more})` : other].filter(Boolean).join(' · ') };
}

/** Lo mismo para una celda angosta: la fecha, si se sabe, y una aclaración corta. */
export function dueCell(t: TaskStatus, now = new Date()): [string, string] {
  const on = dueOn(t, now);
  if (t.by === 'horas' && t.hoursLeft != null && t.hoursLeft <= 0) return t.hoursLeft ? ['Pasado', `por ${meter(-t.hoursLeft, t.unit)}`] : ['Toca ahora', ''];
  if (!on) return ['Sin fecha', 'depende del uso'];
  return [on.date, on.about ? 'aproximado' : t.daysLeft! < 0 ? 'vencido' : t.daysLeft === 0 ? 'hoy' : t.daysLeft === 1 ? 'mañana' : `en ${t.daysLeft} días`];
}

/** Cada cuánto se repite: «cada 250 h o cada 180 días». */
export const everyText = ({ task, unit }: TaskStatus): string =>
  [task.every_hours && `cada ${meter(Number(task.every_hours), unit)}`, task.every_days && `cada ${plural(task.every_days, 'día')}`].filter(Boolean).join(' o ');

/** Con lugar para dos columnas: en una cuándo toca, en la otra cuánto falta. `also` es lo que se cumple si no pasa antes lo primero. */
export function dueWide(t: TaskStatus, now = new Date()): { when: string; note: string; left: string; also: string } {
  const on = dueOn(t, now), byHours = t.by === 'horas', say = (n: number, of: (n: number) => string) => (n > 0 ? of(n) : n === 0 ? 'Toca ahora' : `Pasado por ${of(-n)}`);
  const hours = t.hoursLeft == null ? '' : say(t.hoursLeft, (n) => meter(n, t.unit)), days = t.daysLeft == null ? '' : say(t.daysLeft, (n) => plural(n, 'día'));
  const other = byHours ? t.daysLeft : t.hoursLeft, late = byHours && t.hoursLeft != null && t.hoursLeft <= 0;
  return {
    when: late ? (t.hoursLeft ? 'Vencido' : 'Ahora') : on?.date ?? 'Sin fecha', note: late ? '' : !on ? 'depende del uso' : on.about ? 'aproximado' : '',
    left: byHours ? hours : days, also: other != null && other > 0 ? `o ${byHours ? days : hours}` : '',
  };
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

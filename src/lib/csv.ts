/** Planilla que Excel en español abre bien: separada por «;», con coma decimal y acentos. */
import { date, daysBetween, machineName, time, unitIn } from './format';
import { typeLabel } from './meter';
import { repairs } from './sheet';
import { plain } from './text';
import { SEVERITY, type LogEvent } from './types';
import type { View } from './view';

type Cell = string | number | null | undefined;

function cell(v: Cell): string {
  if (v == null || v === '') return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  // Un texto que empieza así, Excel lo tomaría por una fórmula.
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: Cell[][]): string => `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;

const num = (n: number | null): number | null => (n == null ? null : Number(n));

export function historyCsv(v: View, events: readonly LogEvent[] = v.events): string {
  const unit = (e: LogEvent) => unitIn(e, v.data.machines.get(e.machine_id ?? '')), km = events.some((e) => unit(e) === 'km'), closed = repairs(v.events);
  // Los kilómetros van en sus columnas: sumados con las horas no dirían nada.
  const head = ['Fecha', 'Hora', 'Máquina', 'Interno', 'Tipo', 'Detalle', 'Gravedad', 'Horómetro', 'Horas trabajadas', ...(km ? ['Cuentakilómetros', 'Km recorridos'] : []), 'Litros', 'Costo', 'Moneda', 'Se arregló o se hizo', 'Días que llevó', 'Con qué', 'Cumple', 'Arregla', 'Mensaje original'];
  return toCsv([head, ...[...events].reverse().map((e) => {
    const by = closed.get(e.id), m = e.machine_id ? v.data.machines.get(e.machine_id) : undefined, u = unit(e);
    const use = [e.reading_ok ? num(e.reading) : null, num(e.worked)], none = [null, null];
    return [
      date(e.occurred_at), time(e.occurred_at),
      m ? machineName(m) : '', m?.internal_code, typeLabel(e.type, u), e.title, e.severity == null ? '' : SEVERITY[e.severity],
      ...(u === 'h' ? use : none), ...(km ? (u === 'km' ? use : none) : []), num(e.liters), num(e.cost), e.cost == null ? '' : e.currency === 'USD' ? 'US$' : '$',
      by && date(by.occurred_at), by && Math.max(0, daysBetween(e.occurred_at, by.occurred_at)), by?.title,
      e.task_id ? v.data.tasks.get(e.task_id)?.title : '', e.resolves_id ? v.data.events.get(e.resolves_id)?.title : '',
      e.entry_id ? v.data.entries.get(e.entry_id)?.text : '',
    ];
  })]);
}

/** «mechagro-la-esperanza-el-rojo-24-12-2026.csv» */
export const fileName = (farm: string, what: string, now: Date): string => `mechagro-${[farm, what].map((x) => plain(x).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean).join('-')}-${date(now).replace(/\//g, '-')}.csv`;

export function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

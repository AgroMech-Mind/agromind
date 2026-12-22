/** Planilla que Excel en español abre bien: separada por «;», con coma decimal y acentos. */
import { machineName } from './format';
import { SEVERITY, TYPE_LABEL, type LogEvent } from './types';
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

const two = (n: number): string => String(n).padStart(2, '0');
const num = (n: number | null): number | null => (n == null ? null : Number(n));

export function historyCsv(v: View, events: readonly LogEvent[] = v.events): string {
  const head = ['Fecha', 'Hora', 'Máquina', 'Interno', 'Tipo', 'Detalle', 'Gravedad', 'Horómetro', 'Horas trabajadas', 'Litros', 'Costo', 'Moneda', 'Cumple', 'Resuelve', 'Mensaje original'];
  return toCsv([head, ...[...events].reverse().map((e) => {
    const d = new Date(e.occurred_at), m = e.machine_id ? v.data.machines.get(e.machine_id) : undefined;
    return [
      `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`, `${two(d.getHours())}:${two(d.getMinutes())}`,
      m ? machineName(m) : '', m?.internal_code, TYPE_LABEL[e.type], e.title, e.severity == null ? '' : SEVERITY[e.severity],
      e.reading_ok ? num(e.reading) : null, num(e.worked), num(e.liters), num(e.cost), e.cost == null ? '' : e.currency === 'USD' ? 'US$' : '$',
      e.task_id ? v.data.tasks.get(e.task_id)?.title : '', e.resolves_id ? v.data.events.get(e.resolves_id)?.title : '',
      e.entry_id ? v.data.entries.get(e.entry_id)?.text : '',
    ];
  })]);
}

export function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

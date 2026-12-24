/** Filas de la base, con los mismos nombres de columna. */

export const CATEGORIES = [
  'Tractor', 'Cosechadora', 'Pulverizadora', 'Sembradora', 'Fertilizadora', 'Tolva', 'Mixer', 'Enfardadora',
  'Embolsadora', 'Pala cargadora', 'Camioneta', 'Acoplado', 'Implemento', 'Otra',
] as const;

/** Sin horómetro propio: las horas no se muestran salvo que alguien las cargue. */
export const WITHOUT_METER = new Set<string>(['Sembradora', 'Fertilizadora', 'Tolva', 'Enfardadora', 'Acoplado', 'Implemento']);

/** Tipos que la persona anota. Los demás («registro», «orden», «diag», «rep») los escribe el sistema. */
export type LogType = 'falla' | 'mant' | 'comb' | 'horas' | 'nota' | 'pend';
export type EventType = LogType | 'registro' | 'orden' | 'diag' | 'rep';
export type Currency = 'USD' | 'ARS';
export type Source = 'voz' | 'texto' | 'toque' | 'foto' | 'compartido';

export interface Machine {
  id: string;
  org_id: string;
  category: string;
  brand: string;
  model: string;
  nickname: string | null;
  internal_code: string | null;
  serial: string | null;
  year: number | null;
  /** Horas actuales según el servidor; en la app se usan las calculadas (derive.ts). En una camioneta son kilómetros (meter.ts), acá y en todo lo que se llama horas. */
  hours: number;
  /** Horas que tenía al cargarla. */
  base_hours: number;
  archived: boolean;
  created_at: string;
  updated_at?: string;
}

/** Mantenimiento programado. due_* es el primer vencimiento; every_* lo repite. */
export interface Task {
  id: string;
  machine_id: string;
  title: string;
  due_hours: number | null;
  due_date: string | null;
  every_hours: number | null;
  every_days: number | null;
  done_at: string | null;
  voided_at: string | null;
  created_at: string;
  updated_at?: string;
}

/** Lo que la persona dijo, escribió, sacó o compartió. */
export interface Entry {
  id: string;
  org_id: string;
  text: string;
  source: Source;
  photos: string[];
  occurred_at: string;
  voided_at: string | null;
  created_at: string;
  updated_at?: string;
}

/** Un hecho en la línea de tiempo. */
export interface LogEvent {
  id: string;
  org_id: string;
  entry_id: string | null;
  machine_id: string | null;
  type: EventType;
  title: string;
  severity: number | null;
  reading: number | null;
  reading_ok: boolean;
  worked: number | null;
  liters: number | null;
  cost: number | null;
  currency: Currency;
  task_id: string | null;
  resolves_id: string | null;
  doubt: boolean;
  reader: 'reglas' | 'ia' | 'persona';
  occurred_at: string;
  voided_at: string | null;
  created_at: string;
  updated_at?: string;
}

export const SEVERITY = ['Baja', 'Media', 'Alta', 'Crítica'] as const;

export const TYPE_LABEL: Record<EventType, string> = {
  falla: 'Falla', mant: 'Mantenimiento', comb: 'Combustible', horas: 'Horas', nota: 'Nota', pend: 'Pendiente',
  registro: 'Alta', orden: 'Orden de taller', diag: 'Diagnóstico', rep: 'Reparación de taller',
};

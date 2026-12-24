/**
 * Casi todas las máquinas se miden en horas; una camioneta, en kilómetros.
 * En la base es el mismo número para las dos (hours, reading, worked, due_hours, every_hours): la unidad sale del tipo de máquina.
 * Acá está todo lo que cambia entre una y otra.
 */
import type { EventType, Machine } from './types';
import { TYPE_LABEL } from './types';

export type Unit = 'h' | 'km';
const IN_KM = new Set<string>(['Camioneta']);
export const unitOf = (m: Pick<Machine, 'category'> | null | undefined): Unit => (m && IN_KM.has(m.category) ? 'km' : 'h');

interface Meter {
  name: string;
  /** Dónde se lee. */
  device: string;
  /** Cómo se llaman las dos cosas que se anotan: lo que marca y lo que se suma. */
  reading: string;
  worked: string;
  /** Un salto más grande que este entre dos lecturas se anota, pero no se aplica solo. */
  jump: number;
  /** Un número suelto hasta acá por encima de la última lectura es la nueva. */
  near: number;
  /** Lo más que se suma de una vez al contarlo. */
  most: number;
  /** Lo más que se puede sumar a mano en un solo registro: una cifra más grande es lo que marca, puesta en el lugar equivocado. */
  limit: number;
  /** Con esto por delante, un mantenimiento ya está cerca. */
  soon: number;
  /** Lo que hace en un día cualquiera, mientras no se sepa a qué ritmo anda. */
  day: number;
  /** Con menos uso que este, el consumo y el costo no dicen nada. */
  enough: number;
  /** El consumo se dice por hora, pero cada 100 kilómetros. */
  per: number;
  rate: string;
}
export const METER: Record<Unit, Meter> = {
  h: { name: 'Horas', device: 'horómetro', reading: 'Lectura de horas', worked: 'Horas trabajadas', jump: 1000, near: 500, most: 200, limit: 1000, soon: 50, day: 6, enough: 10, per: 1, rate: 'L/h' },
  km: { name: 'Kilómetros', device: 'cuentakilómetros', reading: 'Lectura de kilómetros', worked: 'Kilómetros recorridos', jump: 40_000, near: 5000, most: 5000, limit: 5000, soon: 1000, day: 100, enough: 500, per: 100, rate: 'L cada 100 km' },
};

/** «Horas» también es el tipo de un registro: en una camioneta son kilómetros. */
export const typeLabel = (type: EventType, u: Unit): string => (type === 'horas' ? METER[u].name : TYPE_LABEL[type]);

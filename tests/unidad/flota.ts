import type { ReaderMachine } from '../../src/lib/reader';

const M = (id: string, category: string, brand: string, model: string, internal_code: string, hours: number, nickname: string | null = null): ReaderMachine =>
  ({ id, category, brand, model, internal_code, hours, nickname });

export const flota = [
  M('m1', 'Tractor', 'John Deere', '6155M', 'TR-01', 4820),
  M('m2', 'Tractor', 'New Holland', 'T7.190', 'TR-02', 5310),
  M('m3', 'Tractor', 'Case IH', 'Puma 185', 'TR-03', 6120),
  M('m4', 'Tractor', 'Massey Ferguson', '6713', 'TR-04', 3150),
  M('m5', 'Sembradora', '', 'Neumática', 'SE-01', 2200),
  M('m6', 'Pulverizadora', '', 'Autopropulsada', 'PU-01', 1850),
];

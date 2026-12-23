import { expect, it } from 'vitest';
import { machineDetail, machineName } from '../../src/lib/format';

it('un interno de relleno no se muestra', () => {
  const m = { category: 'Tractor', brand: 'Valtra', model: 'S 374', nickname: null, internal_code: '-' };
  expect([machineName(m), machineDetail(m)]).toEqual(['Valtra S 374', 'Tractor']);
  expect(machineDetail({ ...m, internal_code: 'TR-01' })).toBe('Tractor · TR-01');
  expect(machineName({ ...m, brand: '', model: '', internal_code: '—' })).toBe('Tractor');
});

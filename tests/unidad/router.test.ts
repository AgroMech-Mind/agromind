/** A qué pantalla lleva cada dirección, también las que quedaron guardadas en los teléfonos. */
import { afterAll, describe, expect, it, vi } from 'vitest';

vi.stubGlobal('location', { hash: '' });
const { parse } = await import('../../src/app/router');
afterAll(() => vi.unstubAllGlobals());
const va = (hash: string) => { const { tab, id } = parse(hash); return id ? `${tab}/${id}` : tab; };

describe('las direcciones', () => {
  it('al abrir se ven las máquinas', () => expect([va(''), va('#/'), va('#/cualquiera'), va('#/maquinas')]).toEqual(['maquinas', 'maquinas', 'maquinas', 'maquinas']));
  it('cada pantalla con la suya', () => expect([va('#/maquinas/abc'), va('#/registrar'), va('#/atender'), va('#/numeros'), va('#/mas'), va('#/atender/abc')]).toEqual(['maquinas/abc', 'registrar', 'atender', 'numeros', 'mas', 'atender']));
  it('los atajos del ícono y lo que se comparte siguen yendo a registrar', () => {
    expect([va('#/?dictar=1'), va('#/?compartido=1'), va('#/?maquina=abc')]).toEqual(['registrar', 'registrar', 'registrar']);
    expect(parse('#/?maquina=abc').query.get('maquina')).toBe('abc');
    expect(parse('#/maquinas?agregar=1')).toMatchObject({ tab: 'maquinas', id: null });
  });
});

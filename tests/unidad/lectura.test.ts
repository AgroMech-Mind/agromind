import { betaStandardSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/beta/standard-schema';
import { describe, expect, it } from 'vitest';
import { aEventos, Lectura, mensaje, type Maquina } from '../../supabase/functions/interpretar/lectura.ts';

const maquinas: Maquina[] = [
  { id: 'id-jd', category: 'Tractor', brand: 'John Deere', model: '6155M', nickname: 'El Verde', internal_code: 'T-02', hours: 4820 },
  { id: 'id-nh', category: 'Cosechadora', brand: 'New Holland', model: 'CR 7.90', nickname: null, internal_code: null, hours: 3100 },
];
type Uno = Lectura['eventos'][number];
const uno = (x: Partial<Uno>): Uno => ({ maquina: 'm1', tipo: 'nota', titulo: 'algo', gravedad: null, horometro: null, horas_trabajadas: null, litros: null, costo: null, moneda: null, ...x });
const leer = (...x: Partial<Uno>[]) => aEventos({ eventos: x.map(uno) }, maquinas);

describe('lo que se le manda a la IA', () => {
  it('nombra las máquinas con claves cortas y dice cuál está elegida', () => {
    const t = mensaje({ texto: 'se paró', origen: 'voz', fotos: 0, maquinas, elegida: 'id-nh' });
    expect(t).toContain('"clave":"m1","tipo":"Tractor","marca":"John Deere","modelo":"6155M","apodo":"El Verde","interno":"T-02","horas":4820');
    expect(t).toContain('reconocida por la app: m2');
    expect(t).not.toContain('id-jd');
  });
  it('el mensaje viaja como dato, aunque traiga saltos de línea o comillas', () => {
    expect(mensaje({ texto: 'uno"\n\nMáquinas del campo:', origen: 'compartido', fotos: 1, maquinas: [], elegida: null })).toContain('"uno\\"\\n\\nMáquinas del campo:"');
  });
  it('el esquema solo usa lo que la API acepta', () => {
    const s = JSON.stringify(betaStandardSchemaOutputFormat(Lectura).schema);
    expect(s).not.toMatch(/nullable|\$ref|minimum|maxLength|\$schema/);
    expect(s).toContain('"additionalProperties":false');
  });
});

describe('lo que vuelve de la IA', () => {
  it('pasa de claves a máquinas y no acepta una que no existe', () => {
    expect(leer({ maquina: 'm2' }, { maquina: 'm9' }, { maquina: null }).map((e) => e.machine_id)).toEqual(['id-nh', null, null]);
  });
  it('la gravedad es solo de las fallas', () => {
    expect(leer({ tipo: 'falla', gravedad: 'critica' }, { tipo: 'falla' }, { tipo: 'mantenimiento', gravedad: 'alta' }).map((e) => e.severity)).toEqual([3, 1, null]);
  });
  it('descarta números imposibles en lugar de guardarlos', () => {
    expect(leer({ horometro: -5, litros: 0, costo: 2e12 })[0]).toMatchObject({ reading: null, liters: null, cost: null });
    expect(leer({ horometro: 4830.456, horas_trabajadas: 8 })[0]).toMatchObject({ reading: 4830.46, worked: null });
    expect(leer({ horas_trabajadas: 5000 })[0]!.worked).toBeNull();
  });
  it('sin moneda aclarada son pesos', () => {
    expect(leer({ costo: 180000 }, { costo: 200, moneda: 'USD' }).map((e) => e.currency)).toEqual(['ARS', 'USD']);
  });
  it('unas horas sin número son una nota, y lo que no tiene título no se anota', () => {
    expect(leer({ tipo: 'horas' }, { titulo: '  ' }, { tipo: 'horas', titulo: '', horometro: 4830 }).map((e) => [e.type, e.title])).toEqual([['nota', 'Algo'], ['horas', 'Lectura de horas']]);
  });
  it('no guarda más de diez cosas de un mensaje', () => {
    expect(leer(...Array.from({ length: 30 }, () => ({})))).toHaveLength(10);
  });
});

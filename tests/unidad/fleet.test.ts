import { describe, expect, it } from 'vitest';
import { readFleet, readMachine } from '../../src/lib/fleet';

const corta = (l: string) => {
  const m = readMachine(l);
  return m && [m.category, m.brand, m.model, m.year, m.base_hours || null, m.internal_code, m.nickname].map((x) => x ?? '-').join('|');
};

describe('una máquina por renglón', () => {
  it.each([
    ['John Deere 6155M 2019 4820 horas TR-01', 'Tractor|John Deere|6155M|2019|4820|TR-01|-'],
    ['john deere 6155m', 'Tractor|John Deere|6155M|-|-|-|-'],
    ['cosechadora New Holland CR 7.90, 3.100 hs', 'Cosechadora|New Holland|CR 7.90|-|3100|-|-'],
    ['Tractor Pauny 280A año 2012 interno 4', 'Tractor|Pauny|280A|2012|-|4|-'],
    ['Metalfor 3200 2018 2.450 h', 'Pulverizadora|Metalfor|3200|2018|2450|-|-'],
    ['tolva cestari 2015', 'Tolva|Cestari|-|2015|-|-|-'],
    ['Sembradora Agrometal TX Mega', 'Sembradora|Agrometal|TX Mega|-|-|-|-'],
    ['1) Case Puma 185 6120hs', 'Tractor|Case IH|Puma 185|-|6120|-|-'],
    ['- Massey 6713 "El Colorado"', 'Tractor|Massey Ferguson|6713|-|-|-|El Colorado'],
    ['valtra a950, le decimos la petisa', 'Tractor|Valtra|A950|-|-|-|la petisa'],
    ['El Rojo, tractor Case Puma 185', 'Tractor|Case IH|Puma 185|-|-|-|El Rojo'],
    ['el rojo case puma 185 6120hs', 'Tractor|Case IH|Puma 185|-|6120|-|El rojo'],
    ['La Petisa: Valtra A950', 'Tractor|Valtra|A950|-|-|-|La Petisa'],
    ['El Colorado (Massey 6713)', 'Tractor|Massey Ferguson|6713|-|-|-|El Colorado'],
    ['el viejo 6713', 'Tractor|-|6713|-|-|-|El viejo'],
    ['La Juana', 'Otra|-|-|-|-|-|La Juana'],
    // Un artículo suelto no es un apodo.
    ['La cosechadora New Holland CR 7.90', 'Cosechadora|New Holland|CR 7.90|-|-|-|-'],
    ['el john deere 6155m', 'Tractor|John Deere|6155M|-|-|-|-'],
    ['la 6713', 'Tractor|-|6713|-|-|-|-'],
    ['El Case Puma, le decimos el Rojo', 'Tractor|Case IH|Puma|-|-|-|el Rojo'],
    ['john deere s680', 'Cosechadora|John Deere|S680|-|-|-|-'],
    ['Rastra de discos', 'Implemento|-|Rastra de discos|-|-|-|-'],
    ['cabezal maicero Mainero 2014', 'Implemento|Mainero|Cabezal maicero|2014|-|-|-'],
    ['carretón', 'Acoplado|-|Carretón|-|-|-|-'],
    ['Pulverizadora autopropulsada', 'Pulverizadora|-|Autopropulsada|-|-|-|-'],
    ['6713', 'Tractor|-|6713|-|-|-|-'],
    ['  ', null], ['---', null],
  ])('«%s»', (linea, esperado) => expect(corta(linea)?.replace(/\|\|/g, '|-|').replace(/\|\|/g, '|-|')).toBe(esperado ?? undefined));

  it('varias juntas', () => {
    expect(readFleet('John Deere 6155M\n\nCase Puma 185\n- tolva Cestari')).toHaveLength(3);
    expect(readFleet('John Deere 6155M; Case Puma 185')).toHaveLength(2);
  });
});

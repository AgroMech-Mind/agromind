import { describe, expect, it } from 'vitest';
import { bestHeard, candidatesFor, readPhrase, type ReaderMachine } from '../../src/lib/reader';

const M = (category: string, brand: string, model = '', nickname: string | null = null): ReaderMachine => ({ id: nickname ?? (brand || model), category, brand, model, nickname, internal_code: null, hours: 0 });
const lee = (frase: string, maquinas: ReaderMachine[]) => readPhrase(frase, maquinas).events.map((e) => `${e.machine_id ?? '?'}|${e.type}|${e.title}`);

const campo = [M('Tractor', 'Fendt', '818'), M('Tractor', 'Pauny', 'EVO 280'), M('Sembradora', 'Bertini', '32000'), M('Tolva', 'Akron')];

describe('nombres que el dictado escribe como le suenan', () => {
  it.each([
    ['Le cambié la correa al Pawn', 'Pauny|mant|Le cambié la correa'],
    ['se arregló el embrague del pauli', 'Pauny|mant|Se arregló el embrague'],
    ['el pauni no arranca', 'Pauny|falla|No arranca'],
    ['el tractor pauli pierde aceite', 'Pauny|falla|Pierde aceite'],
    ['pauli: no arranca', 'Pauny|falla|No arranca'],
    ['el embrague del pauli patina mucho', 'Pauny|falla|El embrague del Pauny patina mucho'],
    ['cargué 200 litros al pau ni', 'Pauny|comb|Cargué 200 litros'],
    ['la vertini se trabó', 'Bertini|falla|Se trabó'],
    ['la acron tiene una goma pinchada', 'Akron|falla|Tiene una goma pinchada'],
    ['pierde aceite el fent', 'Fendt|falla|Pierde aceite'],
  ])('%s', (frase, esperado) => expect(lee(frase, campo)).toEqual([esperado]));

  it('en una frase con dos máquinas, cada cosa va a la suya', () => {
    expect(readPhrase('cargué 200 al fendt y 150 al pauli', campo).events.map((e) => [e.machine_id, e.liters])).toEqual([['Fendt', 200], ['Pauny', 150]]);
    expect(lee('engrasé la vertini y la acron', campo).map((x) => x.split('|')[0])).toEqual(['Bertini', 'Akron']);
  });

  it.each([
    ['Agrometal', 'la agro metal se trabó'], ['Metalfor', 'la metal for pierde caldo'], ['Crucianelli', 'la crucianeli se trabó'], ['Zanello', 'el sanelo no arranca'], ['Valtra', 'el balta no arranca'], ['Gherardi', 'la gerardi se trabó'],
    ['Gherardi', 'la Girardi se trabó'], ['Cestari', 'la sestari pierde granos'], ['Massey Ferguson', 'el masi no arranca'], ['Kubota', 'el cubota no arranca'], ['Vermeer', 'la vermer no ata'], ['Claas', 'la clase no arranca'], ['Case IH', 'el queis no arranca'],
  ])('%s: «%s»', (marca, frase) => expect(readPhrase(frase, [M('Otra', marca), M('Otra', 'Pauny')]).events[0]!.machine_id).toBe(marca));
});

describe('una palabra corriente sigue siendo lo que es', () => {
  it.each([
    ['Zetor', 'se trabó el sector de la dirección'], ['Kubota', 'se rompió la cubeta del grano'], ['Kubota', 'se voló la capota'], ['Súper Walter', 'pierde aceite por el cárter'], ['Súper Walter', 'anda súper bien'],
    ['Altina', 'se rompió la antena'], ['Altina', 'fue en la última pasada'], ['Migra', 'se pinchó la rueda negra'], ['Migra', 'mirá, no arranca'], ['Fercam', 'se quedó cerca de la tranquera'],
    ['Caimán', 'se queman las luces'], ['Mainero', 'lo dejé en el gallinero'], ['Mainero', 'se rompió el maicero'], ['Case IH', 'se rompió la caja'], ['Case IH', 'en el caso de la correa, no sirve'],
    ['Zanello', 'salió aceite por la tapa'], ['Giorgi', 'se lo llevó el Jorge'], ['Massey Ferguson', 'lo arregla el Maxi'], ['Vermeer', 'empezó a perder aceite'], ['Pauny', 'se rompió la palanca'],
    ['Valtra', 'le puse la batería Varta'], ['Jacto', 'la arreglé en el acto'], ['Praba', 'se rompió la traba'], ['Metalfor', 'se tapó el filtro de metal'],
  ])('%s: «%s»', (marca, frase) => expect(candidatesFor(frase, [M('Otra', marca), M('Otra', 'Lonking')])).toEqual([]));

  it('un apodo es una palabra cualquiera: tiene que sonar casi igual', () => {
    const dos = [M('Tractor', '', '', 'Tordillo'), M('Tractor', 'Pauny')];
    expect(candidatesFor('se cortó el tornillo', dos)).toEqual([]);
    expect(candidatesFor('se cortó la correa del tordiyo', dos)).toEqual(['Tordillo']);
  });
});

describe('ante la duda, pregunta', () => {
  it('dos nombres igual de cerca', () => {
    const dos = [M('Sembradora', 'Bertini'), M('Sembradora', 'Tanzi'), M('Tolva', 'Cestari')];
    expect(candidatesFor('se trabó la bertini', dos)).toEqual(['Bertini']);
    const iguales = [M('Tractor', '', 'Balero'), M('Tractor', '', 'Palero')];
    expect(candidatesFor('no arranca el valero', iguales)).toEqual(['Balero']);
    expect(candidatesFor('no arranca el faler', iguales)).toEqual([]);
  });
  it('el nombre bien dicho manda sobre el parecido', () => {
    const dos = [M('Tractor', 'Pauny'), M('Tractor', 'Valtra', '', 'Pauli')];
    expect(candidatesFor('no arranca el pauli', dos)).toEqual(['Pauli']);
    expect(candidatesFor('no arranca el pauny', dos)).toEqual(['Pauny']);
  });
  it('dos de la misma marca: propone las dos', () => {
    const dos = [M('Tractor', 'Pauny', 'EVO 280', 'Uno'), M('Tractor', 'Pauny', '500', 'Dos'), M('Tractor', 'Valtra')];
    expect(candidatesFor('no arranca el pauli', dos)).toEqual(['Uno', 'Dos']);
  });
});

it('de las versiones del dictado, la primera que nombra una máquina', () => {
  expect(bestHeard(['se cortó la correa del palo ni', 'se cortó la correa del pauny'], campo)).toBe('se cortó la correa del pauny');
  expect(bestHeard(['la tolva pierde granos', 'el fendt pierde granos'], campo)).toBe('la tolva pierde granos');
  expect(bestHeard(['no arranca', 'no arranco'], campo)).toBe('no arranca');
  expect(bestHeard([''], campo)).toBe('');
});

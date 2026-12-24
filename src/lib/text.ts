const ACCENTS = 'áéíóúüñë', PLAIN = 'aeiouune';

/** Minúsculas y sin acentos, conservando el largo: los índices valen también en el texto original. */
export const plain = (s: string): string =>
  s.normalize('NFC').toLowerCase().replace(/[áéíóúüñë]/g, (c) => PLAIN[ACCENTS.indexOf(c)]!);

/** «4.830» → 4830, «1.250,5» → 1250.5, «10,5» → 10.5 */
export const parseNumber = (s: string): number =>
  parseFloat(s.trim().replace(/[.,](?=\d{3}(?!\d))/g, '').replace(',', '.'));

export const words = (s: string): string[] => plain(s).match(/[a-z0-9]+/g) ?? [];

export const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const UNITS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, quinientos: 500, quinientas: 500, setecientos: 700,
  setecientas: 700, novecientos: 900, novecientas: 900,
};
for (const [w, n] of [['dos', 2], ['tres', 3], ['cuatro', 4], ['seis', 6], ['ocho', 8]] as const) {
  UNITS[`${w}cientos`] = UNITS[`${w}cientas`] = n * 100;
}
/** «21» → 21, «tres» → 3, «primero» → 1 */
export const smallNumber = (w: string): number => (/^\d/.test(w) ? Number(w) : w === 'primero' ? 1 : UNITS[w] ?? NaN);
const NUMBER_WORD = `(?:${Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|')}|mil)`;
const UNIT_WORD = '(?:horas?|hrs?|hs?|kms?|kilometros?|litros?|lts?|pesos|dolares|lucas|millon(?:es)?|gas ?oil)';
const SPOKEN = new RegExp(`\\b${NUMBER_WORD}(?:\\s+(?:y\\s+)?${NUMBER_WORD})*\\b(?=(\\s+(?:de\\s+)?${UNIT_WORD}\\b)?)`, 'g');

/** «doscientos litros» → «200 litros», «ciento ochenta mil» → «180000». El resto del texto no cambia de lugar. */
export function spokenNumbers(t: string): string {
  return t.replace(SPOKEN, (m: string, unit?: string) => {
    let total = 0, part = 0;
    for (const w of m.split(/\s+/)) {
      if (w === 'y') continue;
      if (w === 'mil') { total += (part || 1) * 1000; part = 0; } else part += UNITS[w]!;
    }
    // Sin una unidad detrás, los números chicos son palabras comunes: «una rueda y dos correas», «mil gracias».
    if (!unit && (total + part < 20 || m.startsWith('mil'))) return m;
    const n = String(total + part);
    return n.length <= m.length ? n.padStart(m.length) : m;
  })
    // «un palo y medio» → «1,5 palo», «dos palos trescientos» → «2 palos 300», «salió un palo» → «salió 1 palo». «Un palo» a secas no: puede ser un palo.
    .replace(/(\d+|\bun)\s+(millon(?:es)?|palos?)\s+y\s+medio\b/g, (m, n: string, unit: string) => `${n === 'un' ? 1 : n},5 ${unit}`.padEnd(m.length))
    .replace(/(\b(?:sali[oe]|salieron|costo|costaron|pague|pagamos|gaste|gastamos|cobro|cobraron)\s+(?:unos\s+|casi\s+|como\s+)?)?\b(un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)(\s+palos?\b)(\s+\d)?/g,
      (m, price: string | undefined, n: string, palos: string, more: string | undefined) => (price || more ? `${price ?? ''}${String(UNITS[n]).padStart(n.length)}${palos}${more ?? ''}` : m))
    .replace(/\bmedio (millon|palo)\b/g, (m, unit: string) => `0,5 ${unit}`.padEnd(m.length));
}

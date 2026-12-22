/**
 * Hace de API de Claude en las pruebas: contesta según lo que dice el mensaje y recuerda el último pedido.
 * GET /ultimo devuelve lo que se le mandó.
 */
import { createServer } from 'node:http';

const evento = (x) => ({ maquina: null, tipo: 'nota', titulo: 'Prueba', gravedad: null, horometro: null, horas_trabajadas: null, litros: null, costo: null, moneda: null, ...x });
const CASOS = [
  [/quedó tirada en el lote/, [evento({ maquina: 'm1', tipo: 'falla', titulo: 'quedó tirada en el lote 8', gravedad: 'critica' })]],
  [/varias cosas/, [
    evento({ maquina: 'm1', tipo: 'mantenimiento', titulo: 'Cambio de la bomba de agua', costo: 350000, moneda: 'ARS' }),
    evento({ maquina: 'm9', tipo: 'pendiente', titulo: 'Comprar correa' }),
    evento({ maquina: 'm1', tipo: 'horas', titulo: '', horometro: -5 }),
  ]],
];
const texto = (t, extra = {}) => ({
  id: 'msg_prueba', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: t === null ? [] : [{ type: 'text', text: t }],
  stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 90 }, ...extra,
});

function contestar(pedido) {
  const partes = pedido.messages[0].content, dicho = partes.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (/prueba clave/.test(dicho)) return [401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }];
  if (/prueba saturada/.test(dicho)) return [529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }];
  if (/prueba negativa/.test(dicho)) return [200, texto(null, { stop_reason: 'refusal' })];
  if (/prueba cortada/.test(dicho)) return [200, texto('{"eventos":[{"maquina":"m1","tipo":"fal', { stop_reason: 'max_tokens' })];
  if (/prueba esquema/.test(dicho)) return [200, texto(null, { stop_reason: 'schema_enforcement_failed' })];
  if (partes.some((c) => c.type === 'image') && /No hay mensaje escrito/.test(dicho)) return [200, texto(JSON.stringify({ eventos: [evento({ maquina: /reconocida por la app: (m\d+)/.exec(dicho)?.[1] ?? 'm1', tipo: 'horas', titulo: 'Lectura del horómetro', horometro: 5012 })] }))];
  return [200, texto(JSON.stringify({ eventos: CASOS.find(([r]) => r.test(dicho))?.[1] ?? [] }))];
}

let ultimo = null;
createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (d) => { cuerpo += d; }).on('end', () => {
    const enviar = (estado, x) => res.writeHead(estado, { 'Content-Type': 'application/json' }).end(JSON.stringify(x));
    if (req.method === 'GET') return enviar(200, ultimo);
    const pedido = JSON.parse(cuerpo);
    ultimo = { ruta: req.url, cabeceras: req.headers, pedido };
    enviar(...contestar(pedido));
  });
}).listen(4010, () => console.log('Claude de mentira en el puerto 4010'));

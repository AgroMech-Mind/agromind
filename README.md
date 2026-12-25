# Mechagro

El historial de la maquinaria de un campo, sin formularios. Quien administra las máquinas dice qué pasó («El 6155 pierde aceite por el cárter, 4830 horas») y la app lo anota: la máquina, si es falla, service, gasoil u horas, qué día fue, qué tan grave es y cuánto costó. Al abrirla se ve una planilla con toda la maquinaria y cómo está cada una, y cada máquina tiene su hoja, con el historial fecha por fecha.

- **Página:** <https://agromech-mind.github.io/agromind/>
- **App:** <https://agromech-mind.github.io/agromind/app/>. Se instala desde el navegador y anda sin señal.

Antes se llamaba AgroMind. Ese nombre sigue en la dirección y en las claves internas (`agromind-…`) con las que cada teléfono encuentra lo que tiene guardado: si se cambian, quien ya usa la app pierde lo que no se haya enviado.

Por ahora es para quien tiene o administra las máquinas. El módulo de talleres está en pausa: la versión anterior quedó en el commit `2a6ee04` y sus tablas siguen en la base.

## Cómo está hecho

| Carpeta | Qué hay |
|---|---|
| `src/index.html`, `src/site/` | La página pública. Su demostración usa el mismo lector de frases que la app |
| `src/app/` | La app (React). Funciona como app instalada, con y sin señal |
| `src/lib/` | Las reglas, sin pantallas ni red: leer una frase, calcular horas, vencimientos y costos, y armar el Excel |
| `src/data/` | Lo guardado en el teléfono y la sincronización con Supabase |
| `supabase/migrations/` | La base de datos: tablas, permisos y funciones |
| `supabase/functions/interpretar/` | Lee con Claude las frases dudosas y las fotos |
| `tests/`, `e2e/` | Pruebas de las reglas, de la base y de la app en un navegador real |

Seis ideas que conviene respetar:

1. **Todo es un evento.** Cada cosa que pasa es una fila en `events` y nunca se borra, se anula. Las horas, los vencimientos y los gastos se calculan a partir de ahí, así corregir o deshacer deja siempre las cuentas bien.
2. **Primero se guarda, después se sube.** La app escribe en el teléfono y sincroniza cuando puede. Los identificadores los pone el teléfono, por eso reenviar no duplica.
3. **La IA completa, no decide.** Lo claro lo resuelve el lector de `src/lib/reader.ts` en el teléfono, sin costo. Si el dictado escribe mal una marca («Pawn» por Pauny), `src/lib/hearing.ts` la reconoce por cómo suena, solo entre las máquinas del campo. Solo lo dudoso y las fotos van a Claude, y lo que corrige una persona vale más.
4. **Cada máquina, en su unidad.** Casi todas van en horas; una camioneta, en kilómetros. En la base son las mismas columnas (`hours`, `reading`, `worked`…) y la unidad sale del tipo de máquina: todo lo que cambia entre una y otra está en `src/lib/meter.ts`. La función de IA tiene su propia lista en `lectura.ts`, y `npm test` controla que coincidan.
5. **Todo lleva su fecha, en día, mes y año.** `occurred_at` es cuándo pasó y `created_at` cuándo se anotó: las pantallas y los cálculos usan el primero. `src/lib/dates.ts` entiende las fechas dichas («ayer», «el 12/11») y `date()`, en `src/lib/format.ts`, las escribe. El día es el del teléfono de quien anota.
6. **El Excel dice lo mismo que la app.** Se arma en el teléfono, también sin señal: `src/lib/workbook.ts` decide qué lleva cada hoja con las mismas cuentas que las pantallas (`src/lib/sheet.ts`), y `src/lib/xlsx.ts` escribe el archivo sin bibliotecas. Los totales son cuentas de Excel, así cambian al filtrar, y van con su resultado para el programa que no las haga.

## Logo y colores

Los colores están en un solo lugar, `src/styles/base.css`, con un juego para el día y otro para la noche.

| Color | Para qué |
|---|---|
| Pizarra `#182536` | Las barras, el tablero donde se anota y el fondo del logo, de día y de noche |
| Gris frío `#F4F6F8` | El fondo de día. De noche es `#0D141D` |
| Ámbar `#F28C0C` | Los botones clave y lo que está activo |
| Amarillo y naranja | El mantenimiento que se acerca y el que ya venció |
| Rojo | Las fallas |
| Azul acero | Lo que no pide atención: enlaces, íconos y gráficos |

El logo, una M adentro del reloj de horas de una máquina, es `src/public/icono.svg`. Si cambia, `node scripts/iconos.mjs` rehace los íconos, y el dibujo se copia también a `Mark`, en `src/app/parts/icons.tsx`, y al símbolo `logo` de `src/index.html`. La escena de la portada (el campo al atardecer y el tractor) está en `src/index.html` y, para las pantallas de entrada de la app, en `src/app/parts/gate.tsx`. `npm test` controla que todo se lea y que la marca y la escena sean las mismas en todos lados.

## Trabajar en el código

Hace falta Node 22 y, para la base local, Docker.

```bash
npm ci
npm run dev
```

`npm run dev` usa el Supabase real. Para probar sin tocarlo, con todo local:

```bash
cp tests/ia.env supabase/functions/.env
npx supabase start -x studio,imgproxy,logflare,vector,realtime,postgres-meta,supavisor
npm run dev -- --mode e2e
```

| Prueba | Qué cubre |
|---|---|
| `npm test` | Las reglas: lector de frases, horas, vencimientos, sincronización |
| `npm run test:base` | Permisos y cálculos en la base, y la función de IA. Necesita el Supabase local |
| `npm run test:e2e` | La página y la app en Chrome, contra el Supabase local |

GitHub corre las tres en cada cambio.

## Publicar

La web la sirve GitHub Pages desde la raíz de `main`. Este comando compila y deja los archivos en su lugar; después se suben con un commit:

```bash
npm run publicar
```

`index.html`, `app/`, `assets/` y los íconos de la raíz salen de ahí: no se editan a mano.

La base y la función se actualizan aparte:

```bash
npx supabase db push
npx supabase functions deploy interpretar
```

## Configuración en Supabase

- **Clave de Claude:** secreto `ANTHROPIC_API_KEY` en Edge Functions. Sin ella la app funciona igual, solo que no lee fotos ni frases dudosas.
- **Opcionales:** `IA_MODELO` (el modelo; el de fábrica está al principio de `supabase/functions/interpretar/index.ts`), `IA_TOPE_CAMPO` (60 lecturas por día y por campo) e `IA_TOPE_TOTAL` (300 por día entre todos). El uso queda en `private.ai_usage`.
- **Correos:** en Authentication → URL Configuration, la dirección de la app tiene que estar en *Site URL* y en *Redirect URLs* para que ande el cambio de contraseña.

En el repositorio no hay secretos: la clave que figura en `src/data/config.ts` es la pública, y lo que protege los datos son los permisos de la base.

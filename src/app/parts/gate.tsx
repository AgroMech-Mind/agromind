/** Todo lo que se ve antes de entrar al campo: atrás, la misma escena de la portada de la página; adelante, una tarjeta con lo que hay que completar. */
import type { ReactNode } from 'react';
import { Mark } from './icons';

const SUN = 960, HORIZON = 604;
/** Los surcos se juntan en el horizonte, abajo del sol. */
const FURROWS = Array.from({ length: 44 }, (_, k) => `M${SUN} ${HORIZON}L${SUN + (k - 22) * 150 - 24} 900h48z`).join('');

const Field = () => (
  <svg className="gate-f" viewBox="0 130 1440 770" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="cielo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#182536" /><stop offset=".5" stopColor="#24405E" /><stop offset=".8" stopColor="#7A5A56" /><stop offset="1" stopColor="#D98032" /></linearGradient>
      <radialGradient id="sol"><stop offset="0" stopColor="#FFF1CF" /><stop offset=".16" stopColor="#FFC462" /><stop offset=".5" stopColor="#F28C0C" stopOpacity=".45" /><stop offset="1" stopColor="#F28C0C" stopOpacity="0" /></radialGradient>
      <linearGradient id="tierra" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7A4A22" /><stop offset=".3" stopColor="#2B2C33" /><stop offset="1" stopColor="#121B27" /></linearGradient>
      <linearGradient id="planta" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F0A53C" /><stop offset=".4" stopColor="#8E6236" /><stop offset="1" stopColor="#33414F" /></linearGradient>
      <radialGradient id="noche" gradientUnits="userSpaceOnUse" cx={SUN} cy="580" r="640"><stop offset=".13" stopColor="#182536" stopOpacity="0" /><stop offset=".42" stopColor="#182536" stopOpacity=".62" /><stop offset="1" stopColor="#182536" stopOpacity=".92" /></radialGradient>
    </defs>
    <path d="M0 0h1440v620H0z" fill="url(#cielo)" />
    <ellipse cx={SUN} cy={HORIZON} rx="520" ry="360" fill="url(#sol)" />
    <circle cx={SUN} cy="566" r="58" fill="#FFF3D6" />
    <path d="M0 580q40-34 84-14 30-40 78-16 36-30 80 2 40-26 78 6 44-16 74 10 40-10 60 14 28 2 38 26H0zM1062 608q8-18 28-16 34-30 70-10 36-36 84-8 34-28 70 2 50-34 126-6v34z" fill="#17273B" />
    <path d={`M0 ${HORIZON}h1440v296H0z`} fill="url(#tierra)" />
    <path d={FURROWS} fill="url(#planta)" />
    {/* Lejos del sol ya es de noche: ahí van las letras, que sobre el naranja no se leerían. */}
    <path className="dusk" d="M0 0h1440v900H0z" fill="url(#noche)" />
  </svg>
);

/** El tractor con la tolva: es el mismo dibujo de src/index.html. */
const Tractor = () => (
  <svg className="gate-t" viewBox="-272 -222 664 244" aria-hidden="true">
    <linearGradient id="vidrio" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFE3AE" /><stop offset="1" stopColor="#7D9DBE" /></linearGradient>
    <ellipse cx="60" cy="4" rx="330" ry="15" fill="#080D14" opacity=".6" />
    <path d="M-246-172H-8l-46 118h-150z" fill="#E3E9EF" /><path d="M-246-172H-8l-9 24h-220z" fill="#fff" /><path d="M-54-54h-150l-14-36h178z" fill="#B4C0CD" />
    <path d="M-190-148v84M-130-148v94M-70-148v84" stroke="#A3B1C0" strokeWidth="4" /><path d="M-250-176H-4v10h-246z" fill="#182536" /><path d="M-22-60 40-34H-60z" fill="#182536" />
    <circle cx="-130" cy="-46" r="50" fill="#0B121B" /><circle cx="-130" cy="-46" r="27" fill="#F28C0C" /><circle cx="-130" cy="-46" r="9" fill="#182536" />
    <path d="M118-104h152q26 0 30 24l5 34h-92l-60 10h-35z" fill="#F28C0C" /><path d="M118-62h184l3 16h-92l-60 10h-35z" fill="#C46A04" /><path d="M288-98h13v44h-13z" fill="#182536" /><path d="M176-92h92M176-80h92" stroke="#B66205" strokeWidth="4" />
    <path d="M214-104v-64q0-8 8-8" stroke="#0B121B" strokeWidth="8" fill="none" />
    <path d="M44-104 60-204h84l18 100v28H44z" fill="#182536" /><path d="M58-108l13-84h34v84zM113-192h24l15 84h-39z" fill="url(#vidrio)" /><path d="M46-218h108q8 0 8 8v8H42v-8q0-8 4-8z" fill="#F4F6F8" />
    <path d="M-2-88a80 80 0 0 1 148-6l-16 8a62 62 0 0 0-114 4z" fill="#F28C0C" />
    <circle cx="72" cy="-64" r="64" fill="#0B121B" /><circle cx="72" cy="-64" r="54" fill="none" stroke="#2C3A4B" strokeWidth="9" strokeDasharray="9 8" /><circle cx="72" cy="-64" r="35" fill="#F4F6F8" /><path d="M37-64a35 35 0 0 0 70 0z" fill="#C5CFDA" /><circle cx="72" cy="-64" r="11" fill="#182536" />
    <circle cx="262" cy="-42" r="42" fill="#0B121B" /><circle cx="262" cy="-42" r="34" fill="none" stroke="#2C3A4B" strokeWidth="7" strokeDasharray="7 7" /><circle cx="262" cy="-42" r="22" fill="#F4F6F8" /><path d="M240-42a22 22 0 0 0 44 0z" fill="#C5CFDA" /><circle cx="262" cy="-42" r="7" fill="#182536" />
  </svg>
);

/** `home`: la marca lleva a la página. `step`: en qué paso del alta está. */
export function Gate({ title, step, home, wide, children }: { title: string; step?: string; home?: boolean; wide?: boolean; children: ReactNode }) {
  const brand = <><Mark size={40} bare /><b>Mechagro</b></>;
  return (
    <main className={`gate ${wide ? 'wide' : ''}`}>
      <header className="gate-h night">
        <Field /><Tractor />
        {home ? <a href="../" className="brand">{brand}</a> : <span className="brand">{brand}</span>}
        <p className="gate-p"><span>Decí qué pasó con la máquina.</span> <span>Mechagro lo anota.</span></p>
      </header>
      <div className="gate-in"><div className="gate-c">{step && <p className="step">{step}</p>}<h1>{title}</h1>{children}</div></div>
    </main>
  );
}

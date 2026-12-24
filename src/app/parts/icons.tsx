const PATHS = {
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m3 16 5-5 5 5 3-3 5 5" /><circle cx="15.5" cy="9" r="1.3" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  alert: <><path d="M12 4 2.8 19.5h18.4z" /><path d="M12 10v4M12 17v.01" /></>,
  wrench: <path d="M14.5 6.5a4 4 0 0 0-5.3 5L3.5 17.2a2.1 2.1 0 0 0 3 3l5.8-5.7a4 4 0 0 0 5-5.3l-2.6 2.6-2.5-.6-.6-2.5z" />,
  fuel: <><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M7 7h4v4H7z" /><path d="M14 11h2a2 2 0 0 1 2 2v3.5a1.5 1.5 0 0 0 3 0V9l-3.5-3.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  note: <><path d="M5 3.5h9.5L19 8v12.5H5z" /><path d="M9 12h6M9 16h4" /></>,
  flag: <><path d="M5 21V4M5 4.5h12l-2.5 4 2.5 4H5" /></>,
  list: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M9 4V2.8h6V4M8 10l1.2 1.2L11.5 9M14 10.3h3M8 16l1.2 1.2 2.3-2.2M14 16.3h3" /></>,
  tractor: <><circle cx="7.5" cy="16" r="4.5" /><circle cx="18.5" cy="17.8" r="2.7" /><path d="M5 11.2V5h7l2 6h5.5a1.5 1.5 0 0 1 1.5 1.5v2.2M12 16h3.8M16.5 11V7" /></>,
  chart: <path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />,
  more: <><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="m14.5 5-7 7 7 7" />,
  next: <path d="m9.5 5 7 7-7 7" />,
  undo: <path d="M8.5 5 4 9.5 8.5 14M4 9.5h10a5.5 5.5 0 0 1 0 11h-3" />,
  share: <><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" /><path d="M5 12v8.5h14V12" /></>,
  download: <><path d="M12 4v11.5M7.5 11 12 15.5 16.5 11" /><path d="M5 20h14" /></>,
  edit: <path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17zM14.5 7.5l3 3" />,
  exit: <><path d="M14 4H5v16h9" /><path d="M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" /></>,
  cloud: <path d="M7 18.5a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 10.3a4.1 4.1 0 0 1-.5 8.2z" />,
  offline: <><path d="M9 6.1A6 6 0 0 1 18 10.3a4.1 4.1 0 0 1 2.2 6.6M16 18.5H7a4.5 4.5 0 0 1-.4-9" /><path d="m4 4 16 16" /></>,
  refresh: <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L19.5 9" /><path d="M19.5 4v5h-5" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8.5 3v4M15.5 3v4" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2" /><path d="M11 18.5h2" /></>,
  spark: <path d="M12 3.5 13.8 10 20.5 12l-6.7 2L12 20.5 10.2 14 3.5 12l6.7-2z" />,
} as const;

export type IconName = keyof typeof PATHS;
export function Icon({ name, size, className }: { name: IconName; size?: number; className?: string }) {
  return <svg className={className ? `ico ${className}` : 'ico'} viewBox="0 0 24 24" aria-hidden="true" {...(size ? { width: size, height: size, style: { width: size, height: size } } : {})}>{PATHS[name]}</svg>;
}

/** La marca: una M y, asomando en el medio, un engranaje con un tilde. Es el mismo dibujo que src/public/icono.svg. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#182536" />
      <path d="M20.07 26.23A12.8 12.8 0 0 1 19.37 19.54L15.79 18.01A16.6 16.6 0 0 1 16.78 14.98L20.57 15.84A12.8 12.8 0 0 1 22.99 12.51L21 9.17A16.6 16.6 0 0 1 23.57 7.3L26.14 10.22A12.8 12.8 0 0 1 30.05 8.95L30.41 5.08A16.6 16.6 0 0 1 33.59 5.08L33.95 8.95A12.8 12.8 0 0 1 37.86 10.22L40.43 7.3A16.6 16.6 0 0 1 43 9.17L41.01 12.51A12.8 12.8 0 0 1 43.43 15.84L47.22 14.98A16.6 16.6 0 0 1 48.21 18.01L44.63 19.54A12.8 12.8 0 0 1 43.93 26.23L34.15 38.26Q32 40.9 29.85 38.26Z" fill="#F28C0C" stroke="#F28C0C" strokeLinejoin="round" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9.4 54.6 12.8 27.6 32 51.2 51.2 27.6 54.6 54.6" stroke="#F4F6F8" strokeWidth="7.8" />
        <path d="M25.6 21 30.2 25.6 38.7 16.4" stroke="#182536" strokeWidth="4.3" />
      </g>
    </svg>
  );
}

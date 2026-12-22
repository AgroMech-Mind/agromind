import { useSyncExternalStore } from 'react';

interface InstallEvent extends Event { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: string }> }
let event: InstallEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => { for (const fn of listeners) fn(); };
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); event = e as InstallEvent; tell(); });
addEventListener('appinstalled', () => { event = null; tell(); });

const standalone = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** Si la app ya está instalada y, si el navegador lo permite, cómo ofrecer instalarla. */
export function useInstall(): { installed: boolean; prompt: (() => Promise<void>) | null } {
  const e = useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => event);
  return { installed: standalone(), prompt: e ? async () => { await e.prompt(); await e.userChoice; event = null; tell(); } : null };
}

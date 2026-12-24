import { createContext, useContext } from 'react';
import type { Change, Store } from '../data/store';
import type { Sync } from '../data/sync';
import type { Target } from '../lib/log';
import type { LogEvent, LogType } from '../lib/types';
import type { View } from '../lib/view';
import type { Profile } from './session';

export interface Toast { text: string; actions?: { label: string; run: () => void }[]; tone?: 'er' }

export interface App {
  profile: Profile & { org: { id: string; name: string } };
  store: Store;
  sync: Sync;
  view: View;
  /** Guarda en el teléfono y deja el envío en la cola. Si no se pudo, avisa y devuelve false. */
  save(changes: Change[]): Promise<boolean>;
  toast(t: Toast): void;
  /** Abre un evento para verlo o corregirlo. */
  edit(e: LogEvent, focus?: 'cost'): void;
  /** Carga algo a mano en la hoja de una máquina, con la fecha en que pasó. */
  add(machine: string, type: LogType): void;
  /** Da algo por arreglado o hecho: pregunta cuándo y, si se sabe, qué se le hizo y cuánto costó. */
  finish(target: Target): void;
  /** La IA está disponible para pedirle ayuda. */
  ai: boolean;
}

export const AppContext = createContext<App | null>(null);
export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('Falta AppContext');
  return app;
}

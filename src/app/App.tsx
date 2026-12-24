import { Component, useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SyncState } from '../data/sync';
import { plural } from '../lib/format';
import type { LogEvent } from '../lib/types';
import { buildView } from '../lib/view';
import { AppContext, type App as AppApi, type Toast } from './context';
import { EventEditor } from './parts/editor';
import { Gate } from './parts/gate';
import { Icon, Mark, type IconName } from './parts/icons';
import { Button, Empty } from './parts/kit';
import { go, useRoute, type Tab } from './router';
import { AuthScreen, NewPasswordScreen } from './screens/Auth';
import { LogScreen } from './screens/Log';
import { MachineScreen } from './screens/Machine';
import { MachinesScreen } from './screens/Machines';
import { MoreScreen } from './screens/More';
import { NumbersScreen } from './screens/Numbers';
import { TodoScreen } from './screens/Todo';
import { FarmScreen, FleetScreen } from './screens/Welcome';
import { AI_OFF, askSignIn, retry, session } from './session';
import { applyUpdate, useUpdate } from './update';

export function App() {
  const s = useSyncExternalStore(session.subscribe, session.current);
  if (s.step === 'lista') return <Farm key={s.store.name} profile={s.profile} store={s.store} sync={s.sync} />;
  return <><Door s={s} /><Toasts list={[]} /></>;
}

/** Lo que se ve antes de entrar al campo. */
function Door({ s }: { s: Exclude<ReturnType<typeof session.current>, { step: 'lista' }> }) {
  switch (s.step) {
    case 'cargando': return <Splash />;
    case 'entrar': return <AuthScreen notice={s.notice} />;
    case 'clave-nueva': return <NewPasswordScreen />;
    case 'sin-conexion': return <Stuck title="No hay conexión" action="Probar de nuevo" onAction={retry}>La primera vez hace falta señal para traer tus datos. Después la app anda sin señal.</Stuck>;
    case 'sin-memoria': return <Stuck title="No se pudo abrir lo guardado" action="Probar de nuevo" onAction={() => location.reload()}>Este teléfono no deja abrir los datos de la app. Si sigue igual, cerrala, fijate que quede espacio libre y volvé a abrirla. Lo que ya se envió está en tu cuenta.</Stuck>;
    case 'campo': return <FarmScreen profile={s.profile} />;
  }
}

/** Al abrir, sobre pizarra: es el mismo dibujo que trae index.html, para que no haya un fogonazo blanco. El texto aparece solo si tarda. */
const Splash = ({ text = 'Abriendo Mechagro…' }: { text?: string }) => <main className="door night"><span className="beat"><Mark size={96} /></span><p className="mu" role="status">{text}</p></main>;

/** Todavía no se puede abrir el campo: por qué, y el botón para resolverlo. */
const Stuck = ({ title, action, onAction, children }: { title: string; action: string; onAction: () => void; children: ReactNode }) => <Gate title={title}><p className="mu">{children}</p><Button className="big" onClick={onAction}>{action}</Button></Gate>;

const NAV: [Tab, string, IconName][] = [['', 'Registrar', 'mic'], ['atender', 'Atender', 'list'], ['maquinas', 'Máquinas', 'tractor'], ['numeros', 'Números', 'chart'], ['mas', 'Más', 'more']];

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') setNow(new Date()); };
    const t = setInterval(tick, 5 * 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);
  return now;
}

function Farm({ profile, store, sync }: Pick<AppApi, 'profile' | 'store' | 'sync'>) {
  const data = useSyncExternalStore(store.subscribe, store.snapshot), status = useSyncExternalStore(sync.subscribe, sync.current);
  const now = useNow(), route = useRoute();
  // Con cada cambio se mira la hora de nuevo: lo recién anotado no puede quedar en el futuro.
  const view = useMemo(() => buildView(data, new Date()), [data, now]);
  const [toasts, setToasts] = useState<(Toast & { id: number })[]>([]);
  const [editing, setEditing] = useState<{ event: LogEvent; focus?: 'cost' } | null>(null);
  const [ai, setAi] = useState(true), [later, setLater] = useState(false);

  const toast = useCallback((t: Toast) => {
    const id = Date.now() + Math.random();
    setToasts((l) => [...l.slice(-1), { ...t, id }]);
    setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), t.actions ? 9000 : 5000);
  }, []);
  const api = useMemo<AppApi>(() => ({
    profile, store, sync, view, ai, toast,
    async save(changes) {
      try { await store.write(changes); return true; } catch (e) {
        console.error(e);
        toast({ text: 'No se pudo guardar en el teléfono. Puede que no quede espacio.', tone: 'er' });
        return false;
      }
    },
    edit: (event, focus) => setEditing({ event, focus }),
  }), [profile, store, sync, view, ai, toast]);

  const queued = data.outbox.length;
  useEffect(() => { void store.meta<number>(AI_OFF).then((until) => setAi(!(until && until > Date.now()))); }, [store, queued]);
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') void sync.run(); };
    addEventListener('online', wake); document.addEventListener('visibilitychange', wake);
    // Sin esto, con poco espacio el navegador puede borrar lo que todavía no se envió.
    void navigator.storage?.persist?.().catch(() => {});
    return () => { removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); };
  }, [sync]);

  const urgent = view.issues.filter((e) => (e.severity ?? 0) >= 3).length + view.tasks.filter((t) => t.state === 'vencido').length;
  const todo = view.issues.filter((e) => !e.doubt && e.machine_id).length + view.tasks.filter((t) => t.state !== 'al-dia').length + view.incomplete.length;
  useEffect(() => {
    const n = navigator as { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    void (urgent ? n.setAppBadge?.(urgent) : n.clearAppBadge?.())?.catch(() => {});
  }, [urgent]);

  if (!data.machines.size && !data.synced) {
    if (status === 'sin-senal') return <Stuck title="No hay conexión" action="Probar de nuevo" onAction={() => void sync.run()}>Falta traer tus datos a este teléfono. Es solo la primera vez.</Stuck>;
    if (status === 'sin-sesion') return <Stuck title="Hay que volver a entrar" action="Entrar" onAction={askSignIn}>La sesión se cerró. Entrá otra vez y traemos tus datos a este teléfono.</Stuck>;
    return <Splash text="Trayendo tus datos…" />;
  }
  if (!data.machines.size && !data.events.size && !later) return <AppContext value={api}><FleetScreen onDone={() => { setLater(true); go(''); }} /><Toasts list={toasts} /></AppContext>;

  return (
    <AppContext value={api}>
      <div className="app">
        <nav className="nav night" aria-label="Secciones">
          <span className="nav-brand"><Mark size={36} /><span><b>Mechagro</b><small>{profile.org.name}</small></span></span>
          {NAV.map(([tab, label, icon]) => (
            <a key={tab} href={`#/${tab}`} aria-current={route.tab === tab ? 'page' : undefined}>
              <span className="nav-i"><Icon name={icon} />{tab === 'atender' && todo > 0 && <i>{todo > 99 ? '99+' : todo}</i>}</span>{label}
              {tab === 'atender' && todo > 0 && <span className="sr">, {plural(todo, 'cosa')}</span>}
            </a>))}
        </nav>
        <header className="top night"><span className="top-b"><Mark size={30} /><b>{profile.org.name}</b></span><Status status={status} view={data.outbox.filter((o) => o.kind !== 'interpret' && !o.failed).length} failed={data.outbox.filter((o) => o.failed).length} onRetry={() => void sync.run()} /></header>
        <main className="page">
          {/* Registrar queda siempre montada: al ir y volver no se pierde lo que se estaba cargando. */}
          <Safe><LogScreen hidden={route.tab !== ''} /></Safe>
          <Safe key={route.tab + (route.id ?? '')}>
            {route.tab === 'atender' && <TodoScreen />}
            {route.tab === 'maquinas' && (route.id ? <MachineScreen id={route.id} /> : <MachinesScreen />)}
            {route.tab === 'numeros' && <NumbersScreen />}
            {route.tab === 'mas' && <MoreScreen />}
          </Safe>
        </main>
        {editing && <EventEditor key={editing.event.id} event={data.events.get(editing.event.id) ?? editing.event} focus={editing.focus} onClose={() => setEditing(null)} />}
        <Toasts list={toasts} />
      </div>
    </AppContext>
  );
}

function Status({ status, view: waiting, failed, onRetry }: { status: SyncState; view: number; failed: number; onRetry: () => void }) {
  if (status === 'sin-sesion') return <button type="button" className="status wn" onClick={askSignIn}><Icon name="offline" size={18} />Volvé a entrar</button>;
  if (failed) return <a href="#/mas" className="status er"><Icon name="alert" size={18} />{plural(failed, 'cosa')} sin enviar</a>;
  if (status === 'sin-senal' || (status === 'error' && waiting)) return <button type="button" className="status wn" onClick={onRetry}><Icon name="offline" size={18} />{status === 'error' ? 'Reintentando' : 'Sin señal'}{waiting > 0 && ` · ${waiting} por enviar`}</button>;
  return <span className="status mu" role="status"><Icon name={waiting ? 'refresh' : 'cloud'} size={18} />{waiting ? 'Enviando' : 'Al día'}</span>;
}

function Toasts({ list }: { list: (Toast & { id: number })[] }) {
  const update = useUpdate();
  return (
    <div className="toasts" role="status">
      {update && <div className="toast night"><span>Hay una versión nueva</span><button type="button" onClick={applyUpdate}>Actualizar</button></div>}
      {list.map((t) => <div key={t.id} className={`toast night ${t.tone ?? ''}`}><span>{t.text}</span>{t.actions?.map((a) => <button key={a.label} type="button" onClick={a.run}>{a.label}</button>)}</div>)}
    </div>
  );
}

/** Si una pantalla falla, las demás siguen andando y lo anotado no se pierde. */
class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(e: unknown) { console.error(e); }
  override render() {
    return this.state.failed ? <Empty icon="alert" title="Esta pantalla falló"><p>Lo que anotaste está guardado.</p><Button onClick={() => location.reload()}>Volver a abrir</Button></Empty> : this.props.children;
  }
}

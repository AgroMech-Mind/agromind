/** Más: el campo, la app en el teléfono y lo que quedó sin enviar. */
import { useState } from 'react';
import type { Op } from '../../data/store';
import { download, historyCsv } from '../../lib/csv';
import { dateKey } from '../../lib/derive';
import { machineName, plural } from '../../lib/format';
import { useApp } from '../context';
import { useInstall } from '../install';
import { Icon } from '../parts/icons';
import { AsyncButton, Button, Chip, Field, Section, Sheet } from '../parts/kit';
import { explain, renameFarm, signOut } from '../session';
import { setTheme, useTheme, type Theme } from '../theme';

const THEMES: [Theme, string][] = [['auto', 'Automática'], ['light', 'Clara'], ['dark', 'Noche']];

export function MoreScreen() {
  const app = useApp(), { profile, view, store, sync } = app, install = useInstall(), theme = useTheme();
  const [sheet, setSheet] = useState<'nombre' | 'salir' | 'instalar' | 'whatsapp' | null>(null);
  const outbox = view.data.outbox.filter((o) => o.kind !== 'interpret'), failed = outbox.filter((o) => o.failed), waiting = outbox.length - failed.length;
  const file = `mechagro-${dateKey(view.now)}.csv`;
  return (
    <>
      <header className="head"><h1>Más</h1></header>
      {failed.length > 0 && <Section title="No se pudo enviar" count={failed.length}>
        <div className="card">{failed.map((o) => <Failed key={o.n} op={o} onDrop={() => void store.discard(o)} />)}<AsyncButton icon="refresh" run={() => sync.retryFailed()}>Intentar de nuevo</AsyncButton></div>
      </Section>}
      <Section title="Tu campo">
        <div className="card menu">
          <button type="button" onClick={() => setSheet('nombre')}><Icon name="edit" /><span><b>{profile.org.name}</b><small>{plural(view.machines.length, 'máquina')} · Tocá para cambiar el nombre</small></span></button>
          <button type="button" onClick={() => download(file, historyCsv(view))}><Icon name="download" /><span><b>Bajar todo el historial</b><small>Una planilla para Excel o para tu contador</small></span></button>
        </div>
      </Section>
      <Section title="Más rápido todavía">
        <div className="card menu">
          {!install.installed && <button type="button" onClick={() => (install.prompt ? void install.prompt() : setSheet('instalar'))}><Icon name="phone" /><span><b>Instalar en el teléfono</b><small>Queda como una app más y abre sin señal</small></span></button>}
          <button type="button" onClick={() => setSheet('whatsapp')}><Icon name="share" /><span><b>Guardar mensajes de WhatsApp</b><small>Lo que te manda el operador, directo al historial</small></span></button>
        </div>
      </Section>
      <Section title="Apariencia">
        <div className="card">
          <div className="seg wide" role="group" aria-label="Apariencia">{THEMES.map(([t, label]) => <Chip key={t} on={t === theme} onClick={() => setTheme(t)}>{label}</Chip>)}</div>
          <p className="mu small">Automática sigue a tu teléfono. Noche queda siempre oscura, para que en la cabina no encandile.</p>
        </div>
      </Section>
      <Section title="Cuenta">
        <div className="card menu">
          <div className="menu-i"><Icon name={waiting ? 'offline' : 'cloud'} /><span><b>{waiting ? `${plural(waiting, 'cambio')} por enviar` : 'Todo guardado en la nube'}</b><small>{profile.email}</small></span></div>
          <button type="button" onClick={() => setSheet('salir')}><Icon name="exit" /><span><b>Salir</b></span></button>
        </div>
      </Section>
      <p className="mu small">Mechagro {__VERSION__}. Tus datos son tuyos: podés bajarlos cuando quieras.</p>
      {sheet === 'nombre' && <NameSheet onClose={() => setSheet(null)} />}
      {sheet === 'salir' && <ExitSheet waiting={outbox.length} onClose={() => setSheet(null)} />}
      {sheet === 'instalar' && <Sheet title="Instalar en el teléfono" onClose={() => setSheet(null)}>
        <h3>En iPhone</h3><ol><li>Abrí esta página en Safari.</li><li>Tocá el botón Compartir (el cuadrado con la flecha).</li><li>Elegí «Agregar a inicio».</li></ol>
        <h3>En Android</h3><ol><li>Abrí esta página en Chrome.</li><li>Tocá los tres puntos de arriba.</li><li>Elegí «Instalar app» o «Agregar a la pantalla principal».</li></ol>
      </Sheet>}
      {sheet === 'whatsapp' && <Sheet title="Guardar mensajes de WhatsApp" onClose={() => setSheet(null)}>
        <h3>En Android, con la app instalada</h3>
        <ol><li>Mantené apretado el mensaje o la foto que te mandaron.</li><li>Tocá Compartir y elegí Mechagro.</li><li>Revisá lo que entendió y tocá Guardar.</li></ol>
        <h3>En iPhone o en la computadora</h3>
        <ol><li>Copiá el mensaje.</li><li>Pegalo en «Registrar» y tocá Guardar.</li></ol>
        <p className="mu">Los audios todavía no: decile al operador que use el micrófono del teclado y te llega escrito.</p>
      </Sheet>}
    </>
  );
}

function Failed({ op, onDrop }: { op: Op; onDrop: () => void }) {
  const what = op.kind === 'insert' ? ('title' in op.row ? op.row.title : 'brand' in op.row ? machineName(op.row) : 'Un registro') : op.kind === 'photo' ? 'Una foto' : 'Un cambio';
  return <div className="fail"><span><b>{what}</b><small>{op.failed}</small></span><Button kind="link" onClick={onDrop}>Descartar</Button></div>;
}

function NameSheet({ onClose }: { onClose: () => void }) {
  const { profile, toast } = useApp(), [name, setName] = useState(profile.org.name);
  async function done() { try { await renameFarm(name.trim()); onClose(); } catch (e) { toast({ text: explain(e), tone: 'er' }); } }
  return <Sheet title="Nombre del campo" onClose={onClose} footer={<AsyncButton disabled={!name.trim()} run={done}>Guardar</AsyncButton>}>
    <Field label="¿Cómo se llama?">{(id) => <input id={id} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />}</Field></Sheet>;
}

function ExitSheet({ waiting, onClose }: { waiting: number; onClose: () => void }) {
  const { sync } = useApp();
  return waiting ? (
    <Sheet title="Hay cosas sin enviar" onClose={onClose} footer={<><Button kind="danger" onClick={() => void signOut()}>Salir y perderlas</Button><AsyncButton run={async () => { await sync.run(); if (sync.current() === 'al-dia') await signOut(); }}>Enviar y salir</AsyncButton></>}>
      <p>Tenés {plural(waiting, 'cambio')} que todavía no {waiting === 1 ? 'subió' : 'subieron'}. Si salís ahora se {waiting === 1 ? 'pierde' : 'pierden'}: esperá a tener señal.</p></Sheet>
  ) : (
    <Sheet title="¿Salir de tu cuenta?" onClose={onClose} footer={<><Button kind="soft" onClick={onClose}>Quedarme</Button><AsyncButton run={signOut}>Salir</AsyncButton></>}>
      <p>Tus datos quedan guardados en la nube. En este teléfono se borran, y vuelven cuando entres de nuevo.</p></Sheet>
  );
}

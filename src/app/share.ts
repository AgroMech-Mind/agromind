import { ago, date, machineDetail, machineName, meter } from '../lib/format';
import { unitOf } from '../lib/meter';
import { SEVERITY, type LogEvent } from '../lib/types';
import type { App } from './context';

/** El texto que recibe el mecánico: qué máquina, qué pasa, desde cuándo. */
export function issueText(app: Pick<App, 'view' | 'profile'>, e: LogEvent): string {
  const m = e.machine_id ? app.view.data.machines.get(e.machine_id) : undefined;
  const h = m ? app.view.hours.get(m.id) : 0;
  const entry = e.entry_id ? app.view.data.entries.get(e.entry_id) : undefined;
  return [
    m && `*${machineName(m)}*${machineDetail(m) ? ` (${machineDetail(m)})` : ''}${h ? `, ${meter(h, unitOf(m)).replace('\u00a0', ' ')}` : ''}`,
    `${e.title}${e.type === 'falla' && e.severity != null ? `. Gravedad ${SEVERITY[e.severity]!.toLowerCase()}` : ''}, desde el ${date(e.occurred_at)} (${ago(e.occurred_at)}).`,
    entry?.text && entry.text !== e.title && !entry.text.startsWith(e.title) ? `«${entry.text}»` : '',
    app.profile.org.name,
  ].filter(Boolean).join('\n');
}

/** Lo manda con las fotos por la app que elija la persona; si el navegador no puede, abre WhatsApp con el texto. */
export async function sendIssue(app: App, e: LogEvent): Promise<void> {
  const text = issueText(app, e), paths = (e.entry_id ? app.view.data.entries.get(e.entry_id)?.photos : undefined) ?? [];
  const blobs = await Promise.all(paths.map((p) => app.store.photo(p)));
  const files = blobs.flatMap((b, i) => (b ? [new File([b], `foto-${i + 1}.jpg`, { type: 'image/jpeg' })] : []));
  const data: ShareData = files.length && navigator.canShare?.({ files }) ? { text, files } : { text };
  if (typeof navigator.share === 'function') {
    try { await navigator.share(data); return; } catch (x) { if ((x as Error).name === 'AbortError') return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

import { machineName } from '../lib/format';
import type { Machine } from '../lib/types';
import { fileName, workbook } from '../lib/workbook';
import { XLSX_TYPE } from '../lib/xlsx';
import type { App } from './context';

let busy = false;

/** Arma el Excel acá mismo, también sin señal, y lo baja: todo el campo o una sola máquina. */
export async function downloadExcel({ view, profile, toast }: Pick<App, 'view' | 'profile' | 'toast'>, m?: Machine): Promise<void> {
  if (busy) return; // con el teléfono lento, insistir no baja dos
  busy = true;
  try {
    await new Promise((r) => { setTimeout(r, 30); }); // con muchos registros tarda: primero se ve el botón apagado
    const farm = profile.org.name, file = new File([await workbook(view, farm, m)], fileName(farm, m ? machineName(m) : '', view.now), { type: XLSX_TYPE });
    // En un iPhone con la app instalada, una descarga puede dejar la pantalla sin forma de volver: ahí se elige dónde guardarlo o a quién mandárselo.
    if ((navigator as { standalone?: boolean }).standalone && navigator.canShare?.({ files: [file] })) share(file, () => toast({ text: 'El Excel está listo.', actions: [{ label: 'Guardar o mandar', run: () => share(file) }] }));
    else download(file);
  } finally { busy = false; }
}

/** El menú de compartir se abre solo enseguida de un toque: si armar el archivo llevó más que eso, `again` pide otro. */
function share(file: File, again?: () => void): void {
  navigator.share({ files: [file] }).catch((x: Error) => {
    if (x.name === 'AbortError') return; // lo cerró sin elegir nada
    if (again) again(); else download(file);
  });
}

function download(file: File): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

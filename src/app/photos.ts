import { useEffect, useState } from 'react';
import { downloadPhoto } from '../data/remote';
import type { Store } from '../data/store';

const MAX_SIDE = 1600;

/** Achica la foto para que suba con poca señal. Sale siempre en JPEG, sin la ubicación ni otros datos del archivo. */
export async function shrink(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * k));
  canvas.height = Math.max(1, Math.round(image.height * k));
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('No se pudo leer la foto'))), 'image/jpeg', 0.8));
}

export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** La foto del teléfono o, si la sacó otro, la baja y la guarda para verla después sin señal. */
export function usePhoto(store: Store, path: string): { url: string | null; missing: boolean } {
  const [blob, setBlob] = useState<Blob | null>(null), [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        let b = await store.photo(path);
        if (!b) { b = await downloadPhoto(path); await store.keepPhoto(path, b); }
        if (live) setBlob(b);
      } catch { if (live) setMissing(true); }
    })();
    return () => { live = false; };
  }, [store, path]);
  return { url: useObjectUrl(blob), missing };
}

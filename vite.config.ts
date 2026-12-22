import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Permite solo lo propio y el proyecto de Supabase. */
function policy(supabase: string): Plugin {
  const rules = [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'", `img-src 'self' blob: data: ${supabase}`,
    `connect-src 'self' ${supabase}`, "object-src 'none'", "base-uri 'self'", "form-action 'self'",
  ];
  return {
    name: 'politica-de-seguridad', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: rules.join('; ') }, injectTo: 'head-prepend' }],
  };
}

/** Arma el service worker con la lista exacta de archivos de la app, para que abra sin señal. */
function offline(): Plugin {
  return {
    name: 'sin-senal', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry && f.facadeModuleId?.endsWith('/app/index.html'));
      if (entry?.type !== 'chunk') this.error('No encontré la app');
      const files = new Set<string>([entry.fileName]);
      const visit = (name: string) => {
        const f = bundle[name];
        if (f?.type !== 'chunk') return;
        for (const n of [...f.imports, ...f.dynamicImports]) if (!files.has(n)) { files.add(n); visit(n); }
        for (const n of [...(f.viteMetadata?.importedCss ?? []), ...(f.viteMetadata?.importedAssets ?? [])]) files.add(n);
      };
      visit(entry.fileName);
      for (const name of Array.from(files)) {
        const f = bundle[name];
        if (name.endsWith('.css') && f?.type === 'asset') for (const [, font] of String(f.source).matchAll(/url\(\.?\/?([\w.-]+\.woff2)\)/g)) files.add(`assets/${font}`);
      }
      const list = ['./', './manifest.webmanifest', '../icono.svg', '../icono-192.png', ...[...files].sort().map((f) => `../${f}`)];
      const hash = createHash('sha256');
      for (const name of [...files].sort()) { const f = bundle[name]; hash.update(name); if (f) hash.update(f.type === 'chunk' ? f.code : f.source); }
      const html = bundle['app/index.html'];
      if (html?.type === 'asset') hash.update(html.source);
      const source = readFileSync(new URL('./src/app/sw.js', import.meta.url), 'utf8');
      hash.update(source);
      this.emitFile({ type: 'asset', fileName: 'app/sw.js', source: source.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace("'__FILES__'", JSON.stringify(list)) });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  return {
    root: 'src',
    envDir: import.meta.dirname,
    base: './',
    publicDir: 'public',
    define: { __VERSION__: JSON.stringify(version) },
    plugins: [react(), policy(env.VITE_SUPABASE_URL ?? 'https://ajojewygtewwjiecjmnh.supabase.co'), offline()],
    build: {
      outDir: '../dist', emptyOutDir: true, target: 'es2022', modulePreload: { polyfill: false }, assetsInlineLimit: 0,
      rollupOptions: { input: { sitio: 'src/index.html', app: 'src/app/index.html' } },
    },
    server: { port: 5173 },
    preview: { port: 4173, strictPort: true },
  };
});

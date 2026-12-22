import { defineConfig, devices } from '@playwright/test';

// Necesita Supabase local andando: cp tests/ia.env supabase/functions/.env && npx supabase start
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 4,
  timeout: 15_000,
  expect: { timeout: 4000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://127.0.0.1:4173', locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires', actionTimeout: 4000, screenshot: 'only-on-failure', permissions: ['microphone'] },
  projects: [
    { name: 'telefono', use: { ...devices['Pixel 7'] } },
    { name: 'computadora', use: { viewport: { width: 1280, height: 860 } }, grep: /@computadora/ },
  ],
  webServer: [
    {
      command: 'npx vite build --mode e2e --outDir ../dist-e2e && npx vite preview --outDir ../dist-e2e --host 127.0.0.1',
      url: 'http://127.0.0.1:4173/app/', reuseExistingServer: !process.env.CI, timeout: 60_000,
    },
    { command: 'node tests/claude-falso.mjs', url: 'http://127.0.0.1:4010/ultimo', reuseExistingServer: !process.env.CI },
  ],
});

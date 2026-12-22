import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unidad', include: ['tests/unidad/**/*.test.ts'] } },
      // Necesita Supabase local andando: npx supabase start
      { test: { name: 'base', include: ['tests/base/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 30_000 } },
    ],
  },
});

import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Integration tests: real API + Firebase Auth/Firestore emulators (run via `pnpm test:int`).
export default defineConfig({
  test: {
    setupFiles: ['test/integration/index-guard.ts'],
    include: ['test/integration/**/*.int.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
  plugins: [swc.vite({ module: { type: 'es6' } })],
});

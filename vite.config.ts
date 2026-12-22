import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths: the same build works at a custom domain root and under /<repo>/.
  base: './',
  server: { port: 5214 },
  assetsInclude: ['**/*.wasm'],
  worker: { format: 'es' },
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'] },
} as never);

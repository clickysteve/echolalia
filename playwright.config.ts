import { defineConfig } from '@playwright/test';

/** Drives the built app in Chromium. `npm run test:e2e` builds first. */
export default defineConfig({
  testDir: 'test/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5215',
    viewport: { width: 1320, height: 705 },
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
      ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    },
  },
  webServer: { command: 'vite preview --port 5215 --strictPort --bypass-lock', url: 'http://localhost:5215', reuseExistingServer: false },
});

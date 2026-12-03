import { defineConfig } from '@playwright/test';

// Every recipe test runs in all three engines: Chromium (Chrome, Edge), WebKit (Safari) and Firefox.
export default defineConfig({
  testDir: 'recipes',
  testMatch: '**/test.mjs',
  globalSetup: './scripts/build-fixtures.mjs',
  reporter: process.env.CI ? 'github' : 'list',
  use: { viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 1, trace: 'retain-on-failure' },
  projects: ['chromium', 'webkit', 'firefox'].map((browserName) => ({
    name: browserName,
    // Chromium on Linux draws a still row's text with subpixel (coloured) smoothing and a moving
    // copy's with grayscale. The swap checks compare shape and colour, so draw both the same way.
    use: { browserName, ...(browserName === 'chromium' && { launchOptions: { args: ['--disable-lcd-text'] } }) },
  })),
});

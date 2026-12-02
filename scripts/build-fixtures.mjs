// Bundles each recipe's React test page (recipes/assets/<name>/test-app.tsx) into
// recipes/assets/<name>/.build/test-app.js. Playwright runs it before the tests; run it by hand
// with `npm run build:fixtures` to open a test.html in a browser.
import { build } from 'esbuild';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../recipes/assets/', import.meta.url).pathname;

export default async function buildFixtures() {
  for (const name of readdirSync(root)) {
    const entry = join(root, name, 'test-app.tsx');
    if (!existsSync(entry)) continue;
    await build({
      entryPoints: [entry],
      outfile: join(root, name, '.build', 'test-app.js'),
      bundle: true,
      format: 'iife',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"development"' },
      logLevel: 'warning',
    });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await buildFixtures();

// Rebuild: serve this folder with node_modules/three at /three (toys.html's import map), then
// `PLAYWRIGHT_CORE=<path to playwright-core> node toys.mjs http://localhost:<port>/toys.html <outdir>` writes one GLB
// per toy; optimise each with `npx @gltf-transform/cli@4.5.1 optimize <in> <out> --compress quantize` (no Draco).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const [url, dir] = process.argv.slice(2);
const b = await chromium.launch();
try {
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__done, null, { timeout: 30000 });
  for (const [n, b64] of Object.entries(await p.evaluate(() => window.__toys))) {
    writeFileSync(`${dir}/${n}.glb`, Buffer.from(b64, 'base64'));
    console.log('wrote', n);
  }
} finally {
  await b.close();
}

// Bakes the street's indirect light into public/walk/light.bin.
//
// Builds nothing itself: run `npm run build` first, then
//   node scripts/bake-walk-light.mjs
// It serves dist/ with `vite preview`, opens /walk/?bake in headless Chromium
// (Playwright), and waits while the page path-traces every probe of the
// ambient-cube grid on the CPU (src/walk/pathbake.ts), then writes the
// half-float lobes. Rerun it whenever the street's geometry or lights change.
// It takes several minutes.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const port = 4199;
// Detached into its own process group, so killing the group also stops the
// vite process npx starts (killing npx alone leaves it serving).
const server = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], { stdio: "inherit", detached: true });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  page.on("console", (m) => m.type() === "error" && console.error("page:", m.text()));
  await page.goto(`http://localhost:${port}/walk/?bake`, { timeout: 120_000 });
  let last = "";
  for (;;) {
    const state = await page.evaluate(() => ({ done: Array.isArray(window.__probeData), progress: window.__bakeProgress ?? "" }));
    if (state.done) break;
    if (state.progress !== last) console.log("baking", (last = state.progress));
    await new Promise((r) => setTimeout(r, 2000));
  }
  const data = await page.evaluate(() => window.__probeData);
  writeFileSync("public/walk/light.bin", Buffer.from(new Uint16Array(data).buffer));
  console.log(`wrote public/walk/light.bin (${data.length} half floats)`);
} finally {
  await browser.close();
  process.kill(-server.pid);
}

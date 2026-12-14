// Run against the production bundle with a fresh Chromium profile.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function measure(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
    if (message.text().startsWith("walk: quality")) console.log(message.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem("walk-muted", "true");
    const timings = { lcp: 0, tasks: [] };
    window.walkTimings = timings;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) timings.lcp = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) timings.tasks.push(entry);
    }).observe({ type: "longtask", buffered: true });
    const observer = new MutationObserver(() => {
      if (document.querySelector(".go")) {
        timings.ready = performance.now();
        observer.disconnect();
      }
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  const response = await page.goto(url, { waitUntil: "commit" });
  assert.match(await response.text(), /<h1[^>]*>WALK THE STREET<\/h1>/, "Missing prerendered menu");
  await page.waitForSelector(".go, .error", { timeout: 180000 });
  const failure = page.locator(".error");
  if (await failure.count()) throw new Error(await failure.textContent());
  await page.locator(".go").click();
  await page.waitForSelector(".exit");
  // Touch entry leaves pointer lock off, so the keyboard handler ignores WASD.
  const stick = (type, clientY) =>
    page.dispatchEvent(".stage", type, { pointerType: "touch", pointerId: 2, clientX: 200, clientY });
  await stick("pointerdown", 500);
  await stick("pointermove", 440);
  await page.waitForSelector(".stick .knob");
  const results = await page.evaluate(async () => {
    const gaps = [];
    const start = performance.now();
    let previous = start;
    do {
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      gaps.push(now - previous);
      previous = now;
    } while (previous - start < 6000);
    gaps.sort((a, b) => a - b);
    const { ready, lcp, tasks } = window.walkTimings;
    const durations = tasks.filter((task) => task.startTime < ready).map((task) => task.duration);
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime;
    return {
      firstContentfulPaintMs: Math.round(fcp),
      lcpMs: Math.round(lcp),
      enterAvailableMs: Math.round(ready),
      walkP95FrameGapMs: Number(gaps[Math.ceil(gaps.length * 0.95) - 1].toFixed(1)),
      walkMaxFrameGapMs: Number(gaps.at(-1).toFixed(1)),
      longestTaskMs: Math.round(Math.max(0, ...durations)),
      longTasks: durations.length,
      blockingBeforeEntryMs: Math.round(durations.reduce((sum, ms) => sum + ms - 50, 0)),
    };
  });
  await stick("pointerup", 440);
  await page.waitForSelector(".stick", { state: "detached" });
  assert.ok(results.lcpMs > 0 && results.firstContentfulPaintMs > 0);
  assert.deepEqual(errors, []);
  console.table(results);
}

async function main() {
  const { preview } = await import("vite");
  const server = await preview({ preview: { host: "127.0.0.1", port: 4173 } });
  let browser;
  try {
    browser = await chromium.launch({
      channel: "chromium",
      executablePath: process.env.CHROMIUM_PATH,
      args: ["--enable-gpu"],
    });
    await measure(browser, new URL("/walk/?quality=high", server.resolvedUrls.local[0]).href);
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

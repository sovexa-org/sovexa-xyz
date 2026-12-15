// Run after vite build. An optional first argument selects the screenshot directory.
const { chromium } = require("playwright");
const { join } = require("node:path");
const { mkdirSync } = require("node:fs");
const assert = require("node:assert/strict");

async function run() {
  const dir = process.argv[2] || ".tmp/walk-regions";
  mkdirSync(dir, { recursive: true });
  const server = await (await import("vite")).preview({ preview: { host: "127.0.0.1" } });
  let browser;
  try {
    browser = await chromium.launch({
      channel: "chromium",
      executablePath: process.env.CHROMIUM_PATH,
      args: ["--enable-gpu"],
    });
    const page = await browser.newPage({ viewport: { width: 800, height: 490 }, hasTouch: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text().slice(0, 650));
    });
    await page.addInitScript(() => {
      localStorage.setItem("walk-rain", "0");
      localStorage.setItem("walk-muted", "true");
    });
    const url = new URL("/walk/?district=shinjuku", server.resolvedUrls.local[0]);
    await page.goto(url.href);
    const picker = page.getByRole("combobox", { name: /district/i });
    const ids = await picker.locator("option").evaluateAll((options) => options.map((o) => o.value).filter(Boolean));
    assert.ok(ids.length);
    const touch = (type, x, y, pointerId = 1) =>
      page.dispatchEvent(".stage", type, { pointerType: "touch", pointerId, clientX: x, clientY: y });
    for (const id of ids) {
      const start = Date.now();
      if ((await picker.inputValue()) !== id) await picker.selectOption(id);
      await page.waitForURL((u) => u.searchParams.get("district") === id);
      await page.locator(".go").waitFor({ timeout: 60000 });
      assert.equal(await picker.inputValue(), id);
      console.log(id, Date.now() - start);
      await page.locator(".go").click();
      await page.waitForTimeout(250);
      const shot = (suffix) => page.screenshot({ path: join(dir, id + suffix + ".jpg"), quality: 94 });
      await shot("");
      await touch("pointerdown", 130, 365);
      await touch("pointermove", 130, 300);
      await touch("pointerdown", 600, 200, 2);
      await touch("pointermove", 760, 228, 2);
      await page.waitForTimeout(1050);
      await touch("pointerup", 130, 300);
      await touch("pointerup", 760, 228, 2);
      await shot("side");
      await page.locator(".exit").click();
      await page.getByRole("combobox", { name: /light/i }).selectOption("Overcast");
      await page.getByRole("combobox", { name: /weather/i }).selectOption({ label: "HEAVY RAIN" });
      await page.locator(".go").click();
      await page.waitForTimeout(300);
      await shot("rain");
      await page.locator(".exit").click();
      assert.deepEqual(errors, []);
    }
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

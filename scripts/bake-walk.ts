import { writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { build, preview } from "vite";
import { ATLAS_HEIGHT, ATLAS_WIDTH } from "../src/walk/probes";
import { tierSettings } from "../src/walk/quality";
import { walkLightKey } from "./walk-light-key";

const key = walkLightKey();
const outDir = ".tmp/walk-bake";
await build({ mode: "bake-walk", build: { outDir } });
const server = await preview({ build: { outDir }, preview: { host: "127.0.0.1" } });
try {
  const browser = await chromium.launch({
    channel: "chromium", executablePath: process.env.CHROMIUM_PATH, args: ["--enable-gpu"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on("pageerror", console.error);
    page.on("console", (msg) => {
      if (msg.type() === "error" || msg.text().startsWith("walk:")) console.log(msg.text());
    });
    await page.goto(new URL("/walk/?quality=high&safe=0", server.resolvedUrls!.local[0]).href);
    await page.waitForFunction(() => "walkBake" in window || document.querySelector(".error"), undefined, { timeout: 180000 });
    const { pixels, samples } = await page.evaluate(() => {
      const { data, samples } = (window as Window & typeof globalThis & {
        walkBake: { data: Uint16Array; samples: number };
      }).walkBake;
      const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      let raw = "";
      for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { pixels: btoa(raw), samples };
    });
    const atlas = Buffer.from(pixels, "base64");
    if (samples < tierSettings("high").gi.samples || atlas.length !== ATLAS_WIDTH * ATLAS_HEIGHT * 8) {
      throw new Error("Incomplete High-quality light field");
    }
    let lit = false;
    for (let i = 0; i < atlas.length; i += 8) {
      if (atlas.readUInt16LE(i + 6) !== 0x3c00) throw new Error("Incomplete probe");
      for (let channel = i; channel < i + 6; channel += 2) {
        const value = atlas.readUInt16LE(channel);
        if ((value & 0x7c00) === 0x7c00) throw new Error("Non-finite probe");
        lit ||= value !== 0;
      }
    }
    if (!lit) throw new Error("Empty probe field");
    if (key !== walkLightKey()) throw new Error("Street changed during bake");
    await writeFile("public/walk/probes.bin", Buffer.concat([Buffer.from(key), atlas]));
    console.log(`Baked ${samples} samples per probe (${atlas.length} bytes)`);
  } finally {
    await browser.close();
  }
} finally {
  server.httpServer.close();
}

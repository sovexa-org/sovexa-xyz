import type { GlyphMatrix } from "../glyph-matrix.svelte";
import type { Screen } from "../scene-view.svelte";

/** Converts normalized `[r, g, b]` tuple scaled by gain into clamped CSS `rgb(...)`. */
function rgbCss(channels: readonly [number, number, number], gain = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(channels[0] * gain * 255)));
  const g = Math.max(0, Math.min(255, Math.round(channels[1] * gain * 255)));
  const b = Math.max(0, Math.min(255, Math.round(channels[2] * gain * 255)));
  return `rgb(${r},${g},${b})`;
}

/** The Unicode model is already in the grid. Tint and bloom that canvas directly. */
export class Canvas2DTerminalRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tintCanvas = document.createElement("canvas");
  private readonly bloomCanvas = document.createElement("canvas");
  private readonly tintCtx: CanvasRenderingContext2D;
  private readonly bloomCtx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    const tint = this.tintCanvas.getContext("2d", { alpha: false });
    const bloom = this.bloomCanvas.getContext("2d", { alpha: false });
    if (!ctx || !tint || !bloom) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.tintCtx = tint;
    this.bloomCtx = bloom;
  }

  draw(grid: GlyphMatrix, screen: Screen): void {
    void grid.paintCount;
    if (this.tintCanvas.width !== grid.canvas.width || this.tintCanvas.height !== grid.canvas.height) {
      this.tintCanvas.width = grid.canvas.width;
      this.tintCanvas.height = grid.canvas.height;
      this.bloomCanvas.width = Math.floor(grid.canvas.width / 4);
      this.bloomCanvas.height = Math.floor(grid.canvas.height / 4);
    }
    const { palette, glow, gain, crt, boot } = screen;
    const width = this.canvas.width;
    const height = this.canvas.height;

    // Tint the greyscale terminal framebuffer by phosphor RGB using GPU-composited multiply
    const tCtx = this.tintCtx;
    tCtx.globalCompositeOperation = "source-over";
    tCtx.drawImage(grid.canvas, 0, 0);
    tCtx.globalCompositeOperation = "multiply";
    tCtx.fillStyle = rgbCss(palette.rgb, gain);
    tCtx.fillRect(0, 0, this.tintCanvas.width, this.tintCanvas.height);
    tCtx.globalCompositeOperation = "source-over";

    const ctx = this.ctx;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);

    if (boot <= 0.001) return;

    const apertureHalf = Math.min(0.5, boot * 0.5);
    const clipTop = Math.floor((0.5 - apertureHalf) * height);
    const clipHeight = Math.max(1, Math.ceil(apertureHalf * 2 * height));

    ctx.save();
    if (boot < 0.999) {
      ctx.beginPath();
      ctx.rect(0, clipTop, width, clipHeight);
      ctx.clip();
    }

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.tintCanvas, 0, 0, width, height);

    if (glow > 0.02) {
      const bCtx = this.bloomCtx;
      bCtx.globalCompositeOperation = "source-over";
      bCtx.drawImage(grid.canvas, 0, 0, this.bloomCanvas.width, this.bloomCanvas.height);
      bCtx.globalCompositeOperation = "multiply";
      bCtx.fillStyle = rgbCss(palette.bleed, gain);
      bCtx.fillRect(0, 0, this.bloomCanvas.width, this.bloomCanvas.height);
      bCtx.globalCompositeOperation = "source-over";

      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(0.45, glow * 0.28);
      ctx.drawImage(this.bloomCanvas, 0, 0, width, height);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }

    if (crt) {
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      const pitch = Math.max(2, Math.round(height / Math.max(1, grid.canvas.height / 3)));
      for (let y = 0; y < height; y += pitch) {
        ctx.fillRect(0, y, width, 1);
      }
    }

    const vignette = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.35,
      width * 0.5,
      height * 0.5,
      Math.hypot(width, height) * 0.56,
    );
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,0.34)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  dispose(): void {
    this.tintCanvas.width = this.bloomCanvas.width = 0;
  }
}

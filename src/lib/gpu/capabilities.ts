/** Ordered graphics backend tiers, from native modern GPU to 2D canvas. */
export type GraphicsBackendId = "webgpu" | "webgl2" | "webgl1" | "canvas2d";

/** Order in which browser graphics backends are tried when picking or stepping down. */
export const BACKEND_PRIORITY: readonly GraphicsBackendId[] = [
  "webgpu",
  "webgl2",
  "webgl1",
  "canvas2d",
];

/** Probe summary exposed to runtime telemetry, configuration UI and debug hooks. */
export interface GraphicsCapabilities {
  supported: GraphicsBackendId[];
  requested: GraphicsBackendId | null;
  active: GraphicsBackendId;
  hardwareAccelerated: boolean;
  adapterLabel: string;
  reasons: Partial<Record<GraphicsBackendId, string>>;
}

const BACKEND_LABELS: Record<GraphicsBackendId, string> = {
  webgpu: "WEBGPU",
  webgl2: "WEBGL 2",
  webgl1: "WEBGL 1",
  canvas2d: "2D CANVAS",
};

interface WebGPUAdapterLike {
  info?: {
    vendor?: string;
    architecture?: string;
    device?: string;
    description?: string;
  };
}

interface WebGPUNavigatorLike {
  gpu?: {
    requestAdapter: (options?: {
      powerPreference?: "high-performance" | "low-power";
      featureLevel?: "core" | "compatibility";
    }) => Promise<WebGPUAdapterLike | null>;
  };
}

/** Parses user or query-string backend tokens into a canonical backend id.
 * @param raw string | null | undefined raw token such as "webgpu", "webgl", "2d"
 * @returns GraphicsBackendId | null canonical id or null when unrecognized
 */
export function normalizeBackendId(raw: string | null | undefined): GraphicsBackendId | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "webgpu" || normalized === "gpu") return "webgpu";
  if (normalized === "webgl2" || normalized === "gl2") return "webgl2";
  if (normalized === "webgl1" || normalized === "webgl" || normalized === "gl1" || normalized === "gl") {
    return "webgl1";
  }
  if (normalized === "canvas2d" || normalized === "2d" || normalized === "canvas" || normalized === "software") {
    return "canvas2d";
  }
  return null;
}

/** Reads an optional `?gpu=` backend override from the URL query string.
 * @param search string URL query string starting with `?` or empty
 * @returns GraphicsBackendId | null requested backend id or null
 */
export function parseRequestedBackend(search: string): GraphicsBackendId | null {
  const params = new URLSearchParams(search);
  return normalizeBackendId(params.get("gpu"));
}

/** Formats a backend id for compact terminal labels and status messages.
 * @param id GraphicsBackendId active graphics tier
 * @returns string uppercase user-facing backend label
 */
export function formatBackendLabel(id: GraphicsBackendId): string {
  return BACKEND_LABELS[id];
}

/** Probes native WebGPU adapter availability without holding a long-lived device.
 * @returns Promise<{ available: boolean; label: string; reason?: string }> probe result
 */
async function probeWebGPU(): Promise<{ available: boolean; label: string; reason?: string }> {
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as WebGPUNavigatorLike) : null;
  if (!nav?.gpu || typeof nav.gpu.requestAdapter !== "function") {
    return { available: false, label: "", reason: "navigator.gpu unavailable" };
  }
  let adapter: WebGPUAdapterLike | null = null;
  try {
    adapter =
      (await nav.gpu.requestAdapter({
        powerPreference: "high-performance",
        featureLevel: "compatibility",
      })) ?? (await nav.gpu.requestAdapter());
  } catch (error) {
    return {
      available: false,
      label: "",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  if (!adapter) {
    return { available: false, label: "", reason: "No WebGPU adapter returned" };
  }
  const info = adapter.info;
  const label = [info?.vendor, info?.architecture, info?.description ?? info?.device]
    .filter((part): part is string => Boolean(part && part.trim().length > 0))
    .join(" ");
  return { available: true, label };
}

/** Probes WebGL context creation for either WebGL 2 or WebGL 1 and releases it immediately.
 * @param names readonly string[] context names in preference order
 * @returns { available: boolean; label: string; reason?: string } probe result
 */
function probeWebGL(names: readonly string[]): { available: boolean; label: string; reason?: string } {
  const probe = document.createElement("canvas");
  let context: RenderingContext | null = null;
  let lastError = "";
  for (const name of names) {
    try {
      context = probe.getContext(name, {
        antialias: false,
        alpha: false,
        powerPreference: "high-performance",
      });
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      context = null;
    }
    if (context) break;
  }
  if (!context) {
    return {
      available: false,
      label: "",
      reason: lastError || `${names.join("/")} context unavailable`,
    };
  }
  const gl = context as WebGLRenderingContext;
  let label = "";
  try {
    const renderer = gl.getParameter(gl.RENDERER);
    if (typeof renderer === "string") label = renderer;
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  }
  try {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    // Some privacy-hardened browsers stub loseContext or restrict extensions.
  }
  return { available: true, label };
}

/** Probes 2D Canvas availability for composited 2D fallback rendering.
 * @returns { available: boolean; reason?: string } probe result
 */
function probeCanvas2D(): { available: boolean; reason?: string } {
  const probe = document.createElement("canvas");
  try {
    const context = probe.getContext("2d", { alpha: false });
    if (!context) {
      return { available: false, reason: "2D canvas context returned null" };
    }
    return { available: true };
  } catch (error) {
    return {
      available: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Probes all browser graphics APIs and picks the highest supported backend tier.
 * @param requested GraphicsBackendId | null optional preferred backend override
 * @returns Promise<GraphicsCapabilities> full browser capability profile
 */
export async function detectGraphicsCapabilities(
  requested: GraphicsBackendId | null = null,
): Promise<GraphicsCapabilities> {
  const reasons: Partial<Record<GraphicsBackendId, string>> = {};
  const supported: GraphicsBackendId[] = [];
  const labels: Partial<Record<GraphicsBackendId, string>> = {};

  const gpu = await probeWebGPU();
  if (gpu.available) {
    supported.push("webgpu");
    if (gpu.label) labels.webgpu = gpu.label;
  } else if (gpu.reason) {
    reasons.webgpu = gpu.reason;
  }

  const gl2 = probeWebGL(["webgl2"]);
  if (gl2.available) {
    supported.push("webgl2");
    if (gl2.label) labels.webgl2 = gl2.label;
  } else if (gl2.reason) {
    reasons.webgl2 = gl2.reason;
  }

  const gl1 = probeWebGL(["webgl", "experimental-webgl"]);
  if (gl1.available) {
    supported.push("webgl1");
    if (gl1.label) labels.webgl1 = gl1.label;
  } else if (gl1.reason) {
    reasons.webgl1 = gl1.reason;
  }

  const c2d = probeCanvas2D();
  if (c2d.available) {
    supported.push("canvas2d");
  } else if (c2d.reason) {
    reasons.canvas2d = c2d.reason;
  }

  const active =
    requested && supported.includes(requested)
      ? requested
      : (supported[0] ?? "canvas2d");

  return {
    supported,
    requested,
    active,
    hardwareAccelerated: active !== "canvas2d",
    adapterLabel: labels[active] ?? "",
    reasons,
  };
}

/** Picks the next lower-tier backend after an initialization failure or context loss.
 * @param current GraphicsBackendId backend that failed
 * @param supported readonly GraphicsBackendId[] available backends for this browser
 * @returns GraphicsBackendId | null next candidate backend or null when exhausted
 */
export function nextFallbackBackend(
  current: GraphicsBackendId,
  supported: readonly GraphicsBackendId[],
): GraphicsBackendId | null {
  const currentIndex = BACKEND_PRIORITY.indexOf(current);
  for (let index = currentIndex + 1; index < BACKEND_PRIORITY.length; index += 1) {
    const candidate = BACKEND_PRIORITY[index];
    if (supported.includes(candidate)) return candidate;
  }
  return current !== "canvas2d" ? "canvas2d" : null;
}

/** Steps to the next user-selectable supported backend in the configuration cycler.
 * @param current GraphicsBackendId currently active backend
 * @param supported readonly GraphicsBackendId[] supported backends on this browser
 * @returns GraphicsBackendId next backend in wraparound order
 */
export function cycleSupportedBackend(
  current: GraphicsBackendId,
  supported: readonly GraphicsBackendId[],
): GraphicsBackendId {
  const ordered = BACKEND_PRIORITY.filter((id) => supported.includes(id));
  if (ordered.length === 0) return current;
  const currentIndex = ordered.indexOf(current);
  if (currentIndex === -1) return ordered[0];
  return ordered[(currentIndex + 1) % ordered.length];
}

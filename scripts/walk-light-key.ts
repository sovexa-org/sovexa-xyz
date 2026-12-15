import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

/** Include the whole scene so a change to geometry, sky or the tracer
 * cannot silently reuse old indirect light. Normalize Git line endings. */
export function walkLightKey(): string {
  const hash = createHash("sha256");
  for (const name of readdirSync("src/walk").sort()) {
    if (!/\.(ts|svelte)$/.test(name)) continue;
    hash.update(name).update("\0").update(readFileSync("src/walk/" + name, "utf8").replace(/\r\n/g, "\n"));
  }
  return hash.digest("hex");
}

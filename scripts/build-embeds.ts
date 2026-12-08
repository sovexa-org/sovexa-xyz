/** Regenerates the files consumers look for when linking the site.
 *
 * sitemap.xml - one entry per segment and one per tool, so a crawler finds what
 *   the strip and the library panel expose. Without it the whole site is one URL.
 * robots.txt  - points at the sitemap so a crawler does not have to guess.
 * discord.json - a Discord Components v2 payload a bot can POST verbatim. One
 *   container, one section with the lab's winged mark and three lines, one image
 *   per shipped tool, and an action row of links. The v2 embed is richer than
 *   Discord's generic link unfurl, which still works from the OG meta.
 *
 * Reading from src/lib/tools.ts keeps every surface agreeing with the library panel
 * instead of each file inventing its own catalogue.
 */

import { tools } from "../src/lib/tools";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, "..", "public");
const repoRoot = resolve(here, "..");

/** Content-hash version for a file, so the URL served to Discord/Slack/Twitter
 * changes whenever the file's bytes change and the previous cache misses.
 * Eight hex chars is enough entropy to make a collision unlikely and keeps the
 * URL short for a meta tag.
 * @param path string absolute path to the file being versioned
 * @returns string first eight chars of the sha256 of the file's bytes
 */
function versionOf(path: string): string {
  const bytes = readFileSync(path);
  return createHash("sha256").update(bytes).digest("hex").slice(0, 8);
}

// Content-hash every file that embeds the lab's brand so a change to any one of
// them busts the preview cache the next consumer hits.
const assetVersions = {
  "og.png": versionOf(resolve(publicDir, "og.png")),
  "embed-mark.png": versionOf(resolve(publicDir, "embed-mark.png")),
  "embed-board.png": versionOf(resolve(publicDir, "embed-board.png")),
  "icon-512.png": versionOf(resolve(publicDir, "icon-512.png")),
  "apple-icon.png": versionOf(resolve(publicDir, "apple-icon.png")),
};

/** Appends ?v=<hash> to a URL, replacing any previous ?v= first so the rewriter
 * is idempotent across builds.
 * @param url string absolute URL whose cache key should rotate
 * @param version string eight-char content hash
 * @returns string URL with the version query, no other params touched
 */
function versioned(url: string, version: string): string {
  return url.replace(/\?v=[a-f0-9]+/, "") + (url.includes("?") ? "&" : "?") + "v=" + version;
}

const ORIGIN = "https://sovexa.xyz";
const now = new Date().toISOString().slice(0, 10);

const segments = [
  { slug: "overview", title: "Overview" },
  { slug: "library", title: "Library" },
  { slug: "method", title: "Method" },
];

const urls = [
  { loc: `${ORIGIN}/`, priority: 1.0 },
  ...segments.map((segment) => ({ loc: `${ORIGIN}/#${segment.slug}`, priority: 0.8 })),
  ...tools.map((tool) => ({ loc: tool.href, priority: 0.6 })),
];

const sitemap =
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls
    .map(
      (entry) =>
        `  <url>\n    <loc>${entry.loc}</loc>\n    <lastmod>${now}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${entry.priority.toFixed(1)}</priority>\n  </url>`,
    )
    .join("\n") +
  "\n</urlset>\n";
writeFileSync(resolve(publicDir, "sitemap.xml"), sitemap);

const robots = `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`;
writeFileSync(resolve(publicDir, "robots.txt"), robots);

/** Flag 32768 is IS_COMPONENTS_V2. A message that sets it is built from components
 * rather than embeds, and may carry up to 40 components. */
const IS_COMPONENTS_V2 = 1 << 15;

const components: unknown[] = [
  {
    type: 17,
    accent_color: 0xe7e7eb,
    components: [
      {
        type: 9,
        components: [
          {
            type: 10,
            content:
              "## Sovexa\nAn AI lab shipping reversing tools and modified open-weight models.\n-# [sovexa.xyz](https://sovexa.xyz/) · [github.com/sovexa-org](https://github.com/sovexa-org)",
          },
        ],
        accessory: {
          type: 11,
          // The embed-mark asset is drawn like the running terminal rather than as a
          // flat logo tile: the dot lattice ground, the winged mark and the wordmark
          // the terminal paints, so a Discord message looks like a cut of the site
          // instead of a sticker of its mark.
          media: { url: `${ORIGIN}/embed-mark.png` },
          description: "Sovexa terminal card: dot lattice ground, winged mark and SOVEXA wordmark",
        },
      },
      { type: 14, divider: true, spacing: 1 },
      ...tools.flatMap((tool) => [
        {
          type: 10,
          content: `### ${tool.name} — ${tool.tagline}\n${tool.lines
            .map((line) => `-# ${line}`)
            .join("\n")}\n**Status:** ${tool.status} · **Surface:** ${tool.surface}`,
        },
      ]),
      { type: 14, divider: true, spacing: 1 },
      // A media gallery with the terminal-styled board, so the embed carries the
      // same two-card product strip the OVERVIEW segment opens on. Discord renders
      // a single-item gallery as a rounded card below the text, which is the most
      // the v2 schema will do inside a container.
      {
        type: 12,
        items: [
          {
            media: { url: `${ORIGIN}/embed-board.png` },
            description:
              "Two product cards: IDAMCP (shipped) and MODIFIED WEIGHTS (announced), on the lab's dot lattice ground",
          },
        ],
      },
      { type: 14, divider: true, spacing: 1 },
      {
        type: 1,
        components: [
          { type: 2, style: 5, label: "Open the lab", url: ORIGIN + "/" },
          { type: 2, style: 5, label: "GitHub org", url: "https://github.com/sovexa-org" },
          ...tools
            .filter((tool) => tool.status === "SHIPPED")
            .slice(0, 3)
            .map((tool) => ({ type: 2, style: 5, label: tool.name, url: tool.href })),
        ],
      },
    ],
  },
];

const discordPayload = { flags: IS_COMPONENTS_V2, components };
writeFileSync(resolve(publicDir, "discord.json"), JSON.stringify(discordPayload, null, 2) + "\n");

// Rewrite index.html so every embed asset URL carries a content-hash cache key.
// Keeps the file idempotent: a previous ?v=<hash> is stripped before the new one
// is applied, so repeated builds of unchanged bytes land the same bytes.
const indexPath = resolve(repoRoot, "index.html");
let indexHtml = readFileSync(indexPath, "utf8");
for (const [asset, version] of Object.entries(assetVersions)) {
  const pattern = new RegExp(
    `(https://sovexa\\.xyz/${asset.replace(/\./g, "\\.")})(\\?v=[a-f0-9]+)?`,
    "g",
  );
  indexHtml = indexHtml.replace(pattern, (_, url) => `${url}?v=${version}`);
  // The icon-512 reference is also in the JSON-LD block as a bare host-less URL;
  // handle the few absolute-path cases too (apple-icon, icon-512) so nothing
  // relative to the host escapes versioning.
  const relPattern = new RegExp(
    `(["'])/${asset.replace(/\./g, "\\.")}(\\?v=[a-f0-9]+)?`,
    "g",
  );
  indexHtml = indexHtml.replace(relPattern, (_, q) => `${q}/${asset}?v=${version}`);
}
writeFileSync(indexPath, indexHtml);

// Also version the Discord payload image URLs.
const discordPath = resolve(publicDir, "discord.json");
let discordJson = readFileSync(discordPath, "utf8");
for (const [asset, version] of Object.entries(assetVersions)) {
  const pattern = new RegExp(
    `(https://sovexa\\.xyz/${asset.replace(/\./g, "\\.")})(\\?v=[a-f0-9]+)?`,
    "g",
  );
  discordJson = discordJson.replace(pattern, (_, url) => `${url}?v=${version}`);
}
writeFileSync(discordPath, discordJson);

const versionsSummary = Object.entries(assetVersions)
  .map(([name, version]) => `${name}@${version}`)
  .join(", ");
console.log(
  `wrote sitemap.xml (${urls.length} URLs), robots.txt, discord.json (${tools.length} tool cards), versioned index.html + discord.json: ${versionsSummary}`,
);

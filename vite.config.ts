import { createServer, defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { render } from "svelte/server";
import { walkLightKey } from "./scripts/walk-light-key";

// Render the real menu at build time. No server or 3D modules are needed
// to display the first screen on the static host.
async function renderWalkMenu(): Promise<string> {
  const server = await createServer({
    configFile: false,
    plugins: [svelte()],
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { default: Walk } = await server.ssrLoadModule("/src/walk/Walk.svelte");
    return render(Walk).body;
  } finally {
    await server.close();
  }
}

export default defineConfig({
  define: { "import.meta.env.WALK_LIGHT_KEY": JSON.stringify(walkLightKey()) },
  plugins: [
    svelte(),
    {
      name: "prerender-walk-menu",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        async handler(html, { path, bundle, chunk }) {
          if (path !== "/walk/index.html" || !bundle) return;
          // Only the entry's menu styles are critical. Vite loads the canvas
          // stylesheet with the dynamic scene import.
          for (const file of chunk?.viteMetadata?.importedCss ?? []) {
            const css = bundle[file];
            if (css?.type !== "asset" || typeof css.source !== "string") continue;
            const style = css.source;
            html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
              (tag, href: string) => href.endsWith(`/${file}`) ? `<style>${style}</style>` : tag);
          }
          const menu = await renderWalkMenu();
          return html.replace('<div id="walk"></div>', () => `<div id="walk">${menu}</div>`);
        },
      },
    },
  ],
  build: {
    rollupOptions: {
      // Two pages: the terminal at / and the first-person lab at /walk/.
      // Paths resolve against the project root, which is where vite runs.
      input: {
        main: "index.html",
        walk: "walk/index.html",
      },
    },
  },
});

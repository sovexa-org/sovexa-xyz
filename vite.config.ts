import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte()],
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

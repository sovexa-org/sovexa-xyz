# Self-improvement ledger

- 2026-12-07 — Svelte formatting seam: Prettier could not infer a parser for `.svelte`; root cause was running Prettier without its Svelte plugin. Canonical fix: install/use `prettier-plugin-svelte` for Svelte files. Validation: formatter completed and the production build passed.

- 2026-12-07 — Browser automation seam: `npx agent-browser` failed with Windows process error 193; root cause was invoking a POSIX CLI path through the host command adapter. Canonical fix: use the native browser reader for reference capture and call Windows npm through `npm.cmd`. Validation: the local Vite page rendered and produced desktop/mobile screenshots, and the build passed.

- 2026-12-07 — Dependency-install seam: npm rejected the initial Three.js version because installed Threlte requires Three.js >=0.172; root cause was an outdated peer dependency version. Canonical fix: align Three.js with Threlte's declared peer range. Validation: rerun `npm.cmd install` and production build.

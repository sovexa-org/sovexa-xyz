# Self-improvement ledger

- 2026-12-07 — Callback-type edit seam (`fs-edit`, `src/TerminalRuns.svelte`): a combined insertion/replacement expression failed during Scheme parsing. Root cause: unbalanced delimiters in a long nested edit form. Canonical fix: insert the type alias separately and apply each exact replacement in its own top-level form. Validation: all callback properties changed, formatting and production build passed.

- 2026-12-07 — Component extraction edit seam (`fs-edit`, `src/App.svelte`): the multi-range patch expression failed before touching the file. Root cause: nested replacement lists had an unmatched closing delimiter. Canonical fix: bind each anchored edit as a separate value, then apply one atomic list of edits. Validation: the 3-edit patch applied; production build and dialog/interaction browser checks passed.

- 2026-12-07 — Todo creation seam (`todo merge:`): updating IDs on an empty todo list raised `no todo with id`. Root cause: using merge mode to create rather than update. Canonical fix: create the list without merge, then merge updates by existing ID. Validation: the new work items were returned and updated successfully.

- 2026-12-07 — Todo/eval boundary seam (`todo` followed by source reads): a second top-level form was parsed as an extra todo argument. Root cause: the todo form lacked its closing delimiter. Canonical fix: balance and close each top-level form before starting the next. Validation: todo creation and subsequent source inspection completed.


- 2026-12-07 — CSS selector edit seam (`src/style.css`): a font-size replacement matched both text and input rules, then a formatted shadow-line replacement failed. Root cause: non-unique and stale one-line anchors after rsvelte formatting. Canonical fix: re-read the current file and replace complete selector blocks. Validation: build passed and browser computed the grid-aligned 21.0348px type size.

- 2026-12-07 — Browser DOM extraction seam (`agent-browser`): the Ardor mark query returned no element and navigation later aborted across separate Bash calls. Root cause: named browser state is not restored between invocations, and the mark is absent during intro/unmounted startup. Canonical fix: open, wait through hydration/intro, and query in one Bash invocation. Validation: extracted the exact 10×7 bitmap and the final production flow suite passed without browser errors.

- 2026-12-07 — Local bundle search seam (`bash`): `rg` exited 127 because ripgrep was not installed. Root cause: assuming a host utility existed. Canonical fix: use built-in Node `fs` to inspect saved artifacts. Validation: parsed the bundle and recovered the original Path2D logo and pixel-sampling threshold.

- 2026-12-07 — Svelte dialog conversion seam (`src/App.svelte`): Vite HMR displayed an invalid `</section>` close after the opening element became `<dialog>`. Root cause: the element conversion left a mismatched closing tag in the dev view. Canonical fix: pair the native dialog opening and closing tags and reload a fresh production page. Validation: clean production build, dialog open/close, focus trap and focus return.

- 2026-12-07 — Multi-replacement seam (`fs-edit`): a list of old/new pairs did not apply as a batch. Root cause: that form represents one replacement, not multiple replacements. Canonical fix: issue one exact replacement per call and verify the edited source. Validation: subsequent build and browser checks passed.

- 2026-12-07 — Ranged-edit seam (`fs-edit`): line anchors became stale after earlier edits shifted the source. Root cause: reusing an old view after mutating the file. Canonical fix: re-read the current file before each ranged patch or use a unique exact snippet. Validation: fresh-view edits applied and the production build passed.

- 2026-12-07 — Scheme search/help seam (`fs-grep` and `api-help`): an invalid regex escape and guessed help topic raised errors. Root cause: encoding a regex metacharacter incorrectly and guessing the API category. Canonical fix: prefer literal searches or correct double escaping, and query the documented `fs` help topic. Validation: targeted search returned the expected references and API help printed the filesystem contract.


- 2026-12-07 — Todo-update evaluation seam (`todo` and `bash` cell): the combined form failed before evaluation due to an extra closing parenthesis. Root cause: wrapping separate top-level tool calls with an unmatched close. Canonical fix: isolate tool calls into separate top-level forms and balance delimiters before eval. Validation: the standalone todo update completed and `git status`/`git log` confirmed a clean tree and commit `55f01bd`.

- 2026-12-07 — Temporary artifact enumeration seam (`C:/Users/bigmo/AppData/Local/Temp`): Bash `find` resolved to Windows `find.exe` and treated `ardor*` as a search string. Root cause: assuming the Bash adapter used GNU find. Canonical fix: use `ls -lt` with a constrained glob when inspecting files. Validation: the corrected listing returned the generated Ardor screenshots.

- 2026-12-07 — Scheme evaluation seam (`todo`/`compact` wrappers): extra closing parentheses caused read-time failures and prevented tool calls from executing. Root cause: closing top-level forms twice. Canonical fix: keep each tool call as a separate top-level form and balance delimiters before evaluation. Validation: the todo update succeeded and compact scheduled successfully.

- 2026-12-07 — Agent-browser reference lifecycle seam (`ardor-local`): page state and snapshot refs were unavailable in a later Bash invocation. Root cause: assuming a named session persisted its page and ref cache across invocations. Canonical fix: open the target and perform snapshot/interactions in one Bash invocation, or re-open and re-snapshot. Validation: same-invocation command and semantic mode buttons updated status/hash with no browser errors.

- 2026-12-07 — Linter-parser coverage seam (`G:/vovaport`, Oxlint on `.svelte`): a design-system linter appeared to run clean over a Svelte app. Root cause: Oxlint parses only the `<script>` block of `.svelte` files, so every markup-shaped rule (JSX elements, `class=`/`style=` attributes, Svelte `<style>` blocks) is silently inert while still exiting 0. Canonical fix: prove parser coverage before trusting a green run — plant a file containing the violation the rules target, confirm a finding, and delete it. Validation: the same class strings reported in a `.tsx` probe and zero findings in a `.svelte` probe, which is what exposed the gap rather than a config tuning issue.

- 2026-12-07 — Lint-suppression honesty check (`src/style.css:18`): a `stylelint-disable-line` comment may coincide with a rule that stopped matching, hiding a real regression. Root cause: accepting a clean run as proof the suppression, not a broken rule, produced it. Canonical fix: remove the suppression, confirm the finding returns, then restore it. Validation: the `prefer-dvh` warning reappeared without the comment and disappeared with it.

- 2026-12-07 — Repository cleanup seam (`G:/vovaport` generated captures): PowerShell `Remove-Item` was unavailable in the Bash shell. Root cause: assuming the command adapter's shell type. Canonical fix: use Bash `rm -f`/`rm -rf` on the known generated files. Validation: `git status --short` no longer listed `.reference/` or `target-source.html`.

- 2026-12-07 — Kernel cleanup-call seam (`eval` invoking `bash`): the Scheme parser rejected a command with an extra closing parenthesis. Root cause: mismatched outer form delimiters. Canonical fix: balance the single `bash` call. Validation: the corrected Bash cleanup completed and `git status --short` returned the expected source changes.

- 2026-12-07 — File-enumeration seam (`fs-find`): combining `glob` with `max-depth` raised an unsupported-option error. Root cause: assuming the depth filter applied with a glob. Canonical fix: use the glob without `max-depth`. Validation: the corrected search listed the ignored PNG captures and `git diff --check` passed.

- 2026-12-07 — Kernel inspection seam (`eval` around `fs-read`): Scheme rejected the source-inspection expression at end-of-file. Root cause: one missing closing parenthesis in the nested display/read form. Canonical fix: balance the wrapper expressions. Validation: `fs-read` returned `package.json`, `.gitignore`, and `src/style.css`; `fs-grep` enumerated the source functions.

- 2026-12-07 — Command dispatch seam (`src/App.svelte:runCommand`): recognized commands reported as unknown after running. Root cause: a void-returning optional handler was followed by a nullish-coalescing fallback. Canonical fix: test for the handler, then invoke it or report unknown. Validation: browser command `APPS` updated status and route to `#real-apps`; production build passed.

- 2026-12-07 — Source-edit anchoring seam (`src/App.svelte` reset shortcuts and hotkey map): a repeated reset snippet was ambiguous and a partial `p`-key snippet failed to match. Root cause: using non-unique or unverified edit strings. Canonical fix: anchor on complete action keys and surrounding context. Validation: production build passed and reset/secret dialog keyboard workflows rendered without browser errors.

- 2026-12-07 — Terminal build seam (`src/lib/terminal.ts:224`): the status-row `forEach` was missing its closing parenthesis. Root cause: an unbalanced nested call during the prompt-layout rewrite. Canonical fix: close the callback and `forEach` separately. Validation: `npm.cmd run build` passed.

- 2026-12-07 — Threlte renderer seam (`src/App.svelte:createRenderer`): runtime renderer initialization failed and blocked the terminal lifecycle. Root cause: `WebGLRenderer` was imported with `import type`, so the constructor was erased from the JavaScript bundle. Canonical fix: import `WebGLRenderer` as a runtime value. Validation: browser canvas resized to 617×320 and rendered the live ASCII 3D scene at 1440×900.

- 2026-12-07 — Anchored-edit seam (`src/App.svelte`): a broad `screen.focus()` replacement matched two call sites. Root cause: the edit anchor was not unique. Canonical fix: include the event-specific surrounding text in the exact replacement. Validation: both focus paths compiled and `npm.cmd run build` passed.

- 2026-12-07 — Svelte formatting seam: Prettier could not infer a parser for `.svelte`; root cause was running Prettier without its Svelte plugin. Canonical fix: install/use `prettier-plugin-svelte` for Svelte files. Validation: formatter completed and the production build passed.

- 2026-12-07 — Browser automation seam: `npx agent-browser` failed with Windows process error 193; root cause was invoking a POSIX CLI path through the host command adapter. Canonical fix: use the native browser reader for reference capture and call Windows npm through `npm.cmd`. Validation: the local Vite page rendered and produced desktop/mobile screenshots, and the build passed.

- 2026-12-07 — Dependency-install seam: npm rejected the initial Three.js version because installed Threlte requires Three.js >=0.172; root cause was an outdated peer dependency version. Canonical fix: align Three.js with Threlte's declared peer range. Validation: rerun `npm.cmd install` and production build.

# Deploying

The site deploys to GitHub Pages on every push to `main`. Workflow lives in
`.github/workflows/deploy.yml`; the custom domain is pinned in `public/CNAME`.
One-time setup is below.

## One-time setup

1. **Enable Pages on the repo.** Repo → Settings → Pages → **Source:
   GitHub Actions**. (Do not pick a branch; that is the legacy flow and
   will fight the workflow.)

2. **Point DNS at GitHub.** If the site should answer at `sovexa.xyz`
   rather than `<org>.github.io/<repo>`, add the four GitHub Pages
   apex-domain A records at your DNS provider:

   ```
   @   A   185.199.108.153
   @   A   185.199.109.153
   @   A   185.199.110.153
   @   A   185.199.111.153
   ```

   For a `www.sovexa.xyz` alternative, add a CNAME record pointing
   `www` at `<org>.github.io.`.

   The `public/CNAME` file in this repo (which gets copied to `dist/CNAME`
   on build) tells GitHub Pages which domain to answer on.

3. **Push and wait.** The first push to `main` triggers the workflow.
   On Repo → Settings → Pages the custom domain shows with
   **DNS check in progress** for a minute, then switches to green. Pages
   provisions the TLS cert through Let's Encrypt automatically once DNS
   is verified.

No API tokens, no secrets. The workflow uses the built-in `GITHUB_TOKEN`
with `pages: write` and `id-token: write` scopes, which the workflow file
requests directly.

## What the workflow does

- `on: push` to `main` or `workflow_dispatch` triggers the job.
- **build job:**
  - `npm ci` installs the lockfile exactly.
  - `npm run check` runs `svelte-check`; a type error fails the deploy.
  - `npm run build` runs `scripts/check-copy.ts` (catches copy that overruns
    its bay) and `scripts/build-embeds.ts` (regenerates `sitemap.xml`,
    `robots.txt` and the Discord embed payload), then `vite build`.
  - `actions/upload-pages-artifact@v3` packages `dist/` as a Pages artifact.
- **deploy job:**
  - `actions/deploy-pages@v4` publishes the artifact. Prints the live URL
    as the job's environment URL.

Concurrency is set to `group: pages, cancel-in-progress: true`, so if two
pushes arrive fast the second cancels the first and only the latest commit
reaches production.

## Local preview (no CI)

```bash
npm run build
npm run preview
```

`npm run preview` serves the built `dist/` on `http://localhost:4173`. This
is the same bundle the workflow uploads, so what preview shows is exactly
what production will serve.

## Rollback

GitHub Pages does not keep a deployment history you can one-click roll
back to. The equivalent is a `git revert` of the bad commit:

```bash
git revert <bad-commit-sha>
git push
```

The workflow redeploys automatically and the production URL swaps back
within a minute.

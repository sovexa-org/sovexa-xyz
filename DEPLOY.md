# Deploying

The site deploys to Cloudflare Pages through GitHub Actions on every push.
Workflow is in `.github/workflows/deploy.yml` and the Cloudflare project config
is in `wrangler.toml`. One-time setup is below; after it, every push to `main`
publishes production and every push to any other branch publishes a preview URL.

## One-time setup

1. **Create the Cloudflare Pages project.** You only have to do this once,
   because the GitHub Action deploys into an existing project.

   ```bash
   npx wrangler pages project create sovexa --production-branch=main
   ```

   The project name `sovexa` matches `wrangler.toml` and the `--project-name`
   flag in the workflow. If you rename it, change both places.

2. **Mint an API token.** In the Cloudflare dashboard, go to **My Profile →
   API Tokens → Create Token** and use the **Edit Cloudflare Workers** template
   (which includes Pages). The scopes the token needs are:

   - `Account → Cloudflare Pages → Edit`
   - `Account → Account Settings → Read`
   - `User → User Details → Read`

   Copy the token; it is shown once.

3. **Find your Account ID.** It is on the right side of the Cloudflare
   dashboard home page, under the account name. Nine-digit hex string.

4. **Add both as GitHub repository secrets.** Repo → Settings → Secrets and
   variables → Actions → New repository secret:

   | Secret name            | Value                        |
   | ---------------------- | ---------------------------- |
   | `CLOUDFLARE_API_TOKEN` | the token from step 2        |
   | `CLOUDFLARE_ACCOUNT_ID` | the account id from step 3  |

   The workflow does not read either value in plain text; the `cloudflare/wrangler-action`
   step picks them up from `secrets.*`.

5. **Point a git remote at the repo and push.** The workflow runs the first
   time a push arrives at a branch that matches its `on:` rules.

## What the workflow does

- `on: push` to `main` or `on: pull_request` against `main` triggers the job.
  Everything else is ignored.
- `npm ci` installs the lockfile exactly.
- `npm run check` runs `svelte-check`; a type error fails the deploy.
- `npm run build` runs `scripts/check-copy.ts` (catches copy that overruns
  its bay) and `scripts/build-embeds.ts` (regenerates `sitemap.xml`,
  `robots.txt` and the Discord embed payload), then `vite build`.
- `cloudflare/wrangler-action@v3` runs `wrangler pages deploy dist` against
  the `sovexa` project. The `--branch` flag maps a pushed branch to a Pages
  preview environment; `main` publishes to production.

## Manual deploy (no CI)

If you ever need to ship without pushing a commit, build locally and run
Wrangler directly. You have to be logged into Wrangler (`npx wrangler login`)
or set the two env vars the Action uses.

```bash
npm run build
npx wrangler pages deploy dist --project-name=sovexa --branch=main
```

Preview a branch manually by swapping `main` for its name.

## Custom domain

If the project should answer at `sovexa.xyz` rather than a `*.pages.dev`
subdomain, add the domain in **Pages → sovexa → Custom domains** in the
Cloudflare dashboard. Pages provisions the TLS cert through Cloudflare's
own CA and updates DNS automatically when the domain is on the same
Cloudflare account.

## Rollback

Every deploy is kept in Pages' deployment history. To roll back, open the
project in the dashboard, pick an earlier deployment, and press **Rollback**.
This is instant and reversible.

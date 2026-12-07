# Site deploy

[03_release.md](./03_release.md) describes the flow: every merge to `main` deploys the marketing site to production,
and a PR labeled `preview` gets its own test site. This page covers what the deploy step does. The console is deployed
by kofra-api's deploy, which also reads its own observability flag.

## What `scripts/release-deploy.sh` does

Both targets build `apps/site` from the commit and copy the adapter output to `release-bundle/`.

- **preview** deploys it to its own Worker, `ts-kofra-web-pr<N>-site`, on workers.dev (no Custom Domain, route or DNS
  record, no scheduled jobs, no analytics token), then smoke-tests the served pages against the build
  (`scripts/site-release.mjs smoke`). `site-release.mjs destroy` deletes that Worker when the PR closes or loses the label.
- **production** records the active `kofra-site` version and checks the Analytics credential (`capture`),
  deploys, then verifies the public apex, the pricing page and the permanent `www` redirect while the health
  watch runs (`verify`, about four minutes including one minute for Analytics ingestion). A Worker error,
  HTTP 5xx in Analytics, missing Analytics data, a failed smoke or health check, or a cancelled run restores
  the recorded version and reads it back (`rollback`).

Production needs an existing Worker deployment to serve as the rollback target. The production Worker has
workers.dev and preview URLs disabled. The deploy leaves launch switches at their safe defaults, including
noindex and invite-only sign-up.

## Environment settings

The `production` environment restricts deploys to `main` and has no reviewers or wait timer. The `staging` environment
holds the credentials PR previews use and has no branch restriction, because a preview runs on a pull request.

| Setting                                         | Kind   | Where      | What                                                                                                             |
| ----------------------------------------------- | ------ | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | secret | both       | Workers Scripts access; production also Analytics Read, Zone and DNS read, Workers Routes write on the site zone |
| `KOFRA_WEB_ANALYTICS_TOKEN`                     | secret | production | The Web Analytics site token                                                                                     |
| `KOFRA_LEGAL_SETTINGS`                          | secret | both       | The legal settings JSON ([01_architecture.md](../internals/01_architecture.md#legal-documents))                  |
| `WORKERS_OBSERVABILITY_ENABLED`                 | var    | production | `true` turns on Logs and Traces; verify redaction on a PR preview first                                          |
| `KOFRA_PRICES_LIVE`, `KOFRA_API_WORKER`         | var    | production | Live prices on `/pricing`, and the API Worker they come from                                                     |
| `KOFRA_SIGNUP_LINKS`, `KOFRA_SIGNUP_ORIGIN`     | var    | production | Plan buttons link the console sign-up, and on which origin                                                       |

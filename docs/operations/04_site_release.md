# Site release

[03_release.md](./03_release.md) describes the release train: a nightly deploys `main` to staging, and a stable
release deploys the commit of the latest nightly to production. This page covers what the deploy step does for
the marketing site. The console is deployed by kofra-api's release, which also reads its own observability flag.

## What `scripts/release-deploy.sh` does

Both targets build `apps/site` from the release commit and copy the adapter output to `release-bundle/`.

- **staging** deploys it to the `kofra-site-staging` Worker on the existing staging Custom Domain
  (`SITE_STAGING_HOST`), then smoke-tests it through Cloudflare Access (`scripts/site-release.mjs smoke`).
- **production** records the active `kofra-site` version and checks the Analytics credential (`capture`),
  deploys, then verifies the public apex, the pricing page and the permanent `www` redirect while the health
  watch runs (`verify`, about four minutes including one minute for Analytics ingestion). A Worker error,
  HTTP 5xx in Analytics, missing Analytics data, a failed smoke or health check, or a cancelled run restores
  the recorded version and reads it back (`rollback`).

Production promotion needs an existing Worker deployment to serve as the rollback target. Both Workers have
workers.dev and preview URLs disabled. The release leaves launch switches at their safe defaults, including
noindex and invite-only sign-up.

## Environment settings

Both GitHub environments (`staging`, `production`) restrict deploys to `main` and v* tags.

| Setting                                          | Kind   | Where   | What                                                                                                             |
| ------------------------------------------------ | ------ | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`  | secret | both    | Workers Scripts access; production also Analytics Read, Zone and DNS read, Workers Routes write on the site zone |
| `SITE_STAGING_HOST`                              | secret | staging | The staging Custom Domain, a subdomain of kofra.app                                                              |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | secret | staging | A service token allowed by the staging Access policy                                                             |
| `KOFRA_WEB_ANALYTICS_TOKEN`                      | secret | both    | The Web Analytics site token                                                                                     |
| `KOFRA_LEGAL_SETTINGS`                           | secret | both    | The legal settings JSON ([01_architecture.md](../internals/01_architecture.md#legal-documents))                  |
| `WORKERS_OBSERVABILITY_ENABLED`                  | var    | both    | `true` turns on Logs and Traces; verify redaction on staging first                                               |
| `KOFRA_PRICES_LIVE`, `KOFRA_API_WORKER`          | var    | both    | Live prices on `/pricing`, and the API Worker they come from                                                     |
| `KOFRA_SIGNUP_LINKS`, `KOFRA_SIGNUP_ORIGIN`      | var    | both    | Plan buttons link the console sign-up, and on which origin                                                       |

# Site deploy

[03_release.md](./03_release.md) describes the flow: a manual run on a tag of `main` deploys the marketing site to production,
and a PR labeled `preview` gets its own test site.

## Production

Production needs an existing Worker deployment to serve as the rollback target.

## Environment settings

| Setting                                         | Kind   | Where      | What                                                                                                             |
| ----------------------------------------------- | ------ | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | secret | both       | Workers Scripts access; production also Analytics Read, Zone and DNS read, Workers Routes write on the site zone |
| `KOFRA_WEB_ANALYTICS_TOKEN`                     | secret | production | The Web Analytics site token                                                                                     |
| `KOFRA_LEGAL_SETTINGS`                          | secret | both       | The legal settings JSON ([01_architecture.md](../internals/01_architecture.md#legal-documents))                  |
| `WORKERS_OBSERVABILITY_ENABLED`                 | var    | production | `true` turns on Logs and Traces; verify redaction on a PR preview first                                          |
| `KOFRA_PRICES_LIVE`, `KOFRA_API_WORKER`         | var    | production | Live prices on `/pricing`, and the API Worker they come from                                                     |
| `KOFRA_SIGNUP_LINKS`, `KOFRA_SIGNUP_ORIGIN`     | var    | production | Plan buttons link the console sign-up, and on which origin                                                       |

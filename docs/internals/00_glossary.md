# Glossary

- **Site**: the marketing site at kofra.app (`apps/site`, Worker `kofra-site`; each labeled PR gets its own test site `ts-kofra-web-pr<N>-site` on workers.dev).
- **Console**: the customer console at console.kofra.app (`apps/console`). Deployed by kofra-api's release.
- **Demo mode**: the console's only data mode today; an in-memory API that follows the contract, with each
  visitor's changes in one cookie.
- **Twin**: the Markdown copy of a site page, served at `<path>.md` or for `Accept: text/markdown`.
- **Registry**: `apps/site/src/lib/registry.ts`, the one list of site pages everything else is generated from.
- **Launch switch**: a build-time flag that is off in every build unless set to `true` (`KOFRA_INDEXABLE`,
  `KOFRA_SIGNUP_OPEN`, `KOFRA_STATUS_LIVE`).
- **Forbidden words**: back-end vocabulary and internal names that must never appear on a Kofra surface; stored
  as hashes in `scripts/forbidden-words.mjs`.
- **Byte budget**: the per-page JS and CSS limit each app's `scripts/budgets.mjs` enforces on the build.
- **Health watch**: the production release's check of Worker errors and HTTP 5xx in Cloudflare Analytics after
  activation (`scripts/release-health.mjs`), which restores the previous version on failure.

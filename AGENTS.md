# Working on Kofra Web

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution process, [README.md](README.md) for the
workspace layout and development commands, and [SECURITY.md](SECURITY.md) for private vulnerability
reporting. The marketing site lives in `apps/site`, the customer console in `apps/console`, and
shared UI, tokens and API code in `packages/`.

## Production facts

Ground truth for measuring, optimizing or changing infra in this repo. Read this before any climb, cost/perf work or deploy change. Each fact cites the file and line on `main` it comes from; `t3-prodfacts` (server, hourly + before every climb/codepass) fails when a cited snippet no longer matches. If you change a cited config, update the fact in the same PR.

- **Hosting/runtime:** both apps are SvelteKit on Cloudflare Workers via adapter-cloudflare, no workers.dev URL. [`README.md:18`] `@sveltejs/adapter-cloudflare` [`apps/console/wrangler.jsonc:8`] `"workers_dev": false`
- **Production Workers:** console and marketing site. [`apps/console/wrangler.jsonc:5`] `"name": "kofra-console"` [`apps/site/wrangler.jsonc:4`] `"name": "kofra-site"`
- **Console data source:** the repo config is the in-memory demo; the real release overrides it to live, reaching kofra-api over service bindings (no DB of its own). [`apps/console/wrangler.jsonc:19`] `"CONSOLE_DATA": "demo"` [`apps/console/src/lib/server/config.ts:189`] `if (data === 'live') {` [`apps/console/wrangler.jsonc`] !`d1_databases`
- **Databases:** this repo binds no database; the site waitlist D1 (WAITLIST_DB, apps/site/migrations) is code-only, off and unbound. [`apps/site/wrangler.jsonc:14`] `"WAITLIST_ENABLED": "false"` [`apps/site/src/lib/server/waitlist-env.ts:23`] `WAITLIST_DB?: D1Like;` [`apps/site/wrangler.jsonc`] !`d1_databases`
- **Site bindings:** a rate limiter and an hourly cron (waitlist purge, no-op without the DB); the release adds an Analytics Engine funnel count and, only with live prices on, a service binding to the API's public price list. [`apps/site/wrangler.jsonc:31`] `"name": "WAITLIST_RATE"` [`apps/site/wrangler.jsonc:27`] `"triggers": { "crons": ["17 * * * *"] }` [`scripts/site-release.mjs:149`] `binding: 'FUNNEL'` [`scripts/site-release.mjs:157`] `if (pricesLive === 'true') config.services = [{ binding: 'PLANS', service: apiWorker }];`
- **Bindings absent:** no KV/R2/Hyperdrive/queues/DO in either app. [`apps/console/wrangler.jsonc`] !`kv_namespaces` [`apps/console/wrangler.jsonc`] !`r2_buckets` [`apps/console/wrangler.jsonc`] !`hyperdrive` [`apps/console/wrangler.jsonc`] !`queues` [`apps/console/wrangler.jsonc`] !`durable_objects` [`apps/site/wrangler.jsonc`] !`kv_namespaces` [`apps/site/wrangler.jsonc`] !`r2_buckets` [`apps/site/wrangler.jsonc`] !`hyperdrive` [`apps/site/wrangler.jsonc`] !`queues` [`apps/site/wrangler.jsonc`] !`durable_objects`
- **Deploy path:** CI here builds and tests only, never deploys; the console is built from kofra-web main and deployed by kofra-api's release workflow (observed 2026-11-30: kofra-api origin/main .github/workflows/release.yml checks out this repo and writes the console Worker config). [`.github/workflows/ci.yml`] !`wrangler deploy` [`.github/workflows/ci.yml:16`] `branches: [main]`
- **Site deploy:** manual release on main. Production promotes the same site bundle after staging. [`.github/workflows/release.yml:9`] `options: [staging, production]` [`.github/workflows/release.yml:76`] `name: marketing-site-build`
- **Environments:** staging and production both use the safe build defaults, including noindex. [`.github/workflows/release.yml:87`] `environment: ${{ inputs.target }}` [`README.md:194`] `workflow leaves launch switches at their safe defaults`
- **Costs:** request CPU of two small Workers plus one hourly cron. The live console sends billing requests to the API service binding. Site and console retain compact request logs without automatic invocation logs, sample Traces at 10%, and Analytics Engine error counts. [`apps/site/wrangler.jsonc:27`] `"crons"` [`apps/console/src/lib/server/billing.ts:143`] `new Request('https://api.kofra.app/billing/v1/webhook'` [`apps/console/wrangler.jsonc:34`] `"invocation_logs": false` [`apps/site/wrangler.jsonc:40`] `"invocation_logs": false` [`apps/site/wrangler.jsonc:41`] `"head_sampling_rate": 0.1` [`apps/console/wrangler.jsonc:35`] `"head_sampling_rate": 0.1`

## Development and pull requests

- Branch from `origin/main`. Keep each pull request focused, target `main`, and use a Conventional
  Commits title and the organization PR template with an accurate risk attestation.
- For agent work, run focused local checks for the changed files and behavior. Run the full suite
  in CI. Report which checks actually ran and what they found.
- Keep public files and GitHub activity free of secrets, production configuration values, private
  paths and hosts, internal identifiers, and personal contact details. Use synthetic data for local
  development and tests. Keep customer data out of commits, logs, and review evidence.
- Before squash-merging, confirm `ci-ok`, `gitleaks`, CodeQL, and the organization `pr-standards`
  workflow passed for the head being merged. Answer findings in their review threads and resolve
  every thread. Use the normal branch protections.

## Independent review

- **T2** covers ordinary documentation and requires a self-check and green CI.
- **T1** covers standard changes and sensitive repository guidance, including `AGENTS.md`,
  `CLAUDE.md`, `CONTRIBUTING.md`, `REVIEW.md`, `.claude/`, and `.github/`. It requires green CI and
  one independent, fresh-context cross-model review.
- **T0** covers critical changes such as auth, sessions, billing, migrations, secrets, grants,
  cryptography, data erasure, backups, and deployment configuration. It requires green CI and two
  independent, fresh-context cross-model reviews, one general and one security-focused.

Review the exact PR head. Use the higher tier when a change spans tiers. Select models and effort in
the task runner. Use GPT-6.2 Sol at high effort for routine implementation and Claude Opus 5.5 at
medium effort for independent review of Sol work. Use Sol for cross-model review of Opus work.
Raise effort only when the task warrants it, such as high effort for a production release review.
Maximum and ultra effort are prohibited. Keep model settings out of repository harness configuration.

## Production releases

- Treat a production deploy, migration, secret, grant, configuration, or flag change as a separate
  release task. Use the repository's protected release workflow once it is available.
- Verify the required checks and reviews for the exact artifact, run it on staging first, and pass
  the staging checks and smoke test. Resolve unknowns that could prevent recovery.
- Document the rollback. Before changing production data or schema, verify a fresh backup or
  snapshot and rehearse the rollback on an isolated restore. Keep production data private, prevent
  outbound traffic from the restore, and remove the temporary copy and credentials the same day.
  For a first release with no live users or data, confirm production is empty, take a snapshot
  before the first schema change, and document how to switch the product off.
- Get independent approval of the release plan and evidence. The protected marketing-site workflow
  checks edge health for about four minutes after deployment, reads three minutes of Cloudflare
  Analytics for the active version, and restores the previous version on a regression. Record the
  workflow verdict. For other production releases, monitor health and errors for at least 30
  minutes, verify the first successful run of any scheduled work, and roll back promptly on a
  regression.

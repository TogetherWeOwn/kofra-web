# kofra-web

The public web front end of Kofra: the marketing site, the customer console and the shared UI kit.

**Status:** the marketing site (`apps/site`) is built and in early access; the console (`apps/console`)
runs as a demo with sample data, ahead of sign-in and the management API. Pages, static assets and error responses carry `X-Robots-Tag: noindex` until launch.

## Layout

| Path              | Package          | What it is                                                       |
| ----------------- | ---------------- | ---------------------------------------------------------------- |
| `apps/site`       | `@kofra/site`    | Marketing site, with the waitlist and status page off by default |
| `apps/console`    | `@kofra/console` | Customer console; server-rendered                                |
| `packages/ui`     | `@kofra/ui`      | Shared Svelte 5 components, base styles and the theme script     |
| `packages/tokens` | `@kofra/tokens`  | Design tokens (DTCG `tokens.json`) and generated `tokens.css`    |
| `packages/api`    | `@kofra/api`     | The Kofra API client (TypeScript SDK) and the console's demo API |

Stack: SvelteKit 3, Svelte 5 (runes), TypeScript (strict), Vite, `@sveltejs/adapter-cloudflare` on Cloudflare
Workers with static assets. Tests use Vitest and Playwright. Linting uses ESLint, Prettier and svelte-check.

## Design tokens

`packages/tokens/tokens.json` is the source (DTCG format 2025.10; colours carry their dark value in
`$extensions["app.kofra.modes"].dark`). After editing it, run `pnpm --filter @kofra/tokens run build` to
regenerate `tokens.css`; a unit test fails when the two drift, and another fails when a text or control
colour pair drops below its WCAG contrast minimum in either theme.

## Site quality gates

The site prerenders most marketing pages. The status and legal pages render per request.
A small script powers the theme switch and the savings calculator loads its own script. CI enforces:

- **Hard (deterministic):** axe-core in Playwright on every page, light and dark, 390 and 1440 px
  (zero serious or critical findings); `scripts/forbidden-words.mjs` over the source and the build;
  per-page byte budgets (`apps/site/scripts/budgets.mjs`); Lighthouse accessibility 100 and CLS ≤ 0.1;
  no Lighthouse regression beyond the noise margin against `apps/site/lighthouse-baseline.json`
  (`apps/site/scripts/lh-ratchet.mjs`).
- **Warnings (noisy on shared runners):** Lighthouse performance, best practices and SEO ≥ 95, LCP
  and TBT, as medians of three runs. On pull requests Lighthouse runs only when site-affecting files
  change (a skip counts as a pass in `ci-ok`); the job summary lists every warning and failure. See [docs/PERF-BACKLOG.md](docs/PERF-BACKLOG.md).

## Early-access waitlist

An email waitlist with double opt-in exists but is switched off. What it stores, what it costs
and how to enable it is documented in [docs/waitlist.md](docs/waitlist.md).

## Console

The console (`apps/console`) is rendered by its Worker and talks to the Kofra management API
through the TypeScript SDK. Until sign-in and the API exist it runs in **demo mode**
(`CONSOLE_MODE=demo`, the only mode): the SDK's transport is an in-memory API that follows the
contract (`packages/api/src/demo`), and each visitor's changes live in one cookie
(sample data only, no identity, no secret). Any other mode answers 503 on every page, so a build
cannot show a workspace without sign-in.

- **API client:** `packages/api/vendor` holds the SDK and the published contract, copied unchanged
  from the `kofra-api` repository by `pnpm --filter @kofra/api run sync <checkout>`; a unit test
  pins their hashes, and another checks every demo answer against the contract's schemas.
- **Screens:** overview, buckets (create, browse, upload, download, delete), access keys (create
  with the secret shown once, revoke), usage (daily charts with a table view, CSV export), billing,
  settings (workspace deletion request and cancel), and a sign-in placeholder. Every destructive
  action has a confirmation page, and the server checks the confirmation too.
- **Billing** uses hosted Stripe Checkout and the Customer Portal, in test mode only: set
  `BILLING=test`, `STRIPE_PRICE_ID`, `STRIPE_PORTAL_CUSTOMER` and the secret `STRIPE_SECRET_KEY`
  (a `sk_test_`/`rk_test_` key; live keys are refused). Off by default.
- **Gates:** axe on every page in both themes at 390 and 1440 px, user journeys in Playwright,
  the CSP with per-response nonces (no inline styles), and JS/CSS byte budgets
  (`apps/console/scripts/budgets.mjs`).

## Search engines and AI assistants

`apps/site/src/lib/registry.ts` lists every page once; everything below is generated from it and
the same content modules the pages render, so nothing can drift:

- **Markdown twins:** every page is also served as Markdown at `<path>.md` (`/index.md` for home),
  and at the page URL itself for requests with `Accept: text/markdown` (a small entry Worker,
  `src/lib/negotiate.js`, installed by `scripts/postbuild.mjs`). Pages link their twin with
  `<link rel="alternate" type="text/markdown">`.
- **`/llms.txt`** (llmstxt.org format) and **`/llms-full.txt`** (all twins in one file).
- **JSON-LD:** Organization, WebSite, BreadcrumbList, FAQPage (`/faq`) and TechArticle (docs), checked
  against schema.org in unit and e2e tests. Product and Offer (`/pricing`) are published only once
  `PRICES_FINAL` in `src/lib/site.ts` is true; example prices never become structured data.
- **SEO basics:** canonical URLs on `https://kofra.app`, `sitemap.xml` with `lastmod`, Open Graph and
  Twitter cards with `static/og.png` (regenerate with `node scripts/og-image.mjs`).

**Indexing is off** for every build: `noindex` meta and header, and a `Disallow: /` robots.txt. A
production launch flips one value: build with `KOFRA_INDEXABLE=true`. That drops `noindex`
everywhere and serves a robots.txt that allows search engines and the AI crawlers that honour it,
with the sitemap line.

**Launch switches**, also off for every build unless set to `true` (see `src/lib/site.ts`):

| Variable            | On                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KOFRA_SIGNUP_OPEN` | The main call to action, the plan buttons and the footer link the console sign-up (`https://console.kofra.app/signup`) instead of `/early-access`; the early-access wording goes. |
| `KOFRA_STATUS_LIVE` | The marketing site serves `/status` and links it in the footer.                                                                                                                   |

"Sign in" (`https://console.kofra.app/sign-in`) is linked in every build. CI builds the site once
with both switches on and checks the result (`scripts/check-launch.mjs`). Turn `KOFRA_SIGNUP_OPEN` on only once the console
serves `/signup`. Verify the status page on staging before setting `KOFRA_STATUS_LIVE=true`
for a public build. When checking billing on staging, confirm that an account without
an active paid plan or successful first payment cannot upload and that pay-as-you-go
usage is invoiced monthly in arrears.

`/pricing` renders per request. The release sets the Worker variable `PRICES_LIVE` from the
environment variable `KOFRA_PRICES_LIVE` (`false` by default). When it is `true`, the page
shows the plan prices of the API's billing catalogue, read through the `PLANS` service binding
to the API Worker named by `KOFRA_API_WORKER`. If the API does not answer with a valid price
list within about 300 ms, the page shows the last good list (at most an hour old) or the
planned pricing announcement, and the list keeps loading in the background for the next visitor. With live prices, `KOFRA_SIGNUP_LINKS=true` (Worker variable
`SIGNUP_LINKS`, `false` by default) links each plan's button to the console sign-up with its
plan, on the console origin `KOFRA_SIGNUP_ORIGIN` (Worker variable `SIGNUP_ORIGIN`, an https
origin, `https://console.kofra.app` by default); otherwise the buttons keep the usual call to
action. If the API answers that there is no price list (self-serve off), the site drops its
cached copies and returns to the announcement. Each page view adds one
`pricing_view` count to the `kofra_funnel_<target>` Analytics Engine dataset. The count holds
only the step name.

The site Worker reads `KOFRA_SERVICE_STATUS` at request time. Set it to a JSON object with
`updatedAt` (UTC, in `YYYY-MM-DDTHH:MM:SSZ` format) and one state each for `uploads`,
`downloads`, `console` and `billing`. The states are `operational`, `degraded`, `unavailable`
and `maintenance`. Set the variable as a Worker secret so subsequent code deployments
preserve it. The value contains only public status data. Publish a fresh timestamp and
all four states when a service changes or recovers. The page keeps the last manual update
visible until a newer one is published. If the setting is missing or invalid, it shows
each service as unknown.

Under the service states, `/status` can show "Built on Kofra": measured figures for Kofra itself
and for Riaklo Mail (and Riaklo Drive, once it publishes figures). The figures come only from the
API, through a `METRICS` service binding to the API Worker; the site holds the wording, never a
number. The release does not add that binding yet, so the section stays hidden. Add it together
with `KOFRA_STATUS_LIVE=true` once the API serves the endpoint below with real figures.

The site sends `GET https://api.kofra.app/public/v1/proof` (`accept: application/json`) and
expects at most 16 KB of JSON:

```json
{
	"generated_at": "2026-12-03T11:00:00Z",
	"window_days": 30,
	"systems": [
		{
			"id": "kofra",
			"checks": 1,
			"failed_checks": 0,
			"upload_p50_ms": 0,
			"upload_p95_ms": 0,
			"download_p50_ms": 0,
			"download_p95_ms": 0
		},
		{ "id": "riaklo-mail", "stored_bytes": 0, "objects": 0 }
	]
}
```

`generated_at` is UTC to the second, `window_days` is 1 to 366, and `systems` lists up to 20
entries with unique ids. Every figure is optional (missing or `null` hides it): `checks`,
`failed_checks`, `objects` and `stored_bytes` are whole numbers from 0 to 9007199254740991
(`checks` above zero; `failed_checks` needs `checks` and is no more than it), and the latencies are milliseconds up to ten minutes, the 95th percentile no lower
than the median (download latency is time to first byte). The site works out availability from
`checks` and `failed_checks` in integer arithmetic and cuts it to two decimals, so it reads 100%
only when no check failed. Each id is 1 to 40 characters of `a-z`, `0-9` and `-`. The site shows the ids `kofra`, `riaklo-mail` and `riaklo-drive` and ignores other well-formed ids. Counts must be written as plain whole numbers (no decimal point or exponent). Any malformed field, or figures over 48 hours
old, hides the whole section. A good report is reused for five minutes (never past 48 hours). Any
failed refresh, including a 404 (figures withdrawn), clears the site's copy, so the section stays
hidden until the API answers again.

## Development

Requires Node 24 (see `.node-version`) and pnpm 10 (`corepack enable` or install pnpm directly).

```sh
pnpm install                 # install all workspaces
pnpm --filter @kofra/site dev     # run the marketing site with Vite
pnpm --filter @kofra/console dev  # run the console with Vite

pnpm run lint       # prettier --check and eslint
pnpm run format     # prettier --write
pnpm run check      # wrangler types, svelte-kit sync, svelte-check / tsc
pnpm run test:unit  # vitest
pnpm run build      # production builds of both apps
pnpm run test:e2e   # Playwright smoke tests against each built app in the local Workers runtime
```

Before the first `test:e2e`, install the browser: `pnpm --filter @kofra/site exec playwright install chromium`.

The console's `live` project runs the sign-in and account journeys against the real account service
and API instead of the in-memory fake: the Kofra API Worker from a `kofra-api` checkout, on a fresh
local D1, over the same service bindings as deployed (`apps/console/e2e/live-servers.ts`). It runs
only when `KOFRA_API_DIR` names that checkout (an absolute path), with its Worker built
(`./build.sh` in `workers/kofra-api`):

```sh
KOFRA_API_DIR="$PWD/../kofra-api" pnpm --filter @kofra/console exec playwright test --project live
```

`worker-configuration.d.ts` in each app is generated by `wrangler types` during `check` and `build`; it is
not committed.

## Legal documents

The site Worker reads the legal settings at request time. Until all required values are present,
`/legal/privacy` serves the website-measurement notice, and the Terms of Service and Data Processing
Agreement return 404. The Markdown copies, sitemap and language-model files correspond to the
documents currently served. The legal version endpoint reports a version once the full documents
are available.

Set the environment secret `KOFRA_LEGAL_SETTINGS` in the protected site release as a JSON
object. It takes `SELLER_ADDRESS`, `SELLER_JURISDICTION`, `SELLER_VENUE`, the verified
`BACKUP_PURGE_DAYS` and `KEY_ERASURE_DAYS`, `DB_REGION` and `LEGAL_EFFECTIVE_DATE` (YYYY-MM-DD).
The billing policy supplies `SELLER_LEGAL_NAME` and `SUPPORT_EMAIL`. If provided in the
protected settings, those values must match the billing policy before the documents can publish.
`PRIVACY_EMAIL` and `DMCA_AGENT` default to the support address. Match the seller settings
and backup window used for API billing.

The console reads the published date from the site Worker in its own release environment.
Release the API's sign-up acceptance migration, API and console before publishing the settings.
You can configure the seller identity before publication. Leave the publication settings unset
until the disclosures match the service. Assign a new effective date
whenever the documents change.

## Deployment

Release the marketing site with the **Release marketing site** workflow on `main`. Dispatch the
`staging` target after CI, Gitleaks and CodeQL pass. The workflow takes the site bundle that passed CI,
deploys it to the existing staging Custom Domain, and verifies the response against that bundle
through Cloudflare Access. After release approval, dispatch `production` on the same commit with
the successful staging run ID. The production environment deploys that bundle without rebuilding
and verifies the public apex and the permanent `www` redirect.

Both GitHub deployment environments restrict deploys to `main`. Each uses environment secrets
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Staging also uses `SITE_STAGING_HOST` and the
`CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` of a service token allowed by its Access policy.
The deployment credential needs Workers Scripts access. The production credential also needs
Analytics Read on the account and Zone and DNS read and Workers Routes write on the site zone. The
workflow leaves launch switches at their safe defaults, including noindex and invite-only signup.
Both Workers have workers.dev and preview URLs disabled. To enable the site's Logs and Traces,
set `WORKERS_OBSERVABILITY_ENABLED=true` in the protected site release environment. An unset
value leaves them off. Verify redaction on staging before setting the production flag.
The API release workflow deploys the console and reads its observability flag from the API
release environment.
With a configured fixture, it signs in and checks that `/usage` and the read-only pages listed in
`apps/console/release-smoke-pages.json` return HTTP 200 and render the expected content. The release
bundles the page list from the console commit being deployed. Keep the fixture out of billing and
give it an empty, zero-quota workspace. Store its application credentials and Cloudflare Access
service token in the release environment secrets in `kofra-api`. Set the environment variable
`CONSOLE_SMOKE_REQUIRED` to `true` after provisioning so a missing fixture fails release preflight.

Production promotion requires an existing Worker deployment to serve as the rollback target.
The workflow records that version and checks the Analytics credential before deploying. It
probes the public homepage, pricing page, and `www` redirect alongside the release smoke test.
The automatic health watch takes about four minutes from activation, including one minute for
Cloudflare Analytics ingestion. A Worker error, HTTP 5xx in Analytics, missing Analytics data, or
a failed smoke or health check fails the promotion and triggers automatic restoration and
readback of the previous version. A merge to `main` does not dispatch the marketing-site
release, so it does not run the watch.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE)

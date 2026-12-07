# Architecture

Both apps are SvelteKit on `@sveltejs/adapter-cloudflare`: one Cloudflare Worker each, with static assets.
The site prerenders most marketing pages; the status, legal and pricing pages render per request.

## One registry, everything generated from it

`apps/site/src/lib/registry.ts` lists every page once. Everything below is generated from it and the same
content modules the pages render, so nothing can drift:

- **Markdown twins:** every page is also served as Markdown at `<path>.md` (`/index.md` for home), and at the
  page URL itself for requests with `Accept: text/markdown` (a small entry Worker, `src/lib/negotiate.js`,
  installed by `scripts/postbuild.mjs`). Pages link their twin with `<link rel="alternate" type="text/markdown">`.
- **`/llms.txt`** (llmstxt.org format) and **`/llms-full.txt`** (all twins in one file).
- **JSON-LD:** Organization, WebSite, BreadcrumbList, FAQPage (`/faq`) and TechArticle (docs), checked against
  schema.org in unit and e2e tests. Product and Offer (`/pricing`) are published only once `PRICES_FINAL` in
  `src/lib/site.ts` is true; example prices never become structured data.
- **SEO basics:** canonical URLs on `https://kofra.app`, `sitemap.xml` with `lastmod`, Open Graph and Twitter
  cards with `static/og.png` (regenerate with `node scripts/og-image.mjs`).

## Launch switches

**Indexing is off** for every build: `noindex` meta and header, and a `Disallow: /` robots.txt. A production
launch flips one value: build with `KOFRA_INDEXABLE=true`. That drops `noindex` everywhere and serves a
robots.txt that allows search engines and the AI crawlers that honour it, with the sitemap line.

Also off for every build unless set to `true` (see `src/lib/site.ts`):

| Variable            | On                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KOFRA_SIGNUP_OPEN` | The main call to action, the plan buttons and the footer link the console sign-up (`https://console.kofra.app/signup`) instead of `/early-access`; the early-access wording goes. |
| `KOFRA_STATUS_LIVE` | The marketing site serves `/status` and links it in the footer.                                                                                                                   |

"Sign in" (`https://console.kofra.app/sign-in`) is linked in every build. CI builds the site with both switches
on (`scripts/check-launch.mjs`) and with indexing on (`scripts/check-indexable.mjs`) and checks the result.
Turn `KOFRA_SIGNUP_OPEN` on only once the console serves `/signup`. Verify the status page on a PR preview before
setting `KOFRA_STATUS_LIVE=true` for a public build.

## Live prices

`/pricing` renders per request. The release sets the Worker variable `PRICES_LIVE` from the environment
variable `KOFRA_PRICES_LIVE` (`false` by default). When it is `true`, the page shows the plan prices of the
API's billing catalogue, read through the `PLANS` service binding to the API Worker named by
`KOFRA_API_WORKER`. If the API does not answer with a valid price list within about 300 ms, the page shows the
last good list (at most an hour old) or the planned pricing announcement, and the list keeps loading in the
background for the next visitor. With live prices, `KOFRA_SIGNUP_LINKS=true` (Worker variable `SIGNUP_LINKS`)
links each plan's button to the console sign-up with its plan, on the console origin `KOFRA_SIGNUP_ORIGIN`
(Worker variable `SIGNUP_ORIGIN`, `https://console.kofra.app` by default). If the API answers that there is no
price list (self-serve off), the site drops its cached copies and returns to the announcement. Each page view
adds one `pricing_view` count, holding only the step name, to the `kofra_funnel_<target>` Analytics Engine
dataset.

## Service status and "Built on Kofra"

The site Worker reads `KOFRA_SERVICE_STATUS` (a Worker secret, so code deploys preserve it) at request time: a
JSON object with `updatedAt` (UTC, `YYYY-MM-DDTHH:MM:SSZ`) and one state each for `uploads`, `downloads`,
`console` and `billing` (`operational`, `degraded`, `unavailable` or `maintenance`). The page keeps the last
manual update visible until a newer one is published; a missing or invalid setting shows each service as
unknown.

Under the service states, `/status` can show measured figures for Kofra itself and for Riaklo Mail (and Riaklo
Drive, once it publishes figures). The figures come only from the API, through a `METRICS` service binding to
the API Worker (`GET https://api.kofra.app/public/v1/proof`, at most 16 KB of JSON); the site holds the
wording, never a number. `src/lib/proof.ts` and its tests define the accepted shape. Any malformed field, or
figures over 48 hours old, hides the whole section; a good report is reused for five minutes, and any failed
refresh clears the site's copy. The release does not add that binding yet, so the section stays hidden.

## Console

The console is rendered by its Worker and talks to the Kofra management API through the TypeScript SDK. Until
sign-in and the API exist it runs in **demo mode** (`CONSOLE_MODE=demo`): the SDK's transport is an in-memory
API that follows the contract (`packages/api/src/demo`), and each visitor's changes live in one cookie (sample
data only, no identity, no secret). Any other mode answers 503 on every page, so a build cannot show a
workspace without sign-in. [console-owner-workspace.md](../console-owner-workspace.md) designs the `tenant0`
mode for staging.

Every destructive action has a confirmation page, and the server checks the confirmation too. The CSP uses
per-response nonces and allows no inline styles. **Billing** uses hosted Stripe Checkout and the Customer Portal
in test mode only (`BILLING=test`; live keys are refused); see
[stripe-billing-spec.md](../stripe-billing-spec.md).

## Legal documents

The site Worker reads the legal settings (`KOFRA_LEGAL_SETTINGS`, an environment secret of the site release) at
request time. Until all required values are present, `/legal/privacy` serves the website-measurement notice,
and the Terms of Service and Data Processing Agreement return 404. The billing policy
(`packages/billing-policy`) supplies `SELLER_LEGAL_NAME` and `SUPPORT_EMAIL`; protected settings that repeat them
must match. The console reads the published date from the site Worker in its own release environment. Assign a
new effective date whenever the documents change.

## Early-access waitlist

An email waitlist with double opt-in exists but is switched off. What it stores, what it costs and how to
enable it: [waitlist.md](../waitlist.md).

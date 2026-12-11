# Architecture

Both apps are SvelteKit on `@sveltejs/adapter-cloudflare`: one Cloudflare Worker each, with static assets.
The site prerenders most marketing pages; the status, legal and pricing pages render per request.

## One registry, everything generated from it

`apps/site/src/lib/registry.ts` lists every page once. The Markdown twins, `llms.txt`, JSON-LD and the
sitemap are generated from it and the same content modules the pages render, so nothing can drift.

Product and Offer JSON-LD (`/pricing`) is published only once `PRICES_FINAL` in `src/lib/site.ts` is true;
example prices never become structured data.

## Launch switches

**Indexing is off** for every build. A production launch flips one value: build with `KOFRA_INDEXABLE=true`.

Turn `KOFRA_SIGNUP_OPEN` on only once the console serves `/signup`. Verify the status page on a PR preview
before setting `KOFRA_STATUS_LIVE=true` for a public build.

## Live prices

`/pricing` renders per request. The release sets the Worker variable `PRICES_LIVE` from the environment
variable `KOFRA_PRICES_LIVE` (`false` by default). When it is `true`, the page shows the plan prices of the
API's billing catalogue, read through the `PLANS` service binding to the API Worker named by
`KOFRA_API_WORKER`.

## Service status and "Built on Kofra"

The site Worker reads `KOFRA_SERVICE_STATUS` (a Worker secret, so code deploys preserve it).

Under the service states, `/status` can show measured figures for Kofra itself and for Riaklo Mail (and Riaklo
Drive, once it publishes figures). The figures come only from the API, through a `METRICS` service binding to
the API Worker; the site holds the wording, never a number.

## Console

The console is rendered by its Worker and talks to the Kofra management API through the TypeScript SDK.
`CONSOLE_DATA` picks its data source; an unsupported mode or a missing setting answers 503 on every page, so
a build cannot show a workspace without sign-in.

Every destructive action has a confirmation page, and the server checks the confirmation too. The CSP uses
per-response nonces and allows no inline styles.

## Legal documents

The site Worker reads the legal settings (`KOFRA_LEGAL_SETTINGS`, an environment secret of the site release).
The console reads the published date from the site Worker in its own release environment. Assign a new
effective date whenever the documents change.

## Early-access waitlist

An email waitlist with double opt-in exists but is switched off. What it costs and how to enable it:
[waitlist.md](../waitlist.md).

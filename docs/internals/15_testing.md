# Testing

## What to test

Keep a test when it pins a contract a user or another system relies on: a page's twin, JSON-LD or headers, a
launch switch, the CSP, a demo answer against the vendored contract, a release or rollback decision, or a
regression that took real effort to find. Unit tests are `*.spec.ts` next to the code (Vitest); browser tests
are `apps/*/e2e/*.test.ts` (Playwright, served by the local Workers runtime).

Not worth a test: copy wording, styling, or anything axe, the byte budgets, the forbidden-word check or
Lighthouse already cover on every page.

## Gates that are not tests

- **Hard:** axe-core in Playwright on every page, light and dark, 390 and 1440 px (zero serious or critical
  findings); the forbidden-word check over the source and the build; per-page byte budgets; Lighthouse
  accessibility 100 and CLS ≤ 0.1; no Lighthouse regression beyond the noise margin against
  `apps/site/lighthouse-baseline.json` (`apps/site/scripts/lh-ratchet.mjs`).
- **Warnings (noisy on shared runners):** Lighthouse performance, best practices and SEO ≥ 95, LCP and TBT, as
  medians of three runs. Lighthouse runs on pushes to `main`; the job summary lists every warning and failure.

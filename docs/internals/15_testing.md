# Testing

## What to test

Keep a test when it pins a contract a user or another system relies on: a page's twin, JSON-LD or headers, a
launch switch, the CSP, a demo answer against the vendored contract, a release or rollback decision, or a
regression that took real effort to find. Unit tests are `*.spec.ts` next to the code (Vitest); browser tests
are `apps/*/e2e/*.test.ts` (Playwright, served by the local Workers runtime).

Not worth a test: copy wording, styling, or anything axe, the byte budgets, the forbidden-word check or
Lighthouse already cover.

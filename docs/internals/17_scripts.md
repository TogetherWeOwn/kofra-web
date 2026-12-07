# Scripts

- Repository scripts are Node ESM (`.mjs`, or `.ts` run by Node's type stripping) with no build step, so CI and
  the release run them straight from a checkout.
- The release's health watch and rollback (`scripts/release-health.mjs`) take Cloudflare and the clock as
  arguments, so `scripts/release-health.test.mjs` tests every decision without a network. Keep new release
  logic in that shape.
- Package scripts use the standard names `dev`, `build`, `typecheck`, `test` and `test:e2e`; the root runs them
  across the workspace with `vp run`.

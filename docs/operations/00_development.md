# Development

## First checkout

Requires Node 24 and [Vite+](https://viteplus.dev) (`vp`); `vp i` installs pnpm at the version `packageManager` pins.

```sh
vp i                    # install all workspaces
vp run dev              # the marketing site with Vite
vp run dev:console      # the console with Vite
vp check                # format and lint
vp run typecheck        # wrangler types, svelte-kit sync, svelte-check / tsc in each package
vp run test             # Vitest in every package
vp run build            # production builds of both apps
vp run test:e2e         # Playwright against each built app in the local Workers runtime
vp run lint:words       # forbidden words over every tracked file
```

Before the first `test:e2e`, install the browser: `vp exec --filter @kofra/site playwright install chromium`.
`KOFRA_E2E_PREBUILT=1` serves the existing build instead of building first.

## The console against a real API

The console's `live` Playwright project runs the sign-in and account journeys against the real account service
and API instead of the in-memory fake: the Kofra API Worker from a `kofra-api` checkout, on a fresh local D1,
over the same service bindings as deployed (`apps/console/e2e/live-servers.ts`). It runs only when
`KOFRA_API_DIR` names that checkout (an absolute path), with its Worker built (`./build.sh` in
`workers/kofra-api`):

```sh
KOFRA_API_DIR="$PWD/../kofra-api" vp exec --filter @kofra/console playwright test --project live
```

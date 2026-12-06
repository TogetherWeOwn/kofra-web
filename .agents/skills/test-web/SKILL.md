---
name: test-web
description: Verify a change to the Kofra marketing site or console in a real browser, on the built Worker in the local Workers runtime.
---

For a quick look, `vp run dev` (site) or `vp run dev:console` (console) and open the printed URL. To verify what ships, build and serve the Worker the way CI does: `vp run build`, then `KOFRA_E2E_PREBUILT=1 vp run test:e2e` (both apps), or `KOFRA_E2E_PREBUILT=1 vp exec --filter @kofra/site playwright test e2e/<file>.test.ts` for one suite. Check both themes at 390 and 1440 px. For the site, also open the page's Markdown twin (`<path>.md`). Report what you checked and any axe, budget or forbidden-word failure.

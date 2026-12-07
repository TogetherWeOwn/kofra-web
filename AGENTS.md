# Kofra Web

Kofra Web is the public web front end of Kofra: the marketing site (`apps/site`, kofra.app) and the customer console (`apps/console`, console.kofra.app), both SvelteKit apps on Cloudflare Workers, plus the shared UI kit (`packages/ui`), design tokens (`packages/tokens`) and the Kofra API client with the console's demo API (`packages/api`). This repo releases the marketing site; the console is deployed by kofra-api's Deploy production, which this repository's deploy starts.

## What makes Kofra Web special?

The site is how people find Kofra, and the console is where customers run it. Here's what we can never compromise on, in order.

### 1. True to the product

Prices, limits and features on the site match what the console and the API actually do. Never promise a feature that is not built.

### 2. Fast

Budgets are the design. Every page stays within its JS and CSS byte budget, and a slower page needs a reason in the PR.

### 3. Accessible

Every page passes axe in both themes at 390 and 1440 px, and works by keyboard.

### 4. Measured

We can't fix what we don't measure. Cloudflare Web Analytics runs on every page, the console included, and every console error shows a request ID the team can look up.

## A note from Ricky

I like ambitious ideas, simple systems, and software that feels obvious. Do not preserve complexity just because it already exists. Do not introduce machinery because it looks architecturally impressive. Understand the real constraint, then fight for the smallest model that makes the correct behavior unsurprising.

Channel both "measure twice, cut once" and "yagni". Fight scope creep. Try to honor the dev's intent in both a minimal and realistic fashion.

The rest of this document is meant to help you navigate the codebase and make changes effectively. Think of these instructions less as "hard rules", more as "good defaults". The developer's preferences should be able to override anything here.

Of note: Most Kofra Web changes come from AI agents running in T3 Code on a shared machine that also runs other projects' dev servers and agents. Be careful with processes, ports and data that are not yours. When you find a problem, fix its cause instead of working around it, and write code the next agent can read and change safely.

## Terminology

- **you** = the agent reading this file. **we / us / maintainers** = Ricky and the agents building Kofra. **visitor** = a person on the marketing site. **customer** = a person using the console.
- Domain terms (site, console, demo mode, twin, registry, launch switch, forbidden words): [00_glossary.md](docs/internals/00_glossary.md).

## The ways to hurt yourself

1. **Killing by pattern.** Never `pkill -f`, `pgrep | kill`, or `kill` a PID you found by matching a name, path, or worktree string. Your own agent process has this worktree's path in its argv, and this machine runs several other dev servers at once. Kill only a PID you captured at spawn, or the owner of your port from `ss -H -ltnp` after confirming `/proc/<pid>/cwd` is your worktree.
1. **Editing generated or vendored files.** `packages/tokens/tokens.css` is generated from `tokens.json` (`vp run tokens:build`), and `packages/api/vendor` is copied unchanged from `kofra-api`; a unit test pins each. Edit the source, then regenerate or re-sync.
1. **Inline styles in the console.** The console's CSP uses per-response nonces and allows no inline styles. A `style=` attribute that works in `vite dev` breaks in the built Worker.

## Hit every surface

The most common defect in this repo is a change that works on the path you tested and is missing everywhere else. Before calling user-facing work done, walk this list and say which entries applied:

- **Registry and twins.** A new or changed site page goes through `apps/site/src/lib/registry.ts`, so its Markdown twin, `llms.txt`, JSON-LD and sitemap entry follow. Check the twin, not just the page.
- **Both themes and both widths.** Light and dark, 390 and 1440 px: the axe pass in Playwright covers every page in all four.
- **Byte budgets.** Each app's `scripts/budgets.mjs` caps per-page JS and CSS; a new dependency or component usually moves them.
- **Forbidden words.** Copy, code and build output must not name back-end vocabulary or internal names (`scripts/forbidden-words.mjs`).
- **Launch switches.** A change to a call to action, the footer or `/status` must hold with `KOFRA_SIGNUP_OPEN`, `KOFRA_STATUS_LIVE` and `KOFRA_INDEXABLE` both off and on (`check-launch.mjs`, `check-indexable.mjs`).
- **Console modes and the contract.** Console data flows through the SDK; a demo answer must still match the vendored contract's schemas.
- **Docs.** Check whether the change makes existing guidance inaccurate. Follow [Documentation](#documentation).

## Dev servers and test data

See [00_development.md](docs/operations/00_development.md) for setup, the dev servers and the browser suites. Agent-specific rules:

- **Ports:** `vp run dev` serves the site from port 5000 and `vp run dev:console` the console from 5500, each offset per worktree; the Playwright and Lighthouse preview servers use 4173 (site) and 4174 (console), so run one e2e suite at a time.
- **Process lifecycle:** Start dev servers, and builds from your own shell so they exit with your session—never detach with `systemd-run`, `nohup`, `setsid`, or `tmux` unless asked. Stop background tasks with your harness's own stop.
- **Production:** never deploy or call a preview or production site from a dev session. Merging to `main` deploys the marketing site to production automatically (`deploy-production.yml`); a PR labeled `preview` gets its own test site on workers.dev. A schema change in `apps/site/migrations` must be rollback-safe (expand/contract); the `Check` workflow fails a PR that drops or renames a table or column, or adds a NOT NULL column with no default. See [03_release.md](docs/operations/03_release.md).
- **Extra checkouts:** Put `git worktree add` next to this worktree, not in `/tmp`, and remove it when done.

## Verifying

- Before you push, run `vp run check:changed`. **Do not run repo-wide checks** (`vp check`, `vp run -r test`, `vp run -r typecheck`) unless asked—CI owns the full suite.
- Iterate with `vp test run <files>` (add `-t "<name>"` for large files) and `vp run typecheck`.
- Proof of a fix is not automatically a permanent test: commit a new test only when it clears the keep bar in [15_testing.md](docs/internals/15_testing.md) (zero new tests is valid, and almost never add a new standalone test file for a single bug fix). Follow [15_testing.md](docs/internals/15_testing.md).
- Give user-visible user-facing changes one integrated pass in a real client: `test-web` (primary agent only; subagents do not launch dev servers). Inspect the rendered result and walk the flow as a user using the feature—checking layout, visual hierarchy, and ergonomics—and fix anything rough until you are satisfied before handing back. Check both themes at 390 and 1440 px, and the page's Markdown twin for site pages.

## Pull requests

- Never make a PR unless the developer explicitly asks you to do so.
- Conventional commit titles, plain language: `fix(console): the bucket list no longer shows a deleted bucket`.
- Body: the problem in a sentence or two, then how you fixed it. In Verification, list your proof (including ephemeral repro output or captures); `Tests kept: none` is normal when a fix does not clear the keep bar. End with the model and harness that did the work.
- UI changes need before/after images; motion or timing needs a short video. Upload PR evidence to GitHub—never commit PR-only screenshots or assets.
- One request is one PR. Split only when asked. Outside contributions follow [CONTRIBUTING.md](CONTRIBUTING.md#one-problem).
- When babysitting: watch the PR with your forge tooling and end your turn. Do not poll or sleep. Verify each bot finding against the source, fix real ones, dismiss false positives with a written reason. Stay quiet when nothing is new; stop when bots are green on the latest commit.

## Documentation

Most code changes do not need an internal documentation change. Agents can read the code.

- `docs/internals/` is for architectural decisions and their reasons, constraints that span components, and implementation traps that are hard to discover from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the relevant code answers the question, leave it out.
- Do not document every feature, enumerate fields, methods, constants, timeouts, or migration numbers, narrate control flow, maintain file catalogs, or append PR summaries. Anything that can drift will drift; types, tests, and code already record the implementation. The glossary defines shared vocabulary; it is not a feature index.
- A local reason the code can't show goes in a short nearby code comment. Use an internal doc when the reasoning crosses boundaries or needs context the code cannot carry well. Link to the relevant source instead of copying it.
- When a documented decision or constraint changes, rewrite or remove the affected text. Do not append another account of the new behavior. A new internal page needs a distinct, durable reason to exist.
- `docs/user/` helps users accomplish tasks in the shipped product's voice, without implementation details or contributor tooling. Focus on what a feature does, how to start, and anything unintuitive—not descriptions of buttons, layouts, or UI tweaks.
- `docs/operations/` holds maintainer setup, release, and debugging runbooks. Keep end-user server instructions in `docs/user/`.

## Plans and work artifacts

- Do not commit implementation plans, research notes, or agent scratch files (keep temporary material outside the worktree).
- Track active maintainer work in its GitHub issue or project item; external proposals belong in Ideas discussions. A merged PR is the implementation record.

## Where code lives

- `apps/site`: the marketing site. `src/lib/registry.ts` lists every page once; the Markdown twins, `llms.txt`, JSON-LD and the sitemap are generated from it and the same content modules the pages render. `scripts/` holds the byte budgets, the launch and indexable build checks, the Lighthouse ratchet and the OG image.
- `apps/console`: the customer console, rendered by its Worker. It runs in demo mode on the in-memory API from `packages/api`; `e2e/` holds the Playwright journeys, including the `live` project against a `kofra-api` checkout.
- `packages/ui`: shared Svelte 5 components, base styles and the theme script.
- `packages/tokens`: `tokens.json` is the source; `tokens.css` is generated by `vp run tokens:build`. Never edit `tokens.css` by hand.
- `packages/api`: the TypeScript SDK and contract in `vendor/`, copied unchanged from `kofra-api` by `node scripts/sync.mjs <checkout>` in `packages/api` (never edit `vendor/`), and the demo API in `src/demo`.
- `packages/billing-policy`, `packages/storage-policy`, `packages/web-analytics`, `packages/worker-observability`: shared policy data and small modules read by both apps and the release scripts. They are not workspace packages, so a change to them runs every CI job.
- `scripts/`: the site deploy (`site-release.mjs`, `release-health.mjs`, `release-deploy.sh`), the forbidden-word check, and the dev runner.
- `docs/`: feature specifications (`waitlist.md`, `stripe-billing-spec.md`, `console-owner-workspace.md`) next to the standard internals and runbooks.

### Internal docs by area

Read the matching doc before changing code in that area; code review enforces them.

| Area                               | Read first                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Architecture, launch switches, SEO | [00_glossary.md](docs/internals/00_glossary.md), [01_architecture.md](docs/internals/01_architecture.md) |
| Waitlist                           | [waitlist.md](docs/waitlist.md)                                                                          |
| Console billing                    | [stripe-billing-spec.md](docs/stripe-billing-spec.md)                                                    |
| Console data modes                 | [console-owner-workspace.md](docs/console-owner-workspace.md)                                            |
| Site deploy and rollback           | [03_release.md](docs/operations/03_release.md), [04_site_release.md](docs/operations/04_site_release.md) |
| Writing & reviewing tests          | [15_testing.md](docs/internals/15_testing.md)                                                            |
| Repo & package scripts             | [17_scripts.md](docs/internals/17_scripts.md)                                                            |

## Taste

- One source, everything generated from it: the page registry, the design tokens, the vendored API contract.
- Inferred types over annotations. `any` is the enemy.
- Default to no comment. Write one only for a constraint, external quirk, or invariant the code can't show (1–4 lines max; reviewers enforce this).
- Budgets are the design: a page stays within its JS and CSS byte budget and passes axe in both themes at 390 and 1440 px.
- Security matters, but do not over-index on dev-mode or maintainer-only features. Read [SECURITY.md](SECURITY.md) before auditing or triaging reports.
- If a rule here fights the task in front of you, say so loudly and get a human sign-off before breaking it.

# Contributing

The organisation-wide guide applies: see
[TogetherWeOwn/.github CONTRIBUTING.md](https://github.com/TogetherWeOwn/.github/blob/main/CONTRIBUTING.md).

In short, for this repository:

1. Work on a branch and open a pull request against `main`. Direct pushes and force pushes to `main` are
   blocked; pull requests are squash-merged.
2. The PR title is a Conventional Commits header, for example `feat(console): add bucket list`.
3. Before merging, require `ci-ok`, `gitleaks`, CodeQL and `pr-standards` and resolve every review
   thread. PR CI runs lint, checks affected apps and scans for new dependency advisories. Main CI
   also runs the full dependency scan, Playwright, Lighthouse and the launch-mode builds.
4. Install the pre-push gate below and run focused local checks that cover your change.
5. Never commit secrets, `.env` or `.dev.vars` files, or production configuration values.

## Pre-push gate

Agent checkouts must run `./.githooks/install` once per clone. This works in linked worktrees and
supports a shared hook dispatcher. Put Python 3 and Gitleaks 8 on PATH, and use the
[checksummed actionlint and Zizmor releases from CI](.github/workflows/ci.yml) for offline workflow
lint. Run `pnpm install --frozen-lockfile` before the first push that needs pnpm and after
changing dependencies so native tooling is ready.

Push from a clean checkout of the commit being sent with a current `origin/main` reference. The
hook scans outgoing commits for secrets and oversized Git blobs, then runs checks for changed
paths in the branch diff. A missing tool or a failed check aborts the push. Full CI is still
required.

App changes run their typecheck. Changes outside the browser test directory also run unit
tests. Build inputs trigger a fresh app build and the same size budgets CI uses. Shared packages
include their dependent apps.

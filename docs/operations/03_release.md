# Release runbook

How Kofra Web ships. Merging to `main` deploys production; there is no staging step and no approval. Two workflows
carry it: `.github/workflows/deploy-production.yml` deploys, and `.github/workflows/release.yml` names what is live
with a version tag. This page covers what a person has to know or set up once.

## Deploying production

Every push to `main` runs `Deploy production`: it builds the marketing site from the merge commit, deploys it to
the `kofra-site` Worker, watches its health, and posts a `deploy / production` commit status
([04_site_release.md](./04_site_release.md) has the details). Runs queue one after another and are never cancelled,
and a run that takes more than 15 minutes fails. The console is built and deployed by kofra-api's Deploy production; this repository's deploy does not start it. Console-only changes ship with the next kofra-api merge, or by running kofra-api's Deploy production (`workflow_dispatch`).

- **Redeploy after a variable or secret change:** run `Deploy production` from `main` (`workflow_dispatch`).
- **A bad deploy:** the deploy restores the previous site version by itself when its health watch fails. For a
  regression found later, fix forward with a normal PR, or revert the merge commit; the revert deploys like any other.
- **Database changes:** production is not rolled back with the code, so a migration in `apps/site/migrations` must be
  rollback-safe (expand/contract). The `Migrations are rollback-safe` job in `Check` fails a PR that drops or renames
  a table or column that code still uses (at the live commit or in the PR), or adds a NOT NULL column without a
  default. Stop using a column in one release and drop it in the next. A reviewed exception, such as a table
  rebuild that keeps its name, takes a `-- rollback-safe: <reason>` comment on the statement.

## Previews

Label a same-repository PR `preview` to deploy its own test site, `ts-kofra-web-pr<N>-site`, on workers.dev. It
redeploys on every push, comments its address on the PR, and is removed when the label is removed or the PR
closes (`site-preview.yml`, `site-preview-cleanup.yml`). A previous teardown that failed keeps the label, and the
daily cleanup run retries it. A preview never uses a Custom Domain, route or DNS record.

## Version tags

| Channel | Trigger                                      | What it produces                                                                                                            |
| ------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| nightly | Scheduled (`17 9 * * *`) or manual `nightly` | A prerelease tagged `vX.Y.Z-nightly.YYYYMMDD.N`, only when `main` is at least 20 hours and one commit past the last nightly |
| stable  | Push a `vX.Y.Z` tag, or manual `stable`      | A release of the latest nightly's commit                                                                                    |
| preview | Manual only                                  | An untagged draft release for any branch, never published                                                                   |

A tag only labels a commit; it deploys nothing. Set the repository variable `PAUSE_NIGHTLY=true` to stop scheduled
nightlies. Manual runs still work.

## How a version is decided

The version comes from the tag and is stamped into the build in memory. Nothing is committed before the release. After a stable release, the `finalize` job commits `chore(release): prepare vX.Y.Z` to `main` as the Release App, retrying a rebase up to five times, because `main` moves while the job runs.

## One-time setup

1. Create a GitHub App with contents write on this repository. Store `RELEASE_APP_ID` and `RELEASE_APP_PRIVATE_KEY` as secrets.
2. Create an environment named `production` whose only protection is a deployment branch policy for `main`. It holds the production Cloudflare credentials and site settings ([04_site_release.md](./04_site_release.md)).
3. Create an environment named `staging` with no protection rules; PR previews use its Cloudflare credentials.
4. Optional: add `DISCORD_RELEASE_WEBHOOK_URL` for announcements.

## Recovering

- A failed deploy never leaves the site on the failed version; re-run `Deploy production` once the cause is fixed, or merge the fix.
- A failed publisher is never cancelled by a newer run. Fix the cause and re-run the failed jobs.
- A release stuck as a draft holds no tag. Delete it and start again.
- If the finalize push fails five times, make the version bump by hand with `node .github/scripts/set-release-version.cjs X.Y.Z`.

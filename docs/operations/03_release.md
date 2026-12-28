# Release runbook

How Kofra Web ships. A merge to `main` changes nothing in production; a maintainer starts each deploy by hand. There is
no staging step and no approval. `.github/workflows/deploy-production.yml` deploys, and
`.github/workflows/release.yml` names a commit on `main` with a version tag. This page covers what a person has to know or set up once.

## Deploying production

Start a deploy of the head of `main` once its `Check` is green:

```sh
gh workflow run deploy-production.yml --ref main
```

Nothing else starts `Deploy production`. `.github/scripts/release-gate.sh` runs before the job reads a secret and stops the run when `main` has moved on or its `Check` has not passed. Start a new run then; a rerun keeps the old commit.
The job then builds the marketing site, deploys it to
the `kofra-site` Worker, watches its health, and posts a `deploy / production` commit status
([04_site_release.md](./04_site_release.md) has the details). The console is built and deployed by kofra-api's Deploy production; this repository's deploy does not start it. Console changes ship with the next run of kofra-api's Deploy production.

- **Redeploy after a variable or secret change:** run `Deploy production` from `main` (`workflow_dispatch`).
- **A bad deploy:** for a regression found after the health watch, fix forward with a normal PR, or revert the merge commit, and deploy that.
- **Database changes:** production is not rolled back with the code, so a migration in `apps/site/migrations` must be
  rollback-safe (expand/contract). Stop using a column in one release and drop it in the next.
  A deploy ships every merge since the live release, so `.github/scripts/live-release.sh` finds that release, every later commit whose deploy may have changed production and the versions that Cloudflare serves after a rollback by hand, and the same check runs against each before anything migrates. When it stops the deploy, revert the migration that drops or renames. Then deploy code that no longer uses the name, and merge a drop again after that. Replace a rename: add the new name, move the code, then drop the old one. This works only while no deploy can have applied the migration, and CI lets only a plain drop go that no later migration builds on. Anything else, a rename too, goes only together with all code and migrations merged since the live release. One that a deploy can have applied stays, and the code has to work without the name.

## Previews

Label a same-repository PR `preview` to deploy its own test site, `ts-kofra-web-pr<N>-site`, on workers.dev.

## Version tags

| Channel | Trigger                                      | What it produces                                                                                                            |
| ------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| nightly | Scheduled (`17 9 * * *`) or manual `nightly` | A prerelease tagged `vX.Y.Z-nightly.YYYYMMDD.N`, only when `main` is at least 20 hours and one commit past the last nightly |
| stable  | Push a `vX.Y.Z` tag, or manual `stable`      | A release of the latest nightly's commit                                                                                    |
| preview | Manual only                                  | An untagged draft release for any branch, never published                                                                   |

A tag only labels a commit; it deploys nothing. Set the repository variable `PAUSE_NIGHTLY=true` to stop scheduled
nightlies. Manual runs still work.

## One-time setup

1. Keep **Allow GitHub Actions to create and approve pull requests** on under Settings > Actions > General. `finalize` opens the version pull request with the workflow's own token, so it needs no app or key.
2. Create an environment named `production` whose only protection is a deployment branch policy for `main`. It holds the production Cloudflare credentials and site settings ([04_site_release.md](./04_site_release.md)).
3. Create an environment named `staging` with no protection rules; PR previews use its Cloudflare credentials.
4. Optional: add `DISCORD_RELEASE_WEBHOOK_URL` for announcements.

## Merging the version pull request

After a stable release, open the pull request that `finalize` prints.

1. Select **Approve workflows to run**. GitHub holds CI because a workflow opened the pull request, and drops the held runs after 30 days.
2. Review and merge it like any other change. If `main` already records a later version, close it instead.

## Recovering

- A failed deploy tries to put the previous version back. If that rollback fails too, restore the previous version in Cloudflare. Start `Deploy production` again once the cause is fixed on `main`.
- A failed publisher is never cancelled by a newer run. Fix the cause and re-run the failed jobs.
- A release stuck as a draft holds no tag. Delete it and start again.
- If `finalize` fails, re-run the failed jobs. It picks up the branch and pull request it already made. If it reports that the branch holds other changes, delete or rename that branch first.

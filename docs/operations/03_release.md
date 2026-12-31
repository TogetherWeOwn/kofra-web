# Release runbook

How Kofra Web ships. A merge to `main` changes nothing in production; a maintainer starts each deploy by hand. There is
no staging step and no approval. `.github/workflows/deploy-production.yml` deploys, and
`.github/workflows/release.yml` names a commit on `main` with a version tag. This page covers what a person has to know or set up once.

## Deploying production

Once the `Check` of the head of `main` is green, tag that commit and start a deploy on the tag:

```sh
tag=production-$(date -u +%Y%m%d-%H%M%S)
gh api 'repos/{owner}/{repo}/git/refs' -f ref="refs/tags/$tag" -f sha="$(gh api 'repos/{owner}/{repo}/commits/main' --jq .sha)"
gh workflow run deploy-production.yml --ref "$tag"
```

The `production` environment gives its secrets only to a run on a `production-*` tag, and only the release app and organization owners can make or move one. So a run on `main`, also an old one that starts late, gets none of them.

Nothing else starts `Deploy production`. `.github/scripts/release-gate.sh` runs before the job reads a secret and stops the run when `main` has moved on or its `Check` has not passed. Tag the new head and start again then; a rerun keeps the old commit.
The job then builds the marketing site, deploys it to
the `kofra-site` Worker, watches its health, and posts a `deploy / production` commit status
([04_site_release.md](./04_site_release.md) has the details). The console is built and deployed by kofra-api's Deploy production; this repository's deploy does not start it. Console changes ship with the next run of kofra-api's Deploy production.

- **Redeploy after a variable or secret change:** tag `main` again and run `Deploy production` on the tag.
- **A bad deploy:** for a regression found after the health watch, fix forward with a normal PR, or revert the merge commit, and deploy that.
- **Database changes:** production is not rolled back with the code, so a migration in `apps/site/migrations` must be
  rollback-safe (expand/contract). Keep committed migrations intact, including pending ones. Only comments may change.
  Put documentation in file headers or between complete statements. For a trigger, wait until after the closing `END;`.
  The checker rejects ambiguous edits inside statements. SQLite can use the exact text of an expression as a column
  name, so even a space or comment can break a reference or change which rows match in a `NATURAL JOIN`.
  Before merging a new migration that drops or renames a table or column, deploy the release that stops using the old name.
  Merging that release into `main` alone leaves the previous code running.
  Today the site has no database in production and a deploy applies no migration. Before one is added, the deploy needs the
  check in [mausbot-tools, checks/live-base](https://github.com/TogetherWeOwn/mausbot-tools/tree/main/checks/live-base).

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
2. Create an environment named `production` whose only protection is a deployment policy that admits only `production-*` tags. It holds the production Cloudflare credentials and site settings ([04_site_release.md](./04_site_release.md)).
3. Create an environment named `staging` with no protection rules; PR previews use its Cloudflare credentials.
4. Optional: add `DISCORD_RELEASE_WEBHOOK_URL` for announcements.

## Merging the version pull request

After a stable release, open the pull request that `finalize` prints.

1. Select **Approve workflows to run**. GitHub holds CI because a workflow opened the pull request, and drops the held runs after 30 days.
2. Review and merge it like any other change. If `main` already records a later version, close it instead.

## Recovering

- A failed deploy tries to put the previous version back. If that rollback fails too, restore the previous version in Cloudflare. Once the cause is fixed on `main`, tag it and start `Deploy production` again.
- A failed publisher is never cancelled by a newer run. Fix the cause and re-run the failed jobs.
- A release stuck as a draft holds no tag. Delete it and start again.
- If `finalize` fails, re-run the failed jobs. It picks up the branch and pull request it already made. If it reports that the branch holds other changes, delete or rename that branch first.

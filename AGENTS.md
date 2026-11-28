# Working on Kofra Web

Read [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution process, [README.md](README.md) for the
workspace layout and development commands, and [SECURITY.md](SECURITY.md) for private vulnerability
reporting. The marketing site lives in `apps/site`, the customer console in `apps/console`, and
shared UI, tokens and API code in `packages/`.

## Development and pull requests

- Branch from `origin/main`. Keep each pull request focused, target `main`, and use a Conventional
  Commits title and the organization PR template with an accurate risk attestation.
- For agent work, run focused local checks for the changed files and behavior. Run the full suite
  in CI. Report which checks actually ran and what they found.
- Keep public files and GitHub activity free of secrets, production configuration values, private
  paths and hosts, internal identifiers, and personal contact details. Use synthetic data for local
  development and tests. Keep customer data out of commits, logs, and review evidence.
- Before squash-merging, confirm `ci-ok`, `gitleaks`, CodeQL, and the organization `pr-standards`
  workflow passed for the head being merged. Answer findings in their review threads and resolve
  every thread. Use the normal branch protections.

## Independent review

- **T2** covers ordinary documentation and requires a self-check and green CI.
- **T1** covers standard changes and sensitive repository guidance, including `AGENTS.md`,
  `CLAUDE.md`, `CONTRIBUTING.md`, `REVIEW.md`, `.claude/`, and `.github/`. It requires green CI and
  one independent, fresh-context cross-model review.
- **T0** covers critical changes such as auth, sessions, billing, migrations, secrets, grants,
  cryptography, data erasure, backups, and deployment configuration. It requires green CI and two
  independent, fresh-context cross-model reviews, one general and one security-focused.

Review the exact PR head. Use the higher tier when a change spans tiers. Select models and effort in
the task runner. Use GPT-6.2 Sol at high effort for routine implementation and Claude Opus 5.5 at
medium effort for independent review of Sol work. Use Sol for cross-model review of Opus work.
Raise effort only when the task warrants it, such as high effort for a production release review.
Maximum and ultra effort are prohibited. Keep model settings out of repository harness configuration.

## Production releases

- Treat a production deploy, migration, secret, grant, configuration, or flag change as a separate
  release task. Use the repository's protected release workflow once it is available.
- Verify the required checks and reviews for the exact artifact, run it on staging first, and pass
  the staging checks and smoke test. Resolve unknowns that could prevent recovery.
- Document the rollback. Before changing production data or schema, verify a fresh backup or
  snapshot and rehearse the rollback on an isolated restore. Keep production data private, prevent
  outbound traffic from the restore, and remove the temporary copy and credentials the same day.
  For a first release with no live users or data, confirm production is empty, take a snapshot
  before the first schema change, and document how to switch the product off.
- Get independent approval of the release plan and evidence. Monitor production health and errors
  for at least 30 minutes after deployment and roll back promptly on a regression.

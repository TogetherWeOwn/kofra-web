#!/usr/bin/env bash
# Deploys the marketing site (apps/site). Called by
# .github/workflows/deploy-production.yml and .github/workflows/site-preview.yml
# with the matching GitHub environment's secrets and variables in the step env.
#   preview     builds the site, deploys it to its own workers.dev test site
#               (ts-kofra-web-pr<N>-site, set by PREVIEW_STAGE), smoke-tests it.
#   production  builds the site, records the live version, deploys it to
#               kofra-site, watches its health, and restores the recorded version
#               if the deploy or the watch fails or the run is cancelled.
# The console is deployed by kofra-api's deploy, not here.
set -euo pipefail

target="${1:?usage: scripts/release-deploy.sh preview|production}"
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
export TARGET="$target"
export WRANGLER_SEND_METRICS=false

# site-release.mjs runs Wrangler through `pnpm --filter`; setup-vp does not put
# pnpm on PATH. Install the version packageManager pins.
if ! command -v pnpm > /dev/null; then
  npm install --global --no-fund --no-audit "$(node -p 'require("./package.json").packageManager')"
fi

vp run --filter @kofra/site build
rm -rf release-bundle
cp -R apps/site/.svelte-kit/cloudflare release-bundle

case "$target" in
  preview)
    : "${PREVIEW_STAGE:?PREVIEW_STAGE is required (pr<N>)}"
    node scripts/site-release.mjs deploy
    timeout 600 node scripts/site-release.mjs smoke
    ;;
  production)
    node scripts/site-release.mjs capture
    export DEPLOY_OUTCOME=failure
    rollback() {
      trap - INT TERM
      timeout 120 node scripts/site-release.mjs rollback
    }
    trap 'rollback; exit 1' INT TERM
    if node scripts/site-release.mjs deploy; then
      DEPLOY_OUTCOME=success
      if timeout 600 node scripts/site-release.mjs verify; then
        exit 0
      fi
    fi
    rollback
    exit 1
    ;;
  *)
    echo "unknown target: $target" >&2
    exit 2
    ;;
esac

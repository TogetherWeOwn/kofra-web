---
title: Project Conventions
model: gpt-6-1-sol
reasoning: low
input: incremental
tools:
  - browse_code
  - modify_pr
include:
  - '**/*.{ts,js,mjs,svelte}'
exclude:
  - '**/*.spec.ts'
  - 'apps/*/e2e/**'
  - 'packages/api/vendor/**'
requires:
  - Check
maxBudgetPerRun: 5
maxBudgetPerPR: 25
conclusion: neutral
showToolCalls: true
---

# Project conventions review

- A site page is added or renamed in `apps/site/src/lib/registry.ts`; twins, `llms.txt`, JSON-LD and the sitemap are generated from it, never hand-written.
- Console data goes through the SDK; no page reads the demo API directly.

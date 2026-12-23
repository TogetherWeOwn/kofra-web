# Testing

## What to test

"Assert what the code's users can observe, so that the test fails when that behavior breaks and keeps passing when only the internals change." ([pstack](https://github.com/backnotprop/pstack/blob/main/skills/principle-test-behavior-not-implementation/SKILL.md))

Unit tests are `*.spec.ts` next to the code (Vitest). Browser tests are `apps/*/e2e/*.test.ts` (Playwright, served by the local Workers runtime).

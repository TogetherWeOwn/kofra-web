---
title: UI Consistency
include:
  - 'apps/**/*.svelte'
  - 'packages/ui/**/*.svelte'
---

- Colours, spacing and type come from `@kofra/tokens`; no raw colour values in components.
- Shared components come from `@kofra/ui` before a new one is written in an app.
- No inline styles in the console.
- Every page works in light and dark at 390 and 1440 px.

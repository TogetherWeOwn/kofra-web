# Kofra Web docs

- [Kofra Web User Guide](./user/README.md)
- [Get started](./user/install.md)
- [FAQ](./user/faq.md)

Feature specifications:

- [Early-access waitlist](./waitlist.md)
- [Stripe billing](./stripe-billing-spec.md)
- [Console data mode `tenant0`](./console-owner-workspace.md)

---

## Working on Kofra Web

Start with the [development runbook](./operations/00_development.md),
[contribution policy](../CONTRIBUTING.md), and [trademark policy](../TRADEMARK.md).

Internal docs preserve architectural decisions, trust boundaries, conventions, and cross-cutting
traps that the source alone does not explain. Most code changes do not need an internal
documentation update. Follow the [documentation rules](../AGENTS.md#documentation) before adding
anything.

### Internals (in reading order)

- [00 · Glossary](./internals/00_glossary.md)
- [01 · Architecture](./internals/01_architecture.md)
- [15 · Testing](./internals/15_testing.md)
- [17 · Scripts](./internals/17_scripts.md)

### Runbooks

- [00 · Development and local builds](./operations/00_development.md)
- [03 · Release](./operations/03_release.md)
- [04 · Site release](./operations/04_site_release.md)

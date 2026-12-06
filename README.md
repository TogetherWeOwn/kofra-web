# Kofra Web

The public web front end of Kofra: the marketing site, the customer console and the shared UI kit.

**Status:** the marketing site (`apps/site`) is built and in early access; the console (`apps/console`)
runs as a demo with sample data, ahead of sign-in and the management API. Pages, static assets and error
responses carry `X-Robots-Tag: noindex` until launch.

## Layout

| Path              | Package          | What it is                                                       |
| ----------------- | ---------------- | ---------------------------------------------------------------- |
| `apps/site`       | `@kofra/site`    | Marketing site, with the waitlist and status page off by default |
| `apps/console`    | `@kofra/console` | Customer console; server-rendered                                |
| `packages/ui`     | `@kofra/ui`      | Shared Svelte 5 components, base styles and the theme script     |
| `packages/tokens` | `@kofra/tokens`  | Design tokens (DTCG `tokens.json`) and generated `tokens.css`    |
| `packages/api`    | `@kofra/api`     | The Kofra API client (TypeScript SDK) and the console's demo API |

Stack: SvelteKit, Svelte 5 (runes), TypeScript (strict), Vite+, `@sveltejs/adapter-cloudflare` on Cloudflare
Workers with static assets. Tests use Vitest and Playwright.

## Documentation

- [Product documentation](https://kofra.app/docs)
- [Architecture](./docs/internals/01_architecture.md)
- [Site release](./docs/operations/04_site_release.md)

[All docs](./docs/README.md) has the full list.

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/TogetherWeOwn/kofra-web/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). The [architecture overview](./docs/internals/01_architecture.md) explains how it works.

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

The MIT license applies **only to the source code**. It does not grant any rights to TWO Gaming LLC's trademarks, branding, or trade dress, including the **Kofra Web** name, wordmark, logos, and application icons.

If you fork, redistribute, or build on Kofra Web's source code:

- **Use your own branding.** Replace the Kofra Web name, wordmark, logos, and application icons in any public fork, redistributed build, website, package, or app store listing.
- **Be explicitly clear that your project is unofficial.** Do not use the Kofra Web name, wordmark, logo, or branding in your own projects without making it unmistakably clear that your project is unofficial and not affiliated with or endorsed by TWO Gaming LLC

Using our name, wordmark, logo, or branding in a way that suggests official status or affiliation is trademark infringement and unlawful. **Any project indicating or implying that it is an official version of Kofra Web when it is not will be pursued to the full extent of the law.**

See [TRADEMARK.md](./TRADEMARK.md) for the full trademark and branding policy.

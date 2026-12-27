import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { ANNOUNCER_STYLE_HASH } from './src/lib/csp.js';
import seller from '../../packages/billing-policy/seller-defaults.json' with { type: 'json' };
import { assertSellerConfig } from '../../packages/billing-policy/seller-validation.mjs';

assertSellerConfig(seller);

// Without groups the bundler writes a small file for each shared module, and each file repeats its
// import and export lists. The group with the higher priority takes a module first.
const chunkGroups = [
	// SvelteKit fills the payload before it loads the runtime, which reads it once on startup. In one
	// file the runtime would start with an empty payload; scripts/budgets.mjs checks this.
	{ name: 'payload', test: /\/kit\/src\/runtime\/client\/payload\.js$/, priority: 4 },
	{
		name: 'runtime',
		test: /\/node_modules\/(?!.*\/kit\/src\/runtime\/client\/(client-)?entry\.js$)/,
		priority: 3
	},
	// Console and UI kit code that at least 14 pages and layouts use.
	{
		name: 'shared',
		test: /\/(apps\/console\/src\/lib|packages\/ui\/src)\//,
		minShareCount: 14,
		priority: 2
	},
	// The account forms and passkey sign-in, which the other pages do not need.
	{
		name: 'account',
		test: /\/src\/lib\/(components\/account\/|passkeys\.ts$)/,
		minShareCount: 3,
		priority: 1
	}
];

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				discloseVersion: false,
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// Kit adds a per-response nonce for its own inline bootstrap script. form-action also
			// governs a redirect after a POST: billing sends the browser on to Stripe's hosted pages.
			csp: {
				mode: 'nonce',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self'],
					'style-src-attr': ['unsafe-hashes', ANNOUNCER_STYLE_HASH],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self', 'https://checkout.stripe.com', 'https://billing.stripe.com'],
					'frame-ancestors': ['none'],
					'upgrade-insecure-requests': true
				}
			}
		})
	],
	build: {
		// Vite inlines small assets, scripts too, as data: URLs, which script-src 'self' blocks.
		assetsInlineLimit: (file) => (file.endsWith('.js') ? false : undefined)
	},
	environments: {
		client: {
			build: { rolldownOptions: { output: { codeSplitting: { groups: chunkGroups } } } }
		}
	},
	test: {
		expect: { requireAssertions: true },
		environment: 'node',
		include: ['src/**/*.{test,spec}.{js,ts}']
	}
});

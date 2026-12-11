import { defineConfig } from '@playwright/test';

const prebuilt = process.env.KOFRA_E2E_PREBUILT === '1';

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	retries: 0,
	use: { baseURL: 'http://127.0.0.1:4173' },
	// The built Worker under wrangler dev, which applies _headers to static assets as
	// production does.
	webServer: {
		command: prebuilt
			? 'node scripts/preview-legal.mjs'
			: 'pnpm run build && node scripts/preview-legal.mjs',
		url: 'http://127.0.0.1:4173',
		reuseExistingServer: false,
		timeout: 120_000
	}
});

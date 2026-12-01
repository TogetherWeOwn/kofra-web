import { defineConfig } from '@playwright/test';

// Smoke tests run against the built Worker in the local Workers runtime
// (wrangler dev), so static-asset headers from _headers apply as in production.
// CI's e2e job sets KOFRA_E2E_PREBUILT=1 after downloading the build job's
// output, so it tests that build instead of making a second one.
const prebuilt = process.env.KOFRA_E2E_PREBUILT === '1';

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	// No retries: a flaky smoke test must fail, never pass silently.
	retries: 0,
	use: { baseURL: 'http://127.0.0.1:4173' },
	webServer: {
		command: prebuilt
			? 'node scripts/preview-legal.mjs'
			: 'pnpm run build && node scripts/preview-legal.mjs',
		url: 'http://127.0.0.1:4173',
		// Always start a fresh server, so a stale preview is never tested.
		reuseExistingServer: false,
		timeout: 120_000
	}
});

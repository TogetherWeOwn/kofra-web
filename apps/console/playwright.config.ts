import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';

const prebuilt = process.env.KOFRA_E2E_PREBUILT === '1';
const marker = `.svelte-kit/e2e-built-${process.pid}`;
const build = prebuilt ? '' : `pnpm run build && touch ${marker} && `;
const afterBuild = prebuilt ? '' : `until [ -f ${marker} ]; do sleep 1; done; `;

const TENANT0_VARS = {
	CONSOLE_DATA: 'tenant0',
	ACCESS_TEAM_DOMAIN: 'example-team.cloudflareaccess.com',
	ACCESS_AUD: 'a'.repeat(64),
	ALLOWED_EMAILS: 'owner@example.com',
	STORAGE_ORIGIN: 'http://127.0.0.1:4178',
	STORAGE_HOST: '127.0.0.1:4178',
	STORAGE_KEY_ID: 'AKVLCONSOLE0000000001',
	STORAGE_SECRET: 'fake-console-secret-0123456789abcdef',
	STORAGE_ADMIN_TOKEN: 'fake-admin-token-0123456789',
	WORKSPACE_NAME: 'Owner workspace',
	PROTECTED_BUCKETS: 'nntune'
};
const legalFacts = JSON.parse(
	readFileSync(new URL('../site/e2e/legal-config.json', import.meta.url), 'utf8')
) as Record<string, string>;
const liveApi = process.env.KOFRA_API_DIR ?? process.env.KOFRA_E2E_REMOTE_API;
const varFlags = (values: Record<string, string>) =>
	Object.entries(values)
		.map(([k, v]) => `--var '${k}:${v}'`)
		.join(' ');
const vars = (extra: Record<string, string> = {}) => varFlags({ ...TENANT0_VARS, ...extra });

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	retries: 0,
	projects: [
		{
			name: 'demo',
			testIgnore: /(tenant0|accounts|accounts-live)\.test\.ts/,
			use: { baseURL: 'http://127.0.0.1:4174' }
		},
		{
			name: 'tenant0',
			testMatch: /tenant0\.test\.ts/,
			fullyParallel: false,
			workers: 1,
			use: { baseURL: 'http://127.0.0.1:4177' }
		},
		{
			name: 'live-fake',
			testMatch: /accounts\.test\.ts/,
			// localhost, not 127.0.0.1: WebAuthn refuses IP addresses as RP IDs.
			use: { baseURL: 'http://localhost:4175' }
		},
		...(liveApi
			? [
					{
						name: 'live',
						testMatch: /accounts-live\.test\.ts/,
						fullyParallel: false,
						workers: 1,
						timeout: 120_000,
						expect: { timeout: 20_000 },
						use: { baseURL: 'http://localhost:4176' }
					}
				]
			: [])
	],
	webServer: [
		{
			command: `${build}pnpm run preview`,
			url: 'http://127.0.0.1:4174',
			reuseExistingServer: false,
			timeout: 180_000
		},
		{
			command: 'node e2e/fake-storage.ts 4178',
			url: 'http://127.0.0.1:4178/__test/calls',
			reuseExistingServer: false,
			timeout: 30_000
		},
		{
			command: `${afterBuild}pnpm exec wrangler dev --port 4177 --inspector-port 9337 --persist-to .wrangler/e2e-tenant0 ${vars({ DEV_AUTH: 'local' })}`,
			url: 'http://127.0.0.1:4177/sign-in',
			reuseExistingServer: false,
			timeout: 240_000
		},
		{
			command: `${afterBuild}pnpm exec wrangler dev --port 4179 --inspector-port 9338 --persist-to .wrangler/e2e-deployed ${vars()}`,
			url: 'http://127.0.0.1:4179/favicon.svg',
			reuseExistingServer: false,
			timeout: 240_000
		},
		{
			command: `${afterBuild}pnpm exec wrangler dev --ip 127.0.0.1 --port 4175 --inspector-port 9339 --persist-to .wrangler/e2e-live-fake --var CONSOLE_DATA:live-fake ${varFlags(legalFacts)}`,
			url: 'http://127.0.0.1:4175/favicon.svg',
			reuseExistingServer: false,
			timeout: 240_000
		},
		...(liveApi
			? [
					{
						command: `${afterBuild}node e2e/live-servers.ts 4176`,
						url: 'http://127.0.0.1:4176/favicon.svg',
						reuseExistingServer: false,
						timeout: 300_000,
						// Playwright's default SIGKILL cannot be caught; SIGTERM lets the launcher remove its keys.
						gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 }
					}
				]
			: [])
	]
});

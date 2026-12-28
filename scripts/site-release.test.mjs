import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

const script = join(import.meta.dirname, 'site-release.mjs');
const { observability } = JSON.parse(
	readFileSync(new URL('../apps/site/wrangler.jsonc', import.meta.url), 'utf8')
);
const root = mkdtempSync(join(tmpdir(), 'site-release-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const bin = join(root, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'timeout'), '#!/bin/sh\ncat > /dev/null\n', { mode: 0o755 });
const fakeCloudflare = join(root, 'fake-cloudflare.mjs');
writeFileSync(
	fakeCloudflare,
	`import { appendFileSync } from 'node:fs';
const answers = JSON.parse(process.env.FAKE_CLOUDFLARE);
globalThis.fetch = async (url, init = {}) => {
	const { pathname } = new URL(url);
	appendFileSync(process.env.FAKE_CLOUDFLARE_LOG, (init.method ?? 'GET') + ' ' + pathname + '\\n');
	const [status, body] = Object.entries(answers).find(([end]) => pathname.endsWith(end))?.[1] ??
		[200, { success: true, result: [] }];
	return Response.json(body, { status });
};
`
);

const previous = 'ab000000-0000-0000-0000-000000000001';
const answers = {
	'/workers/subdomain': [200, { success: true, result: { subdomain: 'acct' } }],
	'/deployments': [
		200,
		{
			success: true,
			result: {
				deployments: [
					{
						created_on: '2026-11-01T00:00:00Z',
						versions: [{ version_id: previous, percentage: 100 }]
					}
				]
			}
		}
	],
	'/graphql': [200, { data: { viewer: { accounts: [{ traffic: [] }] } } }]
};

let runs = 0;
function release(command, env, overrides = {}) {
	const cwd = join(root, `run-${(runs += 1)}`);
	mkdirSync(join(cwd, 'release-bundle', 'worker'), { recursive: true });
	const configPath = join(cwd, 'release-bundle', 'worker', 'wrangler.json');
	writeFileSync(
		configPath,
		JSON.stringify({
			name: 'kofra-site',
			observability,
			workers_dev: false,
			routes: [{ pattern: 'kofra.app/*' }],
			triggers: { crons: ['*/5 * * * *'] },
			vars: { SITE: 'kofra' }
		})
	);
	const log = join(cwd, 'cloudflare.log');
	writeFileSync(log, '');
	const result = spawnSync(
		process.execPath,
		['--import', pathToFileURL(fakeCloudflare).href, script, command],
		{
			cwd,
			encoding: 'utf8',
			env: {
				PATH: `${bin}:${process.env.PATH}`,
				CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
				CLOUDFLARE_API_TOKEN: 'token',
				FAKE_CLOUDFLARE: JSON.stringify({ ...answers, ...overrides }),
				FAKE_CLOUDFLARE_LOG: log,
				RUNNER_TEMP: cwd,
				...env
			}
		}
	);
	return {
		status: result.status,
		stderr: result.stderr,
		config: () => JSON.parse(readFileSync(configPath, 'utf8')),
		requests: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean),
		captured: () => existsSync(join(cwd, 'site-release-previous'))
	};
}

const preview = (env = {}) =>
	release('deploy', { TARGET: 'preview', PREVIEW_STAGE: 'pr42', ...env });
const production = { TARGET: 'production', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1' };

test('a preview deploys to its own workers.dev Worker and claims no domain, route or schedule', () => {
	const run = preview();
	assert.equal(run.status, 0, run.stderr);
	const config = run.config();
	assert.equal(config.name, 'ts-kofra-web-pr42-site');
	assert.equal(config.workers_dev, true);
	assert.equal(config.routes, undefined);
	assert.deepEqual(config.triggers, { crons: [] });
	assert.deepEqual(run.requests, [
		'GET /client/v4/accounts/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/workers/subdomain'
	]);
});

test('production keeps Workers Issues on independently of Logs and Traces', () => {
	const domains = ['kofra.app', 'www.kofra.app'].map((hostname) => ({
		hostname,
		service: 'kofra-site'
	}));
	for (const flag of ['', 'false', 'true']) {
		const run = release(
			'deploy',
			{ ...production, WORKERS_OBSERVABILITY_ENABLED: flag },
			{ '/workers/domains': [200, { success: true, result: domains }] }
		);
		assert.equal(run.status, 0, run.stderr);
		const settings = run.config().observability;
		assert.equal(settings.issues?.enabled, true);
		assert.equal(settings.enabled, flag === 'true');
		assert.equal(settings.redact_query_string, true);
	}
	assert.equal(preview().config().observability.issues, undefined);
});

test('live prices and plan sign-up links turn on only for exactly "true"', () => {
	const vars = (env) => preview(env).config().vars;
	for (const flag of ['', 'false']) {
		assert.equal(vars({ KOFRA_PRICES_LIVE: flag }).PRICES_LIVE, 'false');
		assert.equal(vars({ KOFRA_SIGNUP_LINKS: flag }).SIGNUP_LINKS, 'false');
	}
	const live = preview({ KOFRA_PRICES_LIVE: 'true', KOFRA_API_WORKER: 'kofra-api' }).config();
	assert.equal(live.vars.PRICES_LIVE, 'true');
	assert.deepEqual(live.services, [{ binding: 'PLANS', service: 'kofra-api' }]);
	const origin = 'https://console.staging.example';
	const links = vars({ KOFRA_SIGNUP_LINKS: 'true', KOFRA_SIGNUP_ORIGIN: origin });
	assert.deepEqual([links.SIGNUP_LINKS, links.SIGNUP_ORIGIN], ['true', origin]);
});

test('preview plan buttons never send testers to the production console', () => {
	for (const origin of [undefined, 'https://console.kofra.app']) {
		const run = preview({ KOFRA_SIGNUP_LINKS: 'true', KOFRA_SIGNUP_ORIGIN: origin });
		assert.notEqual(run.status, 0);
		assert.match(run.stderr, /Preview sign-up links need/);
	}
});

test('capture proves the token can read analytics before recording the live version', () => {
	const ok = release('capture', production);
	assert.equal(ok.status, 0, ok.stderr);
	assert.equal(ok.captured(), true);
	const blind = release('capture', production, { '/graphql': [403, {}] });
	assert.notEqual(blind.status, 0);
	assert.equal(blind.captured(), false);
});

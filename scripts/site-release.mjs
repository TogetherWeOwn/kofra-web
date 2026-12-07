import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { join } from 'node:path';
import {
	BEACON_COLLECTOR,
	BEACON_SCRIPT,
	beaconTag,
	validBeaconToken
} from '../packages/web-analytics/beacon.js';
import { parseLegalSettings, readLegalConfig } from '../packages/billing-policy/legal-config.ts';
import { cloudflare, restore, watch } from './release-health.mjs';

const apex = 'kofra.app';
const www = `www.${apex}`;
const target = process.env.TARGET;
assert.ok(target === 'preview' || target === 'production', 'Invalid release target');
// A preview is an isolated test site for one pull request: its own Worker on workers.dev,
// never a Custom Domain, route or DNS record on kofra.app.
const preview = target === 'preview';
const stage = process.env.PREVIEW_STAGE ?? '';
assert.ok(!preview || /^pr[1-9][0-9]{0,8}$/.test(stage), 'Invalid preview stage');
let hostname = preview ? '' : apex;
const worker = preview ? `ts-kofra-web-${stage}-site` : 'kofra-site';
const bundle = 'release-bundle';
const rumToken = process.env.KOFRA_WEB_ANALYTICS_TOKEN;
assert.ok(!rumToken || validBeaconToken(rumToken), 'Invalid Web Analytics site token');
const legalSettings = process.env.KOFRA_LEGAL_SETTINGS || '{}';
const settings = parseLegalSettings(legalSettings);
assert.ok(settings, 'Legal settings must be a JSON object');
const legal = readLegalConfig(settings);
const identityFields = new Set([
	'SELLER_LEGAL_NAME',
	'SELLER_ADDRESS',
	'SELLER_JURISDICTION',
	'SELLER_VENUE',
	'SUPPORT_EMAIL',
	'PRIVACY_EMAIL',
	'DMCA_AGENT'
]);
assert.ok(
	legal || Object.keys(settings).every((key) => identityFields.has(key)),
	'Incomplete or invalid publication settings'
);
// The live price list on /pricing: off unless the environment says exactly "true". On, the
// site reads the catalogue from the API Worker through a service binding, so that Worker
// must be named.
const pricesLive = process.env.KOFRA_PRICES_LIVE ?? '';
assert.match(pricesLive, /^(?:true|false)?$/, 'Invalid live prices flag');
const apiWorker = process.env.KOFRA_API_WORKER ?? '';
assert.ok(
	pricesLive !== 'true' || /^[a-z0-9][a-z0-9-]{0,62}$/.test(apiWorker),
	'Live prices need a valid API Worker name'
);
// Plan buttons on /pricing link the console sign-up (with the plan) only when this says "true".
const signupLinks = process.env.KOFRA_SIGNUP_LINKS ?? '';
assert.match(signupLinks, /^(?:true|false)?$/, 'Invalid sign-up links flag');
// The console the plan buttons link to: this environment's console, an https origin.
const signupOrigin = process.env.KOFRA_SIGNUP_ORIGIN || 'https://console.kofra.app';
assert.ok(
	(() => {
		try {
			const url = new URL(signupOrigin);
			return url.protocol === 'https:' && url.origin === signupOrigin;
		} catch {
			return false;
		}
	})(),
	'Invalid sign-up origin'
);
// Preview plan buttons must never send testers to the production console.
assert.ok(
	!(preview && signupLinks === 'true') ||
		(process.env.KOFRA_SIGNUP_ORIGIN && signupOrigin !== 'https://console.kofra.app'),
	'Preview sign-up links need KOFRA_SIGNUP_ORIGIN set to a console other than production'
);
const workerSecrets = {
	...(rumToken && { KOFRA_WEB_ANALYTICS_TOKEN: rumToken }),
	KOFRA_LEGAL_SETTINGS: legalSettings
};

async function cloudflareRequest(method, path) {
	const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
	assert.ok(account && token, 'Missing Cloudflare deployment credentials');
	const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, {
		method,
		redirect: 'error',
		headers: { Authorization: `Bearer ${token}` },
		signal: AbortSignal.timeout(30000)
	});
	const info = await response.json().catch(() => ({}));
	return { response, info };
}

// The preview's own workers.dev address: <Worker>.<account subdomain>.workers.dev.
async function previewHostname() {
	const { response, info } = await cloudflareRequest('GET', '/workers/subdomain');
	assert.ok(
		response.ok && info.success && /^[a-z0-9-]+$/.test(info.result?.subdomain ?? ''),
		'The account has no workers.dev subdomain'
	);
	return `${worker}.${info.result.subdomain}.workers.dev`;
}

// Removes the preview Worker, which takes its secrets with it. A missing Worker counts as done.
async function destroy() {
	assert.ok(preview, 'Only a preview can be destroyed');
	const { response, info } = await cloudflareRequest(
		'DELETE',
		`/workers/scripts/${worker}?force=true`
	);
	assert.ok(
		response.ok || response.status === 404,
		`Preview delete failed (HTTP ${response.status}, codes: ${info.errors?.map(({ code }) => code).join(', ')})`
	);
	console.log(`Removed ${worker}.`);
}

async function deploy() {
	const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
	assert.ok(account && token, 'Missing Cloudflare deployment credentials');
	async function api(path, body) {
		const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
			method: body ? 'PUT' : 'GET',
			redirect: 'error',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: body && JSON.stringify(body),
			signal: AbortSignal.timeout(15000)
		});
		const info = await response.json();
		if (!response.ok || !info.success) {
			const codes = info.errors?.map(({ code }) => code).join(', ');
			throw new Error(`Cloudflare API returned HTTP ${response.status} (codes: ${codes})`);
		}
		return info.result;
	}

	const domainsPath = `/accounts/${account}/workers/domains`;
	const domains = preview ? [] : await api(domainsPath);
	const hosts = preview ? [] : [apex, www];
	const missing = [];
	for (const host of hosts) {
		const domain = domains.find((entry) => entry.hostname === host);
		if (!domain) {
			missing.push(host);
			continue;
		}
		assert.ok(domain.service === worker, 'A site hostname already belongs to another Worker');
		assert.ok(
			domain.enabled !== false && domain.previews_enabled !== true,
			'Unexpected domain routing'
		);
	}

	let zone;
	if (missing.length) {
		const zones = await api(`/zones?name=${apex}&status=active&account.id=${account}`);
		assert.ok(zones.length === 1, 'Expected one active site zone in the deployment account');
		zone = zones[0].id;
		for (const host of missing) {
			const records = await api(`/zones/${zone}/dns_records?name.exact=${host}`);
			assert.ok(
				!records.some(({ type }) => ['A', 'AAAA', 'CNAME', 'NS'].includes(type)),
				'An existing DNS record serves a site hostname'
			);
		}
	}

	const configPath = join(bundle, 'worker', 'wrangler.json');
	const config = JSON.parse(readFileSync(configPath, 'utf8'));
	for (const key of [
		'configPath',
		'userConfigPath',
		'topLevelName',
		'definedEnvironments',
		'route',
		'routes'
	]) {
		delete config[key];
	}
	config.name = worker;
	config.workers_dev = preview;
	config.preview_urls = false;
	// A preview runs no scheduled jobs.
	if (preview) config.triggers = { crons: [] };
	config.analytics_engine_datasets = [
		{ binding: 'WORKER_ERRORS', dataset: `kofra_site_errors_${target}` },
		// Funnel step counts; a data point holds the step name only.
		{ binding: 'FUNNEL', dataset: `kofra_funnel_${target}` }
	];
	config.vars = {
		...config.vars,
		PRICES_LIVE: pricesLive === 'true' ? 'true' : 'false',
		SIGNUP_LINKS: signupLinks === 'true' ? 'true' : 'false',
		SIGNUP_ORIGIN: signupOrigin
	};
	if (pricesLive === 'true') config.services = [{ binding: 'PLANS', service: apiWorker }];
	else delete config.services;
	const observability = process.env.WORKERS_OBSERVABILITY_ENABLED ?? '';
	assert.match(observability, /^(?:true|false)?$/, 'Invalid observability flag');
	if (observability === 'true') {
		assert.equal(config.observability?.redact_query_string, true, 'Missing URL redaction');
		assert.equal(config.observability?.logs?.invocation_logs, false, 'Unsafe invocation logs');
	} else {
		config.observability = { enabled: false, redact_query_string: true };
	}
	writeFileSync(configPath, JSON.stringify(config));
	// With no routes configured, Wrangler updates the Worker and its schedule without
	// republishing Custom Domains. Attach only missing domains via the API below.
	const deployArgs = [
		'pnpm',
		'--filter',
		'@kofra/site',
		'exec',
		'wrangler',
		'deploy',
		...(!preview ? ['--message', releaseMessage()] : []),
		'--config',
		join('../..', configPath)
	];
	// Wrangler opens /dev/stdin as a file, so keep binding values in a pipe.
	// GNU timeout kills the process group, including Wrangler, before rollback can run.
	const result = spawnSync(
		'timeout',
		[
			'--signal=KILL',
			'180s',
			'bash',
			'-o',
			'pipefail',
			'-c',
			'cat | "$@"',
			'--',
			...deployArgs,
			'--secrets-file',
			'/dev/stdin'
		],
		{ input: JSON.stringify(workerSecrets) }
	);
	assert.ok(result.status === 0, `Site deploy failed (exit ${result.status ?? 'unavailable'})`);

	for (const host of missing) {
		await api(domainsPath, {
			hostname: host,
			service: worker,
			zone_id: zone,
			enabled: true,
			previews_enabled: false
		});
	}
}

async function smoke() {
	const headers = { 'Cache-Control': 'no-cache' };
	if (preview) hostname = await previewHostname();
	const get = (host, path, requestHeaders = {}) =>
		fetch(`https://${host}${path}`, {
			redirect: 'manual',
			headers: requestHeaders,
			signal: AbortSignal.timeout(15000)
		});
	const signUp = /href="https:\/\/console\.kofra\.app\/signup[?"]/;
	const pages = [
		['/', 'index.html'],
		['/benchmarks', 'benchmarks.html']
	].map(([path, file]) => [path, readFileSync(join(bundle, 'client', file), 'utf8')]);
	assert.ok(
		pages[0][1].includes('href="https://console.kofra.app/sign-in"'),
		'Expected the console sign-in link'
	);
	assert.ok(!signUp.test(pages[0][1]), 'The site must keep signup invite-only');
	// /pricing renders per request (live prices, the funnel count), so it is checked as served.
	// Without live prices it must show the same announcement and call to action as its
	// Markdown twin in the artifact.
	const twin = readFileSync(join(bundle, 'client', 'pricing.md'), 'utf8');
	const announcement = twin.split('\n').find((line) => line.includes('announced'));
	const cta = twin.match(/\[([^\]]+)\]\(https:\/\/kofra\.app(\/early-access)\)/);
	assert.ok(announcement && cta, 'Expected the pricing announcement and call to action');
	const checkPricing = (html) => {
		const structured = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)?.[1];
		assert.ok(structured, 'Expected pricing page structured data');
		assert.ok(
			!/"@type"\s*:\s*"(?:Product|Offer)"/.test(structured),
			'The pricing catalog is unpublished'
		);
		assert.equal(
			html.includes('id="plans-h"'),
			pricesLive === 'true',
			'The pricing page does not match the live prices setting'
		);
		// Any sign-up link, on the production console or this environment's.
		const links = [...html.matchAll(/href="(https:\/\/[^"/]+)\/signup([^"]*)"/g)];
		if (pricesLive === 'true' && signupLinks === 'true') {
			assert.ok(links.length > 0, 'Expected plan sign-up links');
			assert.ok(
				links.every(
					([, origin, query]) => origin === signupOrigin && /^\?plan=[a-z0-9_-]{1,40}$/.test(query)
				),
				"Every sign-up link must go to this environment's console with its plan"
			);
		} else assert.equal(links.length, 0, 'The site must keep signup invite-only');
		if (pricesLive !== 'true') {
			assert.ok(html.includes(announcement), 'Expected the pricing announcement');
			assert.ok(
				html.includes(`href="${cta[2]}"`) && html.includes(cta[1]),
				'Expected the pricing call to action'
			);
		}
	};
	const checkAnalytics = (response, path) => {
		if (!rumToken) return;
		const csp = response.headers.get('content-security-policy') ?? '';
		const sources = new Map(
			csp.split(';').map((directive) => {
				const [name, ...values] = directive.trim().split(/\s+/);
				return [name, values];
			})
		);
		assert.ok(
			sources.get('script-src')?.includes(BEACON_SCRIPT),
			`Missing Web Analytics script policy on ${path}`
		);
		assert.ok(
			sources.get('connect-src')?.includes(BEACON_COLLECTOR),
			`Missing collector policy on ${path}`
		);
		assert.equal(response.headers.get('referrer-policy'), 'strict-origin');
	};

	// Allow time for DNS, certificates and the Worker version to reach the edge.
	const deadline = Date.now() + (preview ? 180_000 : 480_000);
	while (true) {
		try {
			if (!preview) {
				const path = '/docs?release=1';
				const redirect = await get(www, path);
				assert.ok(
					redirect.status === 301 && redirect.headers.get('location') === `https://${apex}${path}`,
					'Expected a permanent www redirect preserving path and query'
				);
			}
			for (const [path, html] of pages) {
				const response = await get(hostname, path, headers);
				assert.ok(response.status === 200, `Expected HTTP 200 on ${path}, got ${response.status}`);
				const expected = html.replace('</head>', `${beaconTag(rumToken)}</head>`);
				assert.ok(
					(await response.text()) === expected,
					`Served HTML differs from the release artifact on ${path}`
				);
				checkAnalytics(response, path);
			}
			const pricing = await get(hostname, '/pricing', headers);
			assert.ok(pricing.status === 200, `Expected HTTP 200 on /pricing, got ${pricing.status}`);
			assert.equal(pricing.headers.get('cache-control'), 'no-cache');
			checkAnalytics(pricing, '/pricing');
			const pricingHtml = await pricing.text();
			checkPricing(pricingHtml);
			if (rumToken)
				assert.ok(pricingHtml.includes(beaconTag(rumToken)), 'Missing Web Analytics on /pricing');
			const version = await get(hostname, '/legal/version.json', headers);
			assert.equal(version.status, legal ? 200 : 204, 'Unexpected legal publication status');
			if (legal) assert.equal((await version.json()).version, legal.LEGAL_EFFECTIVE_DATE);
			for (const slug of ['terms', 'privacy', 'dpa']) {
				const path = `/legal/${slug}`;
				for (const [url, accept] of [
					[path, 'text/html'],
					[path, 'text/markdown'],
					[`${path}.md`, 'text/markdown']
				]) {
					const response = await get(hostname, url, { ...headers, accept });
					const published = legal || slug === 'privacy';
					assert.equal(
						response.status,
						published ? 200 : 404,
						`Unexpected legal response on ${url}`
					);
					assert.equal(response.headers.get('cache-control'), 'no-store');
					if (published) {
						const body = await response.text();
						if (legal) assert.ok(body.includes(`Effective ${legal.LEGAL_EFFECTIVE_DATE}`));
						if (slug === 'privacy') assert.ok(body.includes('Cloudflare Web Analytics'));
						assert.ok(
							!/\{[A-Z_]+\}|\[[A-Z_ ]+\](?!\()/.test(body),
							`Unresolved legal placeholder on ${url}`
						);
					}
				}
			}
			for (const path of ['/sitemap.xml', '/llms.txt', '/llms-full.txt']) {
				const response = await get(hostname, path, headers);
				assert.equal(response.status, 200);
				const body = await response.text();
				assert.ok(body.includes('/legal/privacy'));
				assert.equal(body.includes('/legal/terms'), Boolean(legal));
				assert.equal(body.includes('/legal/dpa'), Boolean(legal));
			}
			console.log('Edge smoke passed. The served pages match the CI artifact.');
			return;
		} catch (error) {
			if (Date.now() >= deadline) {
				throw new Error(error.code === 'ERR_ASSERTION' ? error.message : 'Edge request failed', {
					cause: error
				});
			}
			await setTimeout(10000);
		}
	}
}

function releaseMessage() {
	const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = process.env;
	assert.match(run ?? '', /^[1-9][0-9]*$/, 'Missing release run');
	assert.match(attempt ?? '', /^[1-9][0-9]*$/, 'Missing release attempt');
	return `release ${run}.${attempt}`;
}

async function releaseHealth(command) {
	assert.ok(!preview, 'The release health commands require production');
	const {
		CLOUDFLARE_ACCOUNT_ID: account,
		CLOUDFLARE_API_TOKEN: token,
		RUNNER_TEMP: temp
	} = process.env;
	assert.ok(temp, 'Missing release state directory');
	const path = join(temp, 'site-release-previous');
	const cf = cloudflare({ account, token, worker });
	const message = releaseMessage();
	if (command === 'capture') {
		const previous = await cf.active();
		if (process.env.GITHUB_RUN_ATTEMPT !== '1') {
			const prefix = message.slice(0, message.lastIndexOf('.') + 1);
			const activeMessage = await cf.versionMessage(previous.id);
			assert.ok(
				!activeMessage?.startsWith(prefix),
				'An earlier attempt is still active. Restore the last healthy version before retrying.'
			);
		}
		// Check the deployment credential can read analytics before making changes.
		const end = Date.now();
		await cf.traffic(previous.id, end - 180_000, end);
		writeFileSync(path, previous.id, { mode: 0o600, flag: 'wx' });
		return;
	}
	const previous = readFileSync(path, 'utf8');
	if (command === 'rollback') {
		const restored = await restore({
			cf,
			previous,
			message,
			checkAgain: process.env.DEPLOY_OUTCOME !== 'success',
			rollback(version) {
				const result = spawnSync(
					'pnpm',
					[
						'--filter',
						'@kofra/site',
						'exec',
						'wrangler',
						'rollback',
						version,
						'--name',
						worker,
						'--yes'
					],
					{ timeout: 60_000 }
				);
				assert.ok(
					result.status === 0,
					`Worker rollback command failed (exit ${result.status ?? result.signal ?? 'unavailable'})`
				);
			}
		});
		console.log(
			restored
				? 'Restored and verified the previous site version.'
				: 'The previous site version is already active.'
		);
		return;
	}
	await watch({
		cf,
		previous,
		message,
		async probe() {
			try {
				const path = '/docs?release=1';
				const checks = await Promise.all(
					[
						[hostname, '/', 200],
						[hostname, '/pricing', 200],
						[www, path, 301]
					].map(async ([host, route, status]) => {
						const response = await fetch(`https://${host}${route}`, {
							headers: { 'Cache-Control': 'no-cache' },
							redirect: 'manual',
							signal: AbortSignal.timeout(10_000)
						});
						await response.arrayBuffer();
						return (
							response.status === status &&
							(status !== 301 || response.headers.get('location') === `https://${hostname}${path}`)
						);
					})
				);
				return checks.every(Boolean);
			} catch {
				return false;
			}
		}
	});
}

const command = process.argv[2];
if (command === 'deploy') {
	await deploy();
	if (preview) console.log(`Preview: https://${await previewHostname()}`);
} else if (command === 'destroy') await destroy();
else if (command === 'smoke') await smoke();
else if (command === 'verify') await Promise.all([smoke(), releaseHealth('health')]);
else if (command === 'capture' || command === 'rollback') await releaseHealth(command);
else throw new Error('Expected deploy, smoke, verify, capture, rollback or destroy');

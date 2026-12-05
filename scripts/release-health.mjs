import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';

const provider = 'https://api.cloudflare.com/client/v4';
const versionId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const observationMs = 180_000;
const ingestionMs = 60_000;
const intervalMs = 30_000;

const query = `query ReleaseHealth($account: String!, $worker: String!, $version: String!, $start: Time!, $end: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    traffic: workersInvocationsAdaptive(limit: 1000, filter: {
      scriptName: $worker, scriptVersion: $version, datetime_geq: $start, datetime_lt: $end
    }) {
      sum { requests errors }
      dimensions { scriptVersion status httpResponseStatus }
    }
  } }
}`;

export function deployment(payload) {
	const entries = payload.result?.deployments;
	assert.ok(Array.isArray(entries) && entries.length > 0, 'No Worker deployment found');
	const active = entries.reduce((latest, item) =>
		item.created_on > latest.created_on ? item : latest
	);
	const start = Date.parse(active.created_on);
	const [version] = active.versions ?? [];
	assert.ok(
		Number.isFinite(start) &&
			active.versions?.length === 1 &&
			version?.percentage === 100 &&
			versionId.test(version.version_id),
		'Expected one active Worker version at 100%'
	);
	return { id: version.version_id, start };
}

export function counts(payload, version) {
	const accounts = payload.data?.viewer?.accounts;
	const rows = accounts?.[0]?.traffic;
	assert.ok(
		!payload.errors?.length && accounts?.length === 1 && Array.isArray(rows) && rows.length < 1000,
		'Incomplete Workers Analytics response'
	);
	let requests = 0;
	let errors = 0;
	let http5xx = 0;
	for (const row of rows) {
		const { requests: total, errors: failed } = row.sum;
		const { httpResponseStatus: status, scriptVersion } = row.dimensions;
		assert.ok(
			scriptVersion === version &&
				Number.isSafeInteger(total) &&
				Number.isSafeInteger(failed) &&
				total >= failed &&
				failed >= 0 &&
				(status === null || (Number.isInteger(status) && status >= 0 && status < 600)),
			'Invalid Workers Analytics counters'
		);
		requests += total;
		errors += failed;
		if (status >= 500) http5xx += total;
	}
	return { requests, errors, http5xx };
}

export function cloudflare({ account, token, worker, fetcher = fetch }) {
	assert.match(account, /^[a-f0-9]{32}$/, 'Invalid Cloudflare account');
	assert.ok(token, 'Missing Cloudflare token');
	assert.match(worker, /^[a-z0-9][a-z0-9-]*$/, 'Invalid Worker name');
	const script = `/accounts/${account}/workers/scripts/${worker}`;
	async function request(path, body) {
		const response = await fetcher(provider + path, {
			method: body ? 'POST' : 'GET',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: body && JSON.stringify(body),
			redirect: 'error',
			signal: AbortSignal.timeout(10_000)
		});
		if (!response.ok) throw new Error(`Cloudflare API returned HTTP ${response.status}`);
		return response.json();
	}
	async function versionMessage(id) {
		assert.match(id, versionId);
		const payload = await request(`${script}/versions/${id}`);
		assert.ok(
			payload.success === true && payload.result?.id === id,
			'Invalid Worker version response'
		);
		return payload.result.annotations?.['workers/message'];
	}
	return {
		active: async () => deployment(await request(`${script}/deployments`)),
		versionMessage,
		owns: async (id, message) => (await versionMessage(id)) === message,
		async traffic(id, start, end) {
			const variables = {
				account,
				worker,
				version: id,
				start: new Date(start).toISOString(),
				end: new Date(end).toISOString()
			};
			return counts(await request('/graphql', { query, variables }), id);
		}
	};
}

export async function watch({ cf, previous, message, probe, now = Date.now, wait = sleep }) {
	const candidate = await cf.active();
	assert.ok(
		candidate.id !== previous && (await cf.owns(candidate.id, message)),
		'Wrong live version'
	);
	const { start, id } = candidate;
	const deadline = start + observationMs + ingestionMs;
	let misses = 0;
	while (true) {
		const at = now();
		const probeOk = await probe();
		misses = probeOk ? 0 : misses + 1;
		assert.ok(misses < 2, 'Consecutive edge health failures');
		const end = Math.min(at - ingestionMs, start + observationMs);
		if (end > start) {
			const { requests, errors, http5xx } = await cf.traffic(id, start, end);
			console.log(`Worker health: ${requests} requests, ${errors} errors, ${http5xx} HTTP 5xx`);
			assert.ok(errors === 0 && http5xx === 0, 'Worker Analytics detected a regression');
			if (at >= deadline) {
				assert.ok(requests > 0, 'Workers Analytics did not observe the released version');
				assert.ok(probeOk, 'Final edge health check failed');
				assert.equal((await cf.active()).id, id, 'Active Worker changed during observation');
				return;
			}
		}
		await wait(Math.min(intervalMs, Math.max(0, deadline - now())));
	}
}

export async function restore({
	cf,
	previous,
	message,
	rollback,
	checkAgain = false,
	wait = sleep
}) {
	assert.match(previous, versionId, 'Invalid rollback target');
	let active = await cf.active();
	if (active.id === previous && checkAgain) {
		// An interrupted deploy request may already have reached Cloudflare.
		await wait(15_000);
		active = await cf.active();
	}
	if (active.id === previous) return false;
	assert.ok(await cf.owns(active.id, message), 'Active version belongs to a different release');
	await rollback(previous);
	assert.equal((await cf.active()).id, previous, 'Previous Worker version was not restored');
	return true;
}

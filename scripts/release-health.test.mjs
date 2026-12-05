import assert from 'node:assert/strict';
import { test } from 'node:test';
import { counts, deployment, restore, watch } from './release-health.mjs';

const previous = 'ab000000-0000-0000-0000-000000000001';
const candidate = 'ab000000-0000-0000-0000-000000000002';
const message = 'release 1.1';

function fixture(requests = 12) {
	const start = Date.UTC(2026, 10, 1);
	let at = start;
	let version = candidate;
	let probes = 0;
	let window;
	const cf = {
		active: async () => ({ id: version, start }),
		owns: async () => true,
		async traffic(...args) {
			window = args;
			return { requests, errors: 0, http5xx: 0 };
		}
	};
	return {
		start,
		cf,
		options: {
			cf,
			previous,
			message,
			now: () => at,
			async wait(ms) {
				at += ms;
			},
			async probe() {
				probes += 1;
				return true;
			}
		},
		elapsed: () => at - start,
		probes: () => probes,
		window: () => window,
		async rollback(id) {
			assert.equal(id, previous);
			version = id;
		}
	};
}

test('waits four minutes, probes repeatedly and reads three minutes of released traffic', async () => {
	const f = fixture();
	await watch(f.options);
	assert.equal(f.elapsed(), 240_000);
	assert.equal(f.probes(), 9);
	assert.deepEqual(f.window(), [candidate, f.start, f.start + 180_000]);
});

test('rejects repeated edge failures and an HTTP 5xx regression', async () => {
	const edge = fixture();
	edge.options.probe = async () => false;
	await assert.rejects(watch(edge.options), /Consecutive edge health failures/);
	assert.equal(edge.elapsed(), 30_000);
	const analytics = fixture();
	analytics.cf.traffic = async () => ({ requests: 12, errors: 0, http5xx: 1 });
	await assert.rejects(watch(analytics.options), /detected a regression/);
});

test('fails when analytics never observe this version', async () => {
	const f = fixture(0);
	await assert.rejects(watch(f.options), /did not observe the released version/);
	assert.equal(f.elapsed(), 240_000);
});

test('restores and reads back the previous version once', async () => {
	const { options, rollback } = fixture();
	assert.equal(await restore({ ...options, rollback }), true);
	assert.equal(await restore({ ...options, rollback }), false);
});

test('leaves a different deployment alone and refuses a split', async () => {
	const { cf, options } = fixture();
	cf.owns = async () => false;
	await assert.rejects(
		restore({ ...options, rollback: () => assert.fail('Unexpected rollback') }),
		/different release/
	);
	assert.throws(
		() =>
			deployment({
				result: {
					deployments: [
						{
							created_on: '2026-11-01T00:00:00Z',
							versions: [{ version_id: previous, percentage: 50 }]
						}
					]
				}
			}),
		/100%/
	);
});

test('counts only the exact candidate and rejects an incomplete analytics response', () => {
	const traffic = [
		{
			sum: { requests: 15, errors: 0 },
			dimensions: { scriptVersion: candidate, httpResponseStatus: 200 }
		},
		{
			sum: { requests: 1, errors: 1 },
			dimensions: { scriptVersion: candidate, httpResponseStatus: 503 }
		}
	];
	const payload = { data: { viewer: { accounts: [{ traffic }] } } };
	assert.deepEqual(counts(payload, candidate), { requests: 16, errors: 1, http5xx: 1 });
	assert.throws(() => counts(payload, previous), /Invalid Workers Analytics counters/);
	assert.throws(() => counts({ errors: [{}] }, candidate), /Incomplete Workers Analytics response/);
});

test('checks again for activation after an interrupted deploy before skipping rollback', async () => {
	const { cf, options, start, rollback } = fixture();
	let firstRead = true;
	const active = cf.active;
	cf.active = async () => {
		if (!firstRead) return active();
		firstRead = false;
		return { id: previous, start };
	};
	assert.equal(
		await restore({
			...options,
			checkAgain: true,
			wait: async (ms) => assert.equal(ms, 15_000),
			rollback
		}),
		true
	);
});

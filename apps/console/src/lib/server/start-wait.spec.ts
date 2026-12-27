import { describe, expect, it } from 'vitest';
import { startWait, WAIT_LIMIT_SECONDS } from './start-wait.js';

const at = (search: string) => new URL(`https://console.example.test/start${search}`);

function reloads(stage: 'setting_up' | 'waiting', search = '') {
	let url = at(search);
	let count = 0;
	let seconds = 0;
	for (; count < 1000; count++) {
		const { refresh } = startWait(url, stage);
		if (!refresh) break;
		const [wait, target] = refresh.content.split(';url=');
		seconds += Number(wait);
		url = new URL(target!, url);
	}
	return { count, seconds, stalled: startWait(url, stage).stalled };
}

function replayStages(stages: readonly ('setting_up' | 'waiting')[], search = '?plan=pro') {
	let url = at(search);
	let count = 0;
	let seconds = 0;
	for (; count < 40; count++) {
		const stage = stages[count % stages.length]!;
		const wait = startWait(url, stage);
		if (!wait.refresh) return { count, seconds, stage, stalled: wait.stalled, url };
		const [step, target] = wait.refresh.content.split(';url=');
		seconds += Number(step);
		url = new URL(target!, url);
	}
	throw new Error('refresh loop exceeded safety limit');
}

describe('/start reload bound', () => {
	it('reloads every 3 s while setting up, at most 20 times, then stalls', () => {
		expect(startWait(at(''), 'setting_up')).toEqual({
			refresh: { equiv: 'refresh', content: '3;url=/start?waited=3' },
			stalled: false,
			retry: '/start'
		});
		expect(reloads('setting_up')).toEqual({ count: 20, seconds: 60, stalled: true });
	});

	it('reloads every 5 s while waiting for checkout, at most 12 times, then stalls', () => {
		expect(startWait(at(''), 'waiting').refresh?.content).toBe('5;url=/start?waited=5');
		expect(reloads('waiting')).toEqual({ count: 12, seconds: 60, stalled: true });
	});

	it('counts one minute across both stages, not one each', () => {
		let url = at('');
		let seconds = 0;
		for (let i = 0; i < 4; i++) {
			const [wait, target] = startWait(url, 'setting_up').refresh!.content.split(';url=');
			seconds += Number(wait);
			url = new URL(target!, url);
		}
		for (let r = startWait(url, 'waiting').refresh; r; r = startWait(url, 'waiting').refresh) {
			const [wait, target] = r.content.split(';url=');
			seconds += Number(wait);
			url = new URL(target!, url);
		}
		expect(seconds).toBeLessThanOrEqual(WAIT_LIMIT_SECONDS);
		expect(startWait(url, 'waiting').stalled).toBe(true);
	});

	it('does not reload when the next reload would pass the minute', () => {
		expect(startWait(at('?waited=57'), 'waiting')).toMatchObject({ refresh: null, stalled: true });
		expect(startWait(at('?waited=57'), 'setting_up').refresh?.content).toBe(
			'3;url=/start?waited=60'
		);
	});

	it('stalls at the limit and beyond, however large', () => {
		for (const waited of ['60', '61', '999999', '99999999999999999999999'])
			expect(startWait(at(`?waited=${waited}`), 'setting_up')).toEqual({
				refresh: null,
				stalled: true,
				retry: '/start'
			});
	});

	it('starts a new wait from a missing or garbled count', () => {
		for (const search of ['', '?waited=', '?waited=abc', '?waited=-5', '?waited=1.5', '?waited=3x'])
			expect(startWait(at(search), 'setting_up').refresh?.content).toBe('3;url=/start?waited=3');
	});

	it('keeps the rest of the address', () => {
		expect(startWait(at('?plan=pro&bucket=photos&waited=6'), 'setting_up').refresh?.content).toBe(
			'3;url=/start?plan=pro&bucket=photos&waited=9'
		);
		expect(startWait(at('?waited=3&waited=50'), 'waiting').refresh?.content).toBe(
			'5;url=/start?waited=8'
		);
	});

	it('offers a retry that keeps the request but not the count', () => {
		expect(startWait(at('?plan=pro&bucket=photos&waited=60'), 'waiting').retry).toBe(
			'/start?plan=pro&bucket=photos'
		);
	});

	it('drops a form action key from the address it reloads and retries', () => {
		const wait = startWait(at('?/checkout=&plan=pro'), 'waiting');
		expect(wait.refresh?.content).toBe('5;url=/start?plan=pro&waited=5');
		expect(wait.retry).toBe('/start?plan=pro');
	});

	it('never reloads or stalls a stage that is not waiting', () => {
		for (const stage of ['choose', 'billing', 'paid', 'checkout_return'] as const)
			expect(startWait(at('?waited=60'), stage)).toEqual({
				refresh: null,
				stalled: false,
				retry: null
			});
	});

	it('stays within one minute when stages alternate and near the deadline', () => {
		expect(replayStages(['setting_up', 'waiting'])).toMatchObject({
			count: 15,
			seconds: 59,
			stage: 'waiting',
			stalled: true
		});
		expect(replayStages(['waiting', 'setting_up'])).toMatchObject({
			count: 14,
			seconds: 56,
			stage: 'waiting',
			stalled: true
		});
		expect(startWait(at('?waited=55'), 'setting_up').refresh?.content).toBe(
			'3;url=/start?waited=58'
		);
		expect(startWait(at('?waited=56'), 'waiting')).toMatchObject({ refresh: null, stalled: true });
		expect(startWait(at('?waited=56'), 'setting_up').refresh?.content).toBe(
			'3;url=/start?waited=59'
		);
		for (const waited of [58, 59, 60]) {
			expect(startWait(at(`?waited=${waited}`), 'setting_up')).toMatchObject({
				refresh: null,
				stalled: true
			});
			expect(startWait(at(`?waited=${waited}`), 'waiting')).toMatchObject({
				refresh: null,
				stalled: true
			});
		}
	});

	it('bounds every reachable transition sequence between setup and checkout wait', () => {
		const visited = new Set<number>([0]);
		const queue = [0];
		let maxWaited = 0;
		while (queue.length > 0) {
			const waited = queue.shift()!;
			const url = waited === 0 ? at('') : at(`?waited=${waited}`);
			for (const [stage, expectedStep] of [
				['setting_up', 3],
				['waiting', 5]
			] as const) {
				const result = startWait(url, stage);
				expect(result.retry).toBe('/start');
				if (waited + expectedStep <= WAIT_LIMIT_SECONDS) {
					expect(result.stalled).toBe(false);
					expect(result.refresh?.equiv).toBe('refresh');
					const [step, target] = result.refresh!.content.split(';url=');
					expect(Number(step)).toBe(expectedStep);
					const nextUrl = new URL(target!, url);
					const nextWaited = Number(nextUrl.searchParams.get('waited'));
					expect(nextWaited).toBe(waited + expectedStep);
					expect(nextWaited).toBeGreaterThan(waited);
					expect(nextWaited).toBeLessThanOrEqual(WAIT_LIMIT_SECONDS);
					if (nextWaited > maxWaited) maxWaited = nextWaited;
					if (!visited.has(nextWaited)) {
						visited.add(nextWaited);
						queue.push(nextWaited);
					}
				} else {
					expect(result.refresh).toBeNull();
					expect(result.stalled).toBe(true);
				}
			}
		}
		expect(maxWaited).toBe(WAIT_LIMIT_SECONDS);
		expect(visited.has(56)).toBe(true);
		expect(visited.has(57)).toBe(true);
		expect(visited.has(58)).toBe(true);
		expect(visited.has(59)).toBe(true);
		expect(visited.has(60)).toBe(true);
	});
});

import { describe, expect, it } from 'vitest';
import { startWait, WAIT_LIMIT_SECONDS } from './start-wait.js';

const at = (search: string) => new URL(`https://console.example.test/start${search}`);

/** Follows the refresh header from `search` until the page stops reloading. */
function reloads(stage: 'setting_up' | 'waiting', search = '') {
	let url = at(search);
	let count = 0;
	let seconds = 0;
	for (; count < 1000; count++) {
		const { refresh } = startWait(url, stage);
		if (!refresh) break;
		const [wait, target] = refresh.split(';url=');
		seconds += Number(wait);
		url = new URL(target!, url);
	}
	return { count, seconds, stalled: startWait(url, stage).stalled };
}

describe('/start reload bound', () => {
	it('reloads every 3 s while setting up, at most 20 times, then stalls', () => {
		expect(startWait(at(''), 'setting_up')).toEqual({
			refresh: '3;url=/start?waited=3',
			stalled: false,
			retry: '/start'
		});
		expect(reloads('setting_up')).toEqual({ count: 20, seconds: 60, stalled: true });
	});

	it('reloads every 10 s while waiting for checkout, at most 6 times, then stalls', () => {
		expect(startWait(at(''), 'waiting').refresh).toBe('10;url=/start?waited=10');
		expect(reloads('waiting')).toEqual({ count: 6, seconds: 60, stalled: true });
	});

	it('counts one minute across both stages, not one each', () => {
		let url = at('');
		let seconds = 0;
		// Ten seconds of setting up (4 reloads of 3 s), then the rest waiting.
		for (let i = 0; i < 4; i++) {
			const [wait, target] = startWait(url, 'setting_up').refresh!.split(';url=');
			seconds += Number(wait);
			url = new URL(target!, url);
		}
		for (let r = startWait(url, 'waiting').refresh; r; r = startWait(url, 'waiting').refresh) {
			const [wait, target] = r.split(';url=');
			seconds += Number(wait);
			url = new URL(target!, url);
		}
		expect(seconds).toBeLessThanOrEqual(WAIT_LIMIT_SECONDS);
		expect(startWait(url, 'waiting').stalled).toBe(true);
	});

	it('does not reload when the next reload would pass the minute', () => {
		expect(startWait(at('?waited=57'), 'waiting')).toMatchObject({ refresh: null, stalled: true });
		expect(startWait(at('?waited=57'), 'setting_up').refresh).toBe('3;url=/start?waited=60');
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
			expect(startWait(at(search), 'setting_up').refresh).toBe('3;url=/start?waited=3');
	});

	it('keeps the rest of the address', () => {
		expect(startWait(at('?plan=pro&bucket=photos&waited=6'), 'setting_up').refresh).toBe(
			'3;url=/start?plan=pro&bucket=photos&waited=9'
		);
		expect(startWait(at('?waited=3&waited=50'), 'waiting').refresh).toBe('10;url=/start?waited=13');
	});

	it('offers a retry that keeps the request but not the count', () => {
		expect(startWait(at('?plan=pro&bucket=photos&waited=60'), 'waiting').retry).toBe(
			'/start?plan=pro&bucket=photos'
		);
	});

	it('drops a form action key from the address it reloads and retries', () => {
		const wait = startWait(at('?/checkout=&plan=pro'), 'waiting');
		expect(wait.refresh).toBe('10;url=/start?plan=pro&waited=10');
		expect(wait.retry).toBe('/start?plan=pro');
	});

	it('never reloads or stalls a stage that is not waiting', () => {
		for (const stage of ['choose', 'billing', 'paid', 'checkout_return'])
			expect(startWait(at('?waited=60'), stage)).toEqual({
				refresh: null,
				stalled: false,
				retry: null
			});
	});
});

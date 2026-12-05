import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server.js';

it('returns members without billing access to their workspace', async () => {
	const apiFetch = vi.fn();
	const event = {
		locals: {
			mode: 'live',
			selfServe: { on: true },
			member: { state: 'active', role: 'member' },
			workspace: { features: { billing: false } },
			apiFetch
		}
	} as unknown as Parameters<typeof load>[0];
	await expect(load(event)).rejects.toMatchObject({ status: 303, location: '/' });
	expect(apiFetch).not.toHaveBeenCalled();
});

function paidLoad(search: string, stepAt: string) {
	const state = { capacity_status: 'paid', options: [], pricing: { extra_per_gb: 0.01 } };
	const apiFetch = vi.fn(async (input: RequestInfo | URL) =>
		Response.json(String(input).includes('first-put') ? { stored: false } : state)
	);
	return load({
		url: new URL(`https://console.example.test/start${search}`),
		cookies: { get: () => undefined },
		request: new Request('https://console.example.test/start'),
		platform: undefined,
		depends: vi.fn(),
		locals: {
			mode: 'live',
			selfServe: { on: true, webdavEndpoint: null },
			me: { user: { totp: false, passkeys: 0 }, session: { step_at: stepAt, level: 1 } },
			member: { id: 'ws_1', state: 'active' },
			workspace: { features: { billing: true } },
			apiFetch
		}
	} as unknown as Parameters<typeof load>[0]) as Promise<{ bucket: string; bucketHelp: string }>;
}

it('keeps the bucket name from the identity check and warns before a stale step', async () => {
	const stale = new Date(Date.now() - 11 * 60_000).toISOString();
	const data = await paidLoad('?bucket=team-photos', stale);
	expect(data.bucket).toBe('team-photos');
	expect(data.bucketHelp).toContain('confirm it’s you before it creates the key');
});

it('ignores an invalid kept name and skips the warning after a fresh step', async () => {
	const data = await paidLoad('?bucket=Not_Valid', new Date().toISOString());
	expect(data.bucket).toMatch(/^files-[0-9a-z]{6}$/);
	expect(data.bucketHelp).toContain('Lowercase letters');
	expect(data.bucketHelp).not.toContain('confirm it’s you');
});

describe('billing stage hold', () => {
	it.each([
		['paused', 'past_due', 'Your payment is overdue'],
		['awaiting_payment', 'incomplete', 'Waiting for your payment']
	])('explains a %s plan (%s)', async (capacity_status, status, title) => {
		const state = {
			capacity_status,
			status,
			checkout: false,
			plan: 'Standard',
			options: []
		};
		const data = (await load({
			url: new URL('https://console.example.test/start'),
			cookies: { get: () => undefined },
			request: new Request('https://console.example.test/start'),
			platform: undefined,
			depends: vi.fn(),
			locals: {
				mode: 'live',
				selfServe: { on: true, webdavEndpoint: null },
				member: { id: 'ws_1', state: 'active' },
				workspace: { features: { billing: true } },
				apiFetch: vi.fn(async () => Response.json({ ...state, pricing: { extra_per_gb: 0.01 } }))
			}
		} as unknown as Parameters<typeof load>[0])) as unknown as {
			stage: string;
			hold: { title: string } | null;
		};
		expect(data.stage).toBe('billing');
		expect(data.hold?.title).toBe(title);
	});
});

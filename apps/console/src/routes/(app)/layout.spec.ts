import { expect, it, vi } from 'vitest';
import { load } from './+layout.server.js';

it.each([
	{ selfServe: true, billing: true, canResumeSetup: true },
	{ selfServe: true, billing: false, canResumeSetup: false },
	{ selfServe: false, billing: true, canResumeSetup: false }
])(
	'exposes setup navigation only with self-serve and workspace billing ($selfServe, $billing)',
	async ({ selfServe, billing, canResumeSetup }) => {
		const get = vi.fn(async () => ({ id: 'ws_example' }));
		const locals = {
			mode: 'live',
			member: { state: 'active' },
			workspace: { features: { billing } },
			selfServe: { on: selfServe },
			api: { account: { get } }
		};

		const result = await load({ locals, route: { id: '/(app)/buckets' } } as unknown as Parameters<
			typeof load
		>[0]);

		expect(result).toMatchObject({ canResumeSetup });
		expect(get).toHaveBeenCalledTimes(1);
	}
);

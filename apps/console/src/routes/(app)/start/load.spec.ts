import { expect, it, vi } from 'vitest';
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

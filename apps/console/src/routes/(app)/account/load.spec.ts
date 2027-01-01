import { expect, it, vi } from 'vitest';
import { load } from './+page.server.js';

it.each(['GET', 'POST'])('uses the Account read token after a %s', async (method) => {
	const session = { level: 1 };
	const resolve = vi.fn().mockResolvedValue({ csrf: 'post-action-token', session, user: {} });
	const emptyList = vi.fn().mockResolvedValue({ data: [] });
	const event = {
		url: new URL('http://localhost/account'),
		request: new Request('http://localhost/account', { method }),
		locals: {
			account: {
				listSessions: emptyList,
				securityLog: emptyList,
				listPasskeys: emptyList,
				resolve
			},
			me: { csrf: 'request-token', session, user: {} }
		}
	} as unknown as Parameters<typeof load>[0];

	await expect(load(event)).resolves.toMatchObject({
		accountCsrf: method === 'POST' ? 'post-action-token' : 'request-token'
	});
	expect(resolve).toHaveBeenCalledTimes(method === 'POST' ? 1 : 0);
});

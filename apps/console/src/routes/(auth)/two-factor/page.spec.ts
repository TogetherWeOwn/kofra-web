import type { RequestEvent } from '@sveltejs/kit';
import { expect, it, vi } from 'vitest';
import { AccountClient } from '#lib/server/account/client.js';
import { createFakeAccount } from '#lib/server/account/fake.js';
import { readConfig } from '#lib/server/config.js';
import { makeHandle } from '#lib/server/handle.js';
import { actions, load } from './+page.server.js';

const destination = '/keys/new?bucket=backups';
const handle = makeHandle(() => readConfig({ CONSOLE_DATA: 'live-fake' }));

async function expiredPost(next: string, enhanced = false) {
	const url = new URL('http://localhost/two-factor?' + new URLSearchParams({ next }));
	const body = new URLSearchParams({ code: '123456' });
	const headers = new Headers({ 'content-length': String(body.toString().length) });
	if (enhanced) headers.set('x-sveltekit-action', 'true');
	const resolve = vi.fn(async () => new Response('page'));
	const response = await handle({
		event: {
			url,
			route: { id: '/(auth)/two-factor' },
			request: new Request(url, { method: 'POST', headers, body }),
			locals: {},
			getClientAddress: () => '127.0.0.1',
			cookies: { get: () => 'expired', delete: vi.fn(), serialize: () => '' }
		} as unknown as RequestEvent,
		resolve
	});
	expect(resolve).not.toHaveBeenCalled();
	return response;
}

it.each([
	[destination, destination],
	['https://other.example', '/'],
	['/two-factor?recovery=1', '/'],
	['/sign-in', '/']
])(
	'sends an expired two-factor POST back to sign-in with a safe destination (%s)',
	async (next, expected) => {
		const response = await expiredPost(next);
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe(
			'/sign-in?' + new URLSearchParams({ ended: '1', next: expected })
		);
	}
);

it('keeps the original query in the enhanced form redirect', async () => {
	const response = await expiredPost(destination, true);
	expect(await response.json()).toEqual({
		type: 'redirect',
		status: 303,
		location: '/sign-in?ended=1&next=%2Fkeys%2Fnew%3Fbucket%3Dbackups'
	});
});

it.each([
	[destination, destination],
	['//other.example', '/'],
	['/two-factor', '/'],
	['/keys/../two-factor/?next=%2Faccount', '/'],
	['/two%2Dfactor', '/'],
	['/bad%xx', '/'],
	['/sign-in?ended=1', '/'],
	['', '/']
])('continues a completed session to a safe destination (%s)', (next, location) => {
	const event = {
		url: new URL('http://localhost/two-factor?' + new URLSearchParams({ next })),
		locals: { account: {}, me: { needs: null } }
	} as unknown as Parameters<typeof load>[0];
	expect(() => load(event)).toThrow(expect.objectContaining({ status: 303, location }));
});

it('shows the challenge and returns to the destination after a valid code', async () => {
	const url = new URL('http://localhost/two-factor?' + new URLSearchParams({ next: destination }));
	const event = {
		url,
		request: new Request(url, { method: 'POST', body: new URLSearchParams({ code: '123456' }) }),
		getClientAddress: () => '127.0.0.1',
		cookies: { set: vi.fn() },
		locals: {}
	} as unknown as Parameters<typeof load>[0];
	const client = new AccountClient(createFakeAccount(), event);
	const answer = await client.loginPassword('mfa@example.com', 'correct horse battery staple');
	event.locals.account = client.withSession(answer.session.token);
	event.locals.me = await event.locals.account.resolve();
	expect(load(event)).toMatchObject({ totp: true, recovery: false, next: destination });
	await expect(actions.default!(event)).rejects.toMatchObject({
		status: 303,
		location: destination
	});
});

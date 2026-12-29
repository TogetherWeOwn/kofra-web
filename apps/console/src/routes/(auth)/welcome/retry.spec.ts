import { isRedirect, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { AccountClient } from '#lib/server/account/client.js';
import { createFakeAccount } from '#lib/server/account/fake.js';
import { actions as signInActions } from '../sign-in/+page.server.js';
import { actions as signOutActions } from '../sign-out/+page.server.js';
import { actions as welcomeActions, load as welcomeLoad } from './+page.server.js';
import Page from './+page.svelte';
import type { ActionData, PageData } from './$types';

vi.mock('$app/paths', () => ({ resolve: () => '/sign-out' }));

const ORIGIN = 'https://console.example';
const welcomeUrl = new URL('/welcome', ORIGIN);
const signInUrl = new URL('/sign-in', ORIGIN);
const signOutUrl = new URL('/sign-out', ORIGIN);
const login = { email: 'new@example.com', password: 'correct horse battery staple' };
const ownerLogin = { email: 'owner@example.com', password: 'correct horse battery staple' };

function cookiesFor(store: Map<string, string>) {
	return {
		get: (name: string) => store.get(name),
		set: (name: string, value: string) => void store.set(name, value),
		delete: (name: string) => void store.delete(name),
		serialize: () => ''
	} as unknown as Cookies;
}

async function harness() {
	const service = createFakeAccount();
	const keys: (string | null)[] = [];
	let lose: 'before' | 'after' | 'late' | undefined;
	let arrive = async () => {};
	let ignoreKeys = false;
	const upstream = {
		async fetch(req: Request) {
			if (!req.url.endsWith('/workspaces')) return service.fetch(req);
			keys.push(req.headers.get('Idempotency-Key'));
			if (ignoreKeys) req.headers.delete('Idempotency-Key');
			const losing = lose;
			lose = undefined;
			if (losing === 'before') throw new Error('The request was lost.');
			if (losing === 'late') {
				arrive = async () => void (await service.fetch(req));
				throw new Error('The console stopped waiting.');
			}
			const answer = await service.fetch(req);
			if (losing === 'after') throw new Error('The answer was lost.');
			return answer;
		}
	};
	const baseEvent = (url: URL, request: Request, cookies: Cookies) =>
		({ url, request, cookies, getClientAddress: () => '192.0.2.1' }) as unknown as RequestEvent;
	const guest = new AccountClient(
		upstream,
		baseEvent(signInUrl, new Request(signInUrl), cookiesFor(new Map()))
	);
	await guest.signup({ ...login, invite: 'inv-e2e', name: 'New Customer' });

	function browser(jar = new Map<string, string>()) {
		const cookies = cookiesFor(jar);
		let formKey: string | undefined;
		const sessionClient = () => {
			const token = jar.get('__Host-kofra_session');
			if (!token) throw new Error('Expected an active session cookie.');
			return guest.withSession(token);
		};
		return {
			jar,
			async signIn(creds = login, { plan }: { plan?: string } = {}) {
				if (plan) jar.set('__Host-kofra_plan', plan);
				const request = new Request(signInUrl, {
					method: 'POST',
					body: new URLSearchParams(creds)
				});
				const locals = { account: guest, selfServe: plan ? { on: true } : undefined };
				try {
					return await signInActions.default!({
						...baseEvent(signInUrl, request, cookies),
						locals
					} as unknown as Parameters<NonNullable<typeof signInActions.default>>[0]);
				} catch (err) {
					if (isRedirect(err)) return err.location;
					throw err;
				}
			},
			async signOut() {
				const request = new Request(signOutUrl, { method: 'POST' });
				const locals = { account: sessionClient() };
				try {
					return await signOutActions.default!({
						...baseEvent(signOutUrl, request, cookies),
						locals
					} as unknown as Parameters<NonNullable<typeof signOutActions.default>>[0]);
				} catch (err) {
					if (isRedirect(err)) return err.location;
					throw err;
				}
			},
			async show(form: ActionData = null) {
				const account = sessionClient();
				const input = {
					...baseEvent(welcomeUrl, new Request(welcomeUrl), cookies),
					locals: { account, me: await account.resolve() }
				};
				const data = (await welcomeLoad(
					input as unknown as Parameters<typeof welcomeLoad>[0]
				)) as PageData;
				const html = render(Page, { props: { data, form } }).body;
				formKey = /name="key" value="([^"]*)"/.exec(html)?.[1];
				return formKey;
			},
			async send(name = 'Photos') {
				const body = new URLSearchParams({
					name,
					...(formKey === undefined ? {} : { key: formKey })
				});
				const request = new Request(welcomeUrl, { method: 'POST', body });
				const locals = { account: sessionClient(), me: { user: { totp: false } } };
				try {
					return await welcomeActions.default!({
						...baseEvent(welcomeUrl, request, cookies),
						locals
					} as unknown as Parameters<NonNullable<typeof welcomeActions.default>>[0]);
				} catch (err) {
					if (isRedirect(err)) return err.location;
					throw err;
				}
			},
			workspaces: async () => (await sessionClient().resolve()).workspaces
		};
	}

	return {
		service,
		keys,
		loseNext: (when: NonNullable<typeof lose>) => (lose = when),
		arrive: () => arrive(),
		withoutKeySupport: () => (ignoreKeys = true),
		browser
	};
}

it('makes one workspace when a delayed /welcome save lands after afterSignIn', async () => {
	const h = await harness();
	const b = h.browser();
	expect(await b.signIn()).toBe('/');
	await b.show();

	const save = h.service.holdNextWorkspaceSave();
	const pending = b.send('Photos');
	await save.held;
	expect(await b.workspaces()).toEqual([]);

	expect(await b.signIn(login, { plan: 'starter' })).toBe('/start');
	save.release();
	expect(await pending).toBe('/welcome');

	const workspaces = await b.workspaces();
	expect(workspaces.map((ws) => ws.name)).toEqual(["New's workspace"]);
	expect(h.service.tenantsCreated()).toBe(1);
});

it('makes one workspace when sign-out happens between a delayed /welcome save and afterSignIn', async () => {
	const h = await harness();
	const b = h.browser();
	expect(await b.signIn()).toBe('/');
	await b.show();

	const save = h.service.holdNextWorkspaceSave();
	const pending = b.send('Photos');
	await save.held;
	expect(await b.signOut()).toBe('/sign-in');

	expect(await b.signIn(login, { plan: 'starter' })).toBe('/start');
	save.release();
	expect(await pending).toBe('/welcome');

	const workspaces = await b.workspaces();
	expect(workspaces.map((ws) => ws.name)).toEqual(["New's workspace"]);
	expect(h.service.tenantsCreated()).toBe(1);
});

it('makes one workspace across two browsers when saves overlap', async () => {
	const h1 = await harness();
	const b1 = h1.browser();
	const b2 = h1.browser();
	expect(await b1.signIn()).toBe('/');
	await b1.show();

	const save1 = h1.service.holdNextWorkspaceSave();
	const pending1 = b1.send('Photos');
	await save1.held;
	expect(await b2.signIn(login, { plan: 'starter' })).toBe('/start');
	save1.release();
	expect(await pending1).toBe('/welcome');

	expect((await b2.workspaces()).map((ws) => ws.name)).toEqual(["New's workspace"]);
	expect(h1.service.tenantsCreated()).toBe(1);

	const h2 = await harness();
	const first = h2.browser();
	const second = h2.browser();
	expect(await first.signIn()).toBe('/');
	expect(await second.signIn()).toBe('/');
	await first.show();
	await second.show();

	const save2 = h2.service.holdNextWorkspaceSave();
	const pending2 = first.send('Photos');
	await save2.held;
	expect(await second.send('Backups')).toBe('/welcome');
	save2.release();
	expect(await pending2).toBe('/welcome');

	expect((await first.workspaces()).map((ws) => ws.name)).toEqual(['Backups']);
	expect(h2.service.tenantsCreated()).toBe(1);
});

it('makes one workspace on lost answer, double submit, reload, and lost afterSignIn', async () => {
	const h = await harness();
	const b = h.browser();
	expect(await b.signIn()).toBe('/');
	await b.show();
	h.loseNext('after');
	expect(await b.send('Photos')).toMatchObject({ status: 503, data: { name: 'Photos' } });
	expect(await b.send('Photos')).toBe('/welcome');
	expect((await b.workspaces()).map((ws) => ws.name)).toEqual(['Photos']);
	expect(h.service.tenantsCreated()).toBe(1);

	const hSeen = await harness();
	const seen = hSeen.browser();
	expect(await seen.signIn()).toBe('/');
	await seen.show();
	expect(await seen.send('Photos')).toBe('/welcome');
	expect(await seen.send('Photos')).toBe('/welcome');
	expect((await seen.workspaces()).map((ws) => ws.name)).toEqual(['Photos']);
	expect(hSeen.service.tenantsCreated()).toBe(1);

	const hTwice = await harness();
	const twice = hTwice.browser();
	expect(await twice.signIn()).toBe('/');
	await twice.show();
	await Promise.all([twice.send('Photos'), twice.send('Photos')]);
	expect((await twice.workspaces()).map((ws) => ws.name)).toEqual(['Photos']);
	expect(hTwice.service.tenantsCreated()).toBe(1);

	const hReload = await harness();
	const reload = hReload.browser();
	expect(await reload.signIn()).toBe('/');
	await reload.show();
	hReload.loseNext('late');
	expect(await reload.send('Photos')).toMatchObject({ status: 503 });
	await reload.show();
	await hReload.arrive();
	expect(await reload.send('Photos')).toBe('/welcome');
	expect((await reload.workspaces()).map((ws) => ws.name)).toEqual(['Photos']);
	expect(hReload.service.tenantsCreated()).toBe(1);

	const hLateStart = await harness();
	const lateStart = hLateStart.browser();
	hLateStart.loseNext('late');
	expect(await lateStart.signIn(login, { plan: 'starter' })).toBe('/start');
	await lateStart.show();
	await hLateStart.arrive();
	expect(await lateStart.send('Photos')).toBe('/welcome');
	expect((await lateStart.workspaces()).map((ws) => ws.name)).toEqual(["New's workspace"]);
	expect(hLateStart.service.tenantsCreated()).toBe(1);

	const hSavedStart = await harness();
	const savedStart = hSavedStart.browser();
	hSavedStart.loseNext('after');
	expect(await savedStart.signIn(login, { plan: 'starter' })).toBe('/start');
	await expect(savedStart.show()).rejects.toMatchObject({ status: 303, location: '/' });
	expect((await savedStart.workspaces()).map((ws) => ws.name)).toEqual(["New's workspace"]);
	expect(hSavedStart.service.tenantsCreated()).toBe(1);
});

it('gives two people in one browser their own workspaces', async () => {
	const h = await harness();
	const temp = h.browser();
	expect(await temp.signIn(ownerLogin)).toBe('/');
	const [seeded] = await temp.workspaces();
	expect(h.service.closeWorkspace(seeded!.id)).toBe(true);
	expect(await temp.signOut()).toBe('/sign-in');

	const shared = h.browser();
	expect(await shared.signIn(login)).toBe('/');
	await shared.show();
	expect(await shared.send('Photos')).toBe('/welcome');
	const [ws1] = await shared.workspaces();
	expect(await shared.signOut()).toBe('/sign-in');

	expect(await shared.signIn(ownerLogin)).toBe('/');
	await shared.show();
	expect(await shared.send('Photos')).toBe('/welcome');
	const [ws2] = await shared.workspaces();

	expect(ws1!.name).toBe('Photos');
	expect(ws2!.name).toBe('Photos');
	expect(ws1!.id).not.toBe(ws2!.id);
	expect(await shared.signOut()).toBe('/sign-in');

	expect(await shared.signIn(login)).toBe('/');
	expect(await shared.workspaces()).toEqual([ws1]);
	expect(h.service.tenantsCreated()).toBe(2);
});

it('creates a workspace on an API that does not read the key', async () => {
	const h = await harness();
	h.withoutKeySupport();
	const b = h.browser();
	expect(await b.signIn()).toBe('/');
	await b.show();
	expect(await b.send('Photos')).toBe('/welcome');
	expect((await b.workspaces()).map((ws) => ws.name)).toEqual(['Photos']);
});

it('lets a new workspace be created after the first one is closed', async () => {
	const h = await harness();
	const b = h.browser();
	expect(await b.signIn()).toBe('/');
	await b.show();
	expect(await b.send('Photos')).toBe('/welcome');
	const [first] = await b.workspaces();
	expect(h.service.tenantsCreated()).toBe(1);

	expect(h.service.closeWorkspace(first!.id)).toBe(true);
	expect(await b.workspaces()).toEqual([]);

	await b.show();
	h.loseNext('after');
	expect(await b.send('Backups')).toMatchObject({ status: 503, data: { name: 'Backups' } });
	expect(await b.send('Backups')).toBe('/welcome');

	const workspaces = await b.workspaces();
	expect(workspaces).toHaveLength(1);
	expect(workspaces[0]!.name).toBe('Backups');
	expect(workspaces[0]!.id).not.toBe(first!.id);
	expect(h.service.tenantsCreated()).toBe(2);
});

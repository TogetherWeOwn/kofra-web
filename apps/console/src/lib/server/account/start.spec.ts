import { describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import type { AccountClient } from './client.js';
import { afterSignIn } from './start.js';

const answer = (state: 'signed_in' | 'second_step') => ({
	state,
	session: { token: 'tok', expires_at: '2030-01-01T00:00:00Z' }
});

const makeCookies = (saved?: string) => {
	const set = vi.fn();
	const del = vi.fn();
	return {
		set,
		del,
		cookies: { get: () => saved, set, delete: del } as unknown as Cookies
	};
};

function client(me: { needs: string | null; workspaces: unknown[] } | Error, createError?: Error) {
	const session = {
		resolve: vi.fn(async () => {
			if (me instanceof Error) throw me;
			return { ...me, user: { name: 'Ada Lovelace' } };
		}),
		createWorkspace: vi.fn(async () => {
			if (createError) throw createError;
			return {};
		})
	};
	return {
		session,
		client: { withSession: vi.fn(() => session) } as unknown as AccountClient
	};
}

describe('afterSignIn', () => {
	it('creates the first workspace and goes to /start', async () => {
		const c = client({ needs: 'workspace', workspaces: [] });
		const jar = makeCookies();
		expect(await afterSignIn(c.client, answer('signed_in'), jar.cookies)).toBe('/start');
		expect(c.session.createWorkspace).toHaveBeenCalledExactlyOnceWith(
			"Ada's workspace",
			'first-workspace'
		);
		expect(jar.set).toHaveBeenCalledOnce();
		expect(jar.del).toHaveBeenCalledOnce();
	});

	it('always sends first-workspace even when an earlier cookie holds another key', async () => {
		const c = client({ needs: 'workspace', workspaces: [] });
		const jar = makeCookies('11111111-1111-1111-1111-111111111111');
		expect(await afterSignIn(c.client, answer('signed_in'), jar.cookies)).toBe('/start');
		expect(c.session.createWorkspace).toHaveBeenCalledExactlyOnceWith(
			"Ada's workspace",
			'first-workspace'
		);
		expect(jar.set).toHaveBeenCalledWith(
			'__Host-kofra_new_workspace',
			'first-workspace',
			expect.any(Object)
		);
		expect(jar.del).toHaveBeenCalledOnce();
	});

	it('keeps an existing workspace', async () => {
		const c = client({ needs: null, workspaces: [{}] });
		expect(await afterSignIn(c.client, answer('signed_in'), makeCookies().cookies)).toBe('/start');
		expect(c.session.createWorkspace).not.toHaveBeenCalled();
	});

	it('asks for the second factor first', async () => {
		const c = client({ needs: null, workspaces: [] });
		expect(await afterSignIn(c.client, answer('second_step'), makeCookies().cookies)).toBe(
			'/two-factor?next=%2Fstart'
		);
		expect(c.session.resolve).not.toHaveBeenCalled();
	});

	it('still goes to /start when the session cannot be resolved', async () => {
		const c = client(new Error('down'));
		expect(await afterSignIn(c.client, answer('signed_in'), makeCookies().cookies)).toBe('/start');
	});

	it('still goes to /start and keeps the first-workspace key when creation fails', async () => {
		const c = client({ needs: 'workspace', workspaces: [] }, new Error('down'));
		const jar = makeCookies();
		expect(await afterSignIn(c.client, answer('signed_in'), jar.cookies)).toBe('/start');
		expect(c.session.createWorkspace).toHaveBeenCalledExactlyOnceWith(
			"Ada's workspace",
			'first-workspace'
		);
		expect(jar.set).toHaveBeenCalledWith(
			'__Host-kofra_new_workspace',
			'first-workspace',
			expect.any(Object)
		);
		expect(jar.del).not.toHaveBeenCalled();
	});
});

import { describe, expect, it, vi } from 'vitest';
import type { AccountClient } from './client.js';
import { afterSignIn } from './start.js';

const answer = (state: 'signed_in' | 'second_step') => ({
	state,
	session: { token: 'tok', expires_at: '2030-01-01T00:00:00Z' }
});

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
		expect(await afterSignIn(c.client, answer('signed_in'))).toBe('/start');
		expect(c.session.createWorkspace).toHaveBeenCalledExactlyOnceWith(
			"Ada's workspace",
			'first-workspace'
		);
	});

	it('keeps an existing workspace', async () => {
		const c = client({ needs: null, workspaces: [{}] });
		expect(await afterSignIn(c.client, answer('signed_in'))).toBe('/start');
		expect(c.session.createWorkspace).not.toHaveBeenCalled();
	});

	it('asks for the second factor first', async () => {
		const c = client({ needs: null, workspaces: [] });
		expect(await afterSignIn(c.client, answer('second_step'))).toBe('/two-factor?next=%2Fstart');
		expect(c.session.resolve).not.toHaveBeenCalled();
	});

	it('still goes to /start when the session cannot be resolved', async () => {
		const c = client(new Error('down'));
		expect(await afterSignIn(c.client, answer('signed_in'))).toBe('/start');
	});

	it('still goes to /start when workspace creation fails', async () => {
		const c = client({ needs: 'workspace', workspaces: [] }, new Error('down'));
		expect(await afterSignIn(c.client, answer('signed_in'))).toBe('/start');
		expect(c.session.createWorkspace).toHaveBeenCalledExactlyOnceWith(
			"Ada's workspace",
			'first-workspace'
		);
	});
});

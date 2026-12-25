import type { Cookies } from '@sveltejs/kit';
import type { AccountClient } from './client.js';
import { defaultWorkspaceName } from '../self-serve.js';
import type { SignInAnswer } from './types.js';
import { forgetWorkspaceKey, workspaceKey } from './workspace-key.js';

const START_PATH = '/start';

export async function afterSignIn(
	client: AccountClient,
	answer: SignInAnswer,
	cookies: Cookies
): Promise<string> {
	if (answer.state !== 'signed_in')
		return `/two-factor?${new URLSearchParams({ next: START_PATH })}`;
	try {
		const session = client.withSession(answer.session.token);
		const me = await session.resolve();
		if (me.needs === 'workspace' && me.workspaces.length === 0) {
			// A fixed key: two sign-ins at once share it. When this fails, /welcome sends it again.
			const key = workspaceKey(cookies, undefined, 'first-workspace');
			await session.createWorkspace(defaultWorkspaceName(me.user.name), key);
			forgetWorkspaceKey(cookies);
		}
	} catch {}
	return START_PATH;
}

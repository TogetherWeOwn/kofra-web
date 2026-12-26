import { FIRST_WORKSPACE_KEY, type AccountClient } from './client.js';
import { defaultWorkspaceName } from '../self-serve.js';
import type { SignInAnswer } from './types.js';

const START_PATH = '/start';

export async function afterSignIn(client: AccountClient, answer: SignInAnswer): Promise<string> {
	if (answer.state !== 'signed_in')
		return `/two-factor?${new URLSearchParams({ next: START_PATH })}`;
	try {
		const session = client.withSession(answer.session.token);
		const me = await session.resolve();
		if (me.needs === 'workspace' && me.workspaces.length === 0)
			await session.createWorkspace(defaultWorkspaceName(me.user.name), FIRST_WORKSPACE_KEY);
	} catch {}
	return START_PATH;
}

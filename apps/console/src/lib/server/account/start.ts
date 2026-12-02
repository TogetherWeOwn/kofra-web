// The self-serve path after a password sign-in: open the new person's workspace and go to
// /start (plan, payment, first bucket), instead of the welcome pages.
import type { AccountClient } from './client.js';
import { defaultWorkspaceName } from '../self-serve.js';
import type { SignInAnswer } from './types.js';

const START_PATH = '/start';

/**
 * Where to go after `answer`. A second factor comes first and then leads to /start. A missing
 * workspace is created with the name the welcome page suggests; if that fails, /start's own
 * stage rules send the person to the welcome page, so nothing is lost.
 */
export async function afterSignIn(client: AccountClient, answer: SignInAnswer): Promise<string> {
	if (answer.state !== 'signed_in')
		return `/two-factor?${new URLSearchParams({ next: START_PATH })}`;
	try {
		const session = client.withSession(answer.session.token);
		const me = await session.resolve();
		if (me.needs === 'workspace' && me.workspaces.length === 0)
			await session.createWorkspace(defaultWorkspaceName(me.user.name));
	} catch {
		// The welcome page covers it.
	}
	return START_PATH;
}

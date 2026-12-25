import type { Cookies } from '@sveltejs/kit';

const COOKIE = '__Host-kofra_new_workspace';
const options = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

// The rule of kofra-api for an Idempotency-Key. It refuses any other key.
const usable = (key: string | undefined) =>
	key && /^[\x21-\x7e]{1,255}$/.test(key) ? key : undefined;

/**
 * The key of the workspace being created: the one the form `sent`, else the one an earlier try
 * left in the cookie, else `fresh`. The cookie carries it over a lost answer, when the form is gone.
 */
export function workspaceKey(
	cookies: Cookies,
	sent?: string,
	fresh: string = crypto.randomUUID()
): string {
	const key = usable(sent) ?? usable(cookies.get(COOKIE)) ?? fresh;
	cookies.set(COOKIE, key, { ...options, maxAge: 3600 });
	return key;
}

/** The workspace is there, so the next form is for another one. */
export const forgetWorkspaceKey = (cookies: Cookies) => cookies.delete(COOKIE, options);

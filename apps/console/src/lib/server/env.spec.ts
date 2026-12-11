import { isHttpError } from '@sveltejs/kit';
import { expect, it } from 'vitest';
import { publishedLegalVersion } from './env.js';

it.each([
	[
		'a site release without the version route',
		() => new Response('Not found', { status: 404 }),
		null
	],
	['no published version', () => new Response(null, { status: 204 }), null],
	['a published version', () => Response.json({ version: '2026-11-01' }), '2026-11-01']
])('reads the legal version from %s', async (_, answer, version) => {
	const settings = { SIGNUP_LEGAL_READY: 'true', LEGAL_SITE: { fetch: async () => answer() } };
	expect(await publishedLegalVersion('live', settings)).toBe(version);
});

it.each([
	['a server error', async () => new Response('down', { status: 500 })],
	[
		'an unreachable site',
		async (): Promise<Response> => {
			throw new TypeError('fetch failed');
		}
	]
])('keeps sign-up closed on %s', async (_, fetch) => {
	const settings = { SIGNUP_LEGAL_READY: 'true', LEGAL_SITE: { fetch } };
	await expect(publishedLegalVersion('live', settings)).rejects.toSatisfy(
		(e) => isHttpError(e) && e.status === 503
	);
});

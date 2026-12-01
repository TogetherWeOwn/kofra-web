import { json } from '@sveltejs/kit';
import { legalConfig } from '#lib/server/legal-env.js';

export const prerender = false;
export function GET() {
	const config = legalConfig();
	const headers = { 'cache-control': 'no-store' };
	return config
		? json({ version: config.LEGAL_EFFECTIVE_DATE }, { headers })
		: new Response(null, { status: 204, headers });
}

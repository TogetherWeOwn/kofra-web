import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) =>
	new Response(null, {
		status: locals.member ? (locals.member.state === 'active' ? 204 : 202) : 404,
		headers: { 'cache-control': 'private, no-store' }
	});

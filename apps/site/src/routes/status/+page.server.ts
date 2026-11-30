import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { readStatus } from '#lib/service-status.js';
import { STATUS_LIVE } from '#lib/site.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = ({ setHeaders }) => {
	if (!STATUS_LIVE) error(404);

	setHeaders({ 'cache-control': 'no-store' });
	return {
		update: readStatus((env as Env & { KOFRA_SERVICE_STATUS?: string }).KOFRA_SERVICE_STATUS)
	};
};

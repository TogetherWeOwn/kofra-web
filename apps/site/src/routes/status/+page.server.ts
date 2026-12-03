import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import type { PlansService } from '#lib/server/plans.js';
import { loadProofReport } from '#lib/server/proof.js';
import { readStatus } from '#lib/service-status.js';
import { STATUS_LIVE } from '#lib/site.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

type StatusEnv = Env & { KOFRA_SERVICE_STATUS?: string; METRICS?: PlansService };

export const load: PageServerLoad = async ({ setHeaders }) => {
	if (!STATUS_LIVE) error(404);

	setHeaders({ 'cache-control': 'no-store' });
	const vars = env as StatusEnv;
	return {
		update: readStatus(vars.KOFRA_SERVICE_STATUS),
		// "Built on Kofra" figures, only when the release binds the API (METRICS).
		proof: await loadProofReport(vars.METRICS)
	};
};

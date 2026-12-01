import { error } from '@sveltejs/kit';
import { legalDocument } from '#lib/pages/legal.js';
import { legalMetadata } from '#lib/registry.js';
import { requireLegalConfig } from '#lib/server/legal.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = ({ params }) => {
	const config = requireLegalConfig();
	const page = legalDocument(params.document, config);
	if (!page) error(404, 'Not found');
	return { page, entry: legalMetadata(page, config.LEGAL_EFFECTIVE_DATE) };
};

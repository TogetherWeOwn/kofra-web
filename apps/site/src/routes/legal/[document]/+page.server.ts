import { error } from '@sveltejs/kit';
import { legalDocument } from '#lib/pages/legal.js';
import { legalMetadata } from '#lib/registry.js';
import { legalConfig } from '#lib/server/legal-env.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = ({ params }) => {
	const page = legalDocument(params.document, legalConfig());
	if (!page) error(404, 'Not found');
	return { page, entry: legalMetadata(page) };
};

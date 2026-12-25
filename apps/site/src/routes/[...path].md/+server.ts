import { error } from '@sveltejs/kit';
import { PAGES, twinDocument, twinPath } from '#lib/registry.js';

export const prerender = true;

const byTwin = new Map(PAGES.map((p) => [twinPath(p.path), p]));

export function entries() {
	return PAGES.map((p) => ({ path: twinPath(p.path).slice(1, -'.md'.length) }));
}

export function GET({ params }: { params: { path: string } }) {
	const entry = byTwin.get(`/${params.path}.md`);
	if (!entry) error(404, 'Not found');
	return new Response(twinDocument(entry), {
		headers: { 'content-type': 'text/markdown; charset=utf-8' }
	});
}

import { error } from '@sveltejs/kit';
import { MIGRATION_PROVIDERS, migrationGuide } from '#lib/pages/migrate.js';
import type { EntryGenerator, PageServerLoad } from './$types';

export const entries: EntryGenerator = () =>
	MIGRATION_PROVIDERS.map(({ slug }) => ({ provider: slug }));

export const load: PageServerLoad = ({ params }) => {
	const provider = MIGRATION_PROVIDERS.find(({ slug }) => slug === params.provider);
	if (!provider) error(404, 'Guide not found');
	return migrationGuide(provider);
};

import { defineParams } from '@sveltejs/kit/params';
import { RESULTS } from './lib/pages/waitlist.ts';

export const params = defineParams({
	waitlistResult: (param) => (Object.hasOwn(RESULTS, param) ? param : undefined),
	migrationProvider: (param) => (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(param) ? param : undefined)
});

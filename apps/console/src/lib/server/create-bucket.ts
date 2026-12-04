import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { actionFailed } from '#lib/server/api.js';

export async function createBucket({ locals, request }: { locals: App.Locals; request: Request }) {
	if (locals.member?.state === 'setting_up') redirect(303, resolve('/(app)'));
	const form = await request.formData();
	const name = String(form.get('name') ?? '').trim();
	let created: string;
	try {
		created = (await locals.api.buckets.create({ body: { name } })).name;
	} catch (err) {
		return actionFailed(err, { name });
	}
	redirect(303, `${resolve('/(app)/buckets/[bucket]', { bucket: created })}?created=1`);
}

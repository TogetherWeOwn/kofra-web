import { error, redirect } from '@sveltejs/kit';
import { bucketDeleteHref } from '#lib/links.js';
import { FileError } from '#lib/server/files.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	redirect(303, bucketDeleteHref(params.bucket));
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const files = locals.files;
		if (!files.stopOpenUploads) error(404, { message: 'Not found.' });
		const form = await request.formData();
		if (form.get('confirm') !== 'yes')
			error(400, { message: 'Tick the box to confirm.', hint: 'Go back to the delete page.' });
		try {
			const r = await files.stopOpenUploads(params.bucket, String(form.get('token') ?? ''));
			if (r.unreachable)
				error(409, {
					message: `${r.unreachable} unfinished upload${r.unreachable === 1 ? ' has a name' : 's have names'} the console cannot address.`,
					hint: 'Stop them with an S3 tool (for example: aws s3api abort-multipart-upload).'
				});
			if (r.failed)
				error(502, {
					message: `${r.stopped} unfinished upload${r.stopped === 1 ? ' was' : 's were'} stopped; ${r.failed} could not be.`,
					hint: 'Open the delete page again to stop the rest.'
				});
		} catch (err) {
			if (err instanceof FileError) error(err.status, { message: err.message, hint: err.hint });
			throw err;
		}
		redirect(303, bucketDeleteHref(params.bucket));
	}
};

import { error } from '@sveltejs/kit';
import { KofraError } from '@kofra/api';
import { validKey } from '#lib/paths.js';
import { describe } from '#lib/server/api.js';
import { FileError } from '#lib/server/files.js';
import type { RequestHandler } from './$types';

/** The name twice: plain ASCII for old clients, UTF-8 (RFC 8187) for the rest. */
function attachment(key: string): string {
	const name = key.slice(key.lastIndexOf('/') + 1);
	const ascii = name.replace(/[^\x20-\x7e]|["\\%]/g, '_');
	const utf8 = encodeURIComponent(name.toWellFormed()).replace(
		/['()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
	);
	return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

const KEPT = [
	'content-length',
	'content-range',
	'content-encoding',
	'accept-ranges',
	'etag',
	'last-modified'
];

export const GET: RequestHandler = async ({ locals, params, url, request }) => {
	const key = url.searchParams.get('key') ?? '';
	if (!validKey(key)) error(400, { message: 'That file name is not valid.' });
	if (locals.files.download) {
		try {
			const file = await locals.files.download(params.bucket, key, request.headers);
			// The bytes belong to a customer and are served from the console's own address, so they are
			// saved and never shown or run there, whatever type they were stored with.
			const headers = new Headers({
				'content-type': 'application/octet-stream',
				'content-disposition': attachment(key),
				'cache-control': 'private, no-store'
			});
			for (const name of KEPT) {
				const value = file.headers.get(name);
				if (value !== null) headers.set(name, value);
			}
			return new Response(file.body, { status: file.status, headers });
		} catch (err) {
			if (err instanceof FileError) error(err.status, { message: err.message, hint: err.hint });
			throw err;
		}
	}
	let target: string;
	try {
		const p = await locals.api.objects.presign({
			body: { bucket: params.bucket, key, method: 'GET', expires_in_seconds: 300 }
		});
		target = p.url;
	} catch (err) {
		if (err instanceof KofraError) error(err.status, describe(err));
		throw err;
	}
	return new Response(null, {
		status: 303,
		headers: { location: target, 'cache-control': 'no-store' }
	});
};

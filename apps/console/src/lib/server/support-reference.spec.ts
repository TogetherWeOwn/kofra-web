import { Kofra } from '@kofra/api';
import { isHttpError, type RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { actionFailed, loadFailed } from './api.js';
import { refused } from './account/actions.js';
import { AccountClient } from './account/client.js';
import { responseReference, sdkErrorResponse } from './support-reference.js';

const s3Id = 'a3fbc19d0e8945ae';
const ray = 'd1a291ca0074d12f-FRA';
const kofraId = 'req_38df40998f5a45f7bb41f1bb';

function problem(headers?: HeadersInit, status = 404) {
	return Response.json(
		{ status, code: 'bucket_not_found', detail: 'There is no such bucket.', request_id: kofraId },
		{ status, headers }
	);
}

describe('console support references', () => {
	it('uses the S3 ID before the Ray ID and rejects invalid or combined values', () => {
		expect(responseReference(new Headers({ 'x-amz-request-id': s3Id, 'cf-ray': ray }))).toBe(s3Id);
		expect(responseReference(new Headers({ 'x-amz-request-id': 'a, b', 'cf-ray': ray }))).toBe(ray);
		expect(
			responseReference(new Headers({ 'x-amz-request-id': 'a'.repeat(65), 'cf-ray': '<bad>' }))
		).toBeUndefined();
	});

	it('shows each failed SDK response in its own page or form error', async () => {
		const api = new Kofra({
			token: 'test',
			fetch: async (url) =>
				sdkErrorResponse(
					String(url).endsWith('/missing-bucket')
						? problem({ 'x-amz-request-id': s3Id })
						: new Response('<html>Gateway error</html>', {
								status: 502,
								headers: { 'cf-ray': ray }
							})
				)
		});
		const [pageError, formError] = await Promise.all([
			api.buckets
				.get({ bucket: 'missing-bucket' })
				.catch(loadFailed)
				.catch((err: unknown) => err),
			api.buckets.create({ body: { name: 'another-bucket' } }).catch((err) => actionFailed(err))
		]);
		expect(isHttpError(pageError, 404) && pageError.body).toMatchObject({
			message: 'There is no such bucket.',
			requestId: s3Id
		});
		expect(formError).toMatchObject({ data: { problem: { requestId: ray } } });
	});

	it('keeps the existing Kofra ID and uses the final failed attempt after a retry', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(problem({ 'cf-ray': ray, 'retry-after': '0' }, 503))
			.mockResolvedValueOnce(problem());
		const api = new Kofra({
			token: 'test',
			fetch: async () => sdkErrorResponse(await fetch())
		});
		await expect(api.buckets.get({ bucket: 'missing-bucket' })).rejects.toMatchObject({
			status: 404,
			requestId: kofraId
		});
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('shows a reference on an account API refusal without changing the user-facing message', async () => {
		const event = {
			request: new Request('https://console.example/reset/new'),
			getClientAddress: () => '192.0.2.1'
		} as RequestEvent;
		const account = new AccountClient(
			{
				fetch: async () =>
					Response.json(
						{ code: 'token_invalid', detail: 'Example internal detail.' },
						{ status: 400, headers: { 'kofra-request-id': kofraId } }
					)
			},
			event
		);
		const result = await account
			.checkReset('invalid-fixture')
			.catch((err: unknown) => refused(err, '/reset/new', {}));
		expect(result).toMatchObject({
			status: 400,
			data: {
				problem: { message: 'This link has expired or was already used.', requestId: kofraId }
			}
		});
	});
});

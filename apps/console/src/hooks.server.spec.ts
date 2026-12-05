import type { RequestEvent } from '@sveltejs/kit';
import { expect, it, vi } from 'vitest';
import { handle, handleError } from './hooks.server';

const { writeDataPoint } = vi.hoisted(() => ({ writeDataPoint: vi.fn() }));
vi.mock('#lib/server/env.js', () => ({
	config: vi.fn(),
	webAnalyticsToken: vi.fn(),
	workerErrors: () => ({ writeDataPoint })
}));
vi.mock('#lib/server/handle.js', () => ({
	makeHandle: () => (input: { event: RequestEvent; resolve: (event: RequestEvent) => Response }) =>
		input.resolve(input.event)
}));

const route = { id: '/(auth)/verify' };
const url = new URL('https://console.example.test/verify?token=synthetic-token');
const event = {
	url,
	route,
	locals: {},
	request: new Request(url, {
		headers: { referer: 'https://storage.example.test/object?X-Amz-Signature=synthetic-signature' }
	})
} as RequestEvent;

it('logs only the route and status when the request and its error carry credentials', () => {
	const signedUrl = 'https://storage.example.test/object?X-Amz-Signature=synthetic-signature';
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		handleError({ kind: 'unknown', event, error: new Error(`${url.href} ${signedUrl}`) });
		expect(log).toHaveBeenCalledExactlyOnceWith({
			event: 'request_failed',
			requestId: expect.any(String),
			route: route.id,
			status: 500
		});
	} finally {
		log.mockRestore();
	}
});

it('counts errors without writing the request URL or response body to Analytics Engine', async () => {
	const input = {
		event,
		resolve: async () => new Response('synthetic response credential', { status: 401 })
	};
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	try {
		const response = await handle(input);
		expect(response.status).toBe(401);
		expect(response.bodyUsed).toBe(false);
		expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith({ blobs: [route.id], doubles: [401] });
		expect(log).toHaveBeenCalledExactlyOnceWith({
			msg: 'request',
			requestId: event.locals.requestId,
			cfRay: null,
			route: route.id,
			status: 401,
			durationMs: expect.any(Number)
		});
	} finally {
		log.mockRestore();
	}
});

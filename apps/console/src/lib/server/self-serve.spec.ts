import type { Cookies } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import {
	BUCKET_NAME,
	chosenPlan,
	defaultWorkspaceName,
	firstBucketName,
	firstUploadKey,
	markStart,
	PLAN_COOKIE,
	planId,
	readSelfServe,
	setPlan,
	START_COOKIE,
	startMarked,
	taxRegion
} from './self-serve.js';

describe('readSelfServe', () => {
	it('is off unless SELF_SERVE is exactly on', () => {
		expect(readSelfServe({}).on).toBe(false);
		expect(readSelfServe({ SELF_SERVE: 'off' }).on).toBe(false);
		expect(readSelfServe({ SELF_SERVE: 'true' }).on).toBe(false);
		expect(readSelfServe({ SELF_SERVE: 'on' }).on).toBe(true);
	});

	it('keeps a well-formed Turnstile site key only', () => {
		expect(readSelfServe({ TURNSTILE_SITE_KEY: '0x4AAAAAAAexampleKey' }).turnstileSiteKey).toBe(
			'0x4AAAAAAAexampleKey'
		);
		expect(readSelfServe({ TURNSTILE_SITE_KEY: 'short' }).turnstileSiteKey).toBeNull();
		expect(
			readSelfServe({ TURNSTILE_SITE_KEY: '<script>alert(1)</script>' }).turnstileSiteKey
		).toBe(null);
	});

	it('keeps an https WebDAV endpoint without credentials', () => {
		expect(readSelfServe({ WEBDAV_ENDPOINT: 'https://dav.example.test/' }).webdavEndpoint).toBe(
			'https://dav.example.test'
		);
		expect(readSelfServe({ WEBDAV_ENDPOINT: 'http://dav.example.test' }).webdavEndpoint).toBeNull();
		expect(
			readSelfServe({ WEBDAV_ENDPOINT: 'https://u:p@dav.example.test' }).webdavEndpoint
		).toBeNull();
		expect(readSelfServe({ WEBDAV_ENDPOINT: 'not a url' }).webdavEndpoint).toBeNull();
	});
});

describe('the plan cookie', () => {
	const jar = () => {
		const values = new Map<string, string>();
		const calls: { name: string; options: Record<string, unknown> }[] = [];
		return {
			calls,
			get: (name: string) => values.get(name),
			set: (name: string, value: string, options: Record<string, unknown>) => {
				values.set(name, value);
				calls.push({ name, options });
			},
			delete: (name: string, options: Record<string, unknown>) => {
				values.delete(name);
				calls.push({ name, options });
			}
		};
	};

	it('accepts catalogue-shaped plan ids only', () => {
		expect(planId('storage')).toBe('storage');
		expect(planId('capacity_12m')).toBe('capacity_12m');
		expect(planId('Storage')).toBeNull();
		expect(planId('a'.repeat(41))).toBeNull();
		expect(planId('x;y')).toBeNull();
		expect(planId(undefined)).toBeNull();
	});

	it('is a host-only, HttpOnly, Secure, Lax cookie for one day', () => {
		const cookies = jar();
		setPlan(cookies as never, 'storage');
		expect(cookies.calls[0]).toEqual({
			name: PLAN_COOKIE,
			options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 86_400 }
		});
		expect(chosenPlan(cookies as never)).toBe('storage');
		markStart(cookies as never);
		expect(cookies.calls[1]).toEqual({
			name: START_COOKIE,
			options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 86_400 }
		});
		expect(startMarked(cookies as never)).toBe(true);
	});
});

describe('the first-upload idempotency key', () => {
	it('is stable per workspace and bucket', () => {
		expect(firstUploadKey('ws_1', 'files-ab12cd')).toBe('first-upload:ws_1:files-ab12cd');
		expect(firstUploadKey('ws_1', 'files-ab12cd')).toBe(firstUploadKey('ws_1', 'files-ab12cd'));
		expect(firstUploadKey('ws_2', 'files-ab12cd')).not.toBe(firstUploadKey('ws_1', 'files-ab12cd'));
	});
});

describe('defaults', () => {
	it('names the workspace after the first name', () => {
		expect(defaultWorkspaceName('Ada Lovelace')).toBe("Ada's workspace");
		expect(defaultWorkspaceName('  ')).toBe("My's workspace");
	});

	it('preselects the billing region from the country', () => {
		expect(taxRegion('DE')).toBe('EU');
		expect(taxRegion('GB')).toBe('UK');
		expect(taxRegion('US')).toBe('other');
		expect(taxRegion('CH')).toBe('other');
		expect(taxRegion(undefined)).toBe('other');
	});

	it('suggests the same valid bucket name for a workspace on every visit', async () => {
		const name = await firstBucketName('ws_example');
		expect(name).toMatch(/^files-[0-9a-z]{6}$/);
		expect(BUCKET_NAME.test(name)).toBe(true);
		expect(await firstBucketName('ws_example')).toBe(name);
		expect(await firstBucketName('ws_other')).not.toBe(name);
	});
});

const bucketJar = (values = new Map<string, string>()) =>
	({
		getAll: () => Array.from(values, ([name, value]) => ({ name, value })),
		set: (name: string, value: string) => values.set(name, value),
		delete: (name: string) => values.delete(name)
	}) as unknown as Cookies;

function deliverBucketReplies(...responses: Cookies[]) {
	const cookies = bucketJar();
	for (const response of responses)
		for (const { name, value } of response.getAll()) cookies.set(name, value, { path: '/' });
	return cookies;
}

describe.each(['older', 'newer'] as const)('with the %s bucket response delivered last', (last) => {
	it.for([
		{
			scenario: 'different Workers with counters (1,1)',
			firstSequence: 1,
			elapsed: 0,
			expected: null
		},
		{
			scenario: 'different Workers with counters (9,1)',
			firstSequence: 9,
			elapsed: 0,
			expected: null
		},
		{
			scenario: 'different Workers one millisecond apart',
			firstSequence: 9,
			elapsed: 1,
			expected: 'alpha-new'
		},
		{
			scenario: 'the same Worker with counters (1,2)',
			firstSequence: 1,
			elapsed: 0,
			sameWorker: true,
			expected: 'alpha-new'
		}
	])(
		'recovers $expected for $scenario',
		async ({ firstSequence, elapsed, sameWorker, expected }, { onTestFinished }) => {
			const now = Date.UTC(2026, 11, 5, 12);
			vi.useFakeTimers({ now, toFake: ['Date'] });
			vi.spyOn(crypto, 'randomUUID')
				.mockReturnValueOnce('ffffffff-ffff-4fff-bfff-ffffffffffff')
				.mockReturnValueOnce('00000000-0000-4000-8000-000000000000');
			onTestFinished(() => {
				vi.useRealTimers();
				vi.restoreAllMocks();
			});
			vi.resetModules();
			const first = await import('./self-serve.js');
			for (let i = 1; i < firstSequence; i++) first.bucketSubmission();
			const older = first.bucketSubmission();
			if (!sameWorker) vi.resetModules();
			const second = await import('./self-serve.js');
			vi.setSystemTime(now + elapsed);
			const newer = second.bucketSubmission();
			const olderCookies = bucketJar();
			const newerCookies = bucketJar();
			(await first.bucketRecovery(olderCookies, 'ws_1')).save(older, 'zebra-old');
			(await second.bucketRecovery(newerCookies, 'ws_1')).save(newer, 'alpha-new');
			const cookies =
				last === 'older'
					? deliverBucketReplies(newerCookies, olderCookies)
					: deliverBucketReplies(olderCookies, newerCookies);
			const recovered = await second.bucketRecovery(cookies, 'ws_1');
			expect(recovered.bucket).toBe(expected);
			recovered.prune();
			expect((await second.bucketRecovery(cookies, 'ws_1')).bucket).toBe(expected);
		}
	);
});

it.for(['blocked', 'successful'] as const)(
	'prefers same-millisecond success across Workers with the %s response delivered last',
	async (last, { onTestFinished }) => {
		const fixedNow = Date.UTC(2026, 11, 5, 12);
		vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
		// In the original ordering, these two Worker IDs put the earlier request first on reload.
		vi.spyOn(crypto, 'randomUUID')
			.mockReturnValueOnce('ffffffff-ffff-4fff-bfff-ffffffffffff')
			.mockReturnValueOnce('00000000-0000-4000-8000-000000000000');
		onTestFinished(() => {
			vi.restoreAllMocks();
		});
		vi.resetModules();
		const first = await import('./self-serve.js');
		const blocked = first.bucketSubmission();
		vi.resetModules();
		const second = await import('./self-serve.js');
		const successful = second.bucketSubmission();
		const blockedCookies = bucketJar();
		const successfulCookies = bucketJar();
		(await first.bucketRecovery(blockedCookies, 'ws_1')).save(blocked, 'blocked-choice');
		(await second.bucketRecovery(successfulCookies, 'ws_1')).complete(successful);
		const cookies =
			last === 'blocked'
				? deliverBucketReplies(successfulCookies, blockedCookies)
				: deliverBucketReplies(blockedCookies, successfulCookies);
		const recovered = await second.bucketRecovery(cookies, 'ws_1');
		expect(recovered.bucket).toBeNull();
		recovered.prune();
		expect(cookies.getAll().map(({ value }) => value)).toEqual([`${fixedNow}:`]);
	}
);

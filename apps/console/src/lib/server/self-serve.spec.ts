import { describe, expect, it } from 'vitest';
import {
	BUCKET_NAME,
	chosenPlan,
	defaultWorkspaceName,
	FIRST_BUCKET_COOKIE,
	firstBucket,
	firstUploadKey,
	keepFirstBucket,
	isFixtureAddress,
	markStart,
	PLAN_COOKIE,
	planId,
	readSelfServe,
	setPlan,
	START_COOKIE,
	startMarked,
	suggestBucket,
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
		keepFirstBucket(cookies as never, 'files-ab12cd');
		expect(cookies.calls[2]?.name).toBe(FIRST_BUCKET_COOKIE);
		expect(firstBucket(cookies as never)).toBe('files-ab12cd');
		cookies.set(FIRST_BUCKET_COOKIE, 'Not A Bucket', {});
		expect(firstBucket(cookies as never)).toBeNull();
	});
});

describe('fixture addresses', () => {
	it('recognises only the operator test domain', () => {
		expect(isFixtureAddress('journey-1@fixtures.kofra.invalid')).toBe(true);
		expect(isFixtureAddress(' Smoke@FIXTURES.kofra.invalid ')).toBe(true);
		expect(isFixtureAddress('ada@example.com')).toBe(false);
		expect(isFixtureAddress('a@fixtures.kofra.invalid.example.com')).toBe(false);
		expect(isFixtureAddress('a@sub.fixtures.kofra.invalid')).toBe(false);
		expect(isFixtureAddress('@fixtures.kofra.invalid')).toBe(false);
	});
});

describe('the first-upload idempotency key', () => {
	it('is stable per workspace and bucket', () => {
		expect(firstUploadKey('ws_1', 'files-ab12cd')).toBe('first-upload:ws_1:files-ab12cd');
		expect(firstUploadKey('ws_1', 'files-ab12cd')).toBe(firstUploadKey('ws_1', 'files-ab12cd'));
		expect(firstUploadKey('ws_1', 'files-ab12cd', 2)).toBe('first-upload:ws_1:files-ab12cd:2');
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

	it('suggests a valid bucket name', () => {
		const name = suggestBucket();
		expect(name).toMatch(/^files-[a-z0-9]{6}$/);
		expect(BUCKET_NAME.test(name)).toBe(true);
		expect(suggestBucket(() => new Uint8Array([0, 1, 25, 26, 35, 36]))).toBe('files-abz09a');
	});
});

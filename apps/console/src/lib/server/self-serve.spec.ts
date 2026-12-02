import { describe, expect, it } from 'vitest';
import {
	BUCKET_NAME,
	chosenPlan,
	clearPlan,
	defaultWorkspaceName,
	PLAN_COOKIE,
	planId,
	readSelfServe,
	setPlan,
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
		clearPlan(cookies as never);
		expect(chosenPlan(cookies as never)).toBeNull();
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

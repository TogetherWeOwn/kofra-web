import { Kofra } from '@kofra/api';
import { DemoApi, DEMO_TOKEN, decodeState, encodeState } from '@kofra/api/demo';

export const demoCookieName = (url: URL) =>
	url.protocol === 'https:' ? '__Host-kofra-demo' : 'kofra-demo';

export const DEMO_MAX_UPLOAD = 25_000_000;

const MAX_AGE = 7 * 24 * 3600;

export const demoFilePath = (bucket: string, key: string) =>
	`/demo-files/${encodeURIComponent(bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`;

export function openDemo(url: URL, cookie: string | undefined) {
	const demo = new DemoApi(decodeState(cookie), {
		endpoint: 'https://s3.kofra.io',
		downloadUrl: (bucket, key, expiresAt) =>
			`${url.origin}${demoFilePath(bucket, key)}?expires=${Math.floor(expiresAt.getTime() / 1000)}`,
		confirmDeletionUrl: `${url.origin}/settings`
	});
	const api = new Kofra({
		token: DEMO_TOKEN,
		baseUrl: 'https://api.kofra.app',
		fetch: demo.fetch,
		maxRetries: 0
	});
	return { demo, api };
}

export function demoSetCookie(url: URL, demo: DemoApi): string {
	const secure = url.protocol === 'https:';
	return [
		`${demoCookieName(url)}=${encodeState(demo.state)}`,
		'Path=/',
		`Max-Age=${MAX_AGE}`,
		'HttpOnly',
		'SameSite=Lax',
		...(secure ? ['Secure'] : [])
	].join('; ');
}

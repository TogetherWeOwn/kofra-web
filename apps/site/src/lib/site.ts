export const SITE = {
	name: 'Kofra',
	origin: 'https://kofra.app',
	tagline: 'S3-compatible cloud storage.',
	ogImage: '/og.png',
	logo: '/logo.png'
} as const;

export const INDEXABLE: boolean = __KOFRA_INDEXABLE__;

export const ORGANISATION_FACTS: { legalName?: string; email?: string; address?: string } = {};

export const pageTitle = (name: string) => `${name} | ${SITE.name}`;

export const PRICES_FINAL = false;

export const SIGNUP_OPEN: boolean = __KOFRA_SIGNUP_OPEN__;

export const STATUS_LIVE: boolean = __KOFRA_STATUS_LIVE__;

export const CONSOLE_ORIGIN = 'https://console.kofra.app';
export const SIGN_IN_URL = `${CONSOLE_ORIGIN}/sign-in`;
export const SIGN_UP_URL = `${CONSOLE_ORIGIN}/signup`;

export const STATUS_URL = '/status';

export const LLMS_STATUS = SIGNUP_OPEN ? '' : 'It is in early access: not yet open for sign-ups.';

export const STATUS_NOTE = SIGNUP_OPEN ? '' : 'Kofra is in early access.';

export const WAITLIST: boolean = __KOFRA_WAITLIST__;
export const TURNSTILE_SITE_KEY: string = __KOFRA_TURNSTILE_SITE_KEY__;

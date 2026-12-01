import defaults from './seller-defaults.json' with { type: 'json' };

const required = [
	'SELLER_ADDRESS',
	'SELLER_JURISDICTION',
	'SELLER_VENUE',
	'BACKUP_PURGE_DAYS',
	'KEY_ERASURE_DAYS',
	'DB_REGION',
	'LEGAL_EFFECTIVE_DATE'
] as const;

export type LegalConfig = Record<
	| (typeof required)[number]
	| 'SELLER_LEGAL_NAME'
	| 'SUPPORT_EMAIL'
	| 'PRIVACY_EMAIL'
	| 'DMCA_AGENT',
	string
>;

export const legalMarker = /[{}[\]]/;

function configText(value: unknown): string {
	return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
}

export function readLegalConfig(env: Record<string, unknown>): LegalConfig | null {
	for (const key of ['SELLER_LEGAL_NAME', 'SUPPORT_EMAIL'] as const) {
		const override = env[key];
		if (override === undefined) continue;
		if (typeof override !== 'string' || (override.trim() && override.trim() !== defaults[key]))
			return null;
	}
	const { SELLER_LEGAL_NAME, SUPPORT_EMAIL } = defaults;
	const config = Object.fromEntries(required.map((key) => [key, configText(env[key])])) as Record<
		(typeof required)[number],
		string
	>;
	const privacyEmail = configText(env.PRIVACY_EMAIL) || SUPPORT_EMAIL;
	const copyrightContact = configText(env.DMCA_AGENT) || SUPPORT_EMAIL;

	const days = /^[1-9]\d{0,3}$/;
	const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
	const date = config.LEGAL_EFFECTIVE_DATE;
	const instant = new Date(date);
	if (
		[
			...Object.values(config),
			SELLER_LEGAL_NAME,
			SUPPORT_EMAIL,
			privacyEmail,
			copyrightContact
		].some((value) => !value || legalMarker.test(value) || /[\p{Cc}`*]/u.test(value)) ||
		!days.test(config.BACKUP_PURGE_DAYS) ||
		!days.test(config.KEY_ERASURE_DAYS) ||
		!email.test(SUPPORT_EMAIL) ||
		!email.test(privacyEmail) ||
		!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
		Number.isNaN(instant.getTime()) ||
		!instant.toISOString().startsWith(date)
	)
		return null;

	return {
		...config,
		SELLER_LEGAL_NAME,
		SUPPORT_EMAIL,
		PRIVACY_EMAIL: privacyEmail,
		DMCA_AGENT: copyrightContact
	};
}

export function parseLegalSettings(value: string): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(value);
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

export function readLegalSettings(value: string): LegalConfig | null {
	const settings = parseLegalSettings(value);
	return settings ? readLegalConfig(settings) : null;
}

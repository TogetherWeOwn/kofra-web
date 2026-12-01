import defaults from './seller-defaults.json' with { type: 'json' };

const required = [
	'SELLER_LEGAL_NAME',
	'SELLER_ADDRESS',
	'SELLER_JURISDICTION',
	'SELLER_VENUE',
	'BACKUP_PURGE_DAYS',
	'KEY_ERASURE_DAYS',
	'DB_REGION',
	'LEGAL_EFFECTIVE_DATE'
] as const;

const sellerDefaults: Readonly<Record<string, string>> = defaults;

export type LegalConfig = Record<
	(typeof required)[number] | 'SUPPORT_EMAIL' | 'PRIVACY_EMAIL' | 'DMCA_AGENT',
	string
>;

export const legalMarker = /[{}[\]]/;

function configText(value: unknown): string {
	return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
}

export function readLegalConfig(env: Record<string, unknown>): LegalConfig | null {
	const config = Object.fromEntries(
		required.map((key) => [key, configText(env[key]) || configText(sellerDefaults[key])])
	) as Record<(typeof required)[number], string>;
	const supportEmail = configText(env.SUPPORT_EMAIL) || configText(sellerDefaults.SUPPORT_EMAIL);
	const privacyEmail = configText(env.PRIVACY_EMAIL) || supportEmail;
	const copyrightContact = configText(env.DMCA_AGENT) || supportEmail;

	const days = /^[1-9]\d{0,3}$/;
	const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
	const date = config.LEGAL_EFFECTIVE_DATE;
	const instant = new Date(date);
	if (
		[...Object.values(config), supportEmail, privacyEmail, copyrightContact].some(
			(value) => !value || legalMarker.test(value) || /[\p{Cc}`*]/u.test(value)
		) ||
		!days.test(config.BACKUP_PURGE_DAYS) ||
		!days.test(config.KEY_ERASURE_DAYS) ||
		!email.test(supportEmail) ||
		!email.test(privacyEmail) ||
		!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
		Number.isNaN(instant.getTime()) ||
		!instant.toISOString().startsWith(date)
	)
		return null;

	return {
		...config,
		SUPPORT_EMAIL: supportEmail,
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

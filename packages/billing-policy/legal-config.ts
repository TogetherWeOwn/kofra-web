const required = [
	'SELLER_LEGAL_NAME',
	'SELLER_ADDRESS',
	'SUPPORT_EMAIL',
	'SELLER_JURISDICTION',
	'DMCA_AGENT',
	'BACKUP_PURGE_DAYS',
	'KEY_ERASURE_DAYS',
	'DB_REGION',
	'LEGAL_EFFECTIVE_DATE'
] as const;

export type LegalConfig = Record<(typeof required)[number] | 'PRIVACY_EMAIL', string>;

export const legalMarker = /[{}[\]]/;

function configText(value: unknown): string {
	return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
}

export function readLegalConfig(env: Record<string, unknown>): LegalConfig | null {
	const config = Object.fromEntries(required.map((key) => [key, configText(env[key])])) as Omit<
		LegalConfig,
		'PRIVACY_EMAIL'
	>;
	const privacyEmail = configText(env.PRIVACY_EMAIL) || config.SUPPORT_EMAIL;

	const days = /^[1-9]\d{0,3}$/;
	const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
	const date = config.LEGAL_EFFECTIVE_DATE;
	const instant = new Date(date);
	if (
		[...Object.values(config), privacyEmail].some(
			(value) => !value || legalMarker.test(value) || /[\p{Cc}`*]/u.test(value)
		) ||
		!days.test(config.BACKUP_PURGE_DAYS) ||
		!days.test(config.KEY_ERASURE_DAYS) ||
		!email.test(config.SUPPORT_EMAIL) ||
		!email.test(privacyEmail) ||
		!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
		Number.isNaN(instant.getTime()) ||
		!instant.toISOString().startsWith(date)
	)
		return null;

	return { ...config, PRIVACY_EMAIL: privacyEmail };
}

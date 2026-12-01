import { env } from 'cloudflare:workers';
import {
	readLegalConfig,
	readLegalSettings
} from '../../../../../packages/billing-policy/legal-config.js';

export function legalConfig() {
	const vars = env as unknown as Record<string, unknown>;
	return typeof vars.KOFRA_LEGAL_SETTINGS === 'string'
		? readLegalSettings(vars.KOFRA_LEGAL_SETTINGS)
		: readLegalConfig(vars);
}

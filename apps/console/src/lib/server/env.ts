// The Worker's variables, secrets and bindings. Imported only by server code that runs in
// the Workers runtime; everything that interprets them lives in config.ts, which tests import
// directly.
import { env } from 'cloudflare:workers';
import { readLegalConfig } from '../../../../../packages/billing-policy/legal-config.js';
import { readConfig } from './config.js';

export const config = () => readConfig(env as unknown as Record<string, unknown>);
export const webAnalyticsToken = () =>
	(env as { KOFRA_WEB_ANALYTICS_TOKEN?: string }).KOFRA_WEB_ANALYTICS_TOKEN;

export const legalConfig = () => readLegalConfig(env as unknown as Record<string, unknown>);

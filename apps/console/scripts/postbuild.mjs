import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const output = '.svelte-kit/cloudflare/worker';
const configPath = `${output}/wrangler.json`;
const config = JSON.parse(readFileSync(configPath, 'utf8'));
if (config.main !== 'index.js' || config.no_bundle !== true) {
	throw new Error('The Cloudflare adapter output changed shape. Review the console entry point.');
}

copyFileSync('../../packages/worker-observability/request.js', `${output}/request.js`);
writeFileSync(
	`${output}/entry.js`,
	`import app from './index.js';
import { recordRequest, withRequestId } from './request.js';

export default {
	fetch(request, env, ctx) {
		return withRequestId(request, ctx, 'console', async (forwarded) => {
			const started = Date.now();
			try {
				return await app.fetch(forwarded, env, ctx);
			} catch {
				recordRequest(forwarded, env.WORKER_ERRORS, 'unmatched', 500, started);
				return new Response('Internal error', {
					status: 500,
					headers: { 'cache-control': 'no-store' }
				});
			}
		});
	}
};
`
);
config.main = 'entry.js';
writeFileSync(configPath, JSON.stringify(config, null, 2));

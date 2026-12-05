import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const output = '.svelte-kit/cloudflare/worker';
const configPath = `${output}/wrangler.json`;
const config = JSON.parse(readFileSync(configPath, 'utf8'));
if (config.main !== 'index.js' || config.no_bundle !== true || !config.assets?.directory) {
	throw new Error('The Cloudflare adapter output changed shape. Review the console entry point.');
}

const client = resolve(output, config.assets.directory);
const publicAssets = readdirSync(client, { withFileTypes: true, recursive: true })
	.filter((file) => file.isFile())
	.map((file) => '/' + relative(client, resolve(file.parentPath, file.name)))
	.sort();

copyFileSync('../../packages/worker-observability/request.js', `${output}/request.js`);
writeFileSync(
	`${output}/entry.js`,
	`import { WorkerEntrypoint } from 'cloudflare:workers';
import app from './index.js';
import { privateAssets, recordRequest, withRequestId } from './request.js';

const publicAssets = new Set(${JSON.stringify(publicAssets)});

// RPC invocations have no native HTTP path in their structured log metadata.
export class Application extends WorkerEntrypoint {
	async run(request) {
		const started = Date.now();
		const assets = privateAssets(this.env.ASSETS, publicAssets);
		let isAsset = false;
		const env = { ...this.env, ASSETS: { fetch(asset) {
			isAsset = true;
			return assets.fetch(asset);
		} } };
		try {
			const response = await app.fetch(request, env, this.ctx);
			if (isAsset) recordRequest(request, env.WORKER_ERRORS, 'asset', response.status, started);
			return response;
		} catch {
			recordRequest(request, env.WORKER_ERRORS, 'unmatched', 500, started);
			return new Response('Internal error', {
				status: 500,
				headers: { 'cache-control': 'no-store' }
			});
		}
	}
}

export default {
	fetch(request, env, ctx) {
		return withRequestId(request, ctx, 'console', forwarded => ctx.exports.Application.run(forwarded));
	}
};
`
);
config.main = 'entry.js';
config.assets.run_worker_first = true;
writeFileSync(configPath, JSON.stringify(config, null, 2));

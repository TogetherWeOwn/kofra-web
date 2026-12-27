import type { Block } from '#lib/blocks.js';
import { CONSOLE_ORIGIN } from '#lib/site.js';

export const API_DOCS = {
	heading: 'Management API',
	description: 'Use scoped Kofra API tokens to manage buckets, S3 access keys, and usage.',
	lead: 'Manage your Kofra workspace using bearer tokens with the REST API, SDKs, or CLI.'
};

export const API_DOCS_BLOCKS: Block[] = [
	{ type: 'h2', text: 'Get started', id: 'start' },
	{
		type: 'p',
		text: `Create an API token in the [Kofra console](${CONSOLE_ORIGIN}/tokens) after confirming your identity. Select the scopes and buckets your script needs, choose an expiry, and copy the token when it appears. Keep it in a secret store and pass it to the API as an \`Authorization: Bearer\` header.`
	},
	{
		type: 'p',
		text: 'The TypeScript, Python, and Go SDKs and the Kofra CLI read `KOFRA_API_TOKEN` and use `https://api.kofra.app` by default. Set `KOFRA_API_URL` to use a different API origin.'
	},
	{
		type: 'code',
		lang: 'sh',
		code: 'kofra tokens verify\nkofra buckets list\nkofra usage get'
	},
	{ type: 'h2', text: 'Scopes and operations', id: 'scopes' },
	{
		type: 'dl',
		items: [
			[
				'Verify your token',
				'`GET /v1/tokens/verify` shows the token’s effective scopes, workspace, and limits.'
			],
			[
				'Buckets',
				'Use `buckets:read` to list and get buckets, and `buckets:write` to create them. You can delete only a never-used bucket. Confirm deletion in the console.'
			],
			[
				'S3 access keys',
				'Use `keys:read` to list keys, and `keys:write` to create and rotate read-only keys or revoke a key. Use the console to create a write-capable key or its replacement. A replacement S3 key lets you switch clients before revoking the old key.'
			],
			['Usage', 'Use `usage:read` to view totals, daily usage, and per-bucket usage.'],
			[
				'Token lifecycle',
				'Use `tokens:read` to list tokens and `tokens:write` to list, create, roll, or revoke them. Rolling an API token immediately invalidates its old secret and shows the replacement once.'
			]
		]
	},
	{
		type: 'p',
		text: 'See the [OpenAPI contract](https://github.com/TogetherWeOwn/kofra-api/blob/main/generated/openapi.json) for request fields, error codes, and pagination.'
	}
];

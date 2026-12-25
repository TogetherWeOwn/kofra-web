import type { Block } from '#lib/blocks.js';
import { operator, supportEmail } from '../../../../../packages/billing-policy/seller.js';

export const SUPPORT = {
	heading: 'Support',
	description: 'Contact Kofra support for help with your account, cloud storage, or billing.',
	lead: `${operator}.`
};

export const SUPPORT_BLOCKS: Block[] = [
	{
		type: 'p',
		text: `Email [${supportEmail}](mailto:${supportEmail}) for help with your account, storage, or billing.`
	},
	{ type: 'h2', text: 'S3 connection problems' },
	{
		type: 'p',
		text: 'If your S3 client cannot connect, compare its endpoint, region and path-style addressing with the [S3 connection settings](/docs#settings). Check that your Kofra access key is scoped to the bucket and allows the operation you tried. Uploading requires write access.'
	},
	{
		type: 'p',
		text: 'See [aws-cli common errors](/docs/aws-cli#errors), [rclone common problems](/docs/rclone#problems) or the [S3 error codes](/docs/s3-compatibility#errors) for the next check.'
	},
	{ type: 'h2', text: 'S3 request reference' },
	{
		type: 'p',
		text: 'If the problem persists, look for the request ID in your client’s error details. It may appear as `RequestId` in the S3 error body or as `x-amz-request-id` in the response headers. Email support the ID value, the error code, the operation you tried and the approximate time in UTC. If your client shows no ID, send the other details.'
	},
	{
		type: 'p',
		text: 'Never share credentials, including access key IDs, secret keys or tokens. Keep signed URLs, authorization headers and full debug logs out of your message.'
	}
];

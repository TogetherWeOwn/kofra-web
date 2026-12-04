import type { Block } from '#lib/blocks.js';
import { ENDPOINT, PROFILE, REGION, SWITCH_TO_KOFRA } from '#lib/content.js';
import { KOFRA_REMOTE, SOURCE_REMOTE, migrationCommands } from '#lib/migration.js';
import { EARLY_NOTE } from '#lib/pages/docs.js';
import { kofraRcloneConfig } from '#lib/pages/rclone.js';
import { CONSOLE_ORIGIN } from '#lib/site.js';

const SOURCE_KEYS =
	'env_auth = false\naccess_key_id = YOUR_SOURCE_KEY_ID\nsecret_access_key = YOUR_SOURCE_SECRET';
const KOFRA_CONFIG = kofraRcloneConfig(
	KOFRA_REMOTE,
	'env_auth = false\naccess_key_id = YOUR_KOFRA_KEY_ID\nsecret_access_key = YOUR_KOFRA_SECRET'
);

export const MIGRATION = {
	heading: SWITCH_TO_KOFRA.label,
	description:
		'Copy object storage to Kofra from AWS S3, Backblaze B2, Wasabi, Cloudflare R2 or Google Cloud Storage. Generate rclone commands, verify the copy and plan your cutover.',
	lead: 'Copy your objects to Kofra, check the destination, then switch your applications over.'
};

export const MIGRATION_PROVIDERS = [
	{
		slug: 'aws-s3',
		name: 'AWS S3',
		config: `[${SOURCE_REMOTE}]\ntype = s3\nprovider = AWS\nregion = YOUR_BUCKET_REGION\nenv_auth = true\nprofile = ${SOURCE_REMOTE}`,
		setup: `Set the region to your bucket’s region. Set up an [AWS CLI profile](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html) called \`${SOURCE_REMOTE}\` with permission to list and read the bucket, or change the profile name in the config to match an existing one. For an IAM Identity Center profile, run \`aws sso login --profile ${SOURCE_REMOTE}\` with the profile name you chose.`,
		reference: 'https://rclone.org/s3/#amazon-s3',
		aws: 'Use the same profile and bucket region as in the rclone setup.',
		awsFlags: ''
	},
	{
		slug: 'backblaze-b2',
		name: 'Backblaze B2',
		config: `[${SOURCE_REMOTE}]\ntype = s3\nprovider = Other\n${SOURCE_KEYS}\nendpoint = https://s3.YOUR_B2_REGION.backblazeb2.com\nregion = YOUR_B2_REGION`,
		setup:
			'Create a Backblaze application key with permission to list and read the source bucket. Use its key ID and application key. Copy the S3 endpoint and region for your bucket from Backblaze.',
		reference: 'https://www.backblaze.com/docs/cloud-storage-s3-compatible-api',
		aws: 'Configure the source profile with the Backblaze application key ID, key and bucket region. Set the endpoint to the S3 URL shown for the bucket.',
		awsFlags: ' --endpoint-url "https://s3.YOUR_B2_REGION.backblazeb2.com"'
	},
	{
		slug: 'wasabi',
		name: 'Wasabi',
		config: `[${SOURCE_REMOTE}]\ntype = s3\nprovider = Wasabi\n${SOURCE_KEYS}\nendpoint = https://YOUR_WASABI_ENDPOINT\nregion = YOUR_BUCKET_REGION`,
		setup:
			'Use a Wasabi access key with permission to list and read the bucket. Set the region and HTTPS service URL for that bucket.',
		reference: 'https://rclone.org/s3/#wasabi',
		aws: 'Configure the source profile with the Wasabi key and bucket region. Use the same HTTPS service URL as in the rclone setup.',
		awsFlags: ' --endpoint-url "https://YOUR_WASABI_ENDPOINT"'
	},
	{
		slug: 'cloudflare-r2',
		name: 'Cloudflare R2',
		config: `[${SOURCE_REMOTE}]\ntype = s3\nprovider = Cloudflare\n${SOURCE_KEYS}\nendpoint = https://YOUR_R2_ACCOUNT_ID.r2.cloudflarestorage.com\nregion = auto`,
		setup:
			'Create R2 credentials with Object Read permission for the source bucket. Use the access key ID, secret access key and S3 endpoint Cloudflare shows for your bucket, including its jurisdiction when applicable.',
		reference: 'https://developers.cloudflare.com/r2/api/tokens/',
		aws: 'Configure the source profile with the R2 access key ID and secret, and set its region to `auto`. Use the same S3 endpoint as in the rclone setup.',
		awsFlags: ' --endpoint-url "https://YOUR_R2_ACCOUNT_ID.r2.cloudflarestorage.com"'
	},
	{
		slug: 'google-cloud-storage',
		name: 'Google Cloud Storage',
		config: `[${SOURCE_REMOTE}]\ntype = google cloud storage\nenv_auth = true`,
		setup:
			'Set up [Application Default Credentials](https://cloud.google.com/docs/authentication/provide-credentials-adc) for an identity with permission to list and read objects in the bucket. On a workstation with the Google Cloud CLI installed, run `gcloud auth application-default login`.',
		reference: 'https://rclone.org/googlecloudstorage/',
		aws: null,
		awsFlags: ''
	}
] as const;

export type MigrationProvider = (typeof MIGRATION_PROVIDERS)[number];
export const migrationPath = (slug: MigrationProvider['slug']) => `${SWITCH_TO_KOFRA.href}/${slug}`;

export function migrationConfig(source: MigrationProvider) {
	return `${source.config}\n\n${KOFRA_CONFIG}`;
}

export { KOFRA_CONFIG };

export const MIGRATION_BLOCKS: Block[] = [
	...EARLY_NOTE,
	{ type: 'h2', text: 'Choose your source', id: 'providers' },
	{
		type: 'ul',
		items: MIGRATION_PROVIDERS.map(({ name, slug }) => `[${name}](${migrationPath(slug)})`)
	},
	{ type: 'h2', text: 'Plan the move' },
	{
		type: 'ol',
		items: [
			'Create an empty bucket and an S3 access key in Kofra. Copy a small prefix first to test the setup.',
			'Copy the current objects, then verify them with `rclone check`. Review source download and request charges before the transfer.',
			'Catch up on writes, switch your application to the Kofra endpoint and keep the source available during the rollback window.'
		]
	},
	{
		type: 'p',
		text: 'Use the guide for source setup and cutover details. Generate commands on the [web page](/docs/migrate#command-generator), or adapt the example in your guide.'
	}
];

const EXAMPLES = { source: 'source-bucket', destination: 'destination-bucket' };
const { copy, check } = migrationCommands(
	EXAMPLES.source,
	EXAMPLES.destination,
	'',
	PROFILE.concurrency
);

export function migrationGuide(provider: MigrationProvider) {
	const { name } = provider;
	const blocks: Block[] = [
		...EARLY_NOTE,
		{ type: 'h2', text: 'Create a Kofra access key' },
		{
			type: 'ol',
			items: [
				`Sign in to the [Kofra console](${CONSOLE_ORIGIN}) and create an empty destination bucket.`,
				'Under **Access keys**, create an S3 key with access to list, write and read objects in the destination bucket.',
				'Save the key ID and secret. The console shows the secret only once.'
			]
		},
		{ type: 'h2', text: 'Configure rclone' },
		{ type: 'p', text: provider.setup },
		{
			type: 'p',
			text: `Find your local config with \`rclone config file\`. Add these sections and replace the uppercase placeholders locally. If a remote name is already in use, choose a new one and update the commands to match. Keep the file private and use [rclone config encryption](https://rclone.org/docs/#configuration-encryption) if it holds secrets. [Source setup reference](${provider.reference}), checked 4 December 2026.`
		},
		{ type: 'code', title: 'rclone.conf', lang: 'ini', code: migrationConfig(provider) },
		{ type: 'h2', text: 'Copy the objects' },
		{
			type: 'p',
			text: `Run this in a POSIX shell with your two bucket names. To copy a folder, append the same path, such as \`/reports/2025\`, to both bucket paths. Keep the quotes or use the [command generator](${SWITCH_TO_KOFRA.href}#command-generator).`
		},
		{ type: 'code', lang: 'sh', code: copy },
		{
			type: 'p',
			text: 'Add `--dry-run` to preview the copy. `copy` can overwrite changed objects and leaves extra destination objects in place. Start with an empty destination. These commands copy current objects. Plan separately for version history and for any bucket policies, notifications or other settings your app needs.'
		},
		...(provider.aws ? awsAlternative(provider) : []),
		{ type: 'h2', text: 'Verify the copy' },
		{ type: 'code', lang: 'sh', code: check },
		{
			type: 'p',
			text: '`--one-way` checks that every source object has a match. Remove it if the two trees should match exactly. `--checksum` and `rclone check` can fall back to size alone when the two sides lack a common checksum. Add `--download` to the check to compare contents before cutover when checksums are unavailable or when you need byte-for-byte verification. This reads all objects from both sides. Recopy any mismatches and run the check again.'
		},
		{ type: 'h2', text: 'Cut over your application' },
		{
			type: 'ol',
			items: [
				'For a live workload, pause writes for the final pass or dual-write to both buckets and reconcile failed writes and deletes. Repeat the copy and verification while the source is stable. Review any extra destination objects before opening traffic.',
				`Change your S3 client’s endpoint to \`${ENDPOINT}\`, region to \`${REGION}\`, addressing to path-style and credentials to the Kofra key. Update the bucket name and any public URLs. If your application uses its own DNS name, switch it to the application or proxy configured for Kofra. See [S3 compatibility](/docs/s3-compatibility).`,
				'Test reads and writes from the application. Keep the source and a way to replay writes made after cutover until you can switch back without losing data. Retire the source after the rollback window.'
			]
		}
	];
	return {
		heading: `Move from ${name} to Kofra`,
		lead: `Copy objects from ${name} to Kofra, check the result and switch your application over.`,
		description: `Migrate ${name} buckets to Kofra with rclone. Set up credentials, copy current objects, verify the destination and plan cutover.`,
		blocks
	};
}

function awsAlternative(provider: MigrationProvider): Block[] {
	return [
		{ type: 'h2', text: 'AWS CLI alternative' },
		{
			type: 'p',
			text: `${provider.aws} Follow the [Kofra AWS CLI guide](/docs/aws-cli#profile) to create the destination profile called \`kofra\`. Run from a directory with room for a full local copy. Use rclone if any keys would collide or change when written to the local filesystem.`
		},
		{
			type: 'code',
			lang: 'sh',
			code: [
				'staging_dir="$(mktemp -d ./kofra-migration.XXXXXXXX)" &&',
				'printf "Local copy: %s\\n" "$staging_dir" &&',
				`aws s3 sync "s3://${EXAMPLES.source}/" "$staging_dir/" --profile ${SOURCE_REMOTE}${provider.awsFlags} &&`,
				`aws s3 sync "$staging_dir/" "s3://${EXAMPLES.destination}/" --profile kofra`
			].join('\n')
		},
		{
			type: 'p',
			text: 'Replace the bucket names and any endpoint placeholders. Delete the local copy after verification if you no longer need it.'
		}
	];
}

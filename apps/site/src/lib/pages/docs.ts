import type { Block } from '#lib/blocks.js';
import {
	AWS_CLI_SIZE_GUIDANCE,
	ENDPOINT,
	ENDPOINT_HOST,
	LARGE_UPLOAD,
	OBJECT_SIZE_SUMMARY,
	PRIMARY_CTA,
	PROFILE,
	RCLONE_SIZE_GUIDANCE,
	REGION,
	SWITCH_TO_KOFRA
} from '#lib/content.js';
import { SIGN_IN_URL, SIGNUP_OPEN } from '#lib/site.js';

export const DOCS = {
	heading: 'Documentation',
	description: `Connect to Kofra with aws-cli, rclone, restic, Cyberduck, WebDAV or any S3 SDK. Endpoint ${ENDPOINT}, region ${REGION}, path-style requests.`,
	lead: 'Kofra speaks the S3 API. Point any S3 tool at the Kofra endpoint, use path-style requests and sign in with a Kofra access key.'
};

export const KEY_ENV: Block[] = [
	{
		type: 'code',
		title: 'Set the key for this terminal session',
		lang: 'sh',
		code: `set +x
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
if kofra_secret=$(
  saved=$(stty -g) || exit
  trap 'stty "$saved"; echo >&2' EXIT
  trap 'exit 1' HUP INT QUIT TERM
  stty -echo || exit
  printf 'Secret access key: ' >&2
  IFS= read -r line && [ -n "$line" ] && printf %s "$line"
); then
  export AWS_ACCESS_KEY_ID="your-key-id" AWS_SECRET_ACCESS_KEY="$kofra_secret"
  unset kofra_secret
else
  ! echo 'The key is not set. Try again.' >&2
fi`
	},
	{
		type: 'p',
		text: 'Replace `your-key-id` with your access key ID, then run the whole block. Enter the secret key at the prompt; it is not shown and stays out of your shell history. If you cancel, no key is set. In fish, start `bash` first. Set the key again in each new terminal.'
	}
];

export const EARLY_NOTE: Block[] = SIGNUP_OPEN
	? []
	: [
			{
				type: 'note',
				tone: 'info',
				title: 'Early access.',
				text: 'Kofra is not open for sign-ups yet. These guides show how the tools connect; you need a Kofra access key to run them.'
			}
		];

export const DOCS_BLOCKS: Block[] = [
	...EARLY_NOTE,
	{ type: 'h2', text: 'Before you start', id: 'start' },
	{
		type: 'p',
		text: `New to Kofra? [${PRIMARY_CTA.label}](${PRIMARY_CTA.href}).`
	},
	{
		type: 'ol',
		items: [
			`[Sign in](${SIGN_IN_URL}) to the Kofra console.`,
			'Create a bucket. The examples use a bucket named `my-bucket` (and `my-backups` for restic).',
			'Create an access key under **Access keys**. Copy the secret key when it is shown: it is shown only once.'
		]
	},
	{
		type: 'p',
		text: 'A paid plan or initial payment is required before uploading. [View pricing](/pricing).'
	},

	{ type: 'h2', text: 'Connection settings', id: 'settings' },
	{
		type: 'p',
		text: 'Every S3 tool needs the same four settings. They are the same for every bucket and every plan.'
	},
	{
		type: 'dl',
		items: [
			['Endpoint', `\`${ENDPOINT}\``],
			['Region', `\`${REGION}\``],
			[
				'Addressing',
				`Path-style (\`${ENDPOINT}/my-bucket/key\`). Virtual-hosted style is not supported.`
			],
			[
				'Credentials',
				'A Kofra access key ID and secret key. The secret is shown once, when you create the key.'
			]
		]
	},
	{
		type: 'p',
		text: 'Keep the secret key out of scripts you share: the guides ask for it at a prompt or read it from environment variables.'
	},

	{ type: 'h2', text: 'Management API', id: 'api' },
	{
		type: 'p',
		text: 'Use scoped API tokens to manage buckets, access keys, and usage in scripts. See the [Management API guide](/docs/api) for setup and scopes.'
	},

	{ type: 'h2', text: 'Recommended upload settings', id: 'recommended' },
	{
		type: 'p',
		text: `${OBJECT_SIZE_SUMMARY} For large files, start with ${LARGE_UPLOAD.concurrency} concurrent requests. Follow the [aws-cli settings](/docs/aws-cli#large-files) or the [rclone command](/docs/rclone#large-files).`
	},
	{ type: 'h3', text: 'Batches of small files' },
	{
		type: 'ul',
		items: [
			`**Parts of ${PROFILE.partMiB} MiB, from ${PROFILE.partMiB} MiB.** Use multipart uploads for files of ${PROFILE.partMiB} MiB and above when using the small-file batch profile.`,
			`**About ${PROFILE.concurrency} requests at once.** Uploads through Kofra gain a lot from parallel requests: in our tests, 16 at once was 1.3 to 3.6 times as fast as 4 at once, most for many small files.`,
			'**One connection per request (rclone).** By default rclone sends every request over one HTTP/2 connection, which limits its speed. Turn HTTP/2 off for the Kofra remote.'
		]
	},
	{ type: 'h3', text: 'Stock client settings' },
	{
		type: 'p',
		text: AWS_CLI_SIZE_GUIDANCE
	},
	{
		type: 'p',
		text: RCLONE_SIZE_GUIDANCE
	},
	{
		type: 'p',
		text: 'The [aws-cli guide](/docs/aws-cli) and the [rclone guide](/docs/rclone) set all of these. Other tools: use the closest equivalents.'
	},

	{ type: 'h2', text: 'Guides', id: 'guides' },
	{
		type: 'ul',
		items: [
			`[${SWITCH_TO_KOFRA.label}](${SWITCH_TO_KOFRA.href}): copy, verify and switch from another object storage service.`,
			'[aws-cli](/docs/aws-cli): the AWS command line, with a Kofra profile.',
			'[rclone](/docs/rclone): copy, sync and mount, and move data from other clouds.',
			'[WebDAV](/docs/webdav): connect Kofra as a network drive (coming soon).',
			'[S3 compatibility](/docs/s3-compatibility): supported operations, limits and error codes.'
		]
	},

	{ type: 'h2', text: 'restic', id: 'restic' },
	{
		type: 'p',
		text: 'restic makes encrypted, deduplicated backups. It encrypts on your computer before upload, so keep the repository password safe: Kofra cannot recover it.'
	},
	...KEY_ENV,
	{
		type: 'code',
		title: 'Create a repository and back up',
		lang: 'sh',
		code: `export AWS_DEFAULT_REGION=${REGION}\nexport RESTIC_REPOSITORY=s3:${ENDPOINT}/my-backups\nrestic init\nrestic backup ~/Documents\nrestic snapshots`
	},
	{
		type: 'code',
		title: 'Restore',
		lang: 'sh',
		code: `restic restore latest --target ~/restore`
	},
	{
		type: 'p',
		text: '`restic init` asks for a new repository password, and every later command asks for it again (or reads `RESTIC_PASSWORD_FILE`). restic works with its default settings.'
	},

	{ type: 'h2', text: 'Cyberduck', id: 'cyberduck' },
	{
		type: 'p',
		text: 'Cyberduck is a file browser for macOS and Windows. Kofra needs its path-style S3 connection profile.'
	},
	{
		type: 'ol',
		items: [
			'Open **Preferences**, then **Profiles**, search for “path style” and tick **S3 (Deprecated path style requests)**.',
			'Choose **Open Connection** and select that profile as the connection type.',
			`Server: \`${ENDPOINT_HOST}\`, port \`443\`.`,
			'Access Key ID: your Kofra key ID. Secret Access Key: your Kofra secret key.',
			'Choose **Connect**. Your buckets appear as folders.'
		]
	},

	{ type: 'h2', text: 'Any S3 SDK', id: 'sdks' },
	{
		type: 'p',
		text: `The AWS SDKs and other S3 libraries work when you set three options: the endpoint \`${ENDPOINT}\`, the region \`${REGION}\`, and path-style addressing (often called \`forcePathStyle\`, \`force_path_style\` or \`addressing_style: path\`). For files up to 1 TB, use the SDK's multipart upload helper with ${LARGE_UPLOAD.partMiB} MiB parts.`
	},
	{
		type: 'code',
		title: 'Python (boto3)',
		lang: 'python',
		code: `import boto3\nfrom boto3.s3.transfer import TransferConfig\nfrom botocore.config import Config\n\ns3 = boto3.client(\n    "s3",\n    endpoint_url="${ENDPOINT}",\n    region_name="${REGION}",\n    config=Config(s3={"addressing_style": "path"}),\n)  # reads AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY\nprint(s3.list_buckets()["Buckets"])\n\nMiB = 1024 * 1024\nparts = TransferConfig(multipart_threshold=${LARGE_UPLOAD.partMiB} * MiB, multipart_chunksize=${LARGE_UPLOAD.partMiB} * MiB, max_concurrency=${LARGE_UPLOAD.concurrency})\ns3.upload_file("video.mp4", "my-bucket", "videos/video.mp4", Config=parts)`
	},
	{
		type: 'code',
		title: 'JavaScript (AWS SDK v3)',
		lang: 'js',
		code: `import { S3Client, ListBucketsCommand } from "@aws-sdk/client-s3";\n\nconst s3 = new S3Client({\n  endpoint: "${ENDPOINT}",\n  region: "${REGION}",\n  forcePathStyle: true,\n}); // reads AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY\nconsole.log((await s3.send(new ListBucketsCommand({}))).Buckets);`
	}
];

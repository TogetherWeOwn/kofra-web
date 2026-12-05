// aws-cli guide: a Kofra profile with the measured upload settings, everyday commands, large
// files, presigned links and common errors.
import type { Block } from '#lib/blocks.js';
import { AWS_CLI_SIZE_GUIDANCE, ENDPOINT, LARGE_UPLOAD, PROFILE, REGION } from '#lib/content.js';
import { EARLY_NOTE } from '#lib/pages/docs.js';

export const AWS_CLI = {
	heading: 'Use Kofra with aws-cli',
	description: `Use aws-cli with Kofra at ${ENDPOINT}. Upload files up to 1 TB with ${LARGE_UPLOAD.partMiB} MiB parts, and find commands for everyday transfers.`,
	lead: 'Set up the AWS command line (version 2) for Kofra once, then use the usual aws s3 commands.'
};

const P = '--profile kofra';

export const AWS_CLI_BLOCKS: Block[] = [
	...EARLY_NOTE,
	{
		type: 'p',
		text: 'For a file up to 1 TB, use the [large-file settings](/docs/aws-cli#large-files) after creating the profile.'
	},
	{ type: 'h2', text: 'Create the profile', id: 'profile' },
	{
		type: 'p',
		text: '`aws configure` asks for the key, so the secret never appears in your shell history. It stores the key in `~/.aws/credentials`.'
	},
	{
		type: 'code',
		title: 'Enter the key',
		lang: 'sh',
		code: `aws configure ${P}\n# AWS Access Key ID:     your Kofra key ID\n# AWS Secret Access Key: your Kofra secret key\n# Default region name:   ${REGION}\n# Default output format:  (press Enter)`
	},
	{
		type: 'code',
		title: 'Set the endpoint and the small-file batch settings',
		lang: 'sh',
		code: [
			`aws configure set endpoint_url ${ENDPOINT} ${P}`,
			`aws configure set s3.addressing_style path ${P}`,
			`aws configure set s3.multipart_threshold ${PROFILE.partMiB}MB ${P}`,
			`aws configure set s3.multipart_chunksize ${PROFILE.partMiB}MB ${P}`,
			`aws configure set s3.max_concurrent_requests ${PROFILE.concurrency} ${P}`,
			`aws configure set s3.preferred_transfer_client classic ${P}`
		].join('\n')
	},
	{
		type: 'p',
		text: 'The profile in `~/.aws/config` then looks like this. You can also write it by hand.'
	},
	{
		type: 'code',
		title: '~/.aws/config',
		lang: 'ini',
		code: `[profile kofra]\nregion = ${REGION}\nendpoint_url = ${ENDPOINT}\ns3 =\n  addressing_style = path\n  multipart_threshold = ${PROFILE.partMiB}MB\n  multipart_chunksize = ${PROFILE.partMiB}MB\n  max_concurrent_requests = ${PROFILE.concurrency}\n  preferred_transfer_client = classic`
	},
	{
		type: 'ul',
		items: [
			`\`multipart_threshold\` and \`multipart_chunksize\`: switch to multipart at ${PROFILE.partMiB} MiB and start with ${PROFILE.partMiB} MiB parts (aws-cli’s \`MB\` means MiB). This sends fewer requests than smaller parts.`,
			`\`max_concurrent_requests\`: allow up to ${PROFILE.concurrency} requests at once for batches of small files.`,
			'`preferred_transfer_client = classic`: keeps the three settings above in force. On some computers aws-cli picks a different transfer client that ignores them.',
			'`endpoint_url` in a profile needs aws-cli 2.13 or later. On an older version, add `--endpoint-url ' +
				ENDPOINT +
				'` to every command.'
		]
	},

	{ type: 'h2', text: 'Verify your first upload', id: 'first-upload' },
	{
		type: 'p',
		text: 'Use a bucket you created in the console, an access key with read and write permissions for that bucket, and a paid plan or initial payment. See [Before you start](/docs#start) for account and bucket setup.'
	},
	{
		type: 'p',
		text: 'In a macOS or Linux shell, replace `my-bucket` with your bucket name and run the block below after configuring the `kofra` profile. Each run creates a tiny text file in a fresh temporary directory and uploads it under a new object name.'
	},
	{
		type: 'code',
		title: 'Upload, download and compare',
		lang: 'sh',
		code: [
			'bucket=my-bucket',
			'test_dir=$(mktemp -d "${TMPDIR:-/tmp}/kofra-check.XXXXXXXX") &&',
			'target="s3://$bucket/first-upload-${test_dir##*/}.txt" &&',
			'printf \'Kofra upload check\\n\' > "$test_dir/original.txt" &&',
			`aws s3 cp "$test_dir/original.txt" "$target" ${P} &&`,
			`aws s3 cp "$target" "$test_dir/downloaded.txt" ${P} &&`,
			'cmp "$test_dir/original.txt" "$test_dir/downloaded.txt" &&',
			"printf 'First upload verified.\\n'"
		].join('\n')
	},
	{
		type: 'p',
		text: '`First upload verified.` means the downloaded bytes match the original. If a command fails, see [Common errors](/docs/aws-cli#errors). You can remove the test object from the bucket once you are done.'
	},

	{ type: 'h2', text: 'Everyday commands', id: 'commands' },
	{
		type: 'code',
		title: 'List, upload, sync and download',
		lang: 'sh',
		code: `aws s3 ls ${P}\naws s3 ls s3://my-bucket/reports/ ${P}\naws s3 cp ./report.pdf s3://my-bucket/reports/ ${P}\naws s3 sync ./photos s3://my-bucket/photos/ ${P}\naws s3 cp s3://my-bucket/reports/report.pdf . ${P}`
	},
	{
		type: 'p',
		text: '`aws s3 sync` copies new and changed files only. With `--delete` it also removes files in the bucket that are not in the source: run it with `--dryrun` first.'
	},
	{
		type: 'code',
		title: 'Delete',
		lang: 'sh',
		code: `aws s3 rm s3://my-bucket/reports/old.pdf ${P}\naws s3 rm s3://my-bucket/tmp/ --recursive --dryrun ${P}`
	},

	{ type: 'h2', text: 'Large files', id: 'large-files' },
	{
		type: 'p',
		text: `Use the classic S3 transfer client with ${LARGE_UPLOAD.partMiB} MiB parts and ${LARGE_UPLOAD.concurrency} concurrent requests for a local file up to 1 TB. The multipart threshold is below Kofra’s ${PROFILE.maxRequestMiB} MiB single-PUT limit. Check your available storage quota before starting. The commands below update the \`kofra\` profile for future uploads too.`
	},
	{
		type: 'code',
		title: 'Set up 1 TB uploads',
		lang: 'sh',
		code: [
			`aws configure set s3.preferred_transfer_client classic ${P}`,
			`aws configure set s3.multipart_threshold ${LARGE_UPLOAD.partMiB}MB ${P}`,
			`aws configure set s3.multipart_chunksize ${LARGE_UPLOAD.partMiB}MB ${P}`,
			`aws configure set s3.max_concurrent_requests ${LARGE_UPLOAD.concurrency} ${P}`,
			`aws s3 cp ./large-file s3://my-bucket/large-file ${P}`
		].join('\n')
	},
	{
		type: 'p',
		text: AWS_CLI_SIZE_GUIDANCE
	},

	{ type: 'h2', text: 'Share a file with a link', id: 'presign' },
	{
		type: 'p',
		text: 'A presigned link lets anyone with the link download one file until it expires, without a key. The longest lifetime is 7 days (604800 seconds).'
	},
	{
		type: 'code',
		lang: 'sh',
		code: `aws s3 presign s3://my-bucket/reports/report.pdf --expires-in 3600 ${P}`
	},

	{ type: 'h2', text: 'Common errors', id: 'errors' },
	{
		type: 'table',
		caption: 'aws-cli errors and fixes',
		head: ['Error', 'Fix'],
		rows: [
			[
				'`AuthorizationHeaderMalformed`',
				`The region is wrong. Use \`${REGION}\` (\`us-east-1\` also works).`
			],
			[
				'`InvalidRequest` about virtual-hosted-style requests',
				'Set `addressing_style = path` in the profile.'
			],
			[
				'`AccessDenied`',
				'The key may not do this operation, for example a write with a read-only key.'
			],
			[
				'`SignatureDoesNotMatch`',
				'The secret key is wrong. Run `aws configure --profile kofra` again.'
			],
			['`RequestTimeTooSkewed`', 'Your computer’s clock is wrong. Synchronise it and retry.'],
			[
				'`EntityTooLarge`',
				`The file is above the limit for its part size; see [Large files](/docs/aws-cli#large-files).`
			],
			[
				'`SlowDown` (503)',
				'Kofra is busy for a moment. aws-cli retries by itself; if the command stops, run it again.'
			],
			['Uploads ignore the settings', 'Set `preferred_transfer_client = classic` in the profile.']
		]
	},
	{
		type: 'p',
		text: 'More error codes are on the [S3 compatibility](/docs/s3-compatibility#errors) page.'
	}
];

// Customer-facing product and documentation copy.
import type { FaqItem, Feature, FooterColumn, NavItem, Tool } from '@kofra/ui';
import Archive from '@lucide/svelte/icons/archive';
import Code from '@lucide/svelte/icons/code';
import DatabaseBackup from '@lucide/svelte/icons/database-backup';
import FileCheck from '@lucide/svelte/icons/file-check';
import FolderOpen from '@lucide/svelte/icons/folder-open';
import HardDrive from '@lucide/svelte/icons/hard-drive';
import History from '@lucide/svelte/icons/history';
import KeyRound from '@lucide/svelte/icons/key-round';
import Lock from '@lucide/svelte/icons/lock';
import Plug from '@lucide/svelte/icons/plug';
import ReceiptText from '@lucide/svelte/icons/receipt-text';
import RefreshCw from '@lucide/svelte/icons/refresh-cw';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import Smartphone from '@lucide/svelte/icons/smartphone';
import Terminal from '@lucide/svelte/icons/terminal';
import { BENCHMARKS } from '#lib/pages/benchmarks.js';
import { SIGN_IN_URL, SIGN_UP_URL, SIGNUP_OPEN, STATUS_LIVE, STATUS_URL } from '#lib/site.js';
import { supportPath } from '../../../../packages/billing-policy/seller.js';
import {
	GiB,
	MiB,
	MULTIPART_LIMITS,
	S3_OBJECT_SIZE_LIMIT
} from '../../../../packages/storage-policy/upload-limits.js';

/** The S3 endpoint every example uses. */
export const ENDPOINT = 'https://s3.kofra.io';
export const ENDPOINT_HOST = 's3.kofra.io';
export const REGION = 'auto';

/** The WebDAV address. */
export const WEBDAV_URL = 'https://dav.kofra.io';
export const WEBDAV_HOST = 'dav.kofra.io';

const AWS_CLI_DEFAULT_PART_MIB = 8;
const RCLONE_DEFAULT_PART_MIB = 5;

/**
 * The small-file batch settings use 16 MiB parts and up to 16 concurrent requests.
 */
export const PROFILE = {
	partMiB: 16,
	maxParts: MULTIPART_LIMITS.maxParts,
	concurrency: 16,
	/** Largest single upload request (PutObject or UploadPart). */
	maxRequestMiB: MULTIPART_LIMITS.maxRequestMiB,
	awsCliDefaultPartMiB: AWS_CLI_DEFAULT_PART_MIB,
	rcloneDefaultPartMiB: RCLONE_DEFAULT_PART_MIB,
	rcloneDefaultCutoffMiB: 200,
	/** Exact limit when the part size stays at the AWS CLI default. */
	maxObjectFixedAwsCliPartsGiB: (MULTIPART_LIMITS.maxParts * AWS_CLI_DEFAULT_PART_MIB * MiB) / GiB,
	/** Rounded-down limit with the default rclone part size. */
	maxObjectFixedRclonePartsGiB:
		Math.floor((10 * MULTIPART_LIMITS.maxParts * RCLONE_DEFAULT_PART_MIB * MiB) / GiB) / 10,
	/** Largest file a WebDAV client can upload (one request per file). */
	webdavMaxUploadMiB: 99
} as const;

export const LARGE_UPLOAD = {
	objectBytes: MULTIPART_LIMITS.maxObjectBytes,
	partMiB: MULTIPART_LIMITS.recommendedPartMiB,
	maxCopyPartMiB: MULTIPART_LIMITS.maxCopyPartMiB,
	concurrency: 2
} as const;

export const OBJECT_SIZE_SUMMARY = S3_OBJECT_SIZE_LIMIT;

export const AWS_CLI_SIZE_GUIDANCE = `With stock classic AWS CLI settings, known-size files can reach 625 GiB. The client starts at ${PROFILE.awsCliDefaultPartMiB} MiB and doubles the part size as needed to stay within the part count limit. Above 625 GiB it chooses 128 MiB parts, which exceed Kofra’s ${PROFILE.maxRequestMiB} MiB request limit. Streams of unknown size keep the configured part size and reach ${PROFILE.maxObjectFixedAwsCliPartsGiB} GiB with the stock settings.`;

export const RCLONE_SIZE_GUIDANCE = `With stock rclone settings, known-size multipart uploads can reach 1 TB because rclone grows its ${PROFILE.rcloneDefaultPartMiB} MiB parts as needed. Streams of unknown size keep that part size and reach about ${PROFILE.maxObjectFixedRclonePartsGiB} GiB. The stock ${PROFILE.rcloneDefaultCutoffMiB} MiB cutoff leaves a gap: files above ${PROFILE.maxRequestMiB} MiB and below ${PROFILE.rcloneDefaultCutoffMiB} MiB are sent as a single PUT and fail. Set the chunk size and cutoff to ${LARGE_UPLOAD.partMiB} MiB and start with ${LARGE_UPLOAD.concurrency} concurrent parts for large files.`;

export const EARLY_ACCESS = '/early-access';

/** The main call to action: create an account once sign-ups open, early access until then. */
export const PRIMARY_CTA: NavItem = SIGNUP_OPEN
	? { label: 'Create account', href: SIGN_UP_URL }
	: { label: 'Get early access', href: EARLY_ACCESS };

export const PRICING_CTA = { label: 'View pricing', href: '/pricing' };
export const HOME_HERO_ACTIONS = SIGNUP_OPEN
	? ([PRIMARY_CTA, PRICING_CTA] as const)
	: ([PRICING_CTA, PRIMARY_CTA] as const);

export const SWITCH_TO_KOFRA = { label: 'Switch to Kofra', href: '/docs/migrate' } as const;

export const NAV: NavItem[] = [
	{ label: 'Product', href: '/' },
	{ label: 'Pricing', href: '/pricing' },
	{ label: 'Calculator', href: '/calculator' },
	{ label: 'Docs', href: '/docs' },
	{ label: 'Security', href: '/security' }
];

export const FOOTER: FooterColumn[] = [
	{
		heading: 'Product',
		links: [
			{ label: 'Overview', href: '/' },
			{ label: 'Pricing', href: '/pricing' },
			{ label: 'Storage cost calculator', href: '/calculator' },
			{ label: BENCHMARKS.label, href: BENCHMARKS.path },
			{ label: 'Security', href: '/security' }
		]
	},
	{
		heading: 'Developers',
		links: [
			{ label: 'Documentation', href: '/docs' },
			SWITCH_TO_KOFRA,
			{ label: 'aws-cli guide', href: '/docs/aws-cli' },
			{ label: 'rclone guide', href: '/docs/rclone' },
			{ label: 'WebDAV guide', href: '/docs/webdav' },
			{ label: 'S3 compatibility', href: '/docs/s3-compatibility' }
		]
	},
	{
		heading: 'Account',
		links: [
			{ label: 'Sign in', href: SIGN_IN_URL },
			SIGNUP_OPEN
				? { label: 'Create account', href: SIGN_UP_URL }
				: { label: 'Early access', href: EARLY_ACCESS },
			{ label: 'Questions and answers', href: '/faq' },
			{ label: 'Support', href: supportPath },
			...(STATUS_LIVE ? [{ label: 'Service status', href: STATUS_URL }] : [])
		]
	},
	{
		heading: 'Legal',
		links: [
			{ label: 'Terms of service', href: '/legal/terms' },
			{ label: 'Privacy', href: '/legal/privacy' },
			{ label: 'Data processing agreement', href: '/legal/dpa' },
			{ label: 'Licences', href: '/licences' }
		]
	}
];

/* ---------------- Prices ---------------- */

export const FOUNDING_BLOCKS = {
	heading: 'Founding Storage Blocks',
	lead: 'The Founders plan is a prepaid storage block with a limited number of spots.',
	availability: 'Founders capacity and pricing will be announced before purchase opens.'
};

/* ---------------- Features, security, tools ---------------- */

export const FEATURES: Feature[] = [
	{
		icon: Plug,
		title: 'Works with S3 tools',
		body: 'Any tool or SDK that speaks the S3 API can use Kofra. Change the endpoint, keep your scripts.'
	},
	{
		icon: ReceiptText,
		title: 'Pay for storage',
		body: 'Choose usage-based storage or reserve capacity with an upfront term.'
	},
	{
		icon: ShieldCheck,
		title: 'Checked on upload',
		body: 'Kofra verifies the checksum of every upload and rejects a file that arrived damaged.'
	},
	{
		icon: History,
		title: 'Trash and versions',
		body: 'Planned for launch: restore a deleted or overwritten file for 30 days, or 90 days on Team.'
	},
	{
		icon: KeyRound,
		title: 'Scoped access keys',
		body: 'Limit each access key to the buckets it needs, with read-only or read-and-write access per bucket.'
	},
	{
		icon: HardDrive,
		title: 'Mount as a drive',
		body: 'Coming soon: connect over WebDAV from macOS, Windows or Linux and use your own file manager.'
	}
];

export const SECURITY: Feature[] = [
	{
		icon: Lock,
		title: 'Encrypted at rest and in transit',
		body: 'Objects are encrypted at rest, and every connection to Kofra uses HTTPS.'
	},
	{
		icon: FileCheck,
		title: 'Integrity checks',
		body: 'Checksums are verified on upload. Planned for launch: stored data is re-checked on a regular schedule.'
	},
	{
		icon: KeyRound,
		title: 'Least-privilege keys',
		body: 'Grant read-only or read-and-write access per bucket. Revoke a key when you no longer need it.'
	},
	{
		icon: Smartphone,
		title: 'Two-factor sign-in',
		body: 'Planned for launch: authenticator apps and passkeys, required for every member on Team.'
	},
	{
		icon: ScrollText,
		title: 'Audit log',
		body: 'Planned for launch: Team accounts record sign-ins, key changes and deletions, with export.'
	},
	{
		icon: DatabaseBackup,
		title: 'Your data stays portable',
		body: 'The same S3 tools copy data out as easily as in, and downloads within your allowance are free.'
	}
];

export const TOOLS: Tool[] = [
	{ name: 'aws-cli', icon: Terminal },
	{ name: 'rclone', icon: RefreshCw },
	{ name: 'restic', icon: Archive },
	{ name: 'Cyberduck', icon: FolderOpen },
	{ name: 'WebDAV', icon: HardDrive, note: 'coming soon' },
	{ name: 'Any S3 SDK', icon: Code }
];

/** Quick-start examples on the home page; the full steps are on /docs. */
export const TOOL_EXAMPLES: {
	id: string;
	name: string;
	kind: string;
	blurb: string;
	code: string;
}[] = [
	{
		id: 'aws-cli',
		name: 'aws-cli',
		kind: 'Command line',
		blurb: 'The AWS command line, pointed at the Kofra endpoint.',
		code: `aws configure --profile kofra   # region: ${REGION}\naws configure set s3.addressing_style path --profile kofra\naws configure set s3.multipart_threshold 16MB --profile kofra\naws configure set s3.multipart_chunksize 16MB --profile kofra\naws configure set s3.max_concurrent_requests 16 --profile kofra\naws configure set s3.preferred_transfer_client classic --profile kofra\naws s3 sync ./photos s3://my-bucket/photos/ \\\n  --profile kofra --endpoint-url ${ENDPOINT}`
	},
	{
		id: 'rclone',
		name: 'rclone',
		kind: 'Sync and mount',
		blurb: 'Copy, sync and mount. Also moves files from other clouds.',
		code: `rclone config create kofra s3 provider=Other env_auth=true \\\n  endpoint=${ENDPOINT} region=${REGION} force_path_style=true \\\n  upload_cutoff=16M chunk_size=16M upload_concurrency=1 \\\n  disable_http2=true no_check_bucket=true\nrclone copy ./projects kofra:my-bucket/projects --transfers 16`
	},
	{
		id: 'restic',
		name: 'restic',
		kind: 'Backup',
		blurb: 'Encrypted, deduplicated backups of laptops and servers.',
		code: `export AWS_DEFAULT_REGION=${REGION}\nrestic -r s3:${ENDPOINT}/my-backups init\nrestic -r s3:${ENDPOINT}/my-backups backup ~/`
	},
	{
		id: 'cyberduck',
		name: 'Cyberduck',
		kind: 'Desktop app',
		blurb: 'A file browser for macOS and Windows, using path-style S3 requests.',
		code: `Connection type:   S3 (Deprecated path style requests)\nServer:            ${ENDPOINT_HOST}\nAccess Key ID:     your key ID\nSecret Access Key: your secret key`
	}
];

/* ---------------- Questions ---------------- */

export const FAQ_GENERAL: FaqItem[] = [
	{
		q: 'What is Kofra?',
		a: 'Kofra is cloud object storage with an S3-compatible API. You keep files in buckets and reach them with tools such as aws-cli, rclone and restic, or with any S3 SDK.'
	},
	SIGNUP_OPEN
		? {
				q: 'How do I sign up?',
				a: 'Create an account in the Kofra console. After payment, create a bucket and an access key, and follow the guide for your tool.'
			}
		: {
				q: 'Can I sign up now?',
				a: 'Not yet. Kofra is in early access and is not open for sign-ups. The early access page will say when accounts open.'
			},
	{
		q: 'Which tools and SDKs work with Kofra?',
		a: `Any client that supports S3 with a custom endpoint, including aws-cli, the AWS SDKs, rclone, restic, Cyberduck and most backup software. Set the endpoint to ${ENDPOINT_HOST}, the region to ${REGION}, use path-style requests and a Kofra access key.`
	},
	{
		q: 'Can I mount Kofra as a drive?',
		a: `WebDAV access, for mounting Kofra in Finder, File Explorer or a Linux file manager, is coming soon. WebDAV uploads files of up to ${PROFILE.webdavMaxUploadMiB} MiB. For larger files, and until WebDAV opens, rclone can mount a bucket as a drive.`
	},
	{
		q: 'How large can one file be?',
		a: `${OBJECT_SIZE_SUMMARY} Upload with an S3 client such as aws-cli, rclone or boto3, and set the part size in that client.`
	}
];

export const FAQ_PRICING: FaqItem[] = [
	{
		q: 'How is storage billed?',
		a: 'Pay-as-you-go usage is billed at the end of each billing month. Prepaid capacity plans are paid up front.'
	},
	{
		q: 'Do downloads or API requests cost extra?',
		a: 'API requests are free. Plans include a monthly download allowance. Extra downloads are charged per GB.'
	},
	{
		q: 'Is there a minimum storage duration?',
		a: 'You can delete files at any time. On metered plans this reduces your average usage. The plan’s monthly minimum still applies. A Founding Storage Block has a fixed price for the vault capacity you choose.'
	}
];

export const FAQ_DATA: FaqItem[] = [
	{
		q: 'How is my data protected?',
		a: 'Objects are encrypted at rest, connections use HTTPS, and every upload is checked against its checksum. A trash that keeps deleted files for 30 days (90 days on Team) is planned for launch.'
	},
	{
		q: 'Can I move my data out again?',
		a: 'Yes. The same S3 tools copy data out as easily as in, and downloads within your allowance are free.'
	}
];

/** The short list on the home page; /faq has all of them. */
export const FAQ_HOME: FaqItem[] = [
	FAQ_GENERAL[0]!,
	FAQ_GENERAL[2]!,
	FAQ_PRICING[0]!,
	FAQ_PRICING[1]!,
	FAQ_DATA[0]!
];

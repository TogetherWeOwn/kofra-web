import type { Block } from '#lib/blocks.js';
import { estimateMonthly, formatCost, migrationCommands } from '#lib/calculator.js';
import { PROFILE } from '#lib/content.js';
import { MIGRATION_PROVIDERS, migrationPath, type MigrationProvider } from '#lib/pages/migrate.js';
import {
	COMPARISON_PRICE_LABEL,
	COMPETITOR_PRICES,
	ESTIMATE_RATES,
	GB_PER_TB,
	PLANNED_PAYG_PER_TB,
	type PaygRates
} from '#lib/pricing-config.js';
import type { PriceList } from '#lib/server/plans.js';

export const DEFAULT_COMPARISON_PROVIDER = MIGRATION_PROVIDERS[0];

export const CALCULATOR = {
	heading: 'S3 storage cost calculator',
	label: 'Storage cost calculator',
	pricingLink: { label: 'Pricing', href: '/pricing' },
	guideLink: {
		label: 'View migration guide',
		href: migrationPath(DEFAULT_COMPARISON_PROVIDER.slug)
	},
	description:
		'Compare monthly storage costs for Kofra, AWS S3, Backblaze B2, Wasabi, Cloudflare R2 and Google Cloud Storage.',
	lead: 'Compare monthly storage and download costs, then get commands to copy your files to Kofra.',
	priceNote: COMPARISON_PRICE_LABEL,
	usageHeading: 'Your monthly usage',
	migrationHeading: '1-Click Migration',
	migrationLead:
		'Choose your source and destination buckets, then copy a command to run in your terminal.',
	migrationLink: 'Get migration commands'
};

export const USAGE = {
	storage: { initial: 5, max: 100_000, step: 0.001 },
	downloads: { initial: 1000, max: 100_000_000, step: 1 }
};
export const STORAGE_RANGE = `0–${USAGE.storage.max.toLocaleString('en-US')} TB, in steps of ${USAGE.storage.step} TB.`;
export const DOWNLOAD_RANGE = `0–${USAGE.downloads.max.toLocaleString('en-US')} GB, in whole GB.`;
export const BUCKET_FORMAT =
	'3–63 lowercase letters, numbers or hyphens. Start and end with a letter or number.';

export const PLANNED_ESTIMATE_NOTE =
	'Kofra’s planned estimate uses the published storage rate. It excludes the monthly minimum and any download charges.';
export const LIVE_ESTIMATE_NOTE =
	'Kofra’s pay-as-you-go estimate applies the monthly storage minimum and bills extra downloads after the allowance based on your average storage.';

export const COMPARISON_PROVIDERS = {
	'aws-s3': 'aws',
	'backblaze-b2': 'b2',
	wasabi: 'wasabi',
	'cloudflare-r2': 'r2',
	'google-cloud-storage': 'gcs'
} as const satisfies Record<MigrationProvider['slug'], keyof typeof COMPETITOR_PRICES>;

export function paygRates(list: PriceList | null): PaygRates | null {
	const plan = list?.plans.find(
		(p) =>
			p.capacity_tb === null &&
			p.downloads_tb === null &&
			p.interval === 'month' &&
			p.interval_count === 1
	);
	return list && plan
		? {
				perTB: plan.amount,
				minimumMonthly: plan.minimum_monthly ?? 0,
				downloadMultiple: list.download_multiple,
				extraPerGB: list.extra_per_gb
			}
		: null;
}

export function estimateRows(payg: PaygRates | null) {
	const estimate = estimateMonthly(
		USAGE.storage.initial,
		USAGE.downloads.initial,
		ESTIMATE_RATES,
		PLANNED_PAYG_PER_TB,
		payg
	);
	return (
		[
			{
				provider: 'kofra',
				name: payg ? 'Kofra pay as you go' : 'Kofra planned storage only',
				unavailable: ''
			},
			{ provider: 'aws', name: COMPETITOR_PRICES.aws.name, unavailable: 'Contact AWS' },
			{ provider: 'wasabi', name: COMPETITOR_PRICES.wasabi.name, unavailable: 'Outside policy' },
			{ provider: 'b2', name: COMPETITOR_PRICES.b2.name, unavailable: '' },
			{ provider: 'r2', name: COMPETITOR_PRICES.r2.name, unavailable: '' },
			{ provider: 'gcs', name: COMPETITOR_PRICES.gcs.name, unavailable: '' }
		] as const
	).map((row) => {
		const amount = estimate[row.provider];
		return { ...row, amount, cost: amount === null ? row.unavailable : formatCost(amount) };
	});
}

const { aws, wasabi, b2, r2, gcs } = COMPETITOR_PRICES;
export const ESTIMATE_NOTES: Block[] = [
	{
		type: 'p',
		text: `USD per month. 1 TB = ${GB_PER_TB.toLocaleString('en-US')} GB. Estimates cover average storage and internet downloads. Taxes, API request fees, discounts and early deletion charges are excluded.`
	},
	{
		type: 'ul',
		items: [
			`AWS S3 Standard (US region) uses US East (N. Virginia) storage rates and internet download tiers. The estimate assumes all ${aws.freeDownloadGB} GB of the shared monthly download allowance are available. AWS quotes downloads above 500 TB separately. [Pricing source](${aws.source}).`,
			`Wasabi pay-as-you-go has a ${wasabi.minimumBillingTB} TB monthly minimum and a ${wasabi.minimumStorageDays}-day minimum storage duration. Downloads above active storage fall outside its free download policy. The comparison uses average storage as an estimate of active storage. [Pricing source](${wasabi.source}).`,
			`Backblaze B2 includes the first ${b2.freeStorageGB} GB of storage and downloads up to ${b2.downloadMultiple}× average storage. [Pricing source](${b2.source}).`,
			`Cloudflare R2 Standard has free direct internet downloads. The estimate assumes all ${r2.freeStorageGB} GB-months of free storage are available and uses average storage as a proxy for the average of daily peaks. [Pricing source](${r2.source}).`,
			`Google Cloud Storage uses Standard rates in Iowa and public internet downloads to North America. The estimate assumes all ${gcs.freeStorageGB} GiB-months of free storage and ${gcs.freeDownloadGB} GiB of free downloads are available. [Pricing source](${gcs.source}).`
		]
	}
];

export const MIGRATION_SOURCES = [
	{
		id: 'aws',
		name: 'AWS S3',
		setup:
			'Use an AWS CLI profile or rclone remote named aws, configured for your source bucket’s region.'
	},
	{
		id: 'wasabi',
		name: wasabi.name,
		setup:
			'Use an AWS CLI profile or rclone remote named wasabi. Set its region and endpoint to match your Wasabi bucket.'
	},
	{
		id: 'b2',
		name: b2.name,
		setup:
			'Use an AWS CLI profile or rclone remote named b2. Set its region and S3-compatible endpoint to match your Backblaze bucket.'
	}
] as const;

export const EXAMPLE_BUCKETS = { source: 'source-bucket', destination: 'my-bucket' };
const command = migrationCommands(
	MIGRATION_SOURCES[0],
	EXAMPLE_BUCKETS.source,
	EXAMPLE_BUCKETS.destination,
	PROFILE.concurrency
)!;
export const MIGRATION_METHODS = [
	{
		id: 'rclone',
		title: 'rclone · Direct copy',
		help: 'Follow the [rclone setup guide](/docs/rclone#remote) to create the `kofra` remote. The copy command checks the files after transfer.',
		code: command.rclone
	},
	{
		id: 'aws',
		title: 'AWS CLI · Copy through your computer',
		help: 'Follow the [AWS CLI setup guide](/docs/aws-cli#profile) to create the `kofra` profile. Run from a folder with space for the whole bucket. Use rclone if two file names would map to the same local path or if you need to avoid a local copy.',
		code: command.aws
	}
] as const;

export const MIGRATION_NOTES: Block[] = [
	{
		type: 'p',
		text: 'Create an empty destination bucket in Kofra first. The commands copy current files and leave the source in place. Check the destination before switching your tools. Your source provider may charge for downloads.'
	}
];

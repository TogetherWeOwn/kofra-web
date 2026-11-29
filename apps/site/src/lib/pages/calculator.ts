import type { Block } from '#lib/blocks.js';
import { estimateMonthly, formatCost, formatSavings, migrationCommands } from '#lib/calculator.js';
import { EXAMPLE_NOTE, PROFILE } from '#lib/content.js';
import { COMPETITOR_PRICES, ESTIMATE_RATES, GB_PER_TB, PRICE } from '#lib/pricing-config.js';

export const CALCULATOR = {
	heading: 'S3 bill savings calculator',
	label: 'Savings calculator',
	description:
		'Estimate your monthly Kofra S3 bill against AWS S3, Wasabi and Backblaze B2, then get commands to copy your files to Kofra.',
	lead: 'Compare monthly storage and download costs, then get commands to copy your files to Kofra.',
	priceNote: EXAMPLE_NOTE,
	usageHeading: 'Your monthly usage',
	kofraPlan: 'Kofra S3 · Storage plan',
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

export const INITIAL_ESTIMATE = estimateMonthly(
	USAGE.storage.initial,
	USAGE.downloads.initial,
	ESTIMATE_RATES
);
export const ESTIMATE_ROWS = (
	[
		{ id: 'aws', unavailable: 'Contact AWS' },
		{ id: 'wasabi', unavailable: 'Outside policy' },
		{ id: 'b2', unavailable: '' }
	] as const
).map(({ id: provider, unavailable }) => {
	const amount = INITIAL_ESTIMATE[provider];
	return {
		provider,
		name: COMPETITOR_PRICES[provider].name,
		cost: amount === null ? unavailable : formatCost(amount),
		savings: formatSavings(amount, INITIAL_ESTIMATE.kofra),
		unavailable
	};
});

const { aws, wasabi, b2 } = COMPETITOR_PRICES;
export const ESTIMATE_NOTES: Block[] = [
	{
		type: 'p',
		text: `USD per month. 1 TB = ${GB_PER_TB.toLocaleString('en-US')} GB. Estimates cover average storage and internet downloads. Taxes, API request fees, discounts and early deletion charges are excluded.`
	},
	{
		type: 'ul',
		items: [
			`[Kofra Storage](/pricing) includes downloads up to ${PRICE.downloadMultiple}× average storage, with a ${formatCost(PRICE.minimumMonthly * 100)} minimum bill when there are charges. This estimate covers the pay-as-you-go Storage plan.`,
			`[AWS S3 Standard](${aws.source}) uses US East (N. Virginia) storage rates and internet download tiers. The estimate assumes all ${aws.freeDownloadGB} GB of the shared monthly download allowance are available. AWS quotes downloads above 500 TB separately.`,
			`[Wasabi pay-as-you-go](${wasabi.source}) has a ${wasabi.minimumBillingTB} TB monthly minimum and a ${wasabi.minimumStorageDays}-day minimum storage duration. Downloads above active storage fall outside its free download policy. The comparison uses average storage as an estimate of active storage.`,
			`[Backblaze B2](${b2.source}) includes the first ${b2.freeStorageGB} GB of storage and downloads up to ${b2.downloadMultiple}× average storage.`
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

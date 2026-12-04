import defaults from '../../../../packages/billing-policy/defaults.json';

export const COMPARISON_PRICE_LABEL = `Public list prices as of ${defaults.COMPARISON_PRICES_CHECKED_ON}, from each provider's pricing page`;

export const GB_PER_TB = 1000;
export const PLANNED_PAYG_PER_TB = 7.49;

export type PaygRates = {
	perTB: number;
	minimumMonthly: number;
	downloadMultiple: number;
	extraPerGB: number;
};
const GIB_PER_TIB = 1024;
const DECIMAL_GB_PER_GIB = 2 ** 30 / 1e9;
const DECIMAL_GB_PER_TIB = DECIMAL_GB_PER_GIB * GIB_PER_TIB;

type Tier = { upTo?: number; rate: number };

type AwsPricing = {
	name: string;
	source: string;
	decimalGBPerBillingGB: number;
	freeDownloadGB: number;
	maxDownloadGB: number;
	storageTiers: readonly Tier[];
	downloadTiers: readonly Tier[];
};

export const COMPETITOR_PRICES = {
	aws: {
		name: 'AWS S3 Standard (US region)',
		source: 'https://aws.amazon.com/s3/pricing/',
		decimalGBPerBillingGB: DECIMAL_GB_PER_GIB,
		freeDownloadGB: 100,
		maxDownloadGB: 500 * GIB_PER_TIB,
		storageTiers: [
			{ upTo: 50 * GIB_PER_TIB, rate: 0.023 },
			{ upTo: 500 * GIB_PER_TIB, rate: 0.022 },
			{ rate: 0.021 }
		],
		downloadTiers: [
			{ upTo: 10 * GIB_PER_TIB, rate: 0.09 },
			{ upTo: 50 * GIB_PER_TIB, rate: 0.085 },
			{ upTo: 150 * GIB_PER_TIB, rate: 0.07 },
			{ rate: 0.05 }
		]
	} satisfies AwsPricing,
	wasabi: {
		name: 'Wasabi',
		source: 'https://wasabi.com/pricing/faq',
		perBillingTB: 7.99,
		decimalGBPerBillingTB: DECIMAL_GB_PER_TIB,
		minimumBillingTB: 1,
		downloadMultiple: 1,
		minimumStorageDays: 90
	},
	b2: {
		name: 'Backblaze B2',
		source: 'https://www.backblaze.com/cloud-storage/pricing',
		perTB: 6.95,
		freeStorageGB: 10,
		downloadMultiple: 3,
		extraPerGB: 0.01
	},
	r2: {
		name: 'Cloudflare R2 Standard',
		source: 'https://developers.cloudflare.com/r2/pricing/',
		perGB: 0.015,
		freeStorageGB: 10
	},
	gcs: {
		name: 'Google Cloud Storage Standard (Iowa)',
		source: 'https://cloud.google.com/storage/pricing',
		decimalGBPerBillingGB: DECIMAL_GB_PER_GIB,
		perBillingGB: 0.02,
		freeStorageGB: 5,
		freeDownloadGB: 100,
		downloadTiers: [
			{ upTo: 10 * GIB_PER_TIB, rate: 0.12 },
			{ upTo: 150 * GIB_PER_TIB, rate: 0.11 },
			{ rate: 0.08 }
		]
	}
} as const;

export const ESTIMATE_RATES = { ...COMPETITOR_PRICES, gbPerTB: GB_PER_TB };

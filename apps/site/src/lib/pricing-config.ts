import type defaults from '../../../../packages/billing-policy/defaults.json';

declare const __KOFRA_BILLING_DEFAULTS__: typeof defaults;

export const PLANS_CONFIG: typeof defaults = __KOFRA_BILLING_DEFAULTS__;

export const PRICE = {
	perTB: PLANS_CONFIG.PRICE_STORAGE_PER_TB,
	teamPerTB: PLANS_CONFIG.PRICE_TEAM_PER_TB,
	extraPerGB: PLANS_CONFIG.PRICE_EXTRA_PER_GB,
	downloadMultiple: PLANS_CONFIG.DOWNLOAD_MULTIPLE,
	minimumMonthly: PLANS_CONFIG.MINIMUM_MONTHLY
};

export const COMPARISON_PRICE_LABEL = `Public list prices as of ${PLANS_CONFIG.COMPARISON_PRICES_CHECKED_ON}, from each provider's pricing page`;

export const GB_PER_TB = 1000;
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
	}
} as const;

export const ESTIMATE_RATES = { kofra: PRICE, ...COMPETITOR_PRICES, gbPerTB: GB_PER_TB };

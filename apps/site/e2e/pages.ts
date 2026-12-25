export const PAGES = [
	'/',
	'/pricing',
	'/calculator',
	'/benchmarks',
	'/docs',
	'/docs/migrate',
	'/docs/migrate/aws-s3',
	'/docs/migrate/backblaze-b2',
	'/docs/migrate/wasabi',
	'/docs/migrate/cloudflare-r2',
	'/docs/migrate/google-cloud-storage',
	'/docs/api',
	'/docs/aws-cli',
	'/docs/rclone',
	'/docs/webdav',
	'/docs/s3-compatibility',
	'/faq',
	'/support',
	'/security',
	'/early-access',
	'/legal/terms',
	'/legal/privacy',
	'/legal/dpa',
	'/licences'
] as const;

export const WAITLIST_RESULT_PAGES = [
	'/early-access/sent',
	'/early-access/try-again',
	'/early-access/confirmed',
	'/early-access/link-expired'
] as const;

export const VIEWPORTS = [
	{ name: 'desktop', width: 1440, height: 900 },
	{ name: 'mobile', width: 390, height: 844 }
] as const;

export const THEMES = ['light', 'dark'] as const;

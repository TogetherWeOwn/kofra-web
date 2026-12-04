// Copy for the home page. The page template and its Markdown twin both read from here.
import { ENDPOINT, OBJECT_SIZE_SUMMARY, REGION } from '#lib/content.js';
import { BENCHMARKS, RECOVERY_DRILL } from '#lib/pages/benchmarks.js';
import { SIGNUP_OPEN } from '#lib/site.js';

export const HOME = {
	title: 'Kofra: S3-compatible cloud storage',
	description:
		'S3-compatible cloud object storage for backups, media and archives. Choose usage-based storage or reserve fixed capacity. Works with aws-cli, rclone and restic.',
	hero: {
		eyebrow: 'Kofra Object Storage',
		heading: 'S3-compatible cloud storage for backups, media and archives',
		lead: 'Keep any amount of data in buckets you reach with aws-cli, rclone, restic or any S3 SDK. Choose usage-based storage or reserve fixed capacity.',
		proof: ['Usage-based storage', 'Fixed-capacity backup vaults'],
		fine: SIGNUP_OPEN ? '' : 'Kofra is in early access.'
	},
	features: {
		heading: 'Everything you need from object storage',
		lead: 'The features you expect from an S3 provider, with a bill you can predict.'
	},
	s3: {
		heading: 'Use the S3 API you already know',
		lead: 'Kofra implements the S3 API for buckets, objects, multipart uploads and presigned URLs. Point your tool at the Kofra endpoint and use a Kofra access key.',
		facts: [
			['Endpoint', ENDPOINT],
			['Region', REGION],
			['Addressing', 'Path-style'],
			['Largest file', OBJECT_SIZE_SUMMARY]
		] as [string, string][],
		more: 'Read the quick-start guides'
	},
	pricing: {
		heading: 'Simple, predictable pricing',
		lead: 'Plan prices will be announced before purchases open.',
		more: 'Compare plans in detail'
	},
	security: {
		heading: 'Security and data integrity',
		lead: 'How Kofra protects and checks your data.',
		recoveryProof: `In a production drill on ${RECOVERY_DRILL.date}, ${RECOVERY_DRILL.objectsMatched} objects recovered from long-term storage matched their original size and checksum. See the [storage recovery drill results](${BENCHMARKS.path}#${RECOVERY_DRILL.sectionId}).`
	},
	faq: {
		heading: 'Frequently asked questions',
		more: 'All questions'
	},
	cta: SIGNUP_OPEN
		? {
				heading: 'Choose a paid storage plan',
				lead: 'Create an account and make your first payment before uploading.'
			}
		: {
				heading: 'Kofra is in early access',
				lead: 'Accounts are not open yet. Read the docs now, and check back for sign-ups.'
			}
};

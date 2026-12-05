import type { Block } from '#lib/blocks.js';

export const BENCHMARKS = {
	path: '/benchmarks',
	label: 'Benchmarks',
	heading: 'Built on Kofra',
	lead: 'S3 upload, download and recovery benchmarks, and the storage behind Riaklo Mail.',
	description:
		'See measured Kofra S3 upload and download speeds, latency and cache recovery results, plus how Riaklo Mail uses Kofra object storage.'
};

export const RECOVERY_DRILL = {
	sectionId: 'recovery-from-long-term-storage',
	date: 'November 20, 2026',
	objectsMatched: '30 of 30'
};

export const BENCHMARKS_BLOCKS: Block[] = [
	{ type: 'h2', text: 'Riaklo Mail' },
	{
		type: 'p',
		text: 'Riaklo Mail is a webmail service built with Kofra as its S3-compatible storage backend. Its storage integration keeps original email messages as objects so they can be retrieved intact.'
	},
	{ type: 'h2', text: 'Upload and cached download' },
	{
		type: 'p',
		text: 'Kofra transfer drill, November 25, 2026. A client uploaded a 1 GiB test object in 16 MiB parts, four at a time, then downloaded it from cache in one S3 request. The figures are medians from three runs in an isolated test environment. Each download matched the upload’s SHA-256 checksum.'
	},
	{
		type: 'dl',
		items: [
			['Multipart upload', '**28.90 MiB/s** median'],
			['Cached download', '**22.65 MiB/s** median'],
			['Time to first byte', '**905 ms** median, measured by the download client']
		]
	},
	{ type: 'h2', text: 'Recovery from long-term storage', id: RECOVERY_DRILL.sectionId },
	{
		type: 'p',
		text: `Kofra production drill, ${RECOVERY_DRILL.date}. We confirmed the cache and temporary upload copies were absent before downloading each object over S3. Reads ran one at a time, using range requests for objects above 2 GiB. We verified each result against the original size and checksum and checked that the read rebuilt the cache.`
	},
	{
		type: 'dl',
		items: [
			[
				'Objects recovered',
				`**${RECOVERY_DRILL.objectsMatched}** matched the original size and checksum`
			],
			['Data recovered', '**15.89 GB** across the sample'],
			['Download throughput', '**8.57 MiB/s** across the measured download time'],
			['Time to first byte', '**3.51 s** median, measured by the download client including TLS']
		]
	},
	{
		type: 'p',
		text: 'On a cache miss, Kofra reads from long-term storage and verifies the data as it rebuilds the cache. See [how Kofra protects your data](/security).'
	},
	{
		type: 'p',
		text: 'Compare pay-as-you-go and prepaid storage on the [Pricing](/pricing) page.'
	}
];

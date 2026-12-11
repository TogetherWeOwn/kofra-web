import { describe, expect, it } from 'vitest';
import {
	EARLY_ACCESS,
	ENDPOINT,
	FOOTER,
	LARGE_UPLOAD,
	PRIMARY_CTA,
	PROFILE,
	TOOL_EXAMPLES
} from './content';
import { llmsTxt } from './discovery';
import { PAGES } from './registry';
import { AWS_CLI_BLOCKS } from './pages/aws-cli';
import { RCLONE_BLOCKS } from './pages/rclone';
import {
	SIGN_IN_URL,
	SIGN_UP_URL,
	SIGNUP_OPEN,
	STATUS_LIVE,
	STATUS_NOTE,
	STATUS_URL
} from './site';
import type { Block } from './blocks';

const links = FOOTER.flatMap((c) => c.links);
const code = (blocks: Block[]) =>
	blocks.flatMap((b) => (b.type === 'code' ? [b.code] : [])).join('\n');

describe('launch switches, default build', () => {
	it('keeps sign-ups and the status page off', () => {
		expect(SIGNUP_OPEN).toBe(false);
		expect(STATUS_LIVE).toBe(false);
	});

	it('points the main call to action at early access', () => {
		expect(PRIMARY_CTA).toEqual({ label: 'Get early access', href: EARLY_ACCESS });
		expect(links.some((l) => l.href === SIGN_UP_URL)).toBe(false);
	});

	it('always links sign-in to the console', () => {
		expect(SIGN_IN_URL).toBe('https://console.kofra.app/sign-in');
		expect(links).toContainEqual({ label: 'Sign in', href: SIGN_IN_URL });
	});

	it('does not link the status page until it is live', () => {
		expect(STATUS_URL).toBe('/status');
		expect(links.some((l) => l.href === STATUS_URL)).toBe(false);
	});

	it('says early access in the footer', () => {
		expect(STATUS_NOTE).toBe('Kofra is in early access.');
	});

	it('says WebDAV is not open yet before the WebDAV guide begins', () => {
		const md = PAGES.find((p) => p.path === '/docs/webdav')!.markdown();
		const notice = md.indexOf('WebDAV is not open yet');
		expect(notice).toBeGreaterThan(-1);
		expect(notice).toBeLessThan(md.indexOf('## Connection settings'));
	});
});

describe('documented client profile', () => {
	it('uses the customer endpoint everywhere', () => {
		expect(ENDPOINT).toBe('https://s3.kofra.io');
		for (const p of PAGES) expect(p.markdown(), p.path).not.toContain('s3.kofra.app');
	});

	it('matches the small-file settings and live S3 limits', () => {
		expect(PROFILE.partMiB).toBe(16);
		expect(PROFILE.maxParts).toBe(10_000);
		expect(PROFILE.concurrency).toBe(16);
		expect(PROFILE.maxRequestMiB).toBe(99);
		expect(PROFILE.awsCliDefaultPartMiB).toBe(8);
		expect(PROFILE.maxObjectFixedAwsCliPartsGiB).toBe(78.125);
		expect(PROFILE.rcloneDefaultPartMiB).toBe(5);
		expect(PROFILE.rcloneDefaultCutoffMiB).toBe(200);
		expect(PROFILE.maxObjectFixedRclonePartsGiB).toBe(48.8);
		expect(LARGE_UPLOAD.objectBytes).toBe(1_000_000_000_000);
		expect(LARGE_UPLOAD.maxCopyPartMiB).toBe(16);
		expect(Math.ceil(LARGE_UPLOAD.objectBytes / (LARGE_UPLOAD.partMiB * 1024 ** 2))).toBe(9935);
	});

	it('sets the full aws-cli profile', () => {
		const c = code(AWS_CLI_BLOCKS);
		for (const line of [
			'endpoint_url = https://s3.kofra.io',
			'addressing_style = path',
			'multipart_threshold = 16MB',
			'multipart_chunksize = 16MB',
			'max_concurrent_requests = 16',
			'preferred_transfer_client = classic'
		])
			expect(c).toContain(line);
	});

	it('sets the full rclone remote', () => {
		const c = code(RCLONE_BLOCKS);
		for (const line of [
			'force_path_style = true',
			'upload_cutoff = 16M',
			'chunk_size = 16M',
			'upload_concurrency = 1',
			'disable_http2 = true',
			'no_check_bucket = true',
			'--transfers 16'
		])
			expect(c).toContain(line);
	});

	it('gives AI assistants the same limits and status as the pages', () => {
		const t = llmsTxt();
		expect(t).toContain('up to 99 MiB');
		const tunedLimit = 'Up to 1 TB per object with 96 MiB parts.';
		expect(t).toContain(`Object size limit: ${tunedLimit}`);
		for (const path of ['/', '/faq', '/docs', '/docs/rclone']) {
			const page = PAGES.find((p) => p.path === path)!;
			expect(page.markdown(), path).toContain(tunedLimit);
		}
		for (const path of ['/docs/aws-cli', '/docs/s3-compatibility']) {
			const page = PAGES.find((p) => p.path === path)!;
			expect(page.markdown(), path).toContain('1 TB');
			expect(page.markdown(), path).toContain('96 MiB');
		}
		expect(t).toContain('96 MiB multipart threshold or upload cutoff, and 2 concurrent requests');
		expect(t).not.toMatch(/\b95\s?(MiB|M)\b/);
		expect(t).toContain('It is in early access: not yet open for sign-ups');
	});

	it('distinguishes known-size files from streams with default client settings', () => {
		const markdown = (path: string) => PAGES.find((p) => p.path === path)!.markdown();
		for (const path of ['/docs', '/docs/aws-cli', '/docs/s3-compatibility']) {
			expect(markdown(path), path).toContain(
				'With stock classic AWS CLI settings, known-size files can reach 625 GiB.'
			);
			expect(markdown(path), path).toContain(
				'Streams of unknown size keep the configured part size and reach 78.125 GiB'
			);
		}
		for (const path of ['/docs', '/docs/rclone', '/docs/s3-compatibility']) {
			expect(markdown(path), path).toContain(
				'With stock rclone settings, known-size multipart uploads can reach 1 TB'
			);
			expect(markdown(path), path).toContain(
				'Streams of unknown size keep that part size and reach about 48.8 GiB.'
			);
			expect(markdown(path), path).toContain('files above 99 MiB and below 200 MiB');
		}
	});

	it('sets the 1 TB AWS CLI and rclone upload profiles', () => {
		const aws = code(
			AWS_CLI_BLOCKS.filter((b) => b.type === 'code' && b.title === 'Set up 1 TB uploads')
		);
		expect(aws).toContain('s3.preferred_transfer_client classic --profile kofra');
		expect(aws).toContain('s3.multipart_threshold 96MB --profile kofra');
		expect(aws).toContain('s3.multipart_chunksize 96MB --profile kofra');
		expect(aws).toContain('s3.max_concurrent_requests 2 --profile kofra');
		const rclone = code(RCLONE_BLOCKS);
		expect(rclone).toContain('--s3-chunk-size 96M');
		expect(rclone).toContain('--s3-upload-cutoff 96M');
		expect(rclone).toContain('--s3-upload-concurrency 2');
	});

	it('directs production uploads to S3 clients', () => {
		const faq = PAGES.find((p) => p.path === '/faq')!.markdown();
		const compatibility = PAGES.find((p) => p.path === '/docs/s3-compatibility')!.markdown();
		expect(faq).toContain('Upload with an S3 client such as aws-cli, rclone or boto3');
		expect(compatibility).toContain('1,000,000,000,000 bytes');
		expect(compatibility).toContain('9,935 parts');
		expect(compatibility).toContain('Single PUT (PutObject) | 99 MiB');
		expect(compatibility).toContain('Decoded part size (UploadPart) | 5 MiB to 99 MiB');
		expect(compatibility).toContain('Copied part size (UploadPartCopy) | Up to 16 MiB');
		expect(faq).not.toContain('The console uses');
		expect(compatibility).not.toContain('The console uses');
	});

	it('sets the profile in every command form, including the home examples', () => {
		const blocks = (bs: Block[]) => bs.flatMap((b) => (b.type === 'code' ? [b.code] : []));
		const home = (id: string) => TOOL_EXAMPLES.find((t) => t.id === id)!.code;
		const rcloneCreate = [
			...blocks(RCLONE_BLOCKS).filter((c) => c.startsWith('rclone config create')),
			home('rclone')
		];
		expect(rcloneCreate).toHaveLength(2);
		for (const c of rcloneCreate)
			for (const opt of [
				'force_path_style=true',
				'upload_cutoff=16M',
				'chunk_size=16M',
				'upload_concurrency=1',
				'disable_http2=true',
				'no_check_bucket=true'
			])
				expect(c).toContain(opt);
		const awsSet = [
			blocks(AWS_CLI_BLOCKS).find((c) => c.includes('aws configure set'))!,
			home('aws-cli')
		];
		for (const c of awsSet)
			for (const opt of [
				's3.addressing_style path',
				's3.multipart_threshold 16MB',
				's3.multipart_chunksize 16MB',
				's3.max_concurrent_requests 16',
				's3.preferred_transfer_client classic'
			])
				expect(c).toContain(opt);
	});
});

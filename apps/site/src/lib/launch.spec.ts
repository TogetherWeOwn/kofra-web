// Launch wiring (account links, status link, switches) and the documented client profile.
// The switches are compile-time constants; this suite checks the default (staging) build. The
// switched-on build is checked in CI by scripts/check-launch.mjs.
import { describe, expect, it } from 'vitest';
import { EARLY_ACCESS, ENDPOINT, FOOTER, PRIMARY_CTA, PROFILE, TOOL_EXAMPLES } from './content';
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
});

describe('documented client profile', () => {
	it('uses the customer endpoint everywhere', () => {
		expect(ENDPOINT).toBe('https://s3.kofra.io');
		for (const p of PAGES) expect(p.markdown(), p.path).not.toContain('s3.kofra.app');
	});

	it('matches the measured limits', () => {
		// Exactly 10,000 full 16 MiB parts. Larger parts use 8 MiB slices,
		// with a lower limit when their last slices are partial.
		expect(PROFILE.partMiB).toBe(16);
		expect(PROFILE.maxParts).toBe(10_000);
		expect(PROFILE.concurrency).toBe(16);
		expect(PROFILE.maxRequestMiB).toBe(99);
		expect(PROFILE.maxObjectGiB).toBe(156.25);
		expect(PROFILE.awsCliDefaultPartMiB).toBe(8);
		expect(PROFILE.maxObjectFixedAwsCliPartsGiB).toBe(78.125);
		expect(PROFILE.rcloneDefaultPartMiB).toBe(5);
		expect(PROFILE.rcloneDefaultCutoffMiB).toBe(200);
		expect(PROFILE.maxObjectFixedRclonePartsGiB).toBe(48.8);
		expect(PROFILE.maxObjectLargePartsGiB).toBe(Math.floor((10_000 * 8) / 1024));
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
		const tunedLimit = `Up to ${PROFILE.maxObjectGiB} GiB with ${PROFILE.partMiB} MiB parts.`;
		const fixedParts = `With fixed ${PROFILE.awsCliDefaultPartMiB} MiB parts, the limit is ${PROFILE.maxObjectFixedAwsCliPartsGiB} GiB.`;
		expect(t).toContain(`Object size limit: ${tunedLimit} ${fixedParts}`);
		for (const path of ['/', '/faq', '/docs', '/docs/rclone']) {
			const page = PAGES.find((p) => p.path === path)!;
			expect(page.markdown(), path).toContain(`${tunedLimit} ${fixedParts}`);
		}
		for (const path of ['/docs/aws-cli', '/docs/s3-compatibility']) {
			const page = PAGES.find((p) => p.path === path)!;
			expect(page.markdown(), path).toContain(`${PROFILE.maxObjectGiB} GiB`);
			expect(page.markdown(), path).toContain(
				`About ${PROFILE.maxObjectLargePartsGiB} GiB or less`
			);
		}
		expect(t).toContain('upload_cutoff=16M');
		expect(t).not.toMatch(/\b95\s?(MiB|M)\b/);
		expect(t).toContain('It is in early access: not yet open for sign-ups');
	});

	it('distinguishes known-size files from streams with default client settings', () => {
		const markdown = (path: string) => PAGES.find((p) => p.path === path)!.markdown();
		for (const path of ['/docs', '/docs/aws-cli', '/docs/s3-compatibility']) {
			expect(markdown(path), path).toContain(
				`For a file of known size above ${PROFILE.maxObjectFixedAwsCliPartsGiB} GiB and up to ${PROFILE.maxObjectGiB} GiB, it grows the parts to ${PROFILE.partMiB} MiB.`
			);
			expect(markdown(path), path).toContain(
				`Streams of unknown size keep the ${PROFILE.awsCliDefaultPartMiB} MiB part size.`
			);
		}
		for (const path of ['/docs', '/docs/rclone', '/docs/s3-compatibility']) {
			expect(markdown(path), path).toContain(
				`Streams of unknown size use fixed parts, for a limit of about ${PROFILE.maxObjectFixedRclonePartsGiB} GiB at the default part size.`
			);
			expect(markdown(path), path).toContain(
				`Lower rclone’s default ${PROFILE.rcloneDefaultCutoffMiB} MiB single-upload cutoff so files just over ${PROFILE.maxRequestMiB} MiB use multipart uploads.`
			);
		}
	});

	it('directs production uploads to S3 clients', () => {
		const faq = PAGES.find((p) => p.path === '/faq')!.markdown();
		const compatibility = PAGES.find((p) => p.path === '/docs/s3-compatibility')!.markdown();
		expect(faq).toContain('Upload with an S3 client such as aws-cli, rclone or boto3');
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

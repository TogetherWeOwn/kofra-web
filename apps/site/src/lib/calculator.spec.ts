import { describe, expect, it } from 'vitest';
import { estimateMonthly, migrationCommands, savingsSummary } from './calculator.js';
import { MIGRATION_SOURCES } from './pages/calculator.js';
import { ESTIMATE_RATES, PLANNED_PAYG_PER_TB } from './pricing-config.js';

const estimate = (storage: number, downloads: number) =>
	estimateMonthly(storage, downloads, ESTIMATE_RATES, PLANNED_PAYG_PER_TB, null);

describe('monthly storage and download estimates', () => {
	it('uses only the announced Kofra storage rate while the catalog is pending', () => {
		expect(estimate(5, 0).kofra).toBe(3745);
		expect(estimate(5, 3000).kofra).toBe(3745);
	});

	it('applies the published minimum to storage and the allowance to actual usage', () => {
		const live = (storage: number, downloads: number) =>
			estimateMonthly(storage, downloads, ESTIMATE_RATES, PLANNED_PAYG_PER_TB, {
				perTB: 10,
				minimumMonthly: 15,
				downloadMultiple: 2,
				extraPerGB: 0.02
			}).kofra;
		expect(live(1, 2000)).toBe(1500);
		expect(live(1, 2100)).toBe(1700);
		expect(live(2, 4000)).toBe(2000);
		expect(live(0, 100)).toBe(1700);
	});

	it('models the AWS shared allowance and graduated download rates', () => {
		const gib = ESTIMATE_RATES.gbPerGiB;
		expect(estimate(0, 100 * gib).aws).toBe(0);
		expect(estimate(0, (100 + 10 * 1024 + 1024) * gib).aws).toBe(100_864);
		expect(estimate(0, 501 * 1024 * gib).aws).toBeNull();
	});

	it('uses the next AWS storage rate only on storage above the first tier', () => {
		const tibInTb = (ESTIMATE_RATES.gbPerGiB * 1024) / 1000;
		expect(estimate(51 * tibInTb, 0).aws).toBe(120_013);
	});

	it('applies the Wasabi minimum and leaves out estimates outside its download policy', () => {
		expect(estimate(0.5, 500).wasabi).toBe(799);
		expect(estimate(0.5, 501).wasabi).toBeNull();
	});

	it('applies B2 free storage and downloads', () => {
		expect(estimate(0.01, 30).b2).toBe(0);
		expect(estimate(1, 3100).b2).toBe(788);
	});

	it('includes R2 free storage and direct internet downloads', () => {
		expect(estimate(0.01, 1000).r2).toBe(0);
		expect(estimate(5, 1000).r2).toBe(7485);
		expect(estimate(5, 100_000).r2).toBe(7485);
	});

	it('uses GiB and graduated internet download rates for Google Cloud Storage', () => {
		const gib = ESTIMATE_RATES.gbPerGiB;
		expect(estimate((5 * gib) / 1000, 100 * gib).gcs).toBe(0);
		expect(estimate(5, 1000).gcs).toBe(19_279);
		expect(estimate(0, (100 + 11 * 1024) * gib).gcs).toBe(134_144);
	});

	it('compares the selected estimate to live PAYG and handles no saving or price', () => {
		const live = estimateMonthly(1, 2100, ESTIMATE_RATES, PLANNED_PAYG_PER_TB, {
			perTB: 10,
			minimumMonthly: 15,
			downloadMultiple: 2,
			extraPerGB: 0.02
		});
		expect(savingsSummary(live.kofra, live.aws, 'AWS S3')).toContain(
			'$171.44 less per month than AWS S3'
		);
		expect(savingsSummary(live.kofra, live.b2, 'Backblaze B2')).toContain('$10.12 more per month');
		expect(savingsSummary(live.kofra, live.kofra, 'AWS S3')).toContain('would cost the same');
		expect(savingsSummary(live.kofra, live.wasabi, 'Wasabi')).toContain(
			'No monthly estimate for Wasabi at this usage'
		);
		expect(savingsSummary(null, live.aws, 'AWS S3')).toContain(
			'Savings require live Kofra pricing'
		);
	});
});

describe('migration commands', () => {
	it('keeps endpoint-specific profiles separate and copies without deleting files', () => {
		for (const source of MIGRATION_SOURCES) {
			const commands = migrationCommands(source, 'old.bucket', 'new-bucket', 16);
			expect(commands?.rclone).toContain(
				`rclone copy "${source.id}:old.bucket" "kofra:new-bucket" --transfers 16 --progress &&`
			);
			expect(commands?.rclone).toContain('rclone check');
			expect(commands?.aws).toContain(
				`aws s3 sync "s3://old.bucket/" "$staging_dir/" --profile ${source.id} &&`
			);
			expect(commands?.aws).toContain(
				'aws s3 sync "$staging_dir/" "s3://new-bucket/" --profile kofra'
			);
			expect(commands?.aws).not.toContain('--delete');
		}
	});

	it('rejects shell metacharacters and bucket names outside the supported formats', () => {
		for (const invalid of ['', 'a', 'a/b', 'x$(id)', 'bucket"\nx', '-bad-bucket', 'a'.repeat(64)]) {
			expect(migrationCommands(MIGRATION_SOURCES[0], invalid, 'my-bucket', 16)).toBeNull();
			expect(migrationCommands(MIGRATION_SOURCES[0], 'my-bucket', invalid, 16)).toBeNull();
		}
		expect(
			migrationCommands(MIGRATION_SOURCES[0], 'source.bucket', 'target.bucket', 16)
		).toBeNull();
	});
});

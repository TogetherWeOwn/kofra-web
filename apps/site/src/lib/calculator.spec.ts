import { describe, expect, it } from 'vitest';
import { estimateMonthly, formatSavings, migrationCommands } from './calculator.js';
import { MIGRATION_SOURCES } from './pages/calculator.js';
import { ESTIMATE_RATES } from './pricing-config.js';

const estimate = (storage: number, downloads: number) =>
	estimateMonthly(storage, downloads, ESTIMATE_RATES);

describe('monthly storage and download estimates', () => {
	it('applies the Kofra allowance, overage and minimum to the Storage plan', () => {
		expect(estimate(1, 3000).kofra).toBe(600);
		expect(estimate(1, 3100).kofra).toBe(700);
		expect(estimate(0.001, 0).kofra).toBe(100);
		expect(estimate(0, 0).kofra).toBe(0);
	});

	it('models the AWS shared allowance and graduated download rates', () => {
		const gib = ESTIMATE_RATES.aws.decimalGBPerBillingGB;
		expect(estimate(0, 100 * gib).aws).toBe(0);
		expect(estimate(0, (100 + 10 * 1024 + 1024) * gib).aws).toBe(100_864);
		expect(estimate(0, 501 * 1024 * gib).aws).toBeNull();
	});

	it('uses the next AWS storage rate only on storage above the first tier', () => {
		const tibInTb = (ESTIMATE_RATES.aws.decimalGBPerBillingGB * 1024) / 1000;
		expect(estimate(51 * tibInTb, 0).aws).toBe(120_013);
	});

	it('applies the Wasabi minimum and leaves out estimates outside its download policy', () => {
		expect(estimate(0.5, 500).wasabi).toBe(799);
		expect(estimate(0.5, 501).wasabi).toBeNull();
	});

	it('applies B2 free storage and downloads and reports when Kofra costs more', () => {
		expect(estimate(0.01, 30).b2).toBe(0);
		expect(estimate(1, 3100).b2).toBe(788);
		const small = estimate(0.01, 30);
		expect(formatSavings(small.b2, small.kofra)).toBe('$1.00 more');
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

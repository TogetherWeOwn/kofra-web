import { describe, expect, it } from 'vitest';
import { awsMigrationCommands, migrationCommands, migrationPrefix } from './migration.js';

describe('migration prefix', () => {
	it('supports the whole bucket and folder prefixes with an optional trailing slash', () => {
		expect(migrationPrefix('')).toBe('');
		expect(migrationPrefix('reports/année 2026/')).toBe('/reports/année 2026');
	});

	it.each(['/', '/all', 'reports//rollup', 'reports/../', './reports', 'foo\\bar', 'a\nb'])(
		'rejects paths that would be interpreted differently by rclone (%j)',
		(prefix) => expect(migrationPrefix(prefix)).toBeNull()
	);

	it('keeps shell syntax inside literal arguments', () => {
		const { preview, copy, check } = migrationCommands(
			'old-bucket',
			'new-bucket',
			"/team's $(archive)",
			16
		);
		for (const command of [copy, check]) {
			expect(command).toContain(`'migration-source:old-bucket/team'"'"'s $(archive)'`);
			expect(command).toContain(`'kofra-migration:new-bucket/team'"'"'s $(archive)'`);
		}
		expect(copy).toContain('--checksum --transfers 16');
		expect(preview).toBe(`${copy} --dry-run`);
		expect(check).toMatch(/^rclone check .* --one-way$/);
	});
});

describe('AWS CLI migration commands', () => {
	it('uses separate profiles and places the endpoint override on the download only', () => {
		const commands = awsMigrationCommands('old-bucket', 'new-bucket', '', 'https://s3.example');
		expect(commands).toContain(
			`aws s3 sync 's3://old-bucket/' "$staging_dir/" --profile migration-source --endpoint-url 'https://s3.example' --no-follow-symlinks &&`
		);
		expect(commands.split('\n').at(-1)).toBe(
			`aws s3 sync "$staging_dir/" 's3://new-bucket/' --profile kofra --no-follow-symlinks`
		);
	});

	it('quotes both S3 URIs and preserves the exact folder boundary', () => {
		const commands = awsMigrationCommands('old-bucket', 'new-bucket', "/team's $(archive)", '');
		expect(commands).toContain(`'s3://old-bucket/team'"'"'s $(archive)/'`);
		expect(commands).toContain(`'s3://new-bucket/team'"'"'s $(archive)/'`);
		expect(commands).not.toContain('--endpoint-url');
	});

	it('preserves URI punctuation as part of the S3 folder prefix', () => {
		const commands = awsMigrationCommands('old-bucket', 'archive-bucket', '/reports?year=2025', '');
		expect(commands).toContain("'s3://old-bucket/reports?year=2025/'");
		expect(commands).toContain("'s3://archive-bucket/reports?year=2025/'");
	});
});

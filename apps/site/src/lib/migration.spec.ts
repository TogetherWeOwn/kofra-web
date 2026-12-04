import { describe, expect, it } from 'vitest';
import { migrationCommands, migrationPrefix } from './migration.js';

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
		const { copy, check } = migrationCommands('old-bucket', 'new-bucket', "/team's $(archive)", 16);
		for (const command of [copy, check]) {
			expect(command).toContain(`'migration-source:old-bucket/team'"'"'s $(archive)'`);
			expect(command).toContain(`'kofra-migration:new-bucket/team'"'"'s $(archive)'`);
		}
		expect(copy).toContain('--checksum --transfers 16');
		expect(check).toMatch(/^rclone check .* --one-way$/);
	});
});

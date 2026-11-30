import { describe, expect, it } from 'vitest';
import { readStatus } from './service-status';

const update = {
	updatedAt: '2026-01-04T12:16:00Z',
	uploads: 'degraded',
	downloads: 'operational',
	console: 'maintenance',
	billing: 'unavailable'
};

describe('published service status', () => {
	it('includes only the public timestamp and service states', () => {
		expect(readStatus(JSON.stringify({ ...update, note: 'fixture-only' }))).toEqual(update);
	});

	it.each([
		undefined,
		'null',
		'{',
		JSON.stringify({ ...update, console: ['maintenance'] }),
		JSON.stringify({ ...update, billing: 'toString' }),
		JSON.stringify({ ...update, updatedAt: '2026-02-31T12:16:00Z' }),
		JSON.stringify({ ...update, uploads: undefined })
	])('returns unknown for an invalid or missing update', (value) => {
		expect(readStatus(value)).toBeNull();
	});
});

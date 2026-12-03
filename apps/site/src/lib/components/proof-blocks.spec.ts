import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { ProofMetrics } from '#lib/proof.js';
import ProofBlocks from './ProofBlocks.svelte';

// Test fixtures only: these figures are synthetic and never shown publicly.
const nulls: ProofMetrics = {
	checks: null,
	availability_pct: null,
	upload_p50_ms: null,
	upload_p95_ms: null,
	download_p50_ms: null,
	download_p95_ms: null,
	stored_bytes: null,
	objects: null
};

describe('ProofBlocks', () => {
	it('renders one case study per published system, with only its published figures', () => {
		const { body } = render(ProofBlocks, {
			props: {
				report: {
					generatedAt: '2026-12-03T11:00:00Z',
					windowDays: 30,
					systems: [
						{ ...nulls, id: 'kofra', checks: 1000, availability_pct: 99.9 },
						{ ...nulls, id: 'riaklo-mail', objects: 42 }
					]
				}
			}
		});
		expect(body).toContain('Built on Kofra');
		expect(body).toMatch(/last 30\s+days/);
		expect(body).toContain('<time datetime="2026-12-03T11:00:00Z">2026-12-03 11:00 UTC</time>');
		expect(body.match(/<h3/g)).toHaveLength(2);
		expect(body).toContain('Riaklo Mail');
		expect(body).not.toContain('Riaklo Drive');
		expect(body).toContain('99.9%');
		expect(body).toContain('Objects stored');
		expect(body).not.toContain('Upload, median');
	});
});

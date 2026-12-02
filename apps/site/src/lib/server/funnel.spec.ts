import { describe, expect, it, vi } from 'vitest';
import { countStep, isBot } from './funnel.js';

describe('countStep', () => {
	it('writes the step name and nothing else', () => {
		const writeDataPoint = vi.fn();
		countStep({ writeDataPoint }, 'pricing_view');
		expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith({
			indexes: ['pricing_view'],
			blobs: ['pricing_view', ''],
			doubles: [1]
		});
	});

	it('is a no-op without the dataset and never throws', () => {
		expect(() => countStep(undefined, 'pricing_view')).not.toThrow();
		const writeDataPoint = vi.fn(() => {
			throw new Error('down');
		});
		expect(() => countStep({ writeDataPoint }, 'pricing_view')).not.toThrow();
	});
});

describe('isBot', () => {
	it.each([
		null,
		'',
		'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
		'curl/8.5.0',
		'Slackbot-LinkExpanding 1.0',
		'Mozilla/5.0 (X11; Linux x86_64) Chrome-Lighthouse'
	])('skips %s', (ua) => {
		expect(isBot(ua)).toBe(true);
	});

	it('counts browsers', () => {
		expect(
			isBot(
				'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
			)
		).toBe(false);
	});
});

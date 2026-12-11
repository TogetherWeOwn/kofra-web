import { assert, describe } from '@effect/vitest';

import { createOxlintRuleHarness } from '../test/utils.ts';

const js = createOxlintRuleHarness('kofra/no-low-value-comments', { filename: 'fixture.js' });

describe('kofra/no-low-value-comments', () => {
	js.valid(
		'does not count JSDoc type tags as prose in JavaScript',
		`
      /**
       * The caller supplies a trusted route template.
       * @param {Request} request
       * @param {string} route
       * @param {number} status
       * @param {number} started
       */
      export function record(request, route, status, started) {
        return [request, route, status, started];
      }
    `
	);

	js.invalid(
		'still counts the prose around JSDoc type tags',
		`
      /**
       * One.
       * Two.
       * Three.
       * Four.
       * Five.
       * @param {Request} request
       */
      export function record(request) {
        return request;
      }
    `,
		(output) => {
			assert.match(output, /Cut this to 4 lines or fewer/);
		}
	);
});

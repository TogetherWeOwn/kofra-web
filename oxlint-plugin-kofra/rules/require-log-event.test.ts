import { describe } from '@effect/vitest';

import { createOxlintRuleHarness } from '../test/utils.ts';

const rule = createOxlintRuleHarness('kofra/require-log-event', {
	filename: 'apps/console/src/fixture.ts'
});

describe('kofra/require-log-event', () => {
	rule.valid(
		'allows one checked object, as is or as JSON',
		`
      console.error({ event: "payment_provider_refused", requestId, status: err.status } satisfies LogEvent);
      console.log(JSON.stringify({ event: "access-denied", requestId, reason } satisfies LogEvent));
    `
	);

	rule.invalid(
		'reports a provider message logged as text',
		`
      console.error("billing: payment provider refused the request", err.status, err.message);
    `
	);

	rule.invalid(
		'reports an object that no type checks',
		`
      console.log(JSON.stringify({ event: "tenant0-error", name: err.name, code: err.code }));
    `
	);

	rule.invalid(
		'reports a spread, whose fields the type does not check',
		`
      console.error({ event: "request_failed", ...details } satisfies LogEvent);
    `
	);
});

createOxlintRuleHarness('kofra/require-log-event', { filename: 'scripts/fixture.mjs' }).valid(
	'ignores scripts, which print to a terminal',
	`
    console.log("done");
  `
);

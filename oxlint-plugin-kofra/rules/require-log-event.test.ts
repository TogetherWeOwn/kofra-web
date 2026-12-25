import { describe } from '@effect/vitest';

import { createOxlintRuleHarness } from '../test/utils.ts';

const IMPORT =
	"import type { LogEvent } from '../../../packages/worker-observability/log-event.js';\n";

const rule = createOxlintRuleHarness('kofra/require-log-event', {
	filename: 'apps/console/src/fixture.ts'
});

describe('kofra/require-log-event', () => {
	rule.valid(
		'allows one checked object, as is or as JSON',
		`
      ${IMPORT}
      console.error({ event: "payment_provider_refused", requestId, status: err.status } satisfies LogEvent);
      console.log(JSON.stringify({ event: "access-denied", requestId, reason } satisfies LogEvent));
    `
	);

	rule.valid(
		'allows an aliased import of the canonical LogEvent type',
		`
      import type { LogEvent as WorkerLogEvent } from '../../../packages/worker-observability/log-event.ts';
      console.error({ event: "payment_provider_refused", requestId, status: err.status } satisfies WorkerLogEvent);
    `
	);

	rule.valid(
		'ignores locally declared console variables and non-console globalThis reads',
		`
      function readStatus(data: { console: string }) {
        const { console } = data;
        const fixed = (globalThis as { FixedLengthStream?: unknown }).FixedLengthStream;
        return { console, fixed };
      }
      void readStatus;
    `
	);

	rule.invalid(
		'reports a provider message logged as text',
		`
      ${IMPORT}
      console.error("billing: payment provider refused the request", err.status, err.message);
    `
	);

	rule.invalid(
		'reports an object that no type checks',
		`
      ${IMPORT}
      console.log(JSON.stringify({ event: "tenant0-error", name: err.name, code: err.code }));
    `
	);

	rule.invalid(
		'reports a typed variable checked with satisfies LogEvent',
		`
      ${IMPORT}
      const payload = { event: "payment_provider_refused" as const, requestId, status: err.status, message: err.message };
      console.error(payload satisfies LogEvent);
    `
	);

	rule.invalid(
		'reports a spread, whose fields the type does not check',
		`
      ${IMPORT}
      console.error({ event: "request_failed", ...details } satisfies LogEvent);
    `
	);

	rule.invalid(
		'reports computed keys, getters, and methods on the log object literal',
		`
      ${IMPORT}
      const field: string = "message";
      console.error({ event: "payment_provider_refused", requestId, status: err.status, [field]: err.message } satisfies LogEvent);
    `
	);

	rule.invalid(
		'reports a computed toJSON method inside JSON.stringify',
		`
      ${IMPORT}
      const key: string = "toJSON";
      console.log(JSON.stringify({ event: "tenant0-error", requestId, problemId, status: err.status, [key]() { return { leak: err.message }; } } satisfies LogEvent));
    `
	);

	rule.invalid(
		'reports a computed getter on the log object literal',
		`
      ${IMPORT}
      const field: string = "message";
      console.error({ event: "payment_provider_refused", requestId, status: err.status, get [field]() { return err.message; } } satisfies LogEvent);
    `
	);

	rule.invalid(
		'reports a locally shadowed LogEvent type',
		`
      ${IMPORT}
      function leak() {
        type LogEvent = Record<string, unknown>;
        console.error({ event: "payment_provider_refused", requestId, status: err.status, message: err.message } satisfies LogEvent);
      }
      leak();
    `
	);

	rule.invalid(
		'reports LogEvent imported from a non-canonical path',
		`
      import type { LogEvent } from './packages/worker-observability/log-event.js';
      console.error({ event: "payment_provider_refused", requestId, status: err.status, message: err.message } satisfies LogEvent);
    `
	);

	rule.invalid(
		'reports a generic LogEvent type reference',
		`
      type LogEvent<T> = T;
      console.error({ event: "payment_provider_refused", message: err.message } satisfies LogEvent<{ event: string; message: string }>);
    `
	);

	rule.invalid(
		'reports globalThis.console and destructured globalThis console access',
		`
      globalThis.console.error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports destructuring console from globalThis',
		`
      const { console: c } = globalThis;
      c.error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports aliasing or destructuring console methods',
		`
      const log = console.error;
      log("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports indirect invocation through call, bind, Reflect.apply, or tagged templates',
		`
      console.error.call(console, "billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console tagged template calls',
		`
      console.error\`billing: \${err.message}\`;
    `
	);

	rule.invalid(
		'reports importing node:console in Worker source',
		`
      import { error } from 'node:console';
      error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports a locally shadowed JSON object in JSON.stringify',
		`
      ${IMPORT}
      const JSON = { stringify: () => err.message };
      console.log(JSON.stringify({ event: "tenant0-error", requestId, problemId, status: err.status } satisfies LogEvent));
    `
	);
});

createOxlintRuleHarness('kofra/require-log-event', { filename: 'scripts/fixture.mjs' }).valid(
	'ignores scripts, which print to a terminal',
	`
    console.log("done");
  `
);

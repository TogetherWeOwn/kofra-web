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
        const g = globalThis;
        const fixed = (g as { FixedLengthStream?: unknown }).FixedLengthStream;
        return { console, fixed };
      }
      function logWith(console: { error(value: unknown): void }) {
        console.error("local-logger");
      }
      void [readStatus, logWith];
    `
	);

	rule.valid(
		'resolves LogEvent in the type namespace and JSON in the value namespace',
		`
      ${IMPORT}
      import { type JSON } from './other.js';
      type LocalCheck = JSON;
      const LogEvent = 'req_module';
      function logWithParam(LogEvent: string) {
        console.error({ event: "payment_provider_refused", requestId: LogEvent, status: 400 } satisfies LogEvent);
        console.log(JSON.stringify({ event: "access-denied", requestId: LogEvent, reason: "denied" } satisfies LogEvent));
      }
      console.error({ event: "waitlist_signup_failed", requestId: LogEvent } satisfies LogEvent);
      export type { LocalCheck };
      export { logWithParam };
    `
	);

	rule.valid(
		'allows type-only type alias named JSON and type-only re-exports from node:console',
		`
      ${IMPORT}
      type JSON = Record<string, unknown>;
      export type T = JSON;
      export type { Console } from 'node:console';
      console.log(JSON.stringify({ event: "waitlist_signup_failed", requestId: undefined } satisfies LogEvent));
    `
	);

	rule.valid(
		'allows checked LogEvent calls through ambient console declarations and globalThis aliases',
		`
      ${IMPORT}
      declare const console: { error(value: unknown): void };
      const g = globalThis;
      console.error({ event: "payment_provider_refused", requestId, status: 400 } satisfies LogEvent);
      g.console.error({ event: "waitlist_signup_failed", requestId } satisfies LogEvent);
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
		'reports aliasing console methods',
		`
      const log = console.error;
      log("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports destructuring console methods',
		`
      const { error: logErr } = console;
      logErr("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports aliasing the console object',
		`
      const c = console;
      c.error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console method invocation through call',
		`
      console.error.call(console, "billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console method invocation through apply',
		`
      console.error.apply(console, ["billing:", err.status, err.message]);
    `
	);

	rule.invalid(
		'reports console method invocation through bind',
		`
      console.error.bind(console)("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console method invocation through Reflect.apply',
		`
      Reflect.apply(console.error, console, ["billing:", err.status, err.message]);
    `
	);

	rule.invalid(
		'reports console tagged template calls',
		`
      console.error\`billing: \${err.message}\`;
    `
	);

	rule.invalid(
		'reports Unicode-escaped console identifiers',
		String.raw`con\u0073ole.error("SYNTHETIC_PROVIDER_SENTINEL");`
	);

	rule.invalid(
		'reports escaped globalThis and console member names',
		String.raw`global\u0054his["con\u0073ole"].error("SYNTHETIC_PROVIDER_SENTINEL");`
	);

	rule.invalid(
		'reports unchecked console calls after module-scope ambient console declarations',
		`
      export {};
      declare const console: { error(value: unknown): void };
      console.error("SYNTHETIC_PROVIDER_SENTINEL");
    `
	);

	rule.invalid(
		'reports unchecked console calls after ambient namespace and type-only console imports',
		`
      import type { console } from './types.js';
      export type C = console;
      console.error("SYNTHETIC_PROVIDER_SENTINEL");
    `
	);

	rule.invalid(
		'reports console access through local globalThis aliases',
		`
      const g = globalThis;
      g.console.error("SYNTHETIC_PROVIDER_SENTINEL");
    `
	);

	rule.invalid(
		'reports console access through reassigned and chained globalThis aliases',
		`
      let g;
      g = globalThis;
      const g2 = g;
      g2.console.error("SYNTHETIC_PROVIDER_SENTINEL");
    `
	);

	rule.invalid(
		'reports console access through nested global-object chains',
		`
      globalThis.globalThis.console.error("SYNTHETIC_PROVIDER_SENTINEL");
    `
	);

	rule.invalid(
		'reports console access through destructured global-object properties',
		`
      const { globalThis: g } = globalThis;
      g.console.error("SYNTHETIC_PROVIDER_SENTINEL");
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
		'reports named re-exports from node:console',
		`
      export { error } from 'node:console';
    `
	);

	rule.invalid(
		'reports namespace and wildcard re-exports from console modules',
		`
      export * from 'node:console';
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

createOxlintRuleHarness('kofra/require-log-event', {
	cwd: 'apps/x/src/repo',
	filename: 'apps/x/src/repo/scripts/fixture.mjs'
}).valid(
	'ignores scripts in a checkout nested beneath apps/x/src/',
	`
    console.log("done");
  `
);

createOxlintRuleHarness('kofra/require-log-event', {
	cwd: 'apps/x/src/repo',
	filename: 'apps/x/src/repo/apps/console/src/fixture.ts'
}).valid(
	'resolves canonical LogEvent in a checkout nested beneath apps/x/src/',
	`
    ${IMPORT}
    console.error({ event: "payment_provider_refused", requestId, status: err.status } satisfies LogEvent);
  `
);

createOxlintRuleHarness('kofra/require-log-event', {
	cwd: 'apps/x/src/repo',
	filename: 'apps/x/src/repo/apps/console/src/fixture.ts'
}).invalid(
	'still reports unchecked console calls in a checkout nested beneath apps/x/src/',
	`
    console.error("SYNTHETIC_PROVIDER_SENTINEL");
  `
);

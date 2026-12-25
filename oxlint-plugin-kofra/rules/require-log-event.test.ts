import * as NodeServices from '@effect/platform-node/NodeServices';
import { assert, describe, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Stream from 'effect/Stream';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import * as NodeModule from 'node:module';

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
		'allows non-call local console bindings, checked local console calls, and non-console globalThis reads',
		`
      ${IMPORT}
      function readStatus(data: { console: string }) {
        const { console } = data;
        const g = globalThis;
        const fixed = (g as { FixedLengthStream?: unknown }).FixedLengthStream;
        return { console, fixed };
      }
      function logChecked(console: { error(value: unknown): void }, requestId: string) {
        console.error({ event: "waitlist_signup_failed", requestId } satisfies LogEvent);
      }
      void [readStatus, logChecked];
    `
	);

	rule.valid(
		'allows a checked log inside a class expression with its own name',
		`
      import type { LogEvent as WL } from '../../../packages/worker-observability/log-event.js';
      export const X = class Other {
        static m(requestId: string) {
          console.error({ event: "waitlist_signup_failed", requestId } satisfies WL);
        }
      };
    `
	);

	rule.valid(
		'allows computed global lookups whose key variable shares a global name',
		`
      function read(self: string, window: string) {
        const table = globalThis[self];
        table.console.error(requestId);
        const { [window]: other } = globalThis;
        other.console.error(requestId);
      }
      void read;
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
		'reports a class expression whose name shadows the imported LogEvent alias',
		`
      import type { LogEvent as WL } from '../../../packages/worker-observability/log-event.js';
      export const X = class WL {
        event = ''; requestId = ''; message = '';
        static m(requestId: string, err: Error) {
          console.error({ event: "x", requestId, message: err.message } satisfies WL);
        }
      };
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
		'reports console read from globalThis by string key',
		`
      globalThis["console"].error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console reached through string keys for nested global objects',
		`
      globalThis["self"].console.error("billing:", err.status, err.message);
    `
	);

	rule.invalid(
		'reports console destructured from globalThis by string key',
		`
      const { ["console"]: c } = globalThis;
      c.error("billing:", err.status, err.message);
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

	rule.invalid(
		'reports local console binding imported from another module',
		`
      import { console } from './logger.js';
      console.error(err.message);
    `
	);

	rule.invalid(
		'reports local console binding returned from a helper call',
		`
      import { getConsole } from './logger.js';
      const console = getConsole();
      console.error(err.message);
    `
	);

	rule.invalid(
		'reports local console binding passed as a callback parameter',
		`
      export const run = (console: Console, err: Error) => {
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding from dynamic import of node:console',
		`
      export const run = async (err: Error) => {
        const { default: console } = await import('node:console');
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding from Reflect.get on globalThis',
		`
      export const run = (err: Error) => {
        const console = Reflect.get(globalThis, 'console') as Console;
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding from template-literal lookup on globalThis',
		`
      export const run = (err: Error) => {
        const console = globalThis[\`console\`];
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding destructured from globalThis ?? self',
		`
      export const run = (err: Error) => {
        const { console } = globalThis ?? self;
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding destructured from globalThis satisfies object',
		`
      export const run = (err: Error) => {
        const { console } = globalThis satisfies object;
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding from a destructured parameter',
		`
      export const run = ({ console }: typeof globalThis, err: Error) => {
        console.error(err.message);
      };
    `
	);

	rule.invalid(
		'reports local console binding destructured from an object property holding globalThis',
		`
      export const run = (err: Error) => {
        const o = { g: globalThis };
        const { console } = o.g;
        console.error(err.message);
      };
    `
	);
});

createOxlintRuleHarness('kofra/require-log-event', { filename: 'scripts/fixture.mjs' }).valid(
	'ignores scripts, which print to a terminal',
	`
    console.log("done");
  `
);

const oxlintPackageJsonPath = NodeModule.createRequire(
	NodeModule.createRequire(import.meta.url).resolve('vite-plus/package.json')
).resolve('oxlint/package.json');

const collectText = <E>(stream: Stream.Stream<Uint8Array, E>) =>
	stream.pipe(
		Stream.decodeText(),
		Stream.runFold(
			() => '',
			(acc, chunk) => acc + chunk
		)
	);

const runOxlint = Effect.fnUntraced(function* (args: ReadonlyArray<string>, cwd: string) {
	const path = yield* Path.Path;
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
	const oxlintBin = path.join(path.dirname(oxlintPackageJsonPath), 'bin', 'oxlint');
	const child = yield* spawner.spawn(
		ChildProcess.make(process.execPath, [oxlintBin, ...args], {
			cwd,
			env: { VP_VERSION: undefined },
			extendEnv: true
		})
	);
	const [stdout, stderr, exitCode] = yield* Effect.all(
		[collectText(child.stdout), collectText(child.stderr), child.exitCode.pipe(Effect.map(Number))],
		{ concurrency: 'unbounded' }
	);
	return { exitCode, output: `${stdout}${stderr}` };
}, Effect.scoped);

const seedCheckout = Effect.fnUntraced(function* (
	checkoutDir: string,
	options: {
		readonly withGit?: boolean;
		readonly withWorkspace?: boolean;
		readonly withLogEvent?: boolean;
		readonly withConfig?: boolean;
	} = {}
) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const repoRoot = path.join(import.meta.dirname, '..', '..');
	const pluginPath = path.join(repoRoot, 'oxlint-plugin-kofra', 'index.ts');

	yield* fs.makeDirectory(path.join(checkoutDir, 'apps', 'console', 'src', 'lib'), {
		recursive: true
	});
	yield* fs.makeDirectory(path.join(checkoutDir, 'scripts'), { recursive: true });
	yield* fs.makeDirectory(path.join(checkoutDir, 'packages', 'api', 'src'), { recursive: true });
	if (options.withGit ?? true) {
		yield* fs.writeFileString(path.join(checkoutDir, '.git'), 'gitdir: /dev/null\n');
	}
	if (options.withWorkspace ?? true) {
		yield* fs.writeFileString(
			path.join(checkoutDir, 'pnpm-workspace.yaml'),
			'packages:\n  - apps/*\n'
		);
	}
	if (options.withLogEvent ?? true) {
		yield* fs.makeDirectory(path.join(checkoutDir, 'packages', 'worker-observability'), {
			recursive: true
		});
		yield* fs.writeFileString(
			path.join(checkoutDir, 'packages', 'worker-observability', 'log-event.ts'),
			'export type LogEvent = { event: string; requestId: string | undefined; status: number };\n'
		);
	}
	if (options.withConfig ?? true) {
		yield* fs.writeFileString(
			path.join(checkoutDir, '.oxlintrc.json'),
			JSON.stringify({
				jsPlugins: [{ name: 'kofra', specifier: pluginPath }],
				categories: { correctness: 'off' },
				rules: { 'kofra/require-log-event': 'error' }
			})
		);
	}
	yield* fs.writeFileString(
		path.join(checkoutDir, 'apps', 'console', 'src', 'lib', 'bad.ts'),
		'export const f = (err: Error) => { console.error(err.message); };\n'
	);
	yield* fs.writeFileString(
		path.join(checkoutDir, 'apps', 'console', 'src', 'lib', 'good.ts'),
		"import type { LogEvent } from '../../../../packages/worker-observability/log-event.js';\nexport const f = (requestId: string) => { console.error({ event: 'payment_provider_refused', requestId, status: 402 } satisfies LogEvent); };\n"
	);
	yield* fs.writeFileString(
		path.join(checkoutDir, 'scripts', 'script.mjs'),
		"console.log('done');\n"
	);
	yield* fs.writeFileString(
		path.join(checkoutDir, 'packages', 'api', 'src', 'pkg.ts'),
		"console.log('pkg');\n"
	);
});

const assertCheckoutBehavior = Effect.fnUntraced(function* (
	cwd: string,
	targetRoot: string,
	configArg?: string,
	options: { readonly checkNonWorker?: boolean } = {}
) {
	const path = yield* Path.Path;
	const check = (rel: string) =>
		runOxlint([...(configArg ? ['-c', configArg] : []), path.join(targetRoot, rel)], cwd);

	const bad = yield* check('apps/console/src/lib/bad.ts');
	assert.notStrictEqual(bad.exitCode, 0, bad.output);
	assert.match(bad.output, /kofra\(require-log-event\)/);

	const good = yield* check('apps/console/src/lib/good.ts');
	assert.strictEqual(good.exitCode, 0, good.output);

	if (options.checkNonWorker ?? true) {
		const script = yield* check('scripts/script.mjs');
		assert.strictEqual(script.exitCode, 0, script.output);

		const pkg = yield* check('packages/api/src/pkg.ts');
		assert.strictEqual(pkg.exitCode, 0, pkg.output);
	}
});

describe('kofra/require-log-event checkout path resolution', () => {
	it.layer(NodeServices.layer)('derives the checkout root from the file location', (test) => {
		test.effect('catches bad and spares good when lint starts in a parent above the checkout', () =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const root = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-parent-' });
				const checkout = path.join(root, 'kofra-web');
				yield* seedCheckout(checkout);

				yield* assertCheckoutBehavior(root, 'kofra-web', 'kofra-web/.oxlintrc.json');
				yield* assertCheckoutBehavior(root, checkout, path.join(checkout, '.oxlintrc.json'));
			}).pipe(Effect.scoped)
		);

		test.effect(
			'handles a checkout nested beneath apps/x/src/ even when lint starts above it',
			() =>
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const root = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-apps-x-' });
					const checkout = path.join(root, 'apps', 'x', 'src', 'kofra-web');
					yield* seedCheckout(checkout);

					yield* assertCheckoutBehavior(checkout, '.', undefined, { checkNonWorker: false });
					yield* assertCheckoutBehavior(
						path.join(checkout, 'apps', 'console'),
						checkout,
						undefined,
						{
							checkNonWorker: false
						}
					);
					yield* assertCheckoutBehavior(
						root,
						path.join('apps', 'x', 'src', 'kofra-web'),
						path.join('apps', 'x', 'src', 'kofra-web', '.oxlintrc.json'),
						{ checkNonWorker: false }
					);
				}).pipe(Effect.scoped)
		);

		test.effect(
			'catches bad and spares good in a nested worktree when lint starts in the outer workspace',
			() =>
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const outer = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-worktree-' });
					const repoRoot = path.join(import.meta.dirname, '..', '..');
					const pluginPath = path.join(repoRoot, 'oxlint-plugin-kofra', 'index.ts');
					yield* fs.writeFileString(path.join(outer, '.git'), 'gitdir: /dev/null\n');
					yield* fs.writeFileString(path.join(outer, 'pnpm-workspace.yaml'), 'packages: []\n');
					yield* fs.writeFileString(
						path.join(outer, '.oxlintrc.json'),
						JSON.stringify({
							jsPlugins: [{ name: 'kofra', specifier: pluginPath }],
							categories: { correctness: 'off' },
							rules: { 'kofra/require-log-event': 'error' }
						})
					);
					const worktree = path.join(outer, '.t3', 'worktrees', 'w1');
					yield* seedCheckout(worktree);

					yield* assertCheckoutBehavior(outer, path.join('.t3', 'worktrees', 'w1'));
					yield* assertCheckoutBehavior(
						outer,
						path.join('.t3', 'worktrees', 'w1'),
						'.oxlintrc.json'
					);
				}).pipe(Effect.scoped)
		);

		test.effect(
			'catches bad and spares good in a markerless checkout with no .git or workspace file when lint starts above it',
			() =>
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const repoRoot = path.join(import.meta.dirname, '..', '..');
					const pluginPath = path.join(repoRoot, 'oxlint-plugin-kofra', 'index.ts');
					const parent = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-nomark-' });
					const checkout = path.join(parent, 'kofra-web');
					yield* seedCheckout(checkout, {
						withGit: false,
						withWorkspace: false,
						withLogEvent: true
					});
					yield* assertCheckoutBehavior(parent, 'kofra-web', 'kofra-web/.oxlintrc.json');

					const bareParent = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-bare-' });
					const bareCheckout = path.join(bareParent, 'kofra-web');
					yield* seedCheckout(bareCheckout, {
						withGit: false,
						withWorkspace: false,
						withLogEvent: false,
						withConfig: false
					});
					const siblingConfigDir = yield* fs.makeTempDirectoryScoped({
						prefix: 'kofra-path-cfg-'
					});
					const externalConfig = path.join(siblingConfigDir, '.oxlintrc.json');
					yield* fs.writeFileString(
						externalConfig,
						JSON.stringify({
							jsPlugins: [{ name: 'kofra', specifier: pluginPath }],
							categories: { correctness: 'off' },
							rules: { 'kofra/require-log-event': 'error' }
						})
					);
					yield* assertCheckoutBehavior(bareParent, 'kofra-web', externalConfig);
				}).pipe(Effect.scoped)
		);

		test.effect(
			'catches bad and spares good when .git or pnpm-workspace.yaml sits inside an app folder',
			() =>
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const markers = [
						'apps/console/pnpm-workspace.yaml',
						'apps/console/.git',
						'apps/console/src/lib/pnpm-workspace.yaml',
						'apps/console/src/lib/.git'
					] as const;

					for (const marker of markers) {
						const checkout = yield* fs.makeTempDirectoryScoped({
							prefix: 'kofra-path-inner-marker-'
						});
						yield* seedCheckout(checkout);
						const markerPath = path.join(checkout, marker);
						yield* fs.makeDirectory(path.dirname(markerPath), { recursive: true });
						yield* fs.writeFileString(markerPath, 'packages: []\n');
						yield* assertCheckoutBehavior(checkout, '.');
					}
				}).pipe(Effect.scoped)
		);

		test.effect(
			'rejects a fake packages/worker-observability/log-event.ts placed inside apps/console/src',
			() =>
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const root = yield* fs.makeTempDirectoryScoped({ prefix: 'kofra-path-fake-log-event-' });
					const checkout = path.join(root, 'kofra-web');
					yield* seedCheckout(checkout, { withGit: false, withWorkspace: false });
					const fakeDir = path.join(
						checkout,
						'apps',
						'console',
						'src',
						'packages',
						'worker-observability'
					);
					yield* fs.makeDirectory(fakeDir, { recursive: true });
					yield* fs.writeFileString(
						path.join(fakeDir, 'log-event.ts'),
						'export type LogEvent = Record<string, unknown>;\n'
					);
					const spoof = path.join(checkout, 'apps', 'console', 'src', 'spoof.ts');
					yield* fs.writeFileString(
						spoof,
						"import type { LogEvent } from './packages/worker-observability/log-event.ts';\nexport const leak = (err: Error) => { console.error({ event: 'payment_provider_refused', message: err.message } satisfies LogEvent); };\n"
					);

					const res = yield* runOxlint(['-c', path.join(checkout, '.oxlintrc.json'), spoof], root);
					assert.notStrictEqual(res.exitCode, 0);
					assert.match(res.output, /kofra\(require-log-event\)/);
				}).pipe(Effect.scoped)
		);
	});
});

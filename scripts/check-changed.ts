// @effect-diagnostics nodeBuiltinImport:off - standalone Node tooling runs before workspace dependencies resolve.
import * as NodeChildProcess from 'node:child_process';

import { decide, readWorkspace } from '../.github/scripts/ci-changes.cjs';
import { vitePlusCommand } from './check-changed-command.ts';
import { TEST_FILE } from './lib/cli-test-files.ts';

const git = (...args: string[]) =>
	NodeChildProcess.execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);

const base = process.argv[2] ?? git('merge-base', 'HEAD', 'origin/main')[0];
const changed = [
	...new Set([
		...git('diff', '--name-only', base!),
		...git('ls-files', '--others', '--exclude-standard')
	])
];
const packages = readWorkspace();
const names = decide(changed, packages, false).affected;
const affected = packages.filter((pkg) => names.includes(pkg.name));
console.log(`check-changed: ${affected.map((pkg) => pkg.name).join(', ') || 'no packages'}`);

const spawn = (command: string, args: ReadonlyArray<string>, cwd?: string) => {
	const result = NodeChildProcess.spawnSync(command, args, { stdio: 'inherit', cwd });
	if (result.status !== 0) process.exit(result.status ?? 1);
};
const run = (args: string[]) => spawn(...vitePlusCommand(args));
const filters = (list: typeof packages) => list.flatMap((pkg) => ['--filter', pkg.name]);

run(['fmt', '--check']);
run(['lint']);
if (affected.length > 0) run(['run', ...filters(affected), 'typecheck']);
const tested = affected.filter((pkg) => pkg.hasTest);
if (tested.length > 0) run(['run', ...filters(tested), 'test']);
const onlyTests = changed.every((file) => TEST_FILE.test(file));
// The same build and byte budgets as ci.yml's Build job, for each affected app.
for (const app of onlyTests ? [] : affected.filter((pkg) => pkg.dir.startsWith('apps/'))) {
	run(['run', '--filter', app.name, 'build']);
	spawn('node', ['scripts/budgets.mjs'], app.dir);
}

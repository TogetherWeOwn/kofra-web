// Proves a fix: the test must fail on the base commit and pass on HEAD.
// Usage: node scripts/prove-scenario.ts <test-file> [--base main]
// Exit codes: 0 proven, 1 not proven.
// @effect-diagnostics nodeBuiltinImport:off - standalone Node tooling.
import * as NodeChildProcess from 'node:child_process';
import * as NodeFS from 'node:fs';
import * as NodeOS from 'node:os';
import * as NodePath from 'node:path';

import { vitePlusCommand } from './check-changed-command.ts';

const [file, flag, baseArg] = process.argv.slice(2);
if (!file) throw new Error('Usage: node scripts/prove-scenario.ts <test-file> [--base main]');
const base = flag === '--base' && baseArg ? baseArg : 'main';

const runIn = (cwd: string) => {
	const [command, args] = vitePlusCommand(['test', 'run', file]);
	return NodeChildProcess.spawnSync(command, args, { cwd, stdio: 'inherit' }).status === 0;
};
const worktree = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), 'prove-'));
try {
	NodeChildProcess.execFileSync('git', ['worktree', 'add', '--detach', worktree, base], {
		stdio: 'inherit'
	});
	NodeFS.copyFileSync(file, NodePath.join(worktree, file));
	NodeChildProcess.execFileSync('vp', ['i', '--frozen-lockfile'], {
		cwd: worktree,
		stdio: 'inherit',
		shell: true
	});
	const failsOnBase = !runIn(worktree);
	const passesOnHead = runIn(process.cwd());
	console.log(
		failsOnBase && passesOnHead
			? 'proven'
			: `not proven (fails on base: ${failsOnBase}, passes on head: ${passesOnHead})`
	);
	process.exitCode = failsOnBase && passesOnHead ? 0 : 1;
} finally {
	NodeChildProcess.spawnSync('git', ['worktree', 'remove', '--force', worktree], {
		stdio: 'inherit'
	});
}

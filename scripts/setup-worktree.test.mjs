import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'setup-worktree-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

test("a worktree's own env file survives setup, and a stale link is relinked", () => {
	const main = join(root, 'main');
	const worktree = join(root, 'worktree');
	const bin = join(root, 'bin');
	for (const dir of [
		join(main, 'apps', 'site'),
		join(worktree, 'scripts'),
		join(worktree, 'node_modules'),
		join(worktree, 'apps', 'site'),
		bin
	]) {
		mkdirSync(dir, { recursive: true });
	}
	writeFileSync(join(main, '.env'), 'MAIN=1\n');
	writeFileSync(join(main, 'apps', 'site', '.dev.vars'), 'MAIN=1\n');
	writeFileSync(join(worktree, '.env'), 'OWN=1\n');
	symlinkSync(join(root, 'gone'), join(worktree, 'apps', 'site', '.dev.vars'));
	writeFileSync(join(worktree, 'node_modules', '.modules.yaml'), '{}');
	copyFileSync(
		join(import.meta.dirname, 'setup-worktree.ts'),
		join(worktree, 'scripts', 'setup-worktree.ts')
	);
	writeFileSync(join(bin, 'vp'), '#!/bin/sh\n', { mode: 0o755 });

	const { status, stderr } = spawnSync(
		process.execPath,
		[join(worktree, 'scripts', 'setup-worktree.ts')],
		{
			encoding: 'utf8',
			env: { PATH: `${bin}:${process.env.PATH}`, T3CODE_PROJECT_ROOT: main }
		}
	);
	assert.equal(status, 0, stderr);
	assert.equal(readFileSync(join(worktree, '.env'), 'utf8'), 'OWN=1\n');
	assert.equal(lstatSync(join(worktree, '.env')).isSymbolicLink(), false);
	assert.equal(readFileSync(join(worktree, 'apps', 'site', '.dev.vars'), 'utf8'), 'MAIN=1\n');
});

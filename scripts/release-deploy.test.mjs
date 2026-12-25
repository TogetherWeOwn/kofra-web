import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'release-deploy-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

mkdirSync(join(root, 'scripts'));
mkdirSync(join(root, 'apps', 'site', '.svelte-kit', 'cloudflare'), { recursive: true });
copyFileSync(
	join(import.meta.dirname, 'release-deploy.sh'),
	join(root, 'scripts', 'release-deploy.sh')
);
const bin = join(root, 'bin');
mkdirSync(bin);
for (const tool of ['vp', 'pnpm']) writeFileSync(join(bin, tool), '#!/bin/sh\n', { mode: 0o755 });
writeFileSync(
	join(bin, 'node'),
	`#!/bin/sh
echo "$2 $DEPLOY_OUTCOME" >> "$STEPS"
if [ "$2" = "$INTERRUPT" ]; then kill -TERM "$PPID"; fi
[ "$2" != "$FAIL" ]
`,
	{ mode: 0o755 }
);

function production(env) {
	const steps = join(root, 'steps.log');
	writeFileSync(steps, '');
	const { status } = spawnSync('bash', [join(root, 'scripts', 'release-deploy.sh'), 'production'], {
		env: { PATH: `${bin}:${process.env.PATH}`, STEPS: steps, ...env }
	});
	return {
		status,
		steps: readFileSync(steps, 'utf8')
			.trim()
			.split('\n')
			.map((s) => s.trim())
	};
}

test('a healthy production deploy records the live version, deploys and verifies', () => {
	assert.deepEqual(production({}), {
		status: 0,
		steps: ['capture', 'deploy failure', 'verify success']
	});
});

test('a failed deploy, a failed health watch or a cancellation restores the recorded version', () => {
	const restored = { status: 1, steps: ['capture', 'deploy failure', 'rollback failure'] };
	assert.deepEqual(production({ FAIL: 'deploy' }), restored);
	assert.deepEqual(production({ INTERRUPT: 'deploy' }), restored);
	assert.deepEqual(production({ FAIL: 'verify' }), {
		status: 1,
		steps: ['capture', 'deploy failure', 'verify success', 'rollback success']
	});
});

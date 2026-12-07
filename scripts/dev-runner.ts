// Starts one app's Vite dev server on a port unique to this worktree, so parallel checkouts never collide.
// Usage: node scripts/dev-runner.ts [site|console]
// @effect-diagnostics nodeBuiltinImport:off - standalone Node tooling.
import * as NodeChildProcess from 'node:child_process';
import * as NodeCrypto from 'node:crypto';

import { vitePlusCommand } from './check-changed-command.ts';

const app = process.argv[2] ?? 'site';
if (app !== 'site' && app !== 'console')
	throw new Error('Usage: node scripts/dev-runner.ts [site|console]');
const offset = NodeCrypto.createHash('sha256').update(process.cwd()).digest().readUInt16BE(0) % 500;
const port = String((app === 'site' ? 5000 : 5500) + offset);
const [command, args] = vitePlusCommand([
	'run',
	'--filter',
	`@kofra/${app}`,
	'dev',
	'--port',
	port,
	'--strictPort'
]);
const child = NodeChildProcess.spawn(command, args, { stdio: 'inherit' });
console.log(`dev: http://localhost:${port}`);
child.on('exit', (code) => process.exit(code ?? 1));

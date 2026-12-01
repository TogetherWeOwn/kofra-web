import { spawn } from 'node:child_process';
import fixture from '../e2e/legal-config.json' with { type: 'json' };

// Local browser and Lighthouse checks use synthetic data with the same build as release.
const vars = Object.entries(fixture).flatMap(([key, value]) => ['--var', `${key}:${value}`]);
const preview = spawn('pnpm', ['run', 'preview', ...vars], { stdio: 'inherit' });
preview.on('exit', (code) => {
	process.exitCode = code ?? 1;
});

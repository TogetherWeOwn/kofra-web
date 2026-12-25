import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const CLIENT = '.svelte-kit/cloudflare/client';
const walk = (d) =>
	readdirSync(d).flatMap((n) => {
		const f = path.join(d, n);
		return statSync(f).isDirectory() ? walk(f) : [f];
	});
const problems = [];
const alwaysNoindex = /\/early-access\/(sent|try-again|confirmed|link-expired)\.html$/;
for (const f of walk(CLIENT).filter((f) => f.endsWith('.html'))) {
	const noindex = /noindex/.test(readFileSync(f, 'utf8'));
	if (alwaysNoindex.test(f)) {
		if (!noindex) problems.push(`${f}: must stay noindex`);
	} else if (noindex) problems.push(`${f}: still noindex`);
}
let rule = '';
for (const line of readFileSync(path.join(CLIENT, '_headers'), 'utf8').split('\n')) {
	if (/^\S/.test(line)) rule = line.trim();
	if (rule === '/*' && /X-Robots-Tag/i.test(line))
		problems.push('_headers: /* still sets X-Robots-Tag');
}
const robots = readFileSync(path.join(CLIENT, 'robots.txt'), 'utf8');
if (/Disallow/.test(robots)) problems.push('robots.txt still disallows');
if (!/^Sitemap: https:\/\/kofra\.app\/sitemap\.xml$/m.test(robots))
	problems.push('robots.txt has no Sitemap line');
if (problems.length) {
	console.error(problems.join('\n'));
	process.exit(1);
}
console.log(
	'indexable build: only waitlist result pages are noindex, robots.txt allows and links the sitemap'
);

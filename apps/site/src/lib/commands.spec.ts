import { expect, it } from 'vitest';
import { PAGES } from './registry';

const EXPOSED_SECRET = [
	/\b\w*(?:SECRET(?:_ACCESS_KEY)?|PASS(?:WORD)?)=["']?[^"'$\s]/,
	/(?:^|\s)(?:pass=|(?:aws_)?secret_access_key[= ])/
];

it('asks for secrets instead of putting them in a published command', () => {
	const lines = PAGES.flatMap(({ path, markdown }) =>
		[...markdown().matchAll(/^```sh\n(.*?)^```$/gms)].flatMap(([, code]) =>
			code!.split('\n').map((line) => `${path}: ${line}`)
		)
	);
	expect(lines.filter((line) => line.includes('read -rs')).length).toBeGreaterThan(0);
	expect(
		lines.filter((line) => EXPOSED_SECRET.some((exposed) => exposed.test(line))),
		'A secret in a command stays in shell history or shows in the process list. Read it with `read -rs`, as KEY_ENV (pages/docs.ts) does.'
	).toEqual([]);
});

import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { PAGES } from './registry';

const EXPOSED_SECRET = [
	/\b\w*(?:SECRET(?:_ACCESS_KEY)?|PASS(?:WORD)?)=["']?[^"'$\s]/,
	/(?:^|\s)(?:pass=|(?:aws_)?secret_access_key[= ])/
];

const commands = PAGES.flatMap(({ path, markdown }) =>
	[...markdown().matchAll(/^```sh\n(.*?)^```$/gms)].map(([, code]) => ({ path, code: code! }))
);
const keyBlocks = commands.filter(({ code }) => code.includes('Secret access key: '));

it('asks for secrets instead of putting them in a published command', () => {
	const lines = commands.flatMap(({ path, code }) =>
		code.split('\n').map((line) => `${path}: ${line}`)
	);
	expect(lines.length).toBeGreaterThan(0);
	expect(
		lines.filter((line) => EXPOSED_SECRET.some((exposed) => exposed.test(line))),
		'A secret in a command stays in shell history or shows in the process list. Ask for it, as KEY_ENV (pages/docs.ts) does.'
	).toEqual([]);
});

it('publishes the key block in both guides that need it', () => {
	expect(keyBlocks.map(({ path }) => path)).toEqual(['/docs', '/docs/rclone']);
});

describe.each(['dash', 'bash'])('the key block, run in %s where an older key is set', (shell) => {
	/** Input is piped, so a stand-in for `stty` reports each change to the terminal. */
	const run = (typed: string, whenHidden = ':') =>
		execFileSync(
			shell,
			[
				'-c',
				`exec 2>&1
stty() {
  case $1 in
    -g) echo saved ;;
    -echo) echo "stty $1" >&2; ${whenHidden} ;;
    *) echo "stty $1" >&2 ;;
  esac
}
set -eux
${keyBlocks[0]!.code}
echo "status $?"
env | grep -E '^AWS_(ACCESS|SECRET)' | sort`
			],
			{
				input: typed,
				encoding: 'utf8',
				env: {
					...process.env,
					AWS_ACCESS_KEY_ID: 'old-id',
					AWS_SECRET_ACCESS_KEY: 'old-secret'
				}
			}
		);

	it('sets both parts of the new key', () => {
		expect(run('new $secret\\\n')).toBe(
			'+ set +x\nstty -echo\nSecret access key: stty saved\n\nstatus 0\nAWS_ACCESS_KEY_ID=your-key-id\nAWS_SECRET_ACCESS_KEY=new $secret\\\n'
		);
	});

	it.each([
		['nothing is typed', '\n', ':'],
		['input ends early', 'new-sec', ':'],
		['it is interrupted', 'new-secret\n', "sh -c 'kill -INT $PPID'"]
	])('leaves no key set, and the shell running, when %s', (_, typed, whenHidden) => {
		expect(run(typed, whenHidden)).toMatch(
			/^\+ set \+x\nstty -echo\n(Secret access key: )?stty saved\n\nThe key is not set\. Try again\.\nstatus 1\n$/
		);
	});
});

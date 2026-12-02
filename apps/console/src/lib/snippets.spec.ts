import { describe, expect, it } from 'vitest';
import {
	awsCliCommands,
	awsFirstUpload,
	envLines,
	HELLO_FILE,
	rcloneConfig,
	rcloneFirstUpload,
	SECRET_PROMPT,
	webdavFirstUpload
} from './snippets.js';

const k = {
	id: 'KFABCDEFGHJKLMNP',
	secret: 'EXAMPLEsecretEXAMPLEsecretEXAMPLE0000000',
	endpoint: 'https://s3.kofra.io'
};

describe('key snippets', () => {
	it('builds environment lines', () => {
		expect(envLines(k)).toBe(
			'AWS_ACCESS_KEY_ID=KFABCDEFGHJKLMNP\nAWS_SECRET_ACCESS_KEY=EXAMPLEsecretEXAMPLEsecretEXAMPLE0000000\nAWS_ENDPOINT_URL=https://s3.kofra.io\nAWS_REGION=auto'
		);
	});
	it('builds an rclone remote and aws-cli profile', () => {
		expect(rcloneConfig(k)).toContain('[kofra]\ntype = s3\nprovider = Other');
		expect(rcloneConfig(k)).toContain('endpoint = https://s3.kofra.io');
		expect(rcloneConfig(k)).toContain('force_path_style = true');
		expect(awsCliCommands(k).split('\n')).toHaveLength(6);
		expect(awsCliCommands(k)).toContain('s3.addressing_style path');
		expect(awsCliCommands(k)).toContain('endpoint_url https://s3.kofra.io');
	});
});

describe('first upload commands', () => {
	const f = { id: k.id, endpoint: k.endpoint, bucket: 'files-ab12cd' };
	const all = () => [
		HELLO_FILE,
		rcloneFirstUpload(f),
		awsFirstUpload(f),
		webdavFirstUpload('https://dav.kofra.io', f.bucket)
	];

	it('never contains a secret: the secret is read on the terminal inside one subshell', () => {
		for (const cmd of all()) {
			expect(cmd).not.toContain(k.secret);
			expect(cmd).not.toMatch(/EXAMPLEsecret/);
		}
		expect(SECRET_PROMPT).toBe(
			"( set +x; printf 'Secret access key: ' >/dev/tty; IFS= read -rs KOFRA_SECRET </dev/tty || exit 1; echo >/dev/tty"
		);
		for (const cmd of [rcloneFirstUpload(f), awsFirstUpload(f)]) {
			expect(cmd).toContain(SECRET_PROMPT);
			expect(cmd.endsWith(' )')).toBe(true);
			// One subshell: exactly one opening and one closing parenthesis.
			expect(cmd.split('(').length - 1).toBe(1);
			expect(cmd.split(')').length - 1).toBe(1);
		}
	});

	it('copies with rclone from environment variables only', () => {
		const lines = rcloneFirstUpload(f).split('\n');
		expect(lines[0]).toBe(SECRET_PROMPT);
		expect(lines).toContain("  RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID='KFABCDEFGHJKLMNP' \\");
		expect(lines).toContain('  RCLONE_CONFIG_KOFRA_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\');
		expect(lines).toContain("  RCLONE_CONFIG_KOFRA_ENDPOINT='https://s3.kofra.io' \\");
		expect(lines).toContain('  RCLONE_CONFIG_KOFRA_FORCE_PATH_STYLE=true \\');
		expect(lines.at(-1)).toBe("  rclone copy hello.txt 'kofra:files-ab12cd/' )");
	});

	it('copies with the AWS CLI: settings in the profile, the key only in the subshell', () => {
		expect(awsFirstUpload(f).split('\n')).toEqual([
			'aws configure set region auto --profile kofra',
			'aws configure set s3.addressing_style path --profile kofra',
			SECRET_PROMPT,
			`  AWS_PROFILE=kofra AWS_ACCESS_KEY_ID='KFABCDEFGHJKLMNP' AWS_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\`,
			"  aws s3 cp hello.txt 's3://files-ab12cd/' --endpoint-url 'https://s3.kofra.io' )"
		]);
	});

	it('quotes values for the shell', () => {
		expect(rcloneFirstUpload({ ...f, id: "a'b" })).toContain("ACCESS_KEY_ID='a'\\''b' \\");
	});

	it('lets curl ask for the WebDAV app password itself', () => {
		expect(webdavFirstUpload('https://dav.kofra.io', 'files-ab12cd')).toBe(
			"curl --fail -T hello.txt -u 'APP_PASSWORD_ID' 'https://dav.kofra.io/files-ab12cd/hello.txt'"
		);
	});

	it('writes a small test file', () => {
		expect(HELLO_FILE).toBe("printf 'hello from kofra\\n' > hello.txt");
	});
});

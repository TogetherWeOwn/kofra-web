import { describe, expect, it } from 'vitest';
import {
	awsCliCommands,
	awsFirstUpload,
	envLines,
	rcloneConfig,
	rcloneFirstUpload,
	SECRET_PROMPT,
	TEST_FILE,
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
		expect(awsCliCommands(k).split('\n')).toEqual([
			'aws configure set aws_access_key_id KFABCDEFGHJKLMNP --profile kofra',
			'aws configure set region auto --profile kofra',
			'aws configure set endpoint_url https://s3.kofra.io --profile kofra',
			'aws configure set s3.addressing_style path --profile kofra',
			'aws configure --profile kofra'
		]);
	});
});

describe('first upload commands', () => {
	const f = { id: k.id, endpoint: k.endpoint, bucket: 'files-ab12cd' };
	const all = () => [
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
			const bare = cmd.replaceAll(/\$\([^)]*\)/g, '');
			expect(bare.split('(').length - 1).toBe(1);
			expect(bare.split(')').length - 1).toBe(1);
		}
	});

	it('writes the test file to a new temporary directory and uploads it under a new name', () => {
		expect(TEST_FILE).toBe(`d=$(mktemp -d) && printf 'hello from kofra\\n' > "$d/hello.txt"`);
		for (const cmd of all()) {
			expect(cmd.split('\n')[0]).toBe(TEST_FILE);
			expect(cmd).toContain('"$d/hello.txt"');
			expect(cmd).toContain('"kofra-first-upload-$(date +%s).txt"');
			expect(cmd).not.toMatch(/(^|\s)hello\.txt/);
		}
	});

	it('copies with rclone from environment variables only', () => {
		const lines = rcloneFirstUpload(f).split('\n');
		expect(lines[1]).toBe(SECRET_PROMPT);
		expect(lines).toContain("  RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID='KFABCDEFGHJKLMNP' \\");
		expect(lines).toContain('  RCLONE_CONFIG_KOFRA_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\');
		expect(lines).toContain("  RCLONE_CONFIG_KOFRA_ENDPOINT='https://s3.kofra.io' \\");
		expect(lines).toContain('  RCLONE_CONFIG_KOFRA_FORCE_PATH_STYLE=true \\');
		expect(lines.at(-1)).toBe(
			`  rclone copyto "$d/hello.txt" 'kofra:files-ab12cd/'"kofra-first-upload-$(date +%s).txt" )`
		);
	});

	it('copies with the AWS CLI: settings in the profile, the key only in the subshell', () => {
		expect(awsFirstUpload(f).split('\n')).toEqual([
			TEST_FILE,
			'aws configure set region auto --profile kofra',
			'aws configure set s3.addressing_style path --profile kofra',
			SECRET_PROMPT,
			`  AWS_PROFILE=kofra AWS_ACCESS_KEY_ID='KFABCDEFGHJKLMNP' AWS_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\`,
			`  aws s3 cp "$d/hello.txt" 's3://files-ab12cd/'"kofra-first-upload-$(date +%s).txt" --endpoint-url 'https://s3.kofra.io' )`
		]);
	});

	it('quotes values for the shell', () => {
		expect(rcloneFirstUpload({ ...f, id: "a'b" })).toContain("ACCESS_KEY_ID='a'\\''b' \\");
	});

	it('lets curl ask for the WebDAV app password itself, ignoring any .curlrc', () => {
		expect(webdavFirstUpload('https://dav.kofra.io', 'files-ab12cd').split('\n')).toEqual([
			TEST_FILE,
			`curl -q --fail -T "$d/hello.txt" -u 'APP_PASSWORD_ID' 'https://dav.kofra.io/files-ab12cd/'"kofra-first-upload-$(date +%s).txt"`
		]);
	});
});

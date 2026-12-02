import { describe, expect, it } from 'vitest';
import {
	awsCliCommands,
	awsFirstUpload,
	envLines,
	HELLO_FILE,
	rcloneConfig,
	rcloneFirstUpload,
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
	const f = { ...k, bucket: 'files-ab12cd' };

	it('copies with rclone from environment variables only', () => {
		const cmd = rcloneFirstUpload(f);
		expect(cmd).toContain("RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID='KFABCDEFGHJKLMNP' \\");
		expect(cmd).toContain(
			"RCLONE_CONFIG_KOFRA_SECRET_ACCESS_KEY='EXAMPLEsecretEXAMPLEsecretEXAMPLE0000000' \\"
		);
		expect(cmd).toContain("RCLONE_CONFIG_KOFRA_ENDPOINT='https://s3.kofra.io' \\");
		expect(cmd).toContain('RCLONE_CONFIG_KOFRA_FORCE_PATH_STYLE=true');
		expect(cmd.split('\n').at(-1)).toBe("rclone copy hello.txt 'kofra:files-ab12cd/'");
	});

	it('copies with the AWS CLI through a path-style profile', () => {
		const lines = awsFirstUpload(f).split('\n');
		expect(lines).toContain('aws configure set s3.addressing_style path --profile kofra');
		expect(lines).toContain('aws configure set endpoint_url https://s3.kofra.io --profile kofra');
		expect(lines.at(-1)).toBe("aws s3 cp hello.txt 's3://files-ab12cd/' --profile kofra");
		expect(lines).not.toContain('aws s3 ls --profile kofra');
	});

	it('quotes values for the shell', () => {
		expect(rcloneFirstUpload({ ...f, secret: "a'b" })).toContain("SECRET_ACCESS_KEY='a'\\''b' \\");
	});

	it('uploads over WebDAV with an app password', () => {
		expect(webdavFirstUpload('https://dav.kofra.io', 'files-ab12cd')).toBe(
			"curl --fail -T hello.txt -u 'APP_PASSWORD_ID' 'https://dav.kofra.io/files-ab12cd/hello.txt'"
		);
	});

	it('writes a small test file', () => {
		expect(HELLO_FILE).toBe("printf 'hello from kofra\\n' > hello.txt");
	});
});

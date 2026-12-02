// Copy-ready configuration for a new access key. Built in the browser's page only, from the
// one response that holds the secret; nothing here is stored.

export interface KeyMaterial {
	id: string;
	secret: string;
	endpoint: string;
}

export const REGION = 'auto';

export function envLines(k: KeyMaterial): string {
	return [
		`AWS_ACCESS_KEY_ID=${k.id}`,
		`AWS_SECRET_ACCESS_KEY=${k.secret}`,
		`AWS_ENDPOINT_URL=${k.endpoint}`,
		`AWS_REGION=${REGION}`
	].join('\n');
}

export function rcloneConfig(k: KeyMaterial, remote = 'kofra'): string {
	return [
		`[${remote}]`,
		'type = s3',
		'provider = Other',
		`access_key_id = ${k.id}`,
		`secret_access_key = ${k.secret}`,
		`endpoint = ${k.endpoint}`,
		`region = ${REGION}`,
		// Buckets are addressed by path on the endpoint, not as subdomains.
		'force_path_style = true'
	].join('\n');
}

export function awsCliCommands(k: KeyMaterial, profile = 'kofra'): string {
	return [
		`aws configure set aws_access_key_id ${k.id} --profile ${profile}`,
		`aws configure set aws_secret_access_key ${k.secret} --profile ${profile}`,
		`aws configure set region ${REGION} --profile ${profile}`,
		`aws configure set endpoint_url ${k.endpoint} --profile ${profile}`,
		`aws configure set s3.addressing_style path --profile ${profile}`,
		`aws s3 ls --profile ${profile}`
	].join('\n');
}

/* ---------------- The first upload (self-serve /start) ---------------- */

/**
 * A new key's ID and endpoint and the one bucket it can write. The secret is not part of it:
 * the page shows the secret on its own, and every command reads it from a silent prompt, so
 * it never lands in shell history or in a copied command.
 */
export interface FirstUpload {
	id: string;
	endpoint: string;
	bucket: string;
}

/** Single-quoted for a POSIX shell, so no value is ever read as shell syntax. */
const q = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

export const HELLO_FILE = "printf 'hello from kofra\\n' > hello.txt";

/** Asks for the secret without echoing it and keeps it in KOFRA_SECRET for this shell. */
export const SECRET_PROMPT = "printf 'Secret access key: '; IFS= read -rs KOFRA_SECRET; echo";

/** rclone with the remote in environment variables: nothing is written to rclone.conf. */
export function rcloneFirstUpload(k: FirstUpload): string {
	return [
		SECRET_PROMPT,
		'RCLONE_CONFIG_KOFRA_TYPE=s3 \\',
		'RCLONE_CONFIG_KOFRA_PROVIDER=Other \\',
		`RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID=${q(k.id)} \\`,
		'RCLONE_CONFIG_KOFRA_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\',
		`RCLONE_CONFIG_KOFRA_ENDPOINT=${q(k.endpoint)} \\`,
		`RCLONE_CONFIG_KOFRA_REGION=${REGION} \\`,
		'RCLONE_CONFIG_KOFRA_FORCE_PATH_STYLE=true \\',
		`rclone copy hello.txt ${q(`kofra:${k.bucket}/`)}`
	].join('\n');
}

/**
 * The AWS CLI. Kofra needs path-style requests, which only a profile can set, so the "kofra"
 * profile keeps the settings that are not secret. The key comes from the environment for this
 * one command. The profile is chosen with AWS_PROFILE rather than --profile: an explicit
 * --profile makes the CLI ignore credentials in the environment. --endpoint-url also serves
 * versions before 2.13, which do not read endpoint_url from a profile.
 */
export function awsFirstUpload(k: FirstUpload, profile = 'kofra'): string {
	return [
		SECRET_PROMPT,
		`aws configure set region ${REGION} --profile ${profile}`,
		`aws configure set s3.addressing_style path --profile ${profile}`,
		`AWS_PROFILE=${profile} AWS_ACCESS_KEY_ID=${q(k.id)} AWS_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\`,
		`  aws s3 cp hello.txt ${q(`s3://${k.bucket}/`)} --endpoint-url ${q(k.endpoint)}`
	].join('\n');
}

/**
 * WebDAV signs in with an app password, not an S3 access key: this asks for the app
 * password's secret the same way and leaves its ID to fill in.
 */
export function webdavFirstUpload(endpoint: string, bucket: string): string {
	return [
		"printf 'App password secret: '; IFS= read -rs KOFRA_DAV_SECRET; echo",
		`curl --fail -T hello.txt -u "APP_PASSWORD_ID:$KOFRA_DAV_SECRET" ${q(`${endpoint}/${bucket}/hello.txt`)}`
	].join('\n');
}

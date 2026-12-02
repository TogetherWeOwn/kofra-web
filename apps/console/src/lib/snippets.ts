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

/**
 * Every block starts by writing its test file into a new temporary directory (never the
 * current one) and uploads it under a new name, so running a block twice overwrites nothing.
 */
export const TEST_FILE = 'd=$(mktemp -d) && printf \'hello from kofra\\n\' > "$d/hello.txt"';
const OBJECT = '"kofra-first-upload-$(date +%s).txt"';

/**
 * Opens a subshell that asks for the secret on the terminal without echoing it (and with
 * tracing off), so the secret is never in a copied command, shell history or a trace, and is
 * gone when the subshell ends. The command block closes the subshell with " )".
 */
export const SECRET_PROMPT =
	"( set +x; printf 'Secret access key: ' >/dev/tty; IFS= read -rs KOFRA_SECRET </dev/tty || exit 1; echo >/dev/tty";

/** rclone with the remote in environment variables: nothing is written to rclone.conf. */
export function rcloneFirstUpload(k: FirstUpload): string {
	return [
		TEST_FILE,
		SECRET_PROMPT,
		'  RCLONE_CONFIG_KOFRA_TYPE=s3 \\',
		'  RCLONE_CONFIG_KOFRA_PROVIDER=Other \\',
		`  RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID=${q(k.id)} \\`,
		'  RCLONE_CONFIG_KOFRA_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\',
		`  RCLONE_CONFIG_KOFRA_ENDPOINT=${q(k.endpoint)} \\`,
		`  RCLONE_CONFIG_KOFRA_REGION=${REGION} \\`,
		'  RCLONE_CONFIG_KOFRA_FORCE_PATH_STYLE=true \\',
		`  rclone copyto "$d/hello.txt" ${q(`kofra:${k.bucket}/`)}${OBJECT} )`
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
		TEST_FILE,
		`aws configure set region ${REGION} --profile ${profile}`,
		`aws configure set s3.addressing_style path --profile ${profile}`,
		SECRET_PROMPT,
		`  AWS_PROFILE=${profile} AWS_ACCESS_KEY_ID=${q(k.id)} AWS_SECRET_ACCESS_KEY="$KOFRA_SECRET" \\`,
		`  aws s3 cp "$d/hello.txt" ${q(`s3://${k.bucket}/`)}${OBJECT} --endpoint-url ${q(k.endpoint)} )`
	].join('\n');
}

/**
 * WebDAV signs in with an app password, not an S3 access key. curl is given only the app
 * password's ID and asks for its secret itself, so the secret is never in the command line.
 */
export function webdavFirstUpload(endpoint: string, bucket: string): string {
	return [
		TEST_FILE,
		`curl -q --fail -T "$d/hello.txt" -u 'APP_PASSWORD_ID' ${q(`${endpoint}/${bucket}/`)}${OBJECT}`
	].join('\n');
}

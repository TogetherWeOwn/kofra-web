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
		'force_path_style = true'
	].join('\n');
}

/**
 * Commands get no secret, so none can land in shell history: `aws configure` asks for it. That
 * line stays last, because a pasted line after it would be taken as an answer.
 */
export function awsCliCommands(k: Omit<KeyMaterial, 'secret'>, profile = 'kofra'): string {
	return [
		`aws configure set aws_access_key_id ${k.id} --profile ${profile}`,
		`aws configure set region ${REGION} --profile ${profile}`,
		`aws configure set endpoint_url ${k.endpoint} --profile ${profile}`,
		`aws configure set s3.addressing_style path --profile ${profile}`,
		`aws configure --profile ${profile}`
	].join('\n');
}

export interface FirstUpload {
	id: string;
	endpoint: string;
	bucket: string;
}

const q = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

export const TEST_FILE = 'd=$(mktemp -d) && printf \'hello from kofra\\n\' > "$d/hello.txt"';
const OBJECT = '"kofra-first-upload-$(date +%s).txt"';

export const SECRET_PROMPT =
	"( set +x; printf 'Secret access key: ' >/dev/tty; IFS= read -rs KOFRA_SECRET </dev/tty || exit 1; echo >/dev/tty";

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
 * Kofra needs path-style requests, which only a profile can set, so the "kofra" profile keeps
 * the settings that are not secret. The profile is chosen with AWS_PROFILE rather than
 * --profile: an explicit --profile makes the CLI ignore credentials in the environment.
 * --endpoint-url also serves versions before 2.13, which do not read endpoint_url from a profile.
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

export function webdavFirstUpload(endpoint: string, bucket: string): string {
	return [
		TEST_FILE,
		`curl -q --fail -T "$d/hello.txt" -u 'APP_PASSWORD_ID' ${q(`${endpoint}/${bucket}/`)}${OBJECT}`
	].join('\n');
}

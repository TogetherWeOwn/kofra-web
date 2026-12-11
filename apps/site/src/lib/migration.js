// @ts-check
// Also served as a standalone browser module. Keep runtime dependencies out of this file.

export const SOURCE_REMOTE = 'migration-source';
export const KOFRA_REMOTE = 'kofra-migration';
const AWS_CLI_MIN_MINOR = 37;
const AWS_CLI_MIN_PATCH = 7;
export const AWS_CLI_MIN_VERSION = `2.${AWS_CLI_MIN_MINOR}.${AWS_CLI_MIN_PATCH}`;

/** @param {string} prefix */
export function migrationPrefix(prefix) {
	if (prefix === '') return '';
	const path = prefix.replace(/\/$/, '');
	// rclone treats these as path syntax. Reject them so the command keeps the intended scope.
	if (/[\p{Cc}\\]/u.test(path)) return null;
	if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return null;
	return `/${path}`;
}

/** @param {string} argument */
const shellQuote = (argument) => `'${argument.replaceAll("'", "'\"'\"'")}'`;

/** @param {string} source @param {string} destination @param {string} path @param {number} transfers */
export function migrationCommands(source, destination, path, transfers) {
	const from = shellQuote(`${SOURCE_REMOTE}:${source}${path}`);
	const to = shellQuote(`${KOFRA_REMOTE}:${destination}${path}`);
	const copy = `rclone copy ${from} ${to} --checksum --transfers ${transfers} --progress`;
	return {
		preview: `${copy} --dry-run`,
		copy,
		check: `rclone check ${from} ${to} --one-way`
	};
}

/** @param {string} source @param {string} destination @param {string} path @param {string} endpoint */
export function awsMigrationCommands(source, destination, path, endpoint) {
	const from = shellQuote(`s3://${source}${path}/`);
	const to = shellQuote(`s3://${destination}${path}/`);
	const endpointOption = endpoint ? ` --endpoint-url ${shellQuote(endpoint)}` : '';
	return [
		'aws_version="$(aws --version 2>&1)" &&',
		`printf '%s\\n' "$aws_version" | awk -F '[/. ]' '`,
		'  NR == 1 && $1 == "aws-cli" && $2 == 2 && $3 ~ /^[0-9]+$/ && $4 ~ /^[0-9]+$/ &&',
		`    ($3 > ${AWS_CLI_MIN_MINOR} || ($3 == ${AWS_CLI_MIN_MINOR} && $4 >= ${AWS_CLI_MIN_PATCH})) { supported = 1 }`,
		`  END { if (!supported) { print "Use AWS CLI ${AWS_CLI_MIN_VERSION} or newer in the v2 series."; exit 1 } }`,
		"' >&2 &&",
		'staging_dir="$(mktemp -d ./kofra-migration.XXXXXXXX)" &&',
		'printf "Local copy: %s\\n" "$staging_dir" &&',
		`aws s3 sync ${from} "$staging_dir/" --profile ${SOURCE_REMOTE}${endpointOption} --no-follow-symlinks &&`,
		`aws s3 sync "$staging_dir/" ${to} --profile kofra --no-follow-symlinks`
	].join('\n');
}

const form =
	typeof document === 'undefined'
		? null
		: /** @type {HTMLFormElement | null} */ (document.querySelector('#migration-generator'));
if (form) {
	const fields = /** @type {HTMLFieldSetElement} */ (form.querySelector('fieldset'));
	const provider = /** @type {HTMLSelectElement} */ (form.querySelector('select'));
	const source = /** @type {HTMLInputElement} */ (form.querySelector('input[name="source"]'));
	const destination = /** @type {HTMLInputElement} */ (
		form.querySelector('input[name="destination"]')
	);
	const prefix = /** @type {HTMLInputElement} */ (form.querySelector('input[name="prefix"]'));
	const results = /** @type {HTMLElement} */ (document.querySelector('#migration-output'));
	const config = /** @type {HTMLElement} */ (document.querySelector('#migration-config'));
	const previewCommand = /** @type {HTMLElement} */ (document.querySelector('#migration-preview'));
	const commands = /** @type {HTMLElement} */ (document.querySelector('#migration-script'));
	const awsOutput = /** @type {HTMLElement} */ (document.querySelector('#migration-aws-output'));
	const awsCommands = /** @type {HTMLElement} */ (document.querySelector('#migration-aws-script'));
	const status = /** @type {HTMLElement} */ (document.querySelector('#migration-feedback'));
	const guide = /** @type {HTMLAnchorElement} */ (document.querySelector('#migration-guide'));
	let revision = 0;
	let copyPending = false;

	form.addEventListener('input', () => {
		prefix.setCustomValidity('');
		results.hidden = true;
		status.textContent = '';
		revision += 1;
	});

	form.addEventListener('submit', (event) => {
		event.preventDefault();
		const path = migrationPrefix(prefix.value);
		if (path === null) {
			prefix.setCustomValidity('Enter a folder path such as reports/2025, or leave it blank.');
			prefix.reportValidity();
			return;
		}

		const selected = provider.selectedOptions[0];
		if (!selected?.dataset.config || !selected.dataset.guide) return;
		config.textContent = `${selected.dataset.config}\n\n${form.dataset.kofra}`;
		const { preview, copy, check } = migrationCommands(
			source.value,
			destination.value,
			path,
			Number(form.dataset.transfers)
		);
		previewCommand.textContent = preview;
		commands.textContent = `${copy} &&\n${check}`;
		const endpoint = selected.dataset.awsEndpoint;
		awsOutput.hidden = endpoint === undefined;
		awsCommands.textContent =
			endpoint === undefined
				? ''
				: awsMigrationCommands(source.value, destination.value, path, endpoint);
		guide.href = selected.dataset.guide;
		results.hidden = false;
		revision += 1;
		status.textContent = 'Configuration and commands ready.';
	});

	/** @param {Element | null} target */
	async function copyOutput(target) {
		const value = target?.textContent;
		if (results.hidden || !value) return;
		// Keep writes in order without deferring a later write past its user gesture.
		if (copyPending) {
			revision += 1;
			status.textContent = 'A copy is in progress. Try again.';
			return;
		}
		const started = revision;
		status.textContent = '';
		copyPending = true;
		let message;
		try {
			await navigator.clipboard.writeText(value);
			message = 'Copied to clipboard.';
		} catch {
			message = 'Select the text to copy it manually.';
		} finally {
			copyPending = false;
		}
		if (revision === started) status.textContent = message;
	}

	if ('CommandEvent' in window) {
		results.addEventListener(
			'command',
			(event) => {
				if (event instanceof CommandEvent && event.command === '--copy') {
					void copyOutput(event.target instanceof Element ? event.target : null);
				}
			},
			true
		);
	} else {
		for (const button of results.querySelectorAll('button[command="--copy"]')) {
			button.addEventListener('click', () => {
				void copyOutput(document.getElementById(button.getAttribute('commandfor') ?? ''));
			});
		}
	}

	form.hidden = false;
	fields.disabled = false;
}

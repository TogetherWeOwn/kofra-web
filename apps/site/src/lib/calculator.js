// @ts-check
// Also served as a standalone browser module. Keep runtime dependencies out of this file.

/** @typedef {typeof import('./pricing-config.js').ESTIMATE_RATES} Rates */
/** @typedef {import('./pricing-config.js').PaygRates} PaygRates */
/** @typedef {{ upTo?: number, rate: number }} Tier */

/** @param {number} units @param {readonly Tier[]} tiers */
function tieredCost(units, tiers) {
	let total = 0;
	let lower = 0;
	for (const { upTo = Infinity, rate } of tiers) {
		total += (Math.min(units, upTo) - lower) * rate;
		if (units <= upTo) break;
		lower = upTo;
	}
	return total;
}

/** @param {number} amount */
const cents = (amount) => Math.round((amount + Number.EPSILON) * 100);

/**
 * @param {number} storedTB @param {number} downloadsGB @param {Rates} rates
 * @param {number} plannedPerTB @param {PaygRates | null} payg
 */
export function estimateMonthly(storedTB, downloadsGB, rates, plannedPerTB, payg) {
	const { aws, wasabi, b2, r2, gcs, gbPerTB } = rates;
	const storedGB = storedTB * gbPerTB;
	const awsDownloads = downloadsGB / aws.decimalGBPerBillingGB;
	return {
		kofra: payg
			? cents(Math.max(payg.minimumMonthly, storedTB * payg.perTB)) +
				cents(Math.max(0, downloadsGB - storedGB * payg.downloadMultiple) * payg.extraPerGB)
			: cents(storedTB * plannedPerTB),
		aws:
			awsDownloads > aws.maxDownloadGB
				? null
				: cents(
						tieredCost(storedGB / aws.decimalGBPerBillingGB, aws.storageTiers) +
							tieredCost(Math.max(0, awsDownloads - aws.freeDownloadGB), aws.downloadTiers)
					),
		wasabi:
			downloadsGB > storedGB * wasabi.downloadMultiple
				? null
				: cents(
						Math.max(wasabi.minimumBillingTB, storedGB / wasabi.decimalGBPerBillingTB) *
							wasabi.perBillingTB
					),
		b2: cents(
			(Math.max(0, storedGB - b2.freeStorageGB) / gbPerTB) * b2.perTB +
				Math.max(0, downloadsGB - storedGB * b2.downloadMultiple) * b2.extraPerGB
		),
		// The calculator takes storage in whole GB. Round off TB conversion noise.
		r2: cents(Math.max(0, Math.round(storedGB) - r2.freeStorageGB) * r2.perGB),
		gcs: cents(
			Math.max(0, storedGB / gcs.decimalGBPerBillingGB - gcs.freeStorageGB) * gcs.perBillingGB +
				tieredCost(
					Math.max(0, downloadsGB / gcs.decimalGBPerBillingGB - gcs.freeDownloadGB),
					gcs.downloadTiers
				)
		)
	};
}

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** @param {number} amount in cents */
export const formatCost = (amount) => dollars.format(amount / 100);

/** @param {number | null} kofra Live monthly PAYG cost in cents
 *  @param {number | null} current Current provider’s monthly cost in cents
 */
export function savingsSummary(kofra, current) {
	if (kofra === null) return 'Savings will show when a Kofra pay-as-you-go estimate is available.';
	if (current === null) return 'Savings are unavailable for this provider at the usage shown.';
	const savings = current - kofra;
	if (savings > 0) return `Save an estimated ${formatCost(savings)} per month with Kofra.`;
	if (savings < 0) return `Kofra would cost about ${formatCost(-savings)} more per month.`;
	return 'Kofra and your current provider have the same estimated monthly cost.';
}

export const SOURCE_BUCKET_PATTERN = '[A-Za-z0-9][A-Za-z0-9._\\-]{1,61}[A-Za-z0-9]';
export const DESTINATION_BUCKET_PATTERN = '[a-z0-9][a-z0-9\\-]{1,61}[a-z0-9]';
const sourceBucket = new RegExp(`^${SOURCE_BUCKET_PATTERN}$`);
const destinationBucket = new RegExp(`^${DESTINATION_BUCKET_PATTERN}$`);

/** @typedef {typeof import('./pages/calculator.js').MIGRATION_SOURCES[number]} MigrationSource */

/** @param {MigrationSource} source @param {string} from @param {string} to @param {number} transfers */
export function migrationCommands(source, from, to, transfers) {
	// Only characters that are literal inside both shell quotes and S3/rclone paths are allowed.
	if (!sourceBucket.test(from) || !destinationBucket.test(to)) return null;
	const remote = `"${source.id}:${from}"`;
	const destination = `"kofra:${to}"`;
	return {
		rclone: [
			`rclone copy ${remote} ${destination} --transfers ${transfers} --progress &&`,
			`rclone check ${remote} ${destination} --one-way`
		].join('\n'),
		aws: [
			'staging_dir="$(mktemp -d ./kofra-migration.XXXXXXXX)" &&',
			'printf "Local copy: %s\\n" "$staging_dir" &&',
			`aws s3 sync "s3://${from}/" "$staging_dir/" --profile ${source.id} &&`,
			`aws s3 sync "$staging_dir/" "s3://${to}/" --profile kofra`
		].join('\n')
	};
}

if (typeof document !== 'undefined') {
	const usage = /** @type {HTMLFieldSetElement} */ (document.getElementById('calculator-usage'));
	const storage = /** @type {HTMLInputElement} */ (document.getElementById('storage-tb'));
	const downloads = /** @type {HTMLInputElement} */ (document.getElementById('downloads-gb'));
	const rates = /** @type {Rates} */ (JSON.parse(usage.dataset.rates ?? '{}'));
	const plannedPerTB = Number(usage.dataset.plannedPerTb);
	const payg = /** @type {PaygRates | null} */ (JSON.parse(usage.dataset.payg ?? 'null'));
	const rows = document.querySelectorAll('[data-estimate-provider]');
	const usageStatus = /** @type {HTMLElement} */ (document.getElementById('usage-status'));
	const currentProvider = /** @type {HTMLSelectElement} */ (usage.querySelector('select'));
	const savingsStatus = /** @type {HTMLElement} */ (document.getElementById('savings-status'));
	const migrationGuide = /** @type {HTMLAnchorElement} */ (
		document.getElementById('calculator-migration-guide')
	);

	const updateEstimate = () => {
		for (const input of [storage, downloads]) {
			input.setAttribute('aria-invalid', String(!input.validity.valid));
		}
		const valid = storage.validity.valid && downloads.validity.valid;
		const message = valid ? '' : 'Enter storage and downloads within the ranges shown.';
		if (usageStatus.textContent !== message) usageStatus.textContent = message;
		const estimate = valid
			? estimateMonthly(storage.valueAsNumber, downloads.valueAsNumber, rates, plannedPerTB, payg)
			: null;
		for (const row of rows) {
			const provider = /** @type {keyof ReturnType<typeof estimateMonthly>} */ (
				row.getAttribute('data-estimate-provider')
			);
			const amount = estimate?.[provider] ?? null;
			const cost = row.querySelector('[data-cost]');
			if (!cost) continue;
			cost.textContent =
				amount !== null
					? formatCost(amount)
					: (estimate && row.getAttribute('data-unavailable')) || '—';
		}
		const provider = /** @type {keyof ReturnType<typeof estimateMonthly>} */ (
			currentProvider.value
		);
		const summary = estimate
			? savingsSummary(payg ? estimate.kofra : null, estimate[provider])
			: '';
		if (savingsStatus.textContent !== summary) savingsStatus.textContent = summary;
	};
	const updateGuide = () => {
		const option = currentProvider.selectedOptions[0];
		if (!option?.dataset.guide) return;
		migrationGuide.href = option.dataset.guide;
		migrationGuide.textContent = `Migration guide for ${option.textContent?.trim()}`;
	};
	usage.addEventListener('input', updateEstimate);
	currentProvider.addEventListener('change', updateGuide);
	usage.disabled = false;
	updateEstimate();
	updateGuide();

	const migration = /** @type {HTMLFieldSetElement} */ (
		document.getElementById('migration-inputs')
	);
	const sources = /** @type {MigrationSource[]} */ (JSON.parse(migration.dataset.sources ?? '[]'));
	const select = migration.querySelector('select');
	const from = /** @type {HTMLInputElement} */ (document.getElementById('source-bucket'));
	const to = /** @type {HTMLInputElement} */ (document.getElementById('destination-bucket'));
	const setup = /** @type {HTMLElement} */ (document.getElementById('source-setup'));
	const commandsRegion = /** @type {HTMLElement} */ (document.getElementById('migration-commands'));
	const status = /** @type {HTMLElement} */ (document.getElementById('migration-status'));
	const copyStatuses = commandsRegion.querySelectorAll('[role="status"]');

	const updateCommands = () => {
		const source = sources.find(({ id }) => id === select?.value);
		if (!source) return;
		setup.textContent = source.setup;
		const commands = migrationCommands(
			source,
			from.value,
			to.value,
			Number(migration.dataset.transfers)
		);
		commandsRegion.hidden = !commands;
		for (const input of [from, to]) {
			input.setAttribute('aria-invalid', String(!input.validity.valid));
		}
		const message = commands ? '' : 'Enter valid bucket names to see your commands.';
		if (status.textContent !== message) status.textContent = message;
		for (const feedback of copyStatuses) feedback.textContent = '';
		if (commands) {
			for (const [id, text] of Object.entries(commands)) {
				const code = document.querySelector(`#command-${id} pre code`);
				if (code) code.textContent = text;
			}
		}
	};
	migration.addEventListener('input', updateCommands);
	migration.disabled = false;
	updateCommands();

	for (const button of commandsRegion.querySelectorAll('button')) {
		const code = document
			.getElementById(button.getAttribute('data-copy') ?? '')
			?.querySelector('pre code');
		const feedback = button.nextElementSibling;
		if (!code || !feedback) continue;
		button.hidden = false;
		button.addEventListener('click', async () => {
			const command = code.textContent;
			if (!command) return;
			feedback.textContent = '';
			let message;
			try {
				await navigator.clipboard.writeText(command);
				message = 'Copied.';
			} catch {
				message = 'Select the command to copy it manually.';
			}
			if (!commandsRegion.hidden && code.textContent === command) feedback.textContent = message;
		});
	}
}

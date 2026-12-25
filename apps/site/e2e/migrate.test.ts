import { expect, test } from '@playwright/test';

test('calculator results and pricing lead to the migration hub', async ({ page }) => {
	for (const path of ['/calculator', '/pricing']) {
		await page.goto(path);
		const main = page.getByRole('main');
		await main.getByRole('link', { name: 'Switch to Kofra' }).click();
		await expect(page).toHaveURL(/\/docs\/migrate$/);
		await expect(main.getByRole('link', { name: 'Google Cloud Storage' })).toBeVisible();
	}
});

test('migration guides lead to account access and a scoped destination key', async ({
	page,
	request
}) => {
	const signupOpen = process.env.KOFRA_SIGNUP_OPEN === 'true';
	const accountLabel = signupOpen ? 'Create account' : 'Get early access';
	const accountHref = signupOpen ? 'https://console.kofra.app/signup' : '/early-access';
	const signInHref = 'https://console.kofra.app/sign-in';

	for (const [path, heading] of [
		['/docs/migrate', 'Prepare your Kofra destination'],
		['/docs/migrate/aws-s3', 'Create a Kofra access key'],
		['/docs/migrate/google-cloud-storage', 'Create a Kofra access key']
	] as const) {
		await page.goto(path);
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { name: heading, level: 2 })).toBeVisible();
		await expect(main.getByRole('link', { name: accountLabel, exact: true })).toHaveAttribute(
			'href',
			accountHref
		);
		await expect(main.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute(
			'href',
			signInHref
		);
		await expect(main.getByRole('link', { name: 'View pricing', exact: true })).toHaveAttribute(
			'href',
			'/pricing'
		);

		const response = await request.get(`${path}.md`);
		await expect(response).toBeOK();
		const setup = (await response.text()).split(`## ${heading}\n`)[1]?.split('\n## ')[0];
		expect(setup).toContain(`[${accountLabel}](${new URL(accountHref, 'https://kofra.app')})`);
		expect(setup).toContain(`[Sign in](${signInHref})`);
		expect(setup).toContain('create an empty destination bucket');
		expect(setup).toContain('an S3 key scoped to that bucket');
		expect(setup).toContain('**Read and write**');
		expect(setup).toContain('A paid plan or initial payment is required before uploading.');
		expect(setup).toContain('[View pricing](https://kofra.app/pricing)');
	}
});

test('generates and copies provider config and prefix-scoped commands', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/docs/migrate');
	const provider = page.getByLabel('Source provider');
	const prefix = page.getByLabel('Object prefix');
	const generate = page.getByRole('button', { name: 'Generate commands' });
	const config = page.locator('#migration-config');
	const preview = page.locator('#migration-preview');
	const commands = page.locator('#migration-script');
	const awsOutput = page.getByText('AWS CLI alternative', { exact: true });
	const awsCommands = page.locator('#migration-aws-script');

	await page.getByLabel('Source bucket').fill('old.bucket');
	await page.getByLabel('Kofra bucket').fill('new-bucket');
	await prefix.fill('reports/../finance');
	await generate.click();
	await expect(commands).toBeHidden();
	await expect(preview).toBeHidden();
	expect(await prefix.evaluate((field: HTMLInputElement) => field.validity.customError)).toBe(true);

	await prefix.fill('reports/2025/');
	for (const [slug, setting, endpoint] of [
		['aws-s3', 'provider = AWS', ''],
		['backblaze-b2', '.backblazeb2.com', 'https://s3.YOUR_B2_REGION.backblazeb2.com'],
		['wasabi', 'provider = Wasabi', 'https://YOUR_WASABI_ENDPOINT'],
		[
			'cloudflare-r2',
			'provider = Cloudflare',
			'https://YOUR_R2_ACCOUNT_ID.r2.cloudflarestorage.com'
		],
		['google-cloud-storage', 'type = google cloud storage', undefined]
	] as const) {
		await provider.selectOption(slug);
		await generate.click();
		await expect(config).toContainText(setting);
		await expect(
			page.getByRole('link', { name: 'source setup and verification guide' })
		).toHaveAttribute('href', `/docs/migrate/${slug}`);
		if (endpoint === undefined) {
			await expect(awsOutput).toBeHidden();
			await expect(awsCommands).toBeEmpty();
			continue;
		}
		await expect(awsOutput).toBeVisible();
		await expect(awsCommands).toContainText("'s3://old.bucket/reports/2025/'");
		await expect(awsCommands).toContainText("'s3://new-bucket/reports/2025/'");
		if (endpoint) await expect(awsCommands).toContainText(`--endpoint-url '${endpoint}'`);
		else await expect(awsCommands).not.toContainText('--endpoint-url');
		if (slug === 'aws-s3') await awsOutput.click();
		await page.getByRole('button', { name: 'Copy AWS CLI commands' }).click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
			await awsCommands.textContent()
		);
	}
	await expect(config).toContainText('[kofra-migration]');
	await expect(commands).toContainText(
		"rclone copy 'migration-source:old.bucket/reports/2025' 'kofra-migration:new-bucket/reports/2025' --checksum"
	);
	await expect(commands).toContainText('rclone check');
	await expect(
		page.getByRole('region', { name: 'Preview the copy with rclone' })
	).toHaveAccessibleDescription(
		'The dry run lists what rclone would copy without writing objects. Your providers may charge for listing and metadata requests.'
	);
	await expect(preview).toHaveText(
		`${(await commands.textContent())?.split(' &&\n')[0]} --dry-run`
	);
	for (const [label, output] of [
		['config', config],
		['preview command', preview],
		['commands', commands]
	] as const) {
		await page.getByRole('button', { name: `Copy ${label}`, exact: true }).click();
		await expect(page.getByText('Copied to clipboard.')).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
			await output.textContent()
		);
	}
	await prefix.fill('');
	await expect(commands).toBeHidden();
	await expect(preview).toBeHidden();
	await generate.click();
	await expect(commands).toContainText(
		"rclone copy 'migration-source:old.bucket' 'kofra-migration:new-bucket'"
	);
	await expect(preview).toHaveText(
		`${(await commands.textContent())?.split(' &&\n')[0]} --dry-run`
	);

	await provider.selectOption('aws-s3');
	await page.getByLabel('Kofra bucket').fill('archive-bucket');
	await prefix.fill('reports?year=2025');
	await generate.click();
	await expect(awsCommands).toContainText("'s3://old.bucket/reports?year=2025/'");
	await expect(awsCommands).toContainText("'s3://archive-bucket/reports?year=2025/'");
});

test('a pending clipboard write cannot overwrite a later copy', async ({ page }) => {
	await page.goto('/docs/migrate');
	await page.evaluate(() => {
		let text = '';
		let firstWrite = true;
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				async writeText(value: string) {
					if (firstWrite) {
						firstWrite = false;
						await new Promise<void>((resolve) => {
							window.addEventListener('finish-test-copy', () => resolve(), { once: true });
						});
					}
					text = value;
				},
				readText: async () => text
			}
		});
	});
	await page.getByLabel('Source bucket').fill('old-bucket');
	await page.getByLabel('Kofra bucket').fill('new-bucket');
	await page.getByRole('button', { name: 'Generate commands' }).click();
	await page.getByRole('button', { name: 'Copy config' }).click();

	const copyCommands = page.getByRole('button', { name: 'Copy commands', exact: true });
	await copyCommands.click();
	await expect(page.getByText('A copy is in progress. Try again.')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('');

	await page.evaluate(() => window.dispatchEvent(new Event('finish-test-copy')));
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toContain('[migration-source]');
	await copyCommands.click();
	await expect(page.getByText('Copied to clipboard.')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('rclone copy');
});

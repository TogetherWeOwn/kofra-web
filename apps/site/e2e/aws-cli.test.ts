import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

test('the AWS CLI guide shows how to verify a first upload', async ({ page, request }) => {
	await page.goto('/docs/aws-cli');
	const toc = page.getByRole('navigation', { name: 'On this page' });
	await toc.getByRole('link', { name: 'Verify your first upload' }).click();
	await expect(page).toHaveURL('/docs/aws-cli#first-upload');
	await expect(page.getByRole('heading', { name: 'Verify your first upload' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Before you start' })).toHaveAttribute(
		'href',
		'/docs#start'
	);

	const commands = page.getByRole('figure', { name: 'Upload, download and compare' });
	const code = await commands.locator('code').textContent();
	expect(code).toContain('aws s3 cp "$test_dir/original.txt" "$target" --profile kofra');
	expect(code).toContain('aws s3 cp "$target" "$test_dir/downloaded.txt" --profile kofra');
	expect(code).toContain('cmp "$test_dir/original.txt" "$test_dir/downloaded.txt"');
	expect(code).toContain('First upload verified.');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

	const twin = await request.get('/docs/aws-cli.md');
	const negotiated = await request.get('/docs/aws-cli', { headers: { accept: 'text/markdown' } });
	await expect(twin).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await twin.text();
	const section = markdown.split('## Verify your first upload\n')[1]?.split('\n## ')[0];
	expect(section).toContain(`\`\`\`sh\n${code}\n\`\`\``);
	expect(await negotiated.text()).toBe(markdown);
});

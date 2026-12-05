import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false });

test('rclone guide checks the chosen bucket before the first upload', async ({ page, request }) => {
	await page.goto('/docs/rclone');
	const contents = page.getByRole('navigation', { name: 'On this page' });
	await contents.getByRole('link', { name: 'Check your destination bucket' }).click();
	await expect(page).toHaveURL(/\/docs\/rclone#check-bucket$/);
	await expect(
		page.getByRole('heading', {
			name: /^(Check your destination bucket|Copy, sync and mount)$/,
			level: 2
		})
	).toHaveText(['Check your destination bucket', 'Copy, sync and mount']);
	const command = page.getByRole('figure', { name: 'List files in your bucket' }).locator('code');
	await expect(command).toHaveText('rclone lsf kofra:my-bucket');
	await expect(
		page.getByText('If the bucket is empty, the command succeeds with no output.', { exact: false })
	).toBeVisible();
	await expect(page.getByText('directory not found', { exact: true })).toBeVisible();
	await expect(
		page.getByText('To upload, give the key Read and write access to the bucket.', { exact: false })
	).toBeVisible();

	const twin = await request.get('/docs/rclone.md');
	const negotiated = await request.get('/docs/rclone', { headers: { Accept: 'text/markdown' } });
	await expect(twin).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await twin.text();
	expect(await negotiated.text()).toBe(markdown);
	expect(markdown).toMatch(/^## Check your destination bucket\n[\s\S]*^## Copy, sync and mount$/m);
	expect(markdown).toContain('```sh\nrclone lsf kofra:my-bucket\n```');
	expect(markdown).not.toContain('rclone lsd kofra:');
});

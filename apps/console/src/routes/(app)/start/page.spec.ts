import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import Start from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'example-csrf' } } }));

const endpoint = 'https://storage.example.test';
const replay = { id: 'KFKEYEXAMPLE', bucket: 'example-bucket' };
const data = {
	stage: 'paid',
	account: { s3_endpoint: endpoint },
	webdav: null
} as PageProps['data'];

function renderStart(form: PageProps['form']) {
	return render(Start, { props: { data, form } }).body;
}

describe('/start upload instructions', () => {
	it('shows commands and a file check for an existing key without revealing a secret', () => {
		const html = renderStart({ replay });
		expect(html).toContain('Upload your first file to example-bucket');
		expect(html).toContain('RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID');
		expect(html).toContain('AWS_ACCESS_KEY_ID');
		expect(html).toContain(endpoint);
		expect(html).toContain('Check again');
		expect(html).toContain('href="https://rclone.org/install/"');
		expect(html).toContain('getting-started-install.html');
		expect(html).toContain('WSL terminal');
		expect(html).not.toContain('needs only curl');
		expect(html).toContain('action="?/replace"');
		expect(html).not.toContain('id="key-secret"');
		expect(html).not.toContain('Copy the secret now');
	});

	it('offers another replacement attempt while revocation is pending', () => {
		const pending = {
			replay,
			bucket: replay.bucket,
			problem: { message: 'The earlier key is still being revoked. Try again in a minute.' }
		};
		const html = renderStart(pending as unknown as PageProps['form']);
		expect(html).toContain('The earlier key is still being revoked');
		expect(html).toContain('action="?/replace"');
		expect(html).not.toContain('Check again');
		expect(html).not.toContain('RCLONE_CONFIG_KOFRA_ACCESS_KEY_ID');
	});
});

describe('/start first bucket', () => {
	const render_ = (resumed: boolean, help = 'Lowercase letters.') =>
		render(Start, {
			props: {
				data: {
					...data,
					firstStored: false,
					bucket: 'team-photos',
					bucketHelp: help,
					resumed
				} as unknown as PageProps['data'],
				form: null
			}
		}).body;

	it('shows the kept bucket name and the help text from the server', () => {
		const help = 'Lowercase letters. Kofra asks you to confirm it’s you first.';
		const html = render_(false, help);
		expect(html).toContain('value="team-photos"');
		expect(html).toContain(help);
	});

	it('lets the browser send a name that is too long, so it is refused and not cut short', () => {
		expect(render_(false)).toContain('name="bucket"');
		expect(render_(false)).not.toContain('maxlength');
	});

	it('tells someone returning before their first upload which bucket they started with', () => {
		const html = render_(true);
		expect(html).toContain('You started with <strong>team-photos</strong>');
		expect(html).toContain('value="team-photos"');
	});

	it('shows no resume note for a new bucket', () => {
		expect(render_(false)).not.toContain('You started with');
	});
});

describe('/start held plan', () => {
	const hold = {
		title: 'Your payment is overdue',
		message: 'Uploads are paused until the payment is settled.',
		action: 'Open Billing to review the payment'
	};
	const held = (extra: object) => {
		const { head, body } = render(Start, {
			props: {
				data: { stage: 'billing', hold, ...extra } as unknown as PageProps['data'],
				form: null
			}
		});
		return head + body;
	};

	it('shows the reason and a Billing link instead of a bare status', () => {
		const html = held({});
		expect(html).toContain('Your payment is overdue');
		expect(html).toContain('Uploads are paused until the payment is settled.');
		expect(html).toContain('href="/billing"');
		expect(html).not.toContain('http-equiv="refresh"');
	});

	it('does not reload itself while the payment waits on the customer', () => {
		const html = held({ hold: { ...hold, title: 'Waiting for your payment' } });
		expect(html).toContain('Waiting for your payment');
		expect(html).not.toContain('http-equiv="refresh"');
	});
});

describe('/start waiting stages', () => {
	const waiting = (stage: string, extra: object) => {
		const { head, body } = render(Start, {
			props: { data: { stage, ...extra } as unknown as PageProps['data'], form: null }
		});
		return { head, body, html: head + body };
	};

	it.each([
		['setting_up', 'Setting up your workspace', '3;url=/start?waited=3'],
		['waiting', 'Checkout opens in a moment', '5;url=/start?waited=5']
	])('keeps reloading while the %s stage is within its minute', (stage, title, refresh) => {
		const { html } = waiting(stage, {
			refresh: { equiv: 'refresh', content: refresh },
			stalled: false
		});
		expect(html).toContain(title);
		expect(html).toContain(`<meta http-equiv="refresh" content="${refresh}"`);
		expect(html).not.toContain('stopped reloading');
		expect(html).not.toContain('href="/billing"');
	});

	it.each([
		['setting_up', 'Setting up your workspace is taking longer than expected', false],
		['waiting', 'Checkout is taking longer than expected', true]
	])('stops reloading and explains after the minute at the %s stage', (stage, title, billing) => {
		const { html } = waiting(stage, { refresh: null, stalled: true, retry: '/start?plan=pro' });
		expect(html).toContain(title);
		expect(html).toContain('This page stopped reloading itself.');
		expect(html).not.toContain('http-equiv="refresh"');
		expect(html).not.toContain('The page continues on its own');
		expect(html).toContain('href="https://kofra.app/support"');
		expect(html).toContain('href="/start?plan=pro"');
		expect(html).toContain('Check again');
		expect(html.includes('href="/billing"')).toBe(billing);
	});

	it('retries at /start when the load gave no address', () => {
		expect(waiting('waiting', { refresh: null, stalled: true }).html).toContain('href="/start"');
	});

	it('does not reload a started upload even if a wait is pending', () => {
		const { head } = render(Start, {
			props: {
				data: {
					...data,
					refresh: { equiv: 'refresh', content: '3;url=/start?waited=3' }
				} as unknown as PageProps['data'],
				form: { replay }
			}
		});
		expect(head).not.toContain('http-equiv="refresh"');
	});
});

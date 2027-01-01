import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { copy, Transfer, TransferError, upload, type Target } from './transfer.js';

const parts: Target = {
	method: 'MULTIPART',
	part_url: 'https://console.example.test/buckets/b/upload/part?t=x',
	complete_url: 'https://console.example.test/buckets/b/upload/complete',
	abort_url: 'https://console.example.test/buckets/b/upload/abort',
	token: 'x',
	part_size: 10,
	part_count: 3
};
const whole: Target = {
	method: 'PUT',
	url: 'https://console.example.test/buckets/b/upload/object'
};

let requests: { url: string; body: unknown; headers: Headers }[];
let answers: (() => Response)[];
beforeEach(() => {
	requests = [];
	answers = [];
	vi.stubGlobal('location', new URL('https://console.example.test/buckets/b'));
	vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
		requests.push({
			url,
			body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
			headers: new Headers(init.headers)
		});
		return (answers.shift() ?? (() => Response.json({})))();
	});
});
afterEach(() => vi.unstubAllGlobals());

const dropped = () => new TransferError('The connection dropped.');
const make = (target: Target, send: (n: number | null) => Promise<Record<string, unknown>>) => {
	const start = vi.fn(async () => target as unknown as Record<string, unknown>);
	return { start, t: new Transfer({ start, send: (_t, n) => send(n) }, 'csrf', [0, 0]) };
};

it('tries a part again after a dropped connection and sends each stored part once', async () => {
	let failures = 2;
	const sent: (number | null)[] = [];
	const { t } = make(parts, async (n) => {
		if (n === 2 && failures-- > 0) throw dropped();
		sent.push(n);
		return { etag: `e${n}` };
	});
	answers = [() => Response.json({ message: 'Busy.' }, { status: 503 })];
	await t.run(() => {});
	expect(sent).toEqual([1, 2, 3]);
	expect(requests.map((r) => r.url)).toEqual([parts.complete_url, parts.complete_url]);
	const asked = { token: 'x', parts: [1, 2, 3].map((n) => ({ part: n, etag: `e${n}` })) };
	expect(requests.map((r) => r.body)).toEqual([asked, { ...asked, again: true }]);
	expect(t.unsure).toBe(false);
	expect(requests[1]!.headers.get('x-kofra-csrf')).toBe('csrf');
});

it('goes on from the stored parts when it is run again', async () => {
	let down = true;
	const sent: (number | null)[] = [];
	const { t, start } = make(parts, async (n) => {
		if (n === 2 && down) throw dropped();
		sent.push(n);
		return { etag: 'e' };
	});
	await expect(t.run(() => {})).rejects.toThrow('The connection dropped.');
	expect(requests).toEqual([]);
	down = false;
	await t.run(() => {});
	expect(sent).toEqual([1, 2, 3]);
	expect(start).toHaveBeenCalledTimes(1);
});

it('does not repeat a refusal, and drops the stored parts', async () => {
	const send = vi.fn(async () => {
		throw new TransferError('Your role cannot do that.', 403);
	});
	const { t } = make(parts, send);
	await expect(t.run(() => {})).rejects.toThrow('Your role cannot do that.');
	expect(send).toHaveBeenCalledTimes(1);
	expect(requests.map((r) => r.url)).toEqual([parts.abort_url]);
});

it.each([
	[409, 'Exists.'],
	[404, 'There is no such file.']
])('says the first try may have worked when the next one gets %i', async (status, message) => {
	const errors = [dropped(), new TransferError(message, status)];
	const { t } = make(whole, async () => {
		throw errors.shift()!;
	});
	await expect(t.run(() => {})).rejects.toThrow(`${message} The first try may have finished`);
});

it('does not take an answer that was cut off for a result', async () => {
	answers = [
		() => new Response('{"move":"mo'),
		() => Response.json({ message: 'Exists.' }, { status: 409 })
	];
	const { t } = make(parts, async () => ({ etag: 'e' }));
	await expect(t.run(() => {})).rejects.toThrow('The first try may have finished');
});

it('drops the stored parts when the page is left', async () => {
	const { t } = make(parts, async (n) => {
		if (n === 2) t.discard();
		return { etag: 'e' };
	});
	await expect(t.run(() => {})).rejects.toThrow('stopped');
	expect(requests.map((r) => r.url)).toEqual([parts.abort_url]);
});

it('asks again to drop the stored parts when that failed, also after the page is left', async () => {
	const { t } = make(parts, async (n) => {
		if (n === 2) t.discard();
		return { etag: 'e' };
	});
	answers = [
		() => {
			throw new TypeError('Failed to fetch');
		},
		() => Response.json({ message: 'Busy.' }, { status: 503 }),
		() => Response.json({ aborted: true })
	];
	await expect(t.run(() => {})).rejects.toThrow('stopped');
	await vi.waitFor(() => expect(answers).toEqual([]));
	expect(requests.map((r) => [r.url, r.body])).toEqual(
		Array(3).fill([parts.abort_url, { token: 'x' }])
	);
});

it('asks the server to move the bytes of a copy, with the exact key', async () => {
	answers = [
		() => Response.json({ method: 'PUT', url: `${whole.url}?t=tok` }),
		() => Response.json({ move: 'moved' })
	];
	const c = { bucket: 'b', key: 'a b/é&.txt', etag: '"e"', toBucket: 'c', toKey: 'x' };
	const move = { token: 'tok', confirm: true };
	expect(await copy({ ...c, move }, 'csrf').run(() => {})).toEqual({ move: 'moved' });
	expect(requests[0]).toMatchObject({
		url: '/buckets/b/copy',
		body: {
			key: c.key,
			etag: c.etag,
			to_bucket: 'c',
			to_key: 'x',
			move: true,
			token: 'tok',
			confirm: 'yes'
		}
	});
	expect(requests[1]!.url).toBe('https://console.example.test/buckets/b/upload/copy?t=tok');
});

const refused =
	(code: string, status = 409) =>
	() =>
		Response.json({ message: 'No.', code }, { status });
const lost = () => {
	throw new TypeError('Failed to fetch');
};

it('asks for proof on every try after a lost answer, also when it is run again', async () => {
	const { t, start } = make(parts, async () => ({ etag: 'e' }));
	answers = [lost, lost, lost];
	await expect(t.run(() => {})).rejects.toThrow('The connection dropped.');
	expect(t.unsure).toBe(true);
	await t.run(() => {});
	expect(requests.map((r) => (r.body as { again?: boolean }).again)).toEqual([
		undefined,
		true,
		true,
		true
	]);
	expect(t.unsure).toBe(false);
	expect(start).toHaveBeenCalledTimes(1);
});

it('is not sure of a file that storage cannot confirm, and then starts a new upload', async () => {
	const { t, start } = make(parts, async () => ({ etag: 'e' }));
	answers = [lost, refused('replaced')];
	await expect(t.run(() => {})).rejects.toMatchObject({ message: 'No.', code: 'replaced' });
	expect(t.unsure).toBe(true);
	// The next upload has lost no answer yet: a taken name is not its own
	// file. It can still be that of the upload before.
	answers = [refused('taken')];
	await expect(t.run(() => {})).rejects.toMatchObject({ message: 'No.', code: 'taken' });
	expect(start).toHaveBeenCalledTimes(2);
	expect(t.unsure).toBe(false);
});

it('does not know whose file has the name when an answer was lost before', async () => {
	const { t } = make(parts, async () => ({ etag: 'e' }));
	answers = [lost, refused('taken')];
	await expect(t.run(() => {})).rejects.toThrow('The first try may have finished');
	expect(t.unsure).toBe(true);
});

/** Answers each PUT the way the browser does once it followed any redirect. */
function putsAnswer(...bodies: [status: number, text: string][]) {
	let n = 0;
	vi.stubGlobal(
		'XMLHttpRequest',
		class {
			upload = {};
			status = 0;
			responseText = '';
			onload = () => {};
			onloadend = () => {};
			open() {}
			setRequestHeader() {}
			abort() {}
			send() {
				[this.status, this.responseText] = bodies[Math.min(n++, bodies.length - 1)]!;
				queueMicrotask(() => (this.onload(), this.onloadend()));
			}
		}
	);
	return () => n;
}
const welcome: [number, string] = [200, '<!doctype html><title>Welcome</title>'];
const small = () => upload('b', 'a.txt', new File(['123456789'], 'a.txt'), 'csrf');

it('takes another page in answer to a small upload for no answer', async () => {
	vi.useFakeTimers();
	try {
		const puts = putsAnswer(welcome);
		answers = [() => Response.json(whole)];
		const t = small();
		const run = expect(t.run(() => {})).rejects.toThrow('The connection dropped.');
		await vi.runAllTimersAsync();
		await run;
		expect(puts()).toBe(4);
		expect(t.unsure).toBe(true);
	} finally {
		vi.useRealTimers();
	}
});

it("takes the console's own answer to a small upload, and its refusals", async () => {
	putsAnswer([200, '{"key":"a.txt","size":9,"etag":"e"}']);
	answers = [() => Response.json(whole)];
	await expect(small().run(() => {})).resolves.toMatchObject({ etag: 'e' });
	putsAnswer([403, '<!doctype html>']);
	answers = [() => Response.json(whole)];
	await expect(small().run(() => {})).rejects.toThrow('The upload failed (403).');
});

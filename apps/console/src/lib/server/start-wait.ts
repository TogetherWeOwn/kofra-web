export const WAIT_LIMIT_SECONDS = 60;

const STEP_SECONDS = { setting_up: 3, waiting: 5 } as const;

export const WAITED_PARAM = 'waited';

declare const limited: unique symbol;

/** The only `http-equiv="refresh"` console markup accepts (app.d.ts): `startWait` ends every wait. */
export type RefreshFromStartWait = 'refresh' & { readonly [limited]: true };

export type StartStage =
	| 'setting_up'
	| 'waiting'
	| 'choose'
	| 'billing'
	| 'paid'
	| 'checkout_return';

export type StartWait =
	| { refresh: { equiv: RefreshFromStartWait; content: string }; stalled: false; retry: string }
	| { refresh: null; stalled: true; retry: string }
	| { refresh: null; stalled: false; retry: null };

export function startWait(url: URL, stage: StartStage): StartWait {
	if (stage !== 'setting_up' && stage !== 'waiting')
		return { refresh: null, stalled: false, retry: null };
	const raw = url.searchParams.get(WAITED_PARAM) ?? '';
	const waited = /^\d+$/.test(raw) ? Number(raw) : 0;
	const step = STEP_SECONDS[stage];
	// A form action's key (`?/checkout`) only means something on the POST that carried it.
	const next = new URL(url);
	for (const key of [...next.searchParams.keys()])
		if (key.startsWith('/')) next.searchParams.delete(key);
	next.searchParams.delete(WAITED_PARAM);
	const retry = `${next.pathname}${next.search}`;
	if (waited + step > WAIT_LIMIT_SECONDS) return { refresh: null, stalled: true, retry };
	next.searchParams.set(WAITED_PARAM, String(waited + step));
	return {
		refresh: {
			equiv: 'refresh' as RefreshFromStartWait,
			content: `${step};url=${next.pathname}${next.search}`
		},
		stalled: false,
		retry
	};
}

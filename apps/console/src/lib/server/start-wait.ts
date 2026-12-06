// /start waits on work outside the page (the workspace's storage, then its billing plan) by
// reloading itself with <meta http-equiv="refresh">. A reload keeps no state, so the time
// already spent waiting travels in the address: `waited`, in seconds, grows by each stage's
// step on every reload. A reload that would pass WAIT_LIMIT_SECONDS does not happen: the page
// stops and says what is wrong. The cap covers both stages together, so moving from one to
// the other does not start a new minute. The person can start a new minute with "Check again".

/** How long /start keeps reloading itself before it gives up and explains. */
export const WAIT_LIMIT_SECONDS = 60;

/**
 * Seconds between reloads for each waiting stage. A customer sees the next step at most this
 * long after it becomes ready, so neither passes 5.
 */
const STEP_SECONDS = { setting_up: 3, waiting: 5 } as const;

/** The query parameter that carries the seconds waited so far. */
export const WAITED_PARAM = 'waited';

export type StartWait = {
	/** The `content` of the refresh header (`seconds;url=next address`), or null to not reload. */
	refresh: string | null;
	/** The page has waited out its limit and now explains instead of reloading. */
	stalled: boolean;
	/** The address that starts a new wait (this one without the count), or null. */
	retry: string | null;
};

/**
 * What the waiting stages of /start do on this load. Any other stage neither reloads nor
 * stalls. A missing or garbled count starts a new wait; a count that leaves no room for
 * another reload, however large, is a stalled one.
 */
export function startWait(url: URL, stage: string): StartWait {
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
	return { refresh: `${step};url=${next.pathname}${next.search}`, stalled: false, retry };
}

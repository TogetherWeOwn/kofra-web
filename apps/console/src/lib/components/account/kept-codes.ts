import { getContext, setContext } from 'svelte';

/** The page that shows new recovery codes, for the forms on it. */
export interface KeptCodes {
	/** New codes are on screen. They exist nowhere else, so nothing may read the page. */
	readonly shown: boolean;
	/** Notes what a form changed, because the page is not read to find out. */
	changed(action: string, sent: FormData, answer?: Record<string, unknown>): void;
}

const key = Symbol('kept recovery codes');

export const provideKeptCodes = (codes: KeptCodes) => setContext(key, codes);
export const keptCodes = () => getContext<KeptCodes | undefined>(key);

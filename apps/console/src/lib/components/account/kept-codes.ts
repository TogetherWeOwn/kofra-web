import { getContext, setContext } from 'svelte';

/** The page that shows new recovery codes, for the forms on it. */
export interface KeptCodes {
	/** New codes are on screen. They exist nowhere else. */
	readonly shown: boolean;
	/** Nothing may read the page: codes are on screen, or an answer that can bring them is on its way. */
	readonly held: boolean;
	/** Checks whether a successful code-producing reply can still be shown. */
	start(replacing?: boolean): () => boolean;
	/** Marks a factor removal so overlapping removals across tabs invalidate snapshots. */
	startRemoval(): () => boolean;
	reveal(from: 'totpConfirm' | 'recovery', list: string[]): void;
	/** Holds reads until the returned function is called. */
	hold(): () => void;
	/** Reads the page once nothing holds it any more. */
	readLater(): void;
	/** Notes what a form changed, because the page is not read to find out. */
	changed(
		action: string,
		sent: FormData,
		answer?: Record<string, unknown>,
		overlapped?: boolean
	): void;
	/** A form failed in a way that leaves open whether it changed anything. */
	unsure(action: string): void;
}

const key = Symbol('kept recovery codes');

export const provideKeptCodes = (codes: KeptCodes) => setContext(key, codes);
export const keptCodes = () => getContext<KeptCodes | undefined>(key);

export const removesFactor = (action: string) =>
	action === 'removePasskey' || action === 'totpDisable';

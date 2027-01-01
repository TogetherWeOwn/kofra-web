export type RecoveryCodeChange = 'codes' | 'factors';

/** Synchronize recovery-code changes between Account pages for the same user. */
export function trackRecoveryCodeChanges(
	target: Window,
	userId: string,
	onChange: (change: RecoveryCodeChange) => void
) {
	const key = `kofra:account:${userId}:recovery`;
	const requestKey = `${key}:request`;
	const removalKey = `${key}:removal`;
	let shared = true;
	function read(name: string, fallback: string | null) {
		if (!shared) return fallback;
		try {
			return target.localStorage.getItem(name);
		} catch {
			shared = false;
			return fallback;
		}
	}
	function write(name: string, value: string) {
		if (!shared) return;
		try {
			target.localStorage.setItem(name, value);
		} catch {
			// The page can still check its own responses when storage is disabled.
			shared = false;
		}
	}

	let revision = read(key, null);
	let latestRequest: string | null = null;
	let active = true;
	function sync() {
		const current = read(key, revision);
		if (current === revision) return;
		revision = current;
		onChange(current?.startsWith('codes:') ? 'codes' : 'factors');
	}
	function notify(event: StorageEvent) {
		if (event.key === key || event.key === null) sync();
	}
	target.addEventListener('storage', notify);

	function publish(change: RecoveryCodeChange) {
		revision = `${change}:${target.crypto.randomUUID()}`;
		write(key, revision);
	}

	return {
		publish,
		start(replacing: boolean) {
			// Storage events are queued. Check the shared marker even if none has arrived.
			sync();
			const before = revision;
			const request = replacing ? target.crypto.randomUUID() : read(requestKey, latestRequest);
			if (replacing && request) {
				latestRequest = request;
				write(requestKey, request);
			}
			return () => {
				if (!active) return false;
				sync();
				const current = revision === before;
				const latest = request === read(requestKey, latestRequest);
				if (current && latest) {
					publish('codes');
					return true;
				}
				if (current || revision?.startsWith('codes:')) {
					// When two successful writes overlap, their replies cannot establish commit order.
					// Retire any revealed batch that this discarded reply could have replaced.
					onChange('codes');
					publish('codes');
				}
				return false;
			};
		},
		startRemoval() {
			// Storage events are queued. Sync before writing so earlier markers stay visible.
			sync();
			const removal = target.crypto.randomUUID();
			write(removalKey, removal);
			return () => {
				if (!active) return false;
				sync();
				return read(removalKey, removal) !== removal;
			};
		},
		close() {
			active = false;
			target.removeEventListener('storage', notify);
		}
	};
}

import { expect, it, vi } from 'vitest';
import { trackRecoveryCodeChanges } from './recovery-code-changes.js';

function tabs() {
	const values = new Map<string, string>();
	const storage = {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value)
	};
	return (userId = 'account') => {
		const target = Object.assign(new EventTarget(), { localStorage: storage, crypto });
		const changed = vi.fn();
		const changes = trackRecoveryCodeChanges(target as unknown as Window, userId, changed);
		return {
			...changes,
			changed,
			deliverStorageEvents() {
				for (const key of values.keys()) {
					target.dispatchEvent(Object.assign(new Event('storage'), { key }));
				}
			}
		};
	};
}

it.each([
	{ action: 'recovery regeneration', replacing: true },
	{ action: 'first-factor setup', replacing: false }
])('rejects a pending $action after a revocation in another tab', ({ replacing }) => {
	const tab = tabs();
	const sender = tab();
	const recipient = tab();
	const pending = recipient.start(replacing);

	sender.publish('factors');

	// The response can arrive before the queued storage event.
	expect(pending()).toBe(false);
	expect(recipient.changed).toHaveBeenCalledExactlyOnceWith('factors');
	recipient.deliverStorageEvents();
	expect(recipient.changed).toHaveBeenCalledOnce();
});

it('rejects an older regeneration when the newer tab receives its batch first', () => {
	const tab = tabs();
	const first = tab();
	const second = tab();
	const older = first.start(true);
	const newer = second.start(true);

	expect(newer()).toBe(true);
	expect(older()).toBe(false);
	second.deliverStorageEvents();
	expect(second.changed).toHaveBeenCalledExactlyOnceWith('codes');
});

it('withholds overlapping batches when the earlier request replies before the latest request', () => {
	const tab = tabs();
	const setup = tab().start(false);
	const regeneration = tab().start(true);

	expect(setup()).toBe(false);
	expect(regeneration()).toBe(false);
});

it('retires the shown batch after the last removal, even when another tab did not reveal codes', () => {
	const tab = tabs();
	const showing = tab();
	const removing = tab();
	expect(showing.start(true)()).toBe(true);

	removing.publish('factors');
	showing.deliverStorageEvents();

	expect(showing.changed).toHaveBeenCalledExactlyOnceWith('factors');
	expect(removing.changed).not.toHaveBeenCalled();
});

it('leaves a shown batch alone until another request changes it', () => {
	const tab = tabs();
	const showing = tab();
	const other = tab();
	expect(showing.start(true)()).toBe(true);

	const pending = other.start(true);
	showing.deliverStorageEvents();
	expect(showing.changed).not.toHaveBeenCalled();
	expect(pending()).toBe(true);
	showing.deliverStorageEvents();
	expect(showing.changed).toHaveBeenCalledExactlyOnceWith('codes');
});

it('isolates Account tabs for different users and ignores replies after leaving Account', () => {
	const tab = tabs();
	const otherUser = tab('other');
	const firstUser = tab();
	const pending = firstUser.start(true);

	otherUser.publish('factors');
	firstUser.deliverStorageEvents();
	expect(firstUser.changed).not.toHaveBeenCalled();

	firstUser.close();
	expect(pending()).toBe(false);
});

it('flags overlapping factor removals across tabs so stale snapshots are discarded', () => {
	const tab = tabs();
	const totpTab = tab();
	const passkeyTab = tab();
	const finishTotp = totpTab.startRemoval();
	const finishPasskey = passkeyTab.startRemoval();

	expect(finishTotp()).toBe(true);
	totpTab.publish('factors');
	expect(finishPasskey()).toBe(false);
	expect(passkeyTab.changed).toHaveBeenCalledExactlyOnceWith('factors');
});

it('does not flag sequential or abandoned factor removals as overlapping', () => {
	const tab = tabs();
	const first = tab();
	const second = tab();
	// Simulate an abandoned removal left behind by a closed tab.
	first.startRemoval();

	const finishSecond = second.startRemoval();
	expect(finishSecond()).toBe(false);

	const finishThird = first.startRemoval();
	expect(finishThird()).toBe(false);
	expect(first.changed).not.toHaveBeenCalled();
	expect(second.changed).not.toHaveBeenCalled();
});

it('returns false from startRemoval after leaving Account or when storage is unavailable', () => {
	const tab = tabs();
	const leaving = tab();
	const finishLeaving = leaving.startRemoval();
	leaving.close();
	expect(finishLeaving()).toBe(false);

	const blocked = Object.assign(new EventTarget(), { crypto });
	Object.defineProperty(blocked, 'localStorage', {
		get() {
			throw new Error('blocked');
		}
	});
	const changes = trackRecoveryCodeChanges(blocked as unknown as Window, 'account', vi.fn());
	const finish = changes.startRemoval();
	expect(finish()).toBe(false);
});

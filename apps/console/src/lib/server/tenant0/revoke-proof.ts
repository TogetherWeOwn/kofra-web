import { open, seal, type TokenKey } from '../tokens.js';

const TTL_S = 60 * 60;

export interface RevokeProof {
	seal(keyId: string): Promise<string>;
	holds(keyId: string, proof: string | null): Promise<boolean>;
}

/** Signed when storage confirms a revoke, because a key list cut at the page cap cannot show it. */
export function revokeProof(key: Promise<TokenKey>, now: () => number): RevokeProof {
	const seconds = () => Math.floor(now() / 1000);
	return {
		seal: async (id) => seal(await key, 'revoked', seconds() + TTL_S, { id }),
		holds: async (id, proof) =>
			(await open<{ id: string }>(await key, 'revoked', proof, seconds()))?.id === id
	};
}

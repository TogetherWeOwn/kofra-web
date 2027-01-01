import type { Kofra } from '@kofra/api';
import type { DemoApi } from '@kofra/api/demo';
import type { AccountClient } from '#lib/server/account/client.js';
import type { Resolved, WorkspaceSummary } from '#lib/server/account/types.js';
import type { BillingConfig, ConsoleConfig } from '#lib/server/config.js';
import type { FileStore } from '#lib/server/files.js';
import type { RefreshFromStartWait } from '#lib/server/start-wait.js';
import type { bucketSubmission, SelfServe } from '#lib/server/self-serve.js';
import type { RevokeProof } from '#lib/server/tenant0/revoke-proof.js';
import type { WorkspaceInfo } from '#lib/server/workspace.js';
import type { HTMLMetaAttributes } from 'svelte/elements';

declare global {
	namespace svelteHTML {
		interface HTMLAttributes<T> {
			'http-equiv'?: Exclude<HTMLMetaAttributes['http-equiv'], 'refresh'> | RefreshFromStartWait;
		}
	}
	namespace App {
		interface Platform {
			cf?: { country?: string };
		}
		interface Locals {
			requestId?: string;
			mode: ConsoleConfig['mode'];
			account: AccountClient | null;
			me: Resolved | null;
			member: WorkspaceSummary | null;
			api: Kofra;
			apiFetch?: (path: string, init?: RequestInit) => Promise<Response>;
			files: FileStore;
			workspace: WorkspaceInfo;
			/** Storage has finished counting. `countsCapped`: the page cap left some counts out. */
			countsComplete: () => Promise<boolean>;
			countsCapped?: (bucket?: string) => Promise<boolean>;
			revokeProof?: RevokeProof;
			demo?: DemoApi;
			billing: BillingConfig;
			selfServe?: SelfServe;
			bucketSubmission?: ReturnType<typeof bucketSubmission>;
			demoReset?: boolean;
		}
		interface Error {
			message: string;
			hint?: string;
			/** Pages that help to go on from here. */
			links?: { label: string; href: string }[];
			requestId?: string;
			checkoutRecovery?: 'billing' | 'start';
		}
	}
}

export {};

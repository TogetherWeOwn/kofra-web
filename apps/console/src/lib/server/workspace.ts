// What the data source behind a request can show, so pages hide what has no data instead of
// showing zeros. Plain data: it goes to every page.

export interface WorkspaceInfo {
	name: string;
	kind: 'demo' | 'tenant0' | 'live';
	features: {
		/** Sample data that resets (the demo notice, Reset demo). */
		sample: boolean;
		/** Upload and download totals, request counts, the daily charts and the CSV. */
		traffic: boolean;
		/** The activity feed. */
		events: boolean;
		/** Key names and last-use times. */
		keyNames: boolean;
		/** A cap on active keys worth showing. */
		keyLimit: boolean;
		/** Deleting the whole workspace from Settings. */
		workspaceDeletion: boolean;
		/** Browsing files and downloading them from the bucket page. */
		browseFiles: boolean;
		/** Deleting files from the file browser (behind a confirmation). */
		deleteFiles: boolean;
		/** Buckets the console cannot open yet, which can be connected. */
		connect: boolean;
		/** Billing pages. */
		billing: boolean;
		/** API tokens (sample tokens in the demo, the API's own in live mode). */
		apiTokens: boolean;
	};
	/** The access key the console itself uses; it is listed but cannot be revoked. */
	consoleKeyId: string | null;
	/** Buckets that can never be deleted here. */
	protectedBuckets: string[];
}

export const DEMO_WORKSPACE: WorkspaceInfo = {
	name: 'Demo workspace',
	kind: 'demo',
	features: {
		sample: true,
		traffic: true,
		events: true,
		keyNames: true,
		keyLimit: true,
		workspaceDeletion: true,
		browseFiles: true,
		deleteFiles: false,
		connect: false,
		billing: true,
		apiTokens: true
	},
	consoleKeyId: null,
	protectedBuckets: []
};

export function tenant0Workspace(
	name: string,
	consoleKeyId: string,
	protectedBuckets: string[]
): WorkspaceInfo {
	return {
		name,
		kind: 'tenant0',
		features: {
			sample: false,
			traffic: false,
			events: false,
			keyNames: false,
			keyLimit: false,
			workspaceDeletion: false,
			browseFiles: true,
			deleteFiles: true,
			connect: true,
			billing: false,
			apiTokens: false
		},
		consoleKeyId,
		protectedBuckets
	};
}

/**
 * A customer workspace in live mode. Unsupported features stay hidden.
 */
export function liveWorkspace(name: string, billing = false, browseFiles = false): WorkspaceInfo {
	return {
		name,
		kind: 'live',
		features: {
			sample: false,
			traffic: false,
			events: false,
			keyNames: true,
			keyLimit: true,
			workspaceDeletion: true,
			browseFiles,
			deleteFiles: false,
			connect: false,
			billing,
			apiTokens: true
		},
		consoleKeyId: null,
		protectedBuckets: []
	};
}

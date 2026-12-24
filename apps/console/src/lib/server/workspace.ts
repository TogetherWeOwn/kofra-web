export interface WorkspaceInfo {
	name: string;
	kind: 'demo' | 'tenant0' | 'live';
	features: {
		sample: boolean;
		traffic: boolean;
		events: boolean;
		keyNames: boolean;
		keyLimit: boolean;
		workspaceDeletion: boolean;
		deleteBuckets: boolean;
		deleteFiles: boolean;
		connect: boolean;
		billing: boolean;
		apiTokens: boolean;
	};
	consoleKeyId: string | null;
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
		deleteBuckets: true,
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
			deleteBuckets: true,
			deleteFiles: true,
			connect: true,
			billing: false,
			apiTokens: false
		},
		consoleKeyId,
		protectedBuckets
	};
}

export function liveWorkspace(name: string, billing = false, deleteBuckets = false): WorkspaceInfo {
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
			deleteBuckets,
			deleteFiles: true,
			connect: false,
			billing,
			apiTokens: true
		},
		consoleKeyId: null,
		protectedBuckets: []
	};
}

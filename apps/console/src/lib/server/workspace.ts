import type { WorkspaceSummary } from './account/types.js';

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
		createBuckets: boolean;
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
		createBuckets: true,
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
			createBuckets: true,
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

type Role = WorkspaceSummary['role'];
/** The roles the API lets change files and create buckets. */
export const WRITERS: Role[] = ['owner', 'admin', 'member'];

export function liveWorkspace(name: string, role?: Role, billing = false): WorkspaceInfo {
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
			createBuckets: role !== undefined && WRITERS.includes(role),
			deleteBuckets: role === 'owner' || role === 'admin',
			deleteFiles: true,
			connect: false,
			billing,
			apiTokens: true
		},
		consoleKeyId: null,
		protectedBuckets: []
	};
}

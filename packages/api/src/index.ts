export { Kofra, KofraError, paginate } from '../vendor/sdk/index.ts';
export type { CallOptions, ClientOptions, Plan, Problem, components } from '../vendor/sdk/index.ts';

import type { components } from '../vendor/sdk/index.ts';
type S = components['schemas'];
export type Account = S['Account'];
export type Bucket = S['Bucket'];
export type AccessKey = S['AccessKey'];
export type AccessKeyCreated = S['AccessKeyCreated'];
export type Grant = S['Grant'];
export type Usage = S['Usage'];
/** The vendored contract predates these flags. False marks a placeholder; no flag means unknown. */
export type UsageDay = S['UsageDay'] & {
	peak_stored_bytes_measured?: boolean;
	uploaded_bytes_measured?: boolean;
};
export type BucketUsage = S['BucketUsage'];
export type ApiEvent = S['Event'];

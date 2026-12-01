export const MiB = 1024 ** 2;
export const GiB = 1024 ** 3;

/** Limits for uploads using the current S3 multipart policy. */
export const MULTIPART_LIMITS = {
	maxParts: 10_000,
	partMiB: 16,
	largePartSliceMiB: 8
} as const;

export const MULTIPART_PART_BYTES = MULTIPART_LIMITS.partMiB * MiB;
export const MAX_MULTIPART_BYTES = MULTIPART_LIMITS.maxParts * MULTIPART_PART_BYTES;

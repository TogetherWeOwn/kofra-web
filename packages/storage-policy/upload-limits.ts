export const MiB = 1024 ** 2;
export const GiB = 1024 ** 3;

/** Limits and recommended part size for S3 clients. */
export const MULTIPART_LIMITS = {
	maxParts: 10_000,
	maxObjectBytes: 1_000_000_000_000,
	maxRequestMiB: 99,
	maxCopyPartMiB: 16,
	recommendedPartMiB: 96
} as const;

/** The console uploader uses fixed 16 MiB parts, including for existing upload grants. */
export const MULTIPART_PART_BYTES = 16 * MiB;
export const MAX_MULTIPART_BYTES = MULTIPART_LIMITS.maxParts * MULTIPART_PART_BYTES;

export const S3_OBJECT_SIZE_LIMIT = `Up to 1 TB per object with ${MULTIPART_LIMITS.recommendedPartMiB} MiB parts.`;

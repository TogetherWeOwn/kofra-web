const placeholder =
	/\b(?:Kofra,?\s+(?:Inc\.?|LLC)|Your\s+Company|ACME|TBD|TODO\s+company|123\s+Main|lorem)\b|\[(?:COMPANY|SELLER|SUPPORT)(?:[ _][A-Z_ ]+)?\]|\[HOSTING PROVIDER AND LOG RETENTION\]|\{(?:COMPANY|SELLER|SUPPORT)[A-Z_ ]*\}/iu;
const exampleContact =
	/(?:mailto:|\b(?:support|contact|help|billing|privacy|legal)@)[^\s"<>]*(?:@|\b)example\.(?:com|org|net|test)\b/iu;

/** @param {string} text */
export function hasSellerPlaceholder(text) {
	return placeholder.test(text) || exampleContact.test(text);
}

/** @param {Record<string, unknown>} config */
export function assertSellerConfig(config) {
	for (const key of ['SELLER_LEGAL_NAME', 'SUPPORT_EMAIL']) {
		const value = config[key];
		if (
			typeof value !== 'string' ||
			!value ||
			value !== value.trim() ||
			/[\p{Cc}{}[\]<>]/u.test(value) ||
			hasSellerPlaceholder(value)
		) {
			throw new Error(`Invalid seller setting ${key}`);
		}
	}
	if (
		typeof config.SUPPORT_EMAIL !== 'string' ||
		!/^[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}$/iu.test(config.SUPPORT_EMAIL) ||
		hasSellerPlaceholder(`mailto:${config.SUPPORT_EMAIL}`)
	) {
		throw new Error('Invalid seller setting SUPPORT_EMAIL');
	}
	if (typeof config.COPYRIGHT_YEAR !== 'string' || !/^[1-9]\d{3}$/u.test(config.COPYRIGHT_YEAR)) {
		throw new Error('Invalid seller setting COPYRIGHT_YEAR');
	}
}

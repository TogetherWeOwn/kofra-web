import { hasSellerPlaceholder } from '../../../../packages/billing-policy/seller-validation.mjs';

type Spec = { required: string[]; allowed: string[] };

const THING = ['name', 'url', 'description', '@id'];

// Allowed properties per type are those schema.org defines for it, inherited domains included,
// as checked against schemaorg-current-https.jsonld on 2026-11-19.
export const TYPES: Record<string, Spec> = {
	Organization: {
		required: ['name', 'url'],
		allowed: [...THING, 'logo', 'legalName', 'email', 'address', 'sameAs']
	},
	WebSite: { required: ['name', 'url'], allowed: [...THING, 'inLanguage', 'publisher'] },
	BreadcrumbList: { required: ['itemListElement'], allowed: [...THING, 'itemListElement'] },
	ListItem: { required: ['position', 'name', 'item'], allowed: [...THING, 'position', 'item'] },
	FAQPage: { required: ['mainEntity'], allowed: [...THING, 'mainEntity'] },
	Question: { required: ['name', 'acceptedAnswer'], allowed: [...THING, 'acceptedAnswer'] },
	Answer: { required: ['text'], allowed: [...THING, 'text'] },
	Product: {
		required: ['name', 'offers'],
		allowed: [...THING, 'brand', 'offers', 'image']
	},
	Offer: {
		required: ['price', 'priceCurrency'],
		allowed: [...THING, 'price', 'priceCurrency', 'priceSpecification', 'availability']
	},
	UnitPriceSpecification: {
		required: ['price', 'priceCurrency'],
		allowed: [...THING, 'price', 'priceCurrency', 'unitText', 'unitCode', 'referenceQuantity']
	},
	TechArticle: {
		required: ['headline', 'url'],
		allowed: [
			...THING,
			'headline',
			'dateModified',
			'datePublished',
			'inLanguage',
			'author',
			'publisher',
			'isPartOf'
		]
	}
};

export function checkJsonLd(doc: unknown): string[] {
	const problems: string[] = [];
	const ids = new Set<string>();
	const refs: [string, string][] = [];

	const visit = (node: unknown, where: string) => {
		if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${where}[${i}]`));
		if (typeof node !== 'object' || node === null) return;
		const obj = node as Record<string, unknown>;
		const keys = Object.keys(obj);
		// A bare {"@id": ...} is a reference to a node defined elsewhere in the graph.
		if (keys.length === 1 && keys[0] === '@id') {
			refs.push([String(obj['@id']), where]);
			return;
		}
		const type = obj['@type'];
		if (typeof type !== 'string') {
			problems.push(`${where}: missing @type`);
			return;
		}
		const spec = TYPES[type];
		if (!spec) {
			problems.push(`${where}: unknown or unsupported type ${type}`);
			return;
		}
		if (typeof obj['@id'] === 'string') ids.add(obj['@id']);
		for (const k of keys) {
			if (k === '@type' || k === '@context') continue;
			if (!spec.allowed.includes(k)) problems.push(`${where}: ${type} has no property ${k}`);
		}
		for (const r of spec.required) {
			const v = obj[r];
			if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) {
				problems.push(`${where}: ${type} needs ${r}`);
			}
		}
		for (const k of keys) if (!k.startsWith('@')) visit(obj[k], `${where}.${k}`);
	};

	if (typeof doc !== 'object' || doc === null) return ['not an object'];
	const root = doc as Record<string, unknown>;
	if (root['@context'] !== 'https://schema.org')
		problems.push('@context must be https://schema.org');
	const graph = root['@graph'];
	if (!Array.isArray(graph) || graph.length === 0)
		problems.push('@graph must be a non-empty array');
	else visit(graph, '@graph');
	for (const [id, where] of refs) {
		if (!ids.has(id)) problems.push(`${where}: reference to undefined node ${id}`);
	}
	const text = JSON.stringify(doc);
	if (/\[[A-Z][A-Z ]+\]/.test(text) || hasSellerPlaceholder(text))
		problems.push('contains a [PLACEHOLDER] marker');
	return problems;
}

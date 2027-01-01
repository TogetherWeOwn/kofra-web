import MarkdownIt from 'markdown-it';

export const TWIN_LINK_SELECTOR = 'main a[href]:not([data-twin-skip], [data-twin-skip] *)';

const parser = new MarkdownIt('commonmark');
parser.validateLink = () => true;
const normalizeLink = parser.normalizeLink.bind(parser);
// mdurl trims edge no-break spaces after Markdown entity decoding.
parser.normalizeLink = (href) => {
	const start = href.length - href.trimStart().length;
	const end = Math.max(start, href.trimEnd().length);
	return normalizeLink(
		href.slice(0, start).replaceAll('\u00a0', '%C2%A0') +
			href.slice(start, end) +
			href.slice(end).replaceAll('\u00a0', '%C2%A0')
	);
};

const SPECIAL_SCHEME = /^(?:https?|wss?|ftp):/i;
const SPECIAL_AUTHORITY = /^(?:https?|wss?|ftp):\/\/[^/\\]/i;

export function resolveLinkTarget(href: string, pagePath: string, origin: string): string {
	const base = new URL(pagePath, origin);
	return URL.canParse(href, base) ? new URL(href, base).href : href.trim();
}

function normalizeMarkdownTarget(href: string, base?: URL): string {
	if (href.includes('\\')) return href;
	if (SPECIAL_SCHEME.test(href) && !SPECIAL_AUTHORITY.test(href)) return href;
	if (!URL.canParse(href)) return href;
	const standalone = new URL(href).href;
	if (!base) return standalone;
	if (!URL.canParse(href, base)) return href;
	const fromPage = new URL(href, base).href;
	return fromPage === standalone ? fromPage : href;
}

export function extractMarkdownLinkTargets(markdown: string, pageUrl?: string | URL): Set<string> {
	const base = pageUrl ? new URL(pageUrl) : undefined;
	const targets = new Set<string>();
	for (const { children } of parser.parse(markdown, {})) {
		let href: string | null = null;
		let label = '';
		for (const token of children ?? []) {
			if (token.type === 'link_open') {
				const raw = token.attrGet('href');
				href = typeof raw === 'string' ? raw : null;
				label = '';
			} else if (token.type === 'link_close') {
				if (href && label.trim()) {
					targets.add(normalizeMarkdownTarget(href, base));
				}
				href = null;
			} else if (href !== null && token.type !== 'html_inline') {
				label += token.content;
			}
		}
	}
	return targets;
}

export function missingTwinLinks(
	markdown: string,
	pagePath: string,
	hrefs: Iterable<string>,
	origin: string
): string[] {
	const base = new URL(pagePath, origin);
	const twinTargets = extractMarkdownLinkTargets(markdown, base);
	return [...new Set([...hrefs].map((href) => resolveLinkTarget(href, pagePath, origin)))].filter(
		(target) => !twinTargets.has(target)
	);
}

import MarkdownIt from 'markdown-it';

export const TWIN_LINK_SELECTOR = 'main a[href]:not([data-twin-skip], [data-twin-skip] *)';

const parser = new MarkdownIt('commonmark');
parser.validateLink = () => true;

export function resolveLinkTarget(href: string, pagePath: string, origin: string): string {
	const base = new URL(pagePath, origin);
	return URL.canParse(href, base) ? new URL(href, base).href : href.trim();
}

export function extractMarkdownLinkTargets(markdown: string): Set<string> {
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
					targets.add(URL.canParse(href) ? new URL(href).href : href);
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
	const twinTargets = extractMarkdownLinkTargets(markdown);
	return [...new Set([...hrefs].map((href) => resolveLinkTarget(href, pagePath, origin)))].filter(
		(target) => !twinTargets.has(target)
	);
}

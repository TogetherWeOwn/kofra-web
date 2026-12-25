export const TWIN_LINK_SELECTOR = 'main a[href]:not([data-twin-skip], [data-twin-skip] *)';

const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/u;
const ESCAPED_ASCII_PUNCTUATION = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/gu;
const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:/u;
const EMAIL_AUTOLINK =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/u;

const isAsciiPunctuation = (ch: string) => ASCII_PUNCTUATION.test(ch);
const isBlank = (line: string) => /^[ \t]*$/u.test(line);
const normalizeLabel = (label: string) => label.trim().replace(/\s+/gu, ' ').toLowerCase();
function hasVisibleLabel(label: string): boolean {
	let i = 0;
	while (i < label.length) {
		const ch = label[i]!;
		if (ch === '`') return true;
		if (label.startsWith('<!--', i)) {
			const end = label.indexOf('-->', i + 4);
			if (end !== -1) {
				i = end + 3;
				continue;
			}
		}
		if (!/\s/u.test(ch)) return true;
		i++;
	}
	return false;
}

function normalizeMarkdownTarget(raw: string): string {
	const unescaped = raw.replace(ESCAPED_ASCII_PUNCTUATION, '$1');
	return URL.canParse(unescaped) ? new URL(unescaped).href : unescaped;
}

export function resolveLinkTarget(href: string, pagePath: string, origin: string): string {
	const base = new URL(pagePath, origin);
	return URL.canParse(href, base) ? new URL(href, base).href : href.trim();
}

function stripBlockquotes(line: string): { depth: number; content: string } {
	let depth = 0;
	let content = line;
	while (true) {
		const match = /^[ ]{0,3}>[ ]?/u.exec(content);
		if (!match) break;
		depth++;
		content = content.slice(match[0].length);
	}
	return { depth, content };
}

function leadingIndent(line: string): number {
	let cols = 0;
	for (const ch of line) {
		if (ch === ' ') cols += 1;
		else if (ch === '\t') cols += 4 - (cols % 4);
		else break;
	}
	return cols;
}

function stripColumns(line: string, columns: number): string {
	let cols = 0;
	let i = 0;
	while (i < line.length && cols < columns) {
		const ch = line[i]!;
		if (ch === ' ') cols += 1;
		else if (ch === '\t') cols += 4 - (cols % 4);
		else break;
		i++;
	}
	return line.slice(i);
}

function parseDestinationToken(
	text: string,
	start: number,
	stopAtClosingParen: boolean
): { destination: string; end: number } | null {
	if (start >= text.length) return null;
	if (text[start] === '<') {
		let k = start + 1;
		while (k < text.length) {
			const ch = text[k]!;
			if (ch === '\\' && k + 1 < text.length && isAsciiPunctuation(text[k + 1]!)) {
				k += 2;
				continue;
			}
			if (ch === '\n' || ch === '<') return null;
			if (ch === '>') {
				const destination = text.slice(start + 1, k);
				return destination.length > 0 ? { destination, end: k + 1 } : null;
			}
			k++;
		}
		return null;
	}

	let k = start;
	let parenDepth = 0;
	while (k < text.length) {
		const ch = text[k]!;
		if (ch === '\\' && k + 1 < text.length && isAsciiPunctuation(text[k + 1]!)) {
			k += 2;
			continue;
		}
		const code = ch.charCodeAt(0);
		if (code <= 0x20 || code === 0x7f) break;
		if (ch === '(') {
			parenDepth++;
			k++;
			continue;
		}
		if (ch === ')') {
			if (parenDepth === 0) {
				if (stopAtClosingParen) break;
				return null;
			}
			parenDepth--;
			k++;
			continue;
		}
		k++;
	}
	if (parenDepth !== 0 || k === start) return null;
	return { destination: text.slice(start, k), end: k };
}

function parseTitleToken(text: string, start: number): number {
	const open = text[start];
	const close = open === '"' ? '"' : open === "'" ? "'" : open === '(' ? ')' : null;
	if (close === null) return -1;
	let k = start + 1;
	while (k < text.length) {
		const ch = text[k]!;
		if (ch === '\\' && k + 1 < text.length && isAsciiPunctuation(text[k + 1]!)) {
			k += 2;
			continue;
		}
		if (open === '(' && ch === '(') return -1;
		if (ch === close) return k + 1;
		k++;
	}
	return -1;
}

function skipHorizontalSpace(text: string, start: number): number {
	let k = start;
	while (k < text.length && (text[k] === ' ' || text[k] === '\t')) k++;
	return k;
}

function skipInlineWhitespace(text: string, start: number): number {
	let k = skipHorizontalSpace(text, start);
	if (text[k] === '\n') {
		k = skipHorizontalSpace(text, k + 1);
	}
	return k;
}

function parseReferenceLabel(
	text: string,
	openBracket: number
): { label: string; end: number } | null {
	let k = openBracket + 1;
	while (k < text.length) {
		const ch = text[k]!;
		if (ch === '\\' && k + 1 < text.length && isAsciiPunctuation(text[k + 1]!)) {
			k += 2;
			continue;
		}
		if (ch === '[') return null;
		if (ch === ']') {
			return { label: text.slice(openBracket + 1, k), end: k };
		}
		k++;
	}
	return null;
}

function parseLinkReferenceDefinition(
	strippedLines: ReadonlyArray<{ depth: number; content: string }>,
	startIdx: number
): { label: string; destination: string; nextIdx: number } | null {
	const first = strippedLines[startIdx]!;
	const openMatch = /^[ ]{0,3}\[/u.exec(first.content);
	if (!openMatch) return null;
	const parsedLabel = parseReferenceLabel(first.content, openMatch[0].length - 1);
	if (!parsedLabel || parsedLabel.label.trim().length === 0) return null;
	if (first.content[parsedLabel.end + 1] !== ':') return null;

	let idx = startIdx;
	let cursor = skipHorizontalSpace(first.content, parsedLabel.end + 2);
	let lineText = first.content;

	if (cursor >= lineText.length) {
		const nextLine = strippedLines[idx + 1];
		if (!nextLine || nextLine.depth !== first.depth || isBlank(nextLine.content)) return null;
		idx++;
		lineText = nextLine.content;
		cursor = skipHorizontalSpace(lineText, 0);
	}

	const dest = parseDestinationToken(lineText, cursor, false);
	if (!dest) return null;

	const afterDest = skipHorizontalSpace(lineText, dest.end);
	if (afterDest < lineText.length) {
		if (afterDest === dest.end) return null;
		const titleEnd = parseTitleToken(lineText, afterDest);
		if (titleEnd === -1) return null;
		if (skipHorizontalSpace(lineText, titleEnd) < lineText.length) return null;
		return {
			label: normalizeLabel(parsedLabel.label),
			destination: dest.destination,
			nextIdx: idx + 1
		};
	}

	const titleLine = strippedLines[idx + 1];
	if (titleLine && titleLine.depth === first.depth && !isBlank(titleLine.content)) {
		const titleStart = skipHorizontalSpace(titleLine.content, 0);
		const titleEnd = parseTitleToken(titleLine.content, titleStart);
		if (
			titleEnd !== -1 &&
			skipHorizontalSpace(titleLine.content, titleEnd) === titleLine.content.length
		) {
			return {
				label: normalizeLabel(parsedLabel.label),
				destination: dest.destination,
				nextIdx: idx + 2
			};
		}
	}

	return {
		label: normalizeLabel(parsedLabel.label),
		destination: dest.destination,
		nextIdx: idx + 1
	};
}

function collectBlocksAndDefinitions(markdown: string): {
	paragraphs: string[];
	definitions: Map<string, string>;
} {
	const strippedLines = markdown.replace(/\r\n?/gu, '\n').split('\n').map(stripBlockquotes);
	const definitions = new Map<string, string>();
	const paragraphs: string[] = [];
	let currentParagraph: string[] = [];
	let fence: { char: '`' | '~'; length: number; depth: number; indent: number } | null = null;
	let inHtmlComment = false;
	let inIndentedCode = false;
	let afterBlank = true;
	let listContentIndent = 0;

	const flushParagraph = () => {
		if (currentParagraph.length > 0) {
			paragraphs.push(currentParagraph.join('\n'));
			currentParagraph = [];
		}
	};

	for (let idx = 0; idx < strippedLines.length; idx++) {
		const { depth, content } = strippedLines[idx]!;

		if (fence !== null) {
			if (depth < fence.depth) {
				fence = null;
			} else {
				const closeTarget = fence.indent > 0 ? stripColumns(content, fence.indent) : content;
				const close = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/u.exec(closeTarget);
				if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) {
					fence = null;
				}
				continue;
			}
		}

		if (inHtmlComment) {
			if (content.includes('-->')) inHtmlComment = false;
			continue;
		}

		if (isBlank(content)) {
			flushParagraph();
			afterBlank = true;
			continue;
		}

		const indent = leadingIndent(content);
		if (inIndentedCode) {
			if (indent >= 4 + listContentIndent) continue;
			inIndentedCode = false;
		}
		if (indent < listContentIndent) listContentIndent = 0;
		if (afterBlank && indent >= 4 + listContentIndent) {
			inIndentedCode = true;
			continue;
		}

		const unindented = listContentIndent > 0 ? stripColumns(content, listContentIndent) : content;
		const listMarker = /^[ ]{0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/u.exec(unindented);
		if (listMarker) {
			listContentIndent =
				listContentIndent + leadingIndent(unindented) + listMarker[0].trimStart().length;
		}

		const fenceTarget = listContentIndent > 0 ? stripColumns(content, listContentIndent) : content;
		const backtickFence = /^[ ]{0,3}(`{3,})[^`]*$/u.exec(fenceTarget);
		const tildeFence = backtickFence ? null : /^[ ]{0,3}(~{3,}).*$/u.exec(fenceTarget);
		const openedFence = backtickFence ?? tildeFence;
		if (openedFence) {
			flushParagraph();
			fence = {
				char: openedFence[1]![0] as '`' | '~',
				length: openedFence[1]!.length,
				depth,
				indent: listContentIndent
			};
			afterBlank = true;
			continue;
		}

		if (/^[ ]{0,3}<!--/u.test(content)) {
			flushParagraph();
			if (!content.includes('-->')) inHtmlComment = true;
			afterBlank = true;
			continue;
		}

		if (/^[ ]{0,3}#{1,6}(?:[ \t]|$)/u.test(content)) {
			flushParagraph();
			paragraphs.push(content);
			afterBlank = true;
			continue;
		}

		if (currentParagraph.length === 0) {
			const definition = parseLinkReferenceDefinition(strippedLines, idx);
			if (definition) {
				if (!definitions.has(definition.label)) {
					definitions.set(definition.label, definition.destination);
				}
				idx = definition.nextIdx - 1;
				afterBlank = false;
				continue;
			}
		}

		currentParagraph.push(content);
		afterBlank = false;
	}

	flushParagraph();
	return { paragraphs, definitions };
}

function skipCodeSpan(text: string, start: number): number {
	let n = 0;
	while (text[start + n] === '`') n++;
	let k = start + n;
	while (k < text.length) {
		if (text[k] === '`') {
			let run = 0;
			while (text[k + run] === '`') run++;
			if (run === n) return k + run;
			k += run;
			continue;
		}
		k++;
	}
	return -1;
}

function parseAutolink(text: string, start: number): { destination: string; end: number } | null {
	if (text[start] !== '<') return null;
	let k = start + 1;
	while (k < text.length) {
		const ch = text[k]!;
		if (ch === '>') {
			const inner = text.slice(start + 1, k);
			if (URI_SCHEME.test(inner)) return { destination: inner, end: k + 1 };
			if (EMAIL_AUTOLINK.test(inner)) return { destination: `mailto:${inner}`, end: k + 1 };
			return null;
		}
		const code = ch.charCodeAt(0);
		if (code <= 0x20 || code === 0x7f || ch === '<') return null;
		k++;
	}
	return null;
}

function findClosingBracket(text: string, openBracket: number): number {
	let k = openBracket + 1;
	let depth = 1;
	while (k < text.length) {
		const ch = text[k]!;
		if (ch === '\\' && k + 1 < text.length && isAsciiPunctuation(text[k + 1]!)) {
			k += 2;
			continue;
		}
		if (ch === '`') {
			const end = skipCodeSpan(text, k);
			if (end !== -1) {
				k = end;
				continue;
			}
			while (text[k] === '`') k++;
			continue;
		}
		if (ch === '<') {
			if (text.startsWith('<!--', k)) {
				const end = text.indexOf('-->', k + 4);
				if (end !== -1) {
					k = end + 3;
					continue;
				}
			}
			const autolink = parseAutolink(text, k);
			if (autolink) {
				k = autolink.end;
				continue;
			}
		}
		if (ch === '[') {
			depth++;
			k++;
			continue;
		}
		if (ch === ']') {
			depth--;
			if (depth === 0) return k;
		}
		k++;
	}
	return -1;
}

function parseInlineLinkBody(
	text: string,
	openParen: number
): { destination: string; end: number } | null {
	const destStart = skipInlineWhitespace(text, openParen + 1);
	const dest = parseDestinationToken(text, destStart, true);
	if (!dest) return null;

	const afterDest = skipInlineWhitespace(text, dest.end);
	if (text[afterDest] === ')') {
		return { destination: dest.destination, end: afterDest + 1 };
	}
	if (afterDest === dest.end) return null;

	const titleEnd = parseTitleToken(text, afterDest);
	if (titleEnd === -1) return null;
	const afterTitle = skipInlineWhitespace(text, titleEnd);
	if (text[afterTitle] !== ')') return null;

	return { destination: dest.destination, end: afterTitle + 1 };
}

function parseLinkOrImage(
	text: string,
	openBracket: number,
	definitions: ReadonlyMap<string, string>
): { destination: string; label: string; end: number } | null {
	const closeBracket = findClosingBracket(text, openBracket);
	if (closeBracket === -1) return null;

	const label = text.slice(openBracket + 1, closeBracket);
	const next = closeBracket + 1;

	if (text[next] === '(') {
		const inline = parseInlineLinkBody(text, next);
		if (inline) return { destination: inline.destination, label, end: inline.end };
	}

	if (text[next] === '[') {
		const ref = parseReferenceLabel(text, next);
		if (ref) {
			const key = ref.label.length === 0 ? normalizeLabel(label) : normalizeLabel(ref.label);
			const destination = definitions.get(key);
			if (destination !== undefined) {
				return { destination, label, end: ref.end + 1 };
			}
			return null;
		}
	}

	const shortcut = definitions.get(normalizeLabel(label));
	if (shortcut !== undefined) {
		return { destination: shortcut, label, end: closeBracket + 1 };
	}

	return null;
}

function scanParagraphLinks(
	text: string,
	definitions: ReadonlyMap<string, string>,
	onLink: (destination: string, label: string | null) => void
): void {
	let i = 0;
	while (i < text.length) {
		const ch = text[i]!;
		if (ch === '\\' && i + 1 < text.length && isAsciiPunctuation(text[i + 1]!)) {
			i += 2;
			continue;
		}
		if (ch === '`') {
			const end = skipCodeSpan(text, i);
			if (end !== -1) {
				i = end;
				continue;
			}
			while (text[i] === '`') i++;
			continue;
		}
		if (ch === '<') {
			if (text.startsWith('<!--', i)) {
				const end = text.indexOf('-->', i + 4);
				if (end !== -1) {
					i = end + 3;
					continue;
				}
			}
			const autolink = parseAutolink(text, i);
			if (autolink) {
				onLink(autolink.destination, null);
				i = autolink.end;
				continue;
			}
			i++;
			continue;
		}
		if (ch === '!' && text[i + 1] === '[') {
			const image = parseLinkOrImage(text, i + 1, definitions);
			if (image) {
				i = image.end;
				continue;
			}
			i++;
			continue;
		}
		if (ch === '[') {
			const link = parseLinkOrImage(text, i, definitions);
			if (link) {
				let nested = false;
				scanParagraphLinks(link.label, definitions, () => {
					nested = true;
				});
				if (!nested) {
					onLink(link.destination, link.label);
					i = link.end;
					continue;
				}
			}
		}
		i++;
	}
}

export function extractMarkdownLinkTargets(markdown: string): Set<string> {
	const { paragraphs, definitions } = collectBlocksAndDefinitions(markdown);
	const targets = new Set<string>();
	for (const paragraph of paragraphs) {
		scanParagraphLinks(paragraph, definitions, (destination, label) => {
			if (label === null || hasVisibleLabel(label)) {
				targets.add(normalizeMarkdownTarget(destination));
			}
		});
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
	const seen = new Set<string>();
	const missing: string[] = [];
	for (const href of hrefs) {
		const target = resolveLinkTarget(href, pagePath, origin);
		if (seen.has(target)) continue;
		seen.add(target);
		if (!twinTargets.has(target)) missing.push(target);
	}
	return missing;
}

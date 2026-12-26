export const TWIN_LINK_SELECTOR = 'main a[href]:not([data-twin-skip], [data-twin-skip] *)';

const ASCII_PUNCTUATION = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/u;
const DESTINATION_ESCAPE_OR_ENTITY =
	/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/gu;
const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:/u;
const EMAIL_AUTOLINK =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/u;

const HTML_BLOCK_TYPE1_START = /^[ ]{0,3}<(?:pre|script|style|textarea)(?:[ \t>]|$)/iu;
const HTML_BLOCK_TYPE1_END = /<\/(?:pre|script|style|textarea)>/iu;
const HTML_BLOCK_TYPE4_START = /^[ ]{0,3}<![A-Za-z]/u;
const HTML_BLOCK_TYPE6_START =
	/^[ ]{0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[ \t]|$|\/?>)/iu;
const THEMATIC_BREAK = /^[ ]{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u;
const SETEXT_UNDERLINE = /^[ ]{0,3}(?:=+|-+)[ \t]*$/u;
const LIST_MARKER = /^([ ]{0,3})([-+*]|(\d{1,9})[.)])(?:([ \t]+)|$)/u;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
	amp: '&',
	AMP: '&',
	lt: '<',
	LT: '<',
	gt: '>',
	GT: '>',
	quot: '"',
	QUOT: '"',
	apos: "'",
	nbsp: '\u00a0',
	excl: '!',
	num: '#',
	dollar: '$',
	percnt: '%',
	lpar: '(',
	rpar: ')',
	ast: '*',
	plus: '+',
	comma: ',',
	period: '.',
	sol: '/',
	colon: ':',
	semi: ';',
	equals: '=',
	quest: '?',
	commat: '@',
	lsqb: '[',
	bsol: '\\',
	rsqb: ']',
	Hat: '^',
	lowbar: '_',
	grave: '`',
	lcub: '{',
	verbar: '|',
	rcub: '}',
	tilde: '~'
};

type DestinationKind = 'inline' | 'autolink';

type HtmlBlockState =
	| { kind: 'blank'; depth: number; indent: number }
	| { kind: 'pattern'; ends: (line: string) => boolean; depth: number; indent: number };

const isAsciiPunctuation = (ch: string) => ASCII_PUNCTUATION.test(ch);
const isBlank = (line: string) => /^[ \t]*$/u.test(line);
const normalizeLabel = (label: string) => label.trim().replace(/\s+/gu, ' ').toLowerCase();

function decodeCodePoint(value: number): string {
	if (value === 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) {
		return '\ufffd';
	}
	return String.fromCodePoint(value);
}

function decodeMarkdownDestination(raw: string): string {
	return raw.replace(
		DESTINATION_ESCAPE_OR_ENTITY,
		(match, escaped?: string, decimal?: string, hex?: string, named?: string) => {
			if (escaped !== undefined) return escaped;
			if (decimal !== undefined) return decodeCodePoint(Number.parseInt(decimal, 10));
			if (hex !== undefined) return decodeCodePoint(Number.parseInt(hex, 16));
			if (named !== undefined) return NAMED_ENTITIES[named] ?? match;
			return match;
		}
	);
}

function normalizeMarkdownTarget(raw: string, kind: DestinationKind): string {
	const decoded = kind === 'inline' ? decodeMarkdownDestination(raw) : raw;
	const encoded = decoded.replace(/\\/gu, '%5C');
	return URL.canParse(encoded) ? new URL(encoded).href : encoded;
}

export function resolveLinkTarget(href: string, pagePath: string, origin: string): string {
	const base = new URL(pagePath, origin);
	return URL.canParse(href, base) ? new URL(href, base).href : href.trim();
}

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

function leadingIndent(line: string, startCol = 0): number {
	let cols = startCol;
	for (const ch of line) {
		if (ch === ' ') cols += 1;
		else if (ch === '\t') cols += 4 - (cols % 4);
		else break;
	}
	return cols - startCol;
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

function skipHtmlWhitespace(text: string, start: number): number {
	let k = start;
	while (k < text.length && (text[k] === ' ' || text[k] === '\t' || text[k] === '\n')) k++;
	return k;
}

function skipRawHtmlInline(
	text: string,
	start: number
): { kind: 'open' | 'close' | 'comment' | 'other'; end: number } | null {
	if (text[start] !== '<') return null;

	if (text.startsWith('<!--', start)) {
		if (text.startsWith('<!-->', start)) return { kind: 'comment', end: start + 5 };
		if (text.startsWith('<!--->', start)) return { kind: 'comment', end: start + 6 };
		const end = text.indexOf('-->', start + 4);
		return end !== -1 ? { kind: 'comment', end: end + 3 } : null;
	}

	if (text.startsWith('<?', start)) {
		const end = text.indexOf('?>', start + 2);
		return end !== -1 ? { kind: 'other', end: end + 2 } : null;
	}

	if (text.startsWith('<![CDATA[', start)) {
		const end = text.indexOf(']]>', start + 9);
		return end !== -1 ? { kind: 'other', end: end + 3 } : null;
	}

	if (text[start + 1] === '!' && /[A-Za-z]/u.test(text[start + 2] ?? '')) {
		let k = start + 2;
		while (k < text.length && /[A-Za-z]/u.test(text[k]!)) k++;
		const wsStart = k;
		k = skipHtmlWhitespace(text, k);
		if (k === wsStart) return null;
		const end = text.indexOf('>', k);
		return end !== -1 ? { kind: 'other', end: end + 1 } : null;
	}

	if (text[start + 1] === '/') {
		let k = start + 2;
		if (!/[A-Za-z]/u.test(text[k] ?? '')) return null;
		k++;
		while (k < text.length && /[A-Za-z0-9-]/u.test(text[k]!)) k++;
		k = skipHtmlWhitespace(text, k);
		return text[k] === '>' ? { kind: 'close', end: k + 1 } : null;
	}

	if (!/[A-Za-z]/u.test(text[start + 1] ?? '')) return null;
	let k = start + 2;
	while (k < text.length && /[A-Za-z0-9-]/u.test(text[k]!)) k++;

	while (k < text.length) {
		const wsStart = k;
		k = skipHtmlWhitespace(text, k);
		if (text[k] === '>') return { kind: 'open', end: k + 1 };
		if (text[k] === '/' && text[k + 1] === '>') return { kind: 'open', end: k + 2 };
		if (k === wsStart) return null;
		if (!/[A-Za-z_:]/u.test(text[k] ?? '')) return null;
		k++;
		while (k < text.length && /[A-Za-z0-9_.:-]/u.test(text[k]!)) k++;
		const afterName = k;
		k = skipHtmlWhitespace(text, k);
		if (text[k] !== '=') {
			k = afterName;
			continue;
		}
		k = skipHtmlWhitespace(text, k + 1);
		if (text[k] === '"' || text[k] === "'") {
			const quote = text[k]!;
			const close = text.indexOf(quote, k + 1);
			if (close === -1) return null;
			k = close + 1;
		} else {
			const valStart = k;
			while (k < text.length && !/[\s"'=<>`]/u.test(text[k]!)) {
				k++;
			}
			if (k === valStart) return null;
		}
	}

	return null;
}

function matchHtmlBlockStart(
	line: string,
	canUseType7: boolean,
	depth: number,
	indent: number
): { state: HtmlBlockState | null } | null {
	if (HTML_BLOCK_TYPE1_START.test(line)) {
		return {
			state: HTML_BLOCK_TYPE1_END.test(line)
				? null
				: { kind: 'pattern', ends: (l) => HTML_BLOCK_TYPE1_END.test(l), depth, indent }
		};
	}
	if (/^[ ]{0,3}<!--/u.test(line)) {
		return {
			state: line.includes('-->')
				? null
				: { kind: 'pattern', ends: (l) => l.includes('-->'), depth, indent }
		};
	}
	if (/^[ ]{0,3}<\?/u.test(line)) {
		return {
			state: line.includes('?>')
				? null
				: { kind: 'pattern', ends: (l) => l.includes('?>'), depth, indent }
		};
	}
	if (HTML_BLOCK_TYPE4_START.test(line)) {
		return {
			state: line.includes('>')
				? null
				: { kind: 'pattern', ends: (l) => l.includes('>'), depth, indent }
		};
	}
	if (/^[ ]{0,3}<!\[CDATA\[/u.test(line)) {
		return {
			state: line.includes(']]>')
				? null
				: { kind: 'pattern', ends: (l) => l.includes(']]>'), depth, indent }
		};
	}
	if (HTML_BLOCK_TYPE6_START.test(line)) {
		return { state: { kind: 'blank', depth, indent } };
	}
	if (canUseType7) {
		const lead = /^[ ]{0,3}/u.exec(line)![0].length;
		if (line[lead] === '<') {
			const tag = skipRawHtmlInline(line, lead);
			if (
				tag &&
				(tag.kind === 'open' || tag.kind === 'close') &&
				skipHorizontalSpace(line, tag.end) === line.length
			) {
				return { state: { kind: 'blank', depth, indent } };
			}
		}
	}
	return null;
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
	startIdx: number,
	firstContent: string,
	activeIndent: number
): { label: string; destination: string; nextIdx: number } | null {
	const firstDepth = strippedLines[startIdx]!.depth;
	const openMatch = /^[ ]{0,3}\[/u.exec(firstContent);
	if (!openMatch) return null;
	const parsedLabel = parseReferenceLabel(firstContent, openMatch[0].length - 1);
	if (!parsedLabel || parsedLabel.label.trim().length === 0) return null;
	if (firstContent[parsedLabel.end + 1] !== ':') return null;

	const lineAt = (i: number) => {
		const entry = strippedLines[i];
		if (!entry || entry.depth !== firstDepth) return null;
		return activeIndent > 0 ? stripColumns(entry.content, activeIndent) : entry.content;
	};

	let idx = startIdx;
	let cursor = skipHorizontalSpace(firstContent, parsedLabel.end + 2);
	let lineText = firstContent;

	if (cursor >= lineText.length) {
		const nextText = lineAt(idx + 1);
		if (nextText === null || isBlank(nextText)) return null;
		idx++;
		lineText = nextText;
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

	const titleText = lineAt(idx + 1);
	if (titleText !== null && !isBlank(titleText)) {
		const titleStart = skipHorizontalSpace(titleText, 0);
		const titleEnd = parseTitleToken(titleText, titleStart);
		if (titleEnd !== -1 && skipHorizontalSpace(titleText, titleEnd) === titleText.length) {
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
	let htmlBlock: HtmlBlockState | null = null;
	let inIndentedCode = false;
	let afterBlank = true;
	let paragraphDepth = 0;
	const listIndents: number[] = [];

	const flushParagraph = () => {
		if (currentParagraph.length > 0) {
			paragraphs.push(currentParagraph.join('\n'));
			currentParagraph = [];
		}
	};

	const popListIndents = (indent: number) => {
		while (listIndents.length > 0 && indent < listIndents.at(-1)!) {
			listIndents.pop();
		}
	};

	for (let idx = 0; idx < strippedLines.length; idx++) {
		const { depth, content } = strippedLines[idx]!;

		if (fence !== null) {
			if (
				depth < fence.depth ||
				(fence.indent > 0 && !isBlank(content) && leadingIndent(content) < fence.indent)
			) {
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

		if (htmlBlock !== null) {
			if (depth < htmlBlock.depth) {
				htmlBlock = null;
			} else if (htmlBlock.kind === 'blank') {
				if (isBlank(content)) {
					htmlBlock = null;
					afterBlank = true;
					continue;
				}
				if (htmlBlock.indent > 0 && leadingIndent(content) < htmlBlock.indent) {
					htmlBlock = null;
				} else {
					continue;
				}
			} else if (
				htmlBlock.indent > 0 &&
				!isBlank(content) &&
				leadingIndent(content) < htmlBlock.indent &&
				afterBlank
			) {
				htmlBlock = null;
			} else {
				if (isBlank(content)) {
					afterBlank = true;
					continue;
				}
				if (htmlBlock.ends(content)) htmlBlock = null;
				afterBlank = false;
				continue;
			}
		}

		if (isBlank(content)) {
			flushParagraph();
			afterBlank = true;
			continue;
		}

		if (currentParagraph.length > 0 && depth > paragraphDepth) {
			flushParagraph();
			afterBlank = true;
		}

		const indent = leadingIndent(content);
		if (currentParagraph.length === 0) {
			popListIndents(indent);
		}
		let activeIndent = listIndents.at(-1) ?? 0;

		if (inIndentedCode) {
			if (indent >= activeIndent + 4) continue;
			inIndentedCode = false;
		}

		if (afterBlank && indent >= activeIndent + 4) {
			inIndentedCode = true;
			continue;
		}

		let rest =
			activeIndent > 0 && indent >= activeIndent ? stripColumns(content, activeIndent) : content;

		if (currentParagraph.length > 0 && SETEXT_UNDERLINE.test(rest)) {
			flushParagraph();
			afterBlank = true;
			continue;
		}

		if (THEMATIC_BREAK.test(rest)) {
			flushParagraph();
			popListIndents(indent);
			afterBlank = true;
			continue;
		}

		let consumedEmptyListLine = false;
		let startedIndentedCodeInList = false;
		let consumedListMarker = false;
		while (true) {
			const isSibling = !consumedListMarker && activeIndent > 0 && indent < activeIndent;
			let siblingBaseIndent = 0;
			if (isSibling) {
				for (const col of listIndents) {
					if (col <= indent) siblingBaseIndent = col;
				}
			}
			const candidate = isSibling ? stripColumns(content, siblingBaseIndent) : rest;
			const markerMatch = LIST_MARKER.exec(candidate);
			if (!markerMatch) break;
			if (THEMATIC_BREAK.test(candidate)) break;

			const leadSpaces = markerMatch[1]!.length;
			const markerText = markerMatch[2]!;
			const orderedNum = markerMatch[3];
			const trailingSpace = markerMatch[4] ?? '';
			const afterMarkerText = candidate.slice(markerMatch[0].length);
			const hasContent = !isBlank(afterMarkerText);
			if (
				!isSibling &&
				currentParagraph.length > 0 &&
				(!hasContent || (orderedNum !== undefined && Number(orderedNum) !== 1))
			) {
				break;
			}

			flushParagraph();
			if (isSibling) {
				popListIndents(indent);
				activeIndent = listIndents.at(-1) ?? 0;
			}
			consumedListMarker = true;

			const markerEndCol = activeIndent + leadSpaces + markerText.length;
			if (!hasContent) {
				activeIndent = markerEndCol + 1;
				listIndents.push(activeIndent);
				afterBlank = true;
				consumedEmptyListLine = true;
				break;
			}

			const spaceCols = leadingIndent(trailingSpace, markerEndCol);
			if (spaceCols >= 5) {
				activeIndent = markerEndCol + 1;
				listIndents.push(activeIndent);
				afterBlank = true;
				inIndentedCode = true;
				startedIndentedCodeInList = true;
				break;
			}

			activeIndent = markerEndCol + spaceCols;
			listIndents.push(activeIndent);
			rest = afterMarkerText;
			afterBlank = true;
		}

		if (consumedEmptyListLine || startedIndentedCodeInList) {
			continue;
		}

		if (THEMATIC_BREAK.test(rest)) {
			flushParagraph();
			afterBlank = true;
			continue;
		}

		const backtickFence = /^[ ]{0,3}(`{3,})[^`]*$/u.exec(rest);
		const tildeFence = backtickFence ? null : /^[ ]{0,3}(~{3,}).*$/u.exec(rest);
		const openedFence = backtickFence ?? tildeFence;
		if (openedFence) {
			flushParagraph();
			fence = {
				char: openedFence[1]![0] as '`' | '~',
				length: openedFence[1]!.length,
				depth,
				indent: activeIndent
			};
			afterBlank = true;
			continue;
		}

		const startedHtml = matchHtmlBlockStart(
			rest,
			currentParagraph.length === 0,
			depth,
			activeIndent
		);
		if (startedHtml !== null) {
			flushParagraph();
			htmlBlock = startedHtml.state;
			afterBlank = true;
			continue;
		}

		if (/^[ ]{0,3}#{1,6}(?:[ \t]|$)/u.test(rest)) {
			flushParagraph();
			paragraphs.push(rest);
			afterBlank = true;
			continue;
		}

		if (currentParagraph.length === 0) {
			const definition = parseLinkReferenceDefinition(strippedLines, idx, rest, activeIndent);
			if (definition) {
				if (!definitions.has(definition.label)) {
					definitions.set(definition.label, definition.destination);
				}
				idx = definition.nextIdx - 1;
				afterBlank = false;
				continue;
			}
		}

		if (currentParagraph.length === 0) paragraphDepth = depth;
		currentParagraph.push(rest);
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

function matchLinkDestination(
	text: string,
	closeBracket: number,
	label: string,
	definitions: ReadonlyMap<string, string>
): { destination: string; end: number } | null {
	const next = closeBracket + 1;

	if (text[next] === '(') {
		const inline = parseInlineLinkBody(text, next);
		if (inline) return inline;
	}

	if (text[next] === '[') {
		const ref = parseReferenceLabel(text, next);
		if (ref) {
			const key = ref.label.length === 0 ? normalizeLabel(label) : normalizeLabel(ref.label);
			const destination = definitions.get(key);
			if (destination !== undefined) {
				return { destination, end: ref.end + 1 };
			}
			return null;
		}
	}

	const shortcut = definitions.get(normalizeLabel(label));
	if (shortcut !== undefined) {
		return { destination: shortcut, end: closeBracket + 1 };
	}

	return null;
}

function scanParagraphLinks(
	text: string,
	definitions: ReadonlyMap<string, string>,
	out: Set<string>
): void {
	const openers: Array<{ index: number; isImage: boolean; active: boolean }> = [];
	const emitted: Array<{ start: number; target: string }> = [];

	const deactivateOuterLinks = () => {
		for (let j = openers.length - 1; j >= 0; j--) {
			const opener = openers[j]!;
			if (!opener.isImage) {
				if (!opener.active) break;
				opener.active = false;
			}
		}
	};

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
			const autolink = parseAutolink(text, i);
			if (autolink) {
				emitted.push({
					start: i,
					target: normalizeMarkdownTarget(autolink.destination, 'autolink')
				});
				deactivateOuterLinks();
				i = autolink.end;
				continue;
			}
			const rawHtml = skipRawHtmlInline(text, i);
			if (rawHtml) {
				i = rawHtml.end;
				continue;
			}
			i++;
			continue;
		}
		if (ch === '!' && text[i + 1] === '[') {
			openers.push({ index: i, isImage: true, active: true });
			i += 2;
			continue;
		}
		if (ch === '[') {
			openers.push({ index: i, isImage: false, active: true });
			i++;
			continue;
		}
		if (ch === ']') {
			const opener = openers.pop();
			if (!opener || !opener.active) {
				i++;
				continue;
			}
			const labelStart = opener.isImage ? opener.index + 2 : opener.index + 1;
			const label = text.slice(labelStart, i);
			const matched = matchLinkDestination(text, i, label, definitions);
			if (!matched) {
				i++;
				continue;
			}
			if (opener.isImage) {
				while (emitted.length > 0 && emitted.at(-1)!.start >= opener.index) {
					emitted.pop();
				}
			} else {
				deactivateOuterLinks();
				if (hasVisibleLabel(label)) {
					emitted.push({
						start: opener.index,
						target: normalizeMarkdownTarget(matched.destination, 'inline')
					});
				}
			}
			i = matched.end;
			continue;
		}
		i++;
	}

	for (const entry of emitted) {
		out.add(entry.target);
	}
}

export function extractMarkdownLinkTargets(markdown: string): Set<string> {
	const { paragraphs, definitions } = collectBlocksAndDefinitions(markdown);
	const targets = new Set<string>();
	for (const paragraph of paragraphs) {
		scanParagraphLinks(paragraph, definitions, targets);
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

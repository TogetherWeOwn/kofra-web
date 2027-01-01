import { describe, expect, it } from 'vitest';
import fixture from '../../e2e/legal-config.json';
import {
	extractMarkdownLinkTargets,
	missingTwinLinks,
	resolveLinkTarget
} from '../../e2e/twin-links';
import { readLegalConfig } from '../../../../packages/billing-policy/legal-config';
import { PAGES, legalPages, twinDocument } from './registry';
import { SITE } from './site';

const ORIGIN = SITE.origin;
const pages = [...PAGES, ...legalPages(readLegalConfig(fixture))];
const twinOf = (path: string) => twinDocument(pages.find((p) => p.path === path)!);

describe('twin link checks on real site fixtures', () => {
	it.each(pages)('$path: extracts every Markdown link as an absolute URL', (page) => {
		const md = twinDocument(page);
		const targets = extractMarkdownLinkTargets(md);
		for (const target of targets) {
			expect(target, page.path).toMatch(/^(?:https:\/\/|mailto:[^\s@]+@[^\s@]+$)/u);
		}
		expect(missingTwinLinks(md, page.path, targets, ORIGIN)).toEqual([]);
	});

	it('catches dropped historical links from pricing and calculator twins', () => {
		const pricingWithoutCalculator = twinOf('/pricing').replace(
			'[storage cost calculator](https://kofra.app/calculator)',
			'storage cost calculator'
		);
		expect(missingTwinLinks(pricingWithoutCalculator, '/pricing', ['/calculator'], ORIGIN)).toEqual(
			[`${ORIGIN}/calculator`]
		);

		const calculatorWithoutGuide = twinOf('/calculator').replace(
			'[View migration guide](https://kofra.app/docs/migrate/aws-s3)',
			'View migration guide'
		);
		expect(
			missingTwinLinks(calculatorWithoutGuide, '/calculator', ['/docs/migrate/aws-s3'], ORIGIN)
		).toEqual([`${ORIGIN}/docs/migrate/aws-s3`]);
	});

	it('rejects a dropped link when its URL only remains as a prefix of another real link', () => {
		const calculatorWithoutMigrate = twinOf('/calculator').replace(
			'[Switch to Kofra](https://kofra.app/docs/migrate)',
			'Switch to Kofra'
		);
		expect(
			missingTwinLinks(
				calculatorWithoutMigrate,
				'/calculator',
				['/docs/migrate', '/docs/migrate/aws-s3'],
				ORIGIN
			)
		).toEqual([`${ORIGIN}/docs/migrate`]);

		const docsWithoutAwsCli = twinOf('/docs').replaceAll(
			`](${ORIGIN}/docs/aws-cli)`,
			`](${ORIGIN}/docs/other)`
		);
		expect(
			missingTwinLinks(
				docsWithoutAwsCli,
				'/docs',
				['/docs/aws-cli', '/docs/aws-cli#large-files'],
				ORIGIN
			)
		).toEqual([`${ORIGIN}/docs/aws-cli`]);

		const webdavWithoutRclone = twinOf('/docs/webdav').replace(
			'[S3 remote](https://kofra.app/docs/rclone)',
			'S3 remote'
		);
		expect(
			missingTwinLinks(
				webdavWithoutRclone,
				'/docs/webdav',
				['/docs/rclone', '/docs/rclone#use'],
				ORIGIN
			)
		).toEqual([`${ORIGIN}/docs/rclone`]);
	});

	it('preserves mailto links on real fixtures', () => {
		expect(
			missingTwinLinks(twinOf('/support'), '/support', ['mailto:support@kofra.app'], ORIGIN)
		).toEqual([]);
	});
});

describe('missingTwinLinks rejects prefix and plain-text false passes', () => {
	it.each([
		['path prefix', `[Guide](${ORIGIN}/docs/migrate/aws-s3)`, '/docs/migrate'],
		['fragment prefix', `[Large files](${ORIGIN}/docs/aws-cli#large-files)`, '/docs/aws-cli'],
		['query prefix', `[Pricing](${ORIGIN}/pricing?plan=payg)`, '/pricing'],
		['unbalanced paren prefix', '[Doc](https://example.com/a(b)/c)', 'https://example.com/a(b'],
		[
			'embedded inside angle-bracket destination',
			`[Other](<https://example.com/?q=](${ORIGIN}/pricing)>)`,
			'/pricing'
		],
		['bare URL in plain text', `Visit ${ORIGIN}/pricing for plans.`, '/pricing'],
		['parenthesized bare URL', `Visit pricing (${ORIGIN}/pricing).`, '/pricing'],
		['missing opening bracket', `See Pricing](${ORIGIN}/pricing) now.`, '/pricing'],
		['escaped opening bracket', `See \\[Pricing](${ORIGIN}/pricing) now.`, '/pricing'],
		['escaped closing bracket', `See [Pricing\\](${ORIGIN}/pricing) now.`, '/pricing'],
		['blank line inside label', `[Pricing\n\n](${ORIGIN}/pricing)`, '/pricing'],
		['inline code span', `Example: \`[Pricing](${ORIGIN}/pricing)\``, '/pricing'],
		['multi-backtick code span', `Example: \`\` \`[Pricing](${ORIGIN}/pricing)\` \`\``, '/pricing'],
		['backtick fenced code block', `\`\`\`md\n[Pricing](${ORIGIN}/pricing)\n\`\`\``, '/pricing'],
		['tilde fenced code block', `~~~md\n[Pricing](${ORIGIN}/pricing)\n~~~`, '/pricing'],
		[
			'fenced code block inside blockquote',
			`> \`\`\`md\n> [Pricing](${ORIGIN}/pricing)\n> \`\`\``,
			'/pricing'
		],
		['indented code block', `Example:\n\n    [Pricing](${ORIGIN}/pricing)\n`, '/pricing'],
		['inline HTML comment', `<!-- [Pricing](${ORIGIN}/pricing) -->`, '/pricing'],
		['multi-line HTML comment', `<!--\n[Pricing](${ORIGIN}/pricing)\n\nend\n-->`, '/pricing'],
		[
			'link on closing line of block HTML comment',
			`<!-- note --> [Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'outer link wrapping an inner link',
			`[outer [Docs](${ORIGIN}/docs)](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'ATX heading interrupting broken brackets',
			`[Pricing\n## Heading](${ORIGIN}/pricing)`,
			'/pricing'
		],
		['inline image', `![Pricing](${ORIGIN}/pricing)`, '/pricing'],
		['reference image', `![Pricing][p]\n\n[p]: ${ORIGIN}/pricing\n`, '/pricing'],
		[
			'link inside image alt text',
			`![see [Pricing](${ORIGIN}/pricing)](${ORIGIN}/logo.png)`,
			'/pricing'
		],
		['raw HTML pre block with autolink', `<pre>\n<${ORIGIN}/pricing>\n</pre>`, '/pricing'],
		['raw HTML script block with autolink', `<script>\n<${ORIGIN}/pricing>\n</script>`, '/pricing'],
		[
			'raw HTML style block with link',
			`<style>\n[Pricing](${ORIGIN}/pricing)\n</style>`,
			'/pricing'
		],
		[
			'raw HTML textarea block with link',
			`<textarea>\n[Pricing](${ORIGIN}/pricing)\n</textarea>`,
			'/pricing'
		],
		['single-line raw HTML pre block', `<pre><${ORIGIN}/pricing></pre>`, '/pricing'],
		['raw HTML div block with autolink', `<div>\n<${ORIGIN}/pricing>\n</div>`, '/pricing'],
		['raw HTML standalone span block', `<span>\n<${ORIGIN}/pricing>\n</span>`, '/pricing'],
		['raw HTML processing instruction', `<?xml\n<${ORIGIN}/pricing>\n?>`, '/pricing'],
		['raw HTML declaration', `<!DOCTYPE\n<${ORIGIN}/pricing>\n>`, '/pricing'],
		['raw HTML CDATA section', `<![CDATA[\n<${ORIGIN}/pricing>\n]]>`, '/pricing'],
		[
			'inline link inside HTML attribute',
			`<span title="[Pricing](${ORIGIN}/pricing)">hi</span>`,
			'/pricing'
		],
		['autolink inside HTML attribute', `<span title="<${ORIGIN}/pricing>">hi</span>`, '/pricing'],
		[
			'fenced code block right after list marker',
			`- \`\`\`\n  [Pricing](${ORIGIN}/pricing)\n  \`\`\``,
			'/pricing'
		],
		[
			'autolink inside fence directly under list item',
			`- item\n\`\`\`\n<${ORIGIN}/pricing>\n\`\`\`\n`,
			'/pricing'
		],
		[
			'link inside HTML declaration with whitespace',
			`text <!A [Pricing](${ORIGIN}/pricing)>`,
			'/pricing'
		],
		['link inside HTML declaration without whitespace', `text <!A[Docs](${ORIGIN}/docs)>`, '/docs'],
		[
			'fenced code block inside blockquote inside list item',
			`- > \`\`\`\n  > [Pricing](${ORIGIN}/pricing)\n  > \`\`\``,
			'/pricing'
		],
		[
			'HTML block directly under list item',
			`- item\n<div>\n[Pricing](${ORIGIN}/pricing)\n</div>`,
			'/pricing'
		],
		[
			'escaped asterisk in autolink does not unescape',
			'<https://example.com/?find=\\*>',
			'https://example.com/?find=*'
		],
		[
			'entity in autolink does not decode',
			'<https://x.test/a?b=1&amp;c=2>',
			'https://x.test/a?b=1&c=2'
		],
		[
			'escaped ampersand in inline destination does not decode',
			'[Pricing](https://x.test/a?b=1\\&amp;c=2)',
			'https://x.test/a?b=1&c=2'
		],
		['empty link label', `[](${ORIGIN}/pricing)`, '/pricing'],
		['whitespace-only link label', `[   ](${ORIGIN}/pricing)`, '/pricing'],
		['comment-only link label', `[<!-- hidden -->](${ORIGIN}/pricing)`, '/pricing'],
		[
			'multiple comments only link label',
			`[  <!-- a --> <!-- b -->  ](${ORIGIN}/pricing)`,
			'/pricing'
		],
		['unused reference definition', `[p]: ${ORIGIN}/pricing\n`, '/pricing'],
		['un-absolutised relative Markdown link', '[Pricing](/pricing)', '/pricing'],
		[
			'single-slash https URL (https:/host/path)',
			'[Pricing](https:/kofra.app/pricing)',
			'/pricing'
		],
		['single-slash https autolink', '<https:/kofra.app/pricing>', '/pricing'],
		['single-slash https path (https:/x)', '[Pricing](https:/pricing)', '/pricing'],
		['slashless https URL (https:host/path)', '[Pricing](https:kofra.app/pricing)', '/pricing'],
		['slashless https autolink', '<https:kofra.app/pricing>', '/pricing'],
		['slashless https path (https:x)', '[Pricing](https:pricing)', '/pricing'],
		['triple-slash https URL', '[Pricing](https:///kofra.app/pricing)', '/pricing'],
		['scheme-relative URL (//x)', '[Pricing](//kofra.app/pricing)', '/pricing'],
		['single-slash http URL', '[Pricing](http:/kofra.app/pricing)', 'http://kofra.app/pricing'],
		['slashless http URL', '[Pricing](http:kofra.app/pricing)', 'http://kofra.app/pricing'],
		['escaped single slash in https URL', '[Pricing](https:\\/kofra.app/pricing)', '/pricing'],
		['backslash after scheme', '[Pricing](https:\\kofra.app/pricing)', '/pricing'],
		['double backslash after scheme', '[Pricing](https:\\\\kofra.app/pricing)', '/pricing'],
		['backslash before path segment', '[Pricing](https://kofra.app\\pricing)', '/pricing'],
		['autolink with double backslash after scheme', '<https:\\\\kofra.app/pricing>', '/pricing'],
		['backslash-prefixed relative path', '[Pricing](\\\\kofra.app\\pricing)', '/pricing']
	])('rejects %s', (_, md, href) => {
		const target = resolveLinkTarget(href, '/', ORIGIN);
		expect(missingTwinLinks(md, '/', [href], ORIGIN)).toEqual([target]);
	});

	it('does not rewrite malformed single-slash URLs in extractMarkdownLinkTargets', () => {
		const md = '[Pricing](https:/kofra.app/pricing)';
		expect([...extractMarkdownLinkTargets(md)]).toEqual(['https:/kofra.app/pricing']);
		expect([...extractMarkdownLinkTargets(md, `${ORIGIN}/index.md`)]).toEqual([
			'https:/kofra.app/pricing'
		]);
		expect(missingTwinLinks(md, '/docs/webdav', ['/pricing'], ORIGIN)).toEqual([
			`${ORIGIN}/pricing`
		]);
	});
});

describe('no-break spaces at the edges of Markdown destinations', () => {
	const origin = 'https://example.test';
	const target = `${origin}/guide`;
	const valid = `[Guide](${target})`;

	it.each([
		['leading literal', `\u00a0${target}`],
		['trailing literal', `${target}\u00a0`],
		['leading named entity', `&nbsp;${target}`],
		['trailing named entity', `${target}&nbsp;`],
		['leading decimal entity', `&#160;${target}`],
		['trailing hexadecimal entity', `${target}&#xA0;`]
	])('rejects a %s no-break space', (_, destination) => {
		const malformed = `[Guide](${destination})`;
		expect(missingTwinLinks(malformed, '/', ['/guide'], origin)).toEqual([target]);
	});

	it.each([
		['leading', `[Guide](< &nbsp;${target} >)`],
		['trailing', `[Guide](<${target}&nbsp; >)`],
		['reference', `[Guide][ref]\n\n[ref]: <${target}&nbsp; >`]
	])('rejects no-break spaces mixed with ordinary whitespace in %s targets', (_, markdown) => {
		expect(missingTwinLinks(markdown, '/', ['/guide'], origin)).toEqual([target]);
	});

	it('keeps repeated valid links alongside malformed copies of the same link', () => {
		const md = `[Guide](&nbsp;${target}) ${valid} [Guide](${target}\u00a0) ${valid}`;
		expect(missingTwinLinks(md, '/', ['/guide', target], origin)).toEqual([]);
	});
});

describe('missingTwinLinks accepts valid Markdown links and normalizes duplicates', () => {
	it.each([
		['standard inline link', `[Pricing](${ORIGIN}/pricing)`, '/pricing'],
		['double-quoted title', `[Pricing](${ORIGIN}/pricing "Kofra pricing")`, '/pricing'],
		['single-quoted title', `[Pricing](${ORIGIN}/pricing 'Kofra pricing')`, '/pricing'],
		['parenthesized title', `[Pricing](${ORIGIN}/pricing (Kofra pricing))`, '/pricing'],
		['angle-bracketed destination', `[Pricing](<${ORIGIN}/pricing>)`, '/pricing'],
		['full reference link', `[Pricing][plans]\n\n[PLANS]: ${ORIGIN}/pricing\n`, '/pricing'],
		[
			'collapsed reference link',
			`[Pricing][]\n\n[pricing]: ${ORIGIN}/pricing "Plans"\n`,
			'/pricing'
		],
		[
			'shortcut reference link with multiline definition',
			`See [Pricing].\n\n[pricing]:\n  ${ORIGIN}/pricing\n  "Plans"\n`,
			'/pricing'
		],
		['URI autolink', `See <${ORIGIN}/pricing> for plans.`, '/pricing'],
		[
			'autolink preserves and encodes literal backslash',
			'<https://example.com/?find=\\*>',
			'https://example.com/?find=%5C*'
		],
		[
			'autolink keeps literal entity sequence',
			'<https://x.test/a?b=1&amp;c=2>',
			'https://x.test/a?b=1&amp;c=2'
		],
		[
			'inline destination unescapes backslash punctuation',
			'[Find](https://example.com/?find=\\*)',
			'https://example.com/?find=*'
		],
		[
			'inline destination decodes named entity &amp;',
			'[Query](https://x.test/a?b=1&amp;c=2)',
			'https://x.test/a?b=1&c=2'
		],
		[
			'inline destination decodes decimal character reference',
			'[Query](https://x.test/a?b=1&#38;c=2)',
			'https://x.test/a?b=1&c=2'
		],
		[
			'inline destination decodes hexadecimal character reference',
			'[Query](https://x.test/a?b=1&#x26;c=2)',
			'https://x.test/a?b=1&c=2'
		],
		[
			'unknown prototype-property entity &constructor; in URL',
			`[x](${ORIGIN}/a?b&constructor;)`,
			`${ORIGIN}/a?b&constructor;`
		],
		[
			'unknown prototype-property entity &constructor; in query parameter',
			'[Query](https://x.test/?q=&constructor;)',
			'https://x.test/?q=&constructor;'
		],
		[
			'unknown prototype-property entity &toString; in query parameter',
			'[Query](https://x.test/?q=&toString;)',
			'https://x.test/?q=&toString;'
		],
		[
			'reference destination decodes named entity &amp;',
			'[Query][q]\n\n[q]: https://x.test/a?b=1&amp;c=2\n',
			'https://x.test/a?b=1&c=2'
		],
		[
			'reference destination decodes decimal character reference',
			'[Query][q]\n\n[q]: https://x.test/a?b=1&#38;c=2\n',
			'https://x.test/a?b=1&c=2'
		],
		[
			'reference destination decodes hexadecimal character reference',
			'[Query][q]\n\n[q]: https://x.test/a?b=1&#x26;c=2\n',
			'https://x.test/a?b=1&c=2'
		],
		[
			'list items with unmatched backticks keep middle link',
			`- Use \`\n- [Pricing](${ORIGIN}/pricing)\n- Use \` again`,
			'/pricing'
		],
		[
			'ordered list items with unmatched backticks keep middle link',
			`1. Use \`\n2. [Pricing](${ORIGIN}/pricing)\n3. Use \` again`,
			'/pricing'
		],
		[
			'setext heading with unmatched backtick keeps following link',
			`Use \`\n=====\n[Pricing](${ORIGIN}/pricing)\nUse \` again`,
			'/pricing'
		],
		[
			'setext h2 heading with unmatched backtick keeps following link',
			`Use \`\n-----\n[Pricing](${ORIGIN}/pricing)\nUse \` again`,
			'/pricing'
		],
		[
			'link after fenced code block directly following a list marker',
			`- \`\`\`\n  example\n  \`\`\`\n\n[Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link after nested list fenced code block',
			`- Outer\n  - Inner 1\n  - \`\`\`\n    example\n    \`\`\`\n  - [Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link after fence directly under list item',
			`- item\n\`\`\`\ncode\n\`\`\`\n\n[Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link in sibling list item after unclosed pre block',
			`- <pre>\n- [Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link in sibling list item after unclosed script block with body',
			`- <script>\n  example\n- [Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link with closing bracket inside double-quoted HTML attribute',
			`[<span title="]">Pricing</span>](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link with closing bracket inside single-quoted HTML attribute',
			`[<span title=']'>Pricing</span>](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link with multiline HTML tag attribute containing closing bracket',
			`[<span\n  title="]">Pricing</span>](${ORIGIN}/pricing)`,
			'/pricing'
		],
		[
			'link after inline HTML span on same line',
			`<span>inline</span> [Pricing](${ORIGIN}/pricing)`,
			'/pricing'
		],
		['mailto autolink', 'Email <mailto:support@kofra.app>.', 'mailto:support@kofra.app'],
		['email autolink', 'Email <support@kofra.app>.', 'mailto:support@kofra.app'],
		[
			'balanced parentheses in URL',
			'[Spec](https://example.com/foo_(bar))',
			'https://example.com/foo_(bar)'
		],
		[
			'escaped closing paren in URL',
			'[Spec](https://example.com/a\\)b)',
			'https://example.com/a)b'
		],
		[
			'linked image emits link target only',
			`[![Logo](${ORIGIN}/logo.png)](${ORIGIN}/pricing)`,
			'/pricing'
		],
		['code span inside label', `[\`aws-cli\`](${ORIGIN}/docs/aws-cli)`, '/docs/aws-cli'],
		['code span comment inside label', `[\`<!-- -->\`](${ORIGIN}/docs)`, '/docs'],
		['escaped bracket inside label', `[Plans \\] now](${ORIGIN}/pricing)`, '/pricing'],
		[
			'link inside GFM table cell',
			`| Plan | Link |\n| --- | --- |\n| PAYG | [Pricing](${ORIGIN}/pricing) |`,
			'/pricing'
		],
		['link inside blockquote', `> See [Pricing](${ORIGIN}/pricing).`, '/pricing'],
		[
			'leading and trailing spaces in HTML href',
			`[Sign in](https://console.kofra.app/sign-in)`,
			' https://console.kofra.app/sign-in '
		],
		['origin trailing-slash normalization', `[Kofra](${ORIGIN}/)`, ORIGIN],
		['uppercase host normalization', `[Pricing](${ORIGIN}/pricing)`, 'https://KOFRA.APP/pricing'],
		['hash href resolved against page path', `[Section](${ORIGIN}/docs#start)`, '#start']
	])('accepts %s', (_, md, href) => {
		expect(missingTwinLinks(md, '/docs', [href], ORIGIN)).toEqual([]);
	});

	it('does not treat a linked image src as a link target', () => {
		const md = `[![Logo](${ORIGIN}/logo.png)](${ORIGIN}/pricing)`;
		expect([...extractMarkdownLinkTargets(md)]).toEqual([`${ORIGIN}/pricing`]);
	});

	it('uses the first matching reference definition', () => {
		const md = `[Pricing][p]\n\n[p]: ${ORIGIN}/pricing\n[p]: ${ORIGIN}/other\n`;
		expect(missingTwinLinks(md, '/', ['/pricing'], ORIGIN)).toEqual([]);
		expect(missingTwinLinks(md, '/', ['/other'], ORIGIN)).toEqual([`${ORIGIN}/other`]);
	});

	it('keeps links that appear after unclosed brackets or inline code comments', () => {
		const md = `Use \`<!--\` and [unfinished [Pricing](${ORIGIN}/pricing)`;
		expect(missingTwinLinks(md, '/', ['/pricing'], ORIGIN)).toEqual([]);
	});

	it('resolves the inner link when links are illegally nested', () => {
		const md = `[outer [Docs](${ORIGIN}/docs)](${ORIGIN}/pricing)`;
		expect([...extractMarkdownLinkTargets(md)]).toEqual([`${ORIGIN}/docs`]);
	});

	it('scales linearly across deeply nested illegal links', () => {
		let md = `[Pricing](${ORIGIN}/pricing)`;
		for (let i = 0; i < 200; i++) {
			md = `[outer ${md}](${ORIGIN}/other)`;
		}
		expect([...extractMarkdownLinkTargets(md)]).toEqual([`${ORIGIN}/pricing`]);
	});

	it('keeps links after inline HTML comments mid-line', () => {
		const md = `See <!-- note --> [Pricing](${ORIGIN}/pricing).`;
		expect(missingTwinLinks(md, '/', ['/pricing'], ORIGIN)).toEqual([]);
	});

	it('deduplicates repeated and differently spelled hrefs that resolve to the same target', () => {
		const hrefs = ['/pricing', `${ORIGIN}/pricing`, 'https://KOFRA.APP/pricing', '/docs'];
		expect(missingTwinLinks(`[Docs](${ORIGIN}/docs)`, '/', hrefs, ORIGIN)).toEqual([
			`${ORIGIN}/pricing`
		]);
		expect(
			missingTwinLinks(`[Pricing](${ORIGIN}/pricing)\n\n[Docs](${ORIGIN}/docs)`, '/', hrefs, ORIGIN)
		).toEqual([]);
	});
});

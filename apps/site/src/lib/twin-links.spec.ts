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
		['empty link label', `[](${ORIGIN}/pricing)`, '/pricing'],
		['whitespace-only link label', `[   ](${ORIGIN}/pricing)`, '/pricing'],
		['comment-only link label', `[<!-- hidden -->](${ORIGIN}/pricing)`, '/pricing'],
		[
			'multiple comments only link label',
			`[  <!-- a --> <!-- b -->  ](${ORIGIN}/pricing)`,
			'/pricing'
		],
		['unused reference definition', `[p]: ${ORIGIN}/pricing\n`, '/pricing'],
		['un-absolutised relative Markdown link', '[Pricing](/pricing)', '/pricing']
	])('rejects %s', (_, md, href) => {
		const target = resolveLinkTarget(href, '/', ORIGIN);
		expect(missingTwinLinks(md, '/', [href], ORIGIN)).toEqual([target]);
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

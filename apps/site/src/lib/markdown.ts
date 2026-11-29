// Markdown twins of the structured pages. Prose pages use
// toMarkdown(blocks) directly. Everything reads the same content modules as the HTML templates.
import { absolutise, cell as escapeCell, toMarkdown, type Block, type Tone } from '#lib/blocks.js';
import {
	COMPARE,
	EXAMPLE_BILL,
	EXAMPLE_NOTE,
	FAQ_DATA,
	FAQ_GENERAL,
	FAQ_HOME,
	FAQ_PRICING,
	FEATURES,
	FOUNDING_BLOCKS,
	PLANS,
	PLAN_SUMMARY,
	PRIMARY_CTA,
	SECURITY,
	TOOL_EXAMPLES,
	TOOLS,
	money
} from '#lib/content.js';
import { formatCost } from '#lib/calculator.js';
import {
	BUCKET_FORMAT,
	CALCULATOR,
	DOWNLOAD_RANGE,
	ESTIMATE_NOTES,
	ESTIMATE_ROWS,
	INITIAL_ESTIMATE,
	MIGRATION_METHODS,
	MIGRATION_NOTES,
	MIGRATION_SOURCES,
	STORAGE_RANGE,
	USAGE
} from '#lib/pages/calculator.js';
import { HOME } from '#lib/pages/home.js';
import { FAQ_PAGE, LICENCES, SECURITY_BLOCKS, SECURITY_PAGE } from '#lib/pages/misc.js';
import { PRICING } from '#lib/pages/pricing.js';
import { PRICES_FINAL, SITE } from '#lib/site.js';

const O = SITE.origin;
/** Absolute URL: site paths get the canonical origin, other hosts pass through. */
const link = (href: string) => (href.startsWith('/') ? `${O}${href}` : href);
const cell = (v: string | boolean) =>
	escapeCell(v === true ? 'Included' : v === false ? 'Not included' : v);
const table = (head: string[], rows: string[][]) =>
	[
		`| ${head.join(' | ')} |`,
		`| ${head.map(() => '---').join(' | ')} |`,
		...rows.map((r) => `| ${r.join(' | ')} |`)
	].join('\n');
const faq = (items: { q: string; a: string }[], level = '###') =>
	items.map((f) => `${level} ${f.q}\n\n${f.a}`).join('\n\n');

/** The page title, its lead and the body, as one Markdown document. */
export const doc = (heading: string, lead: string | undefined, body: string) =>
	`# ${heading}\n\n${lead ? `${lead}\n\n` : ''}${body.trim()}\n`;

export const prose = (
	heading: string,
	lead: string | undefined,
	blocks: Block[],
	notice?: { tone: Tone; title: string; text: string }
) => doc(heading, lead, toMarkdown(notice ? [{ type: 'note', ...notice }, ...blocks] : blocks, O));

export function homeMarkdown(): string {
	const h = HOME;
	return doc(
		h.hero.heading,
		h.hero.lead,
		[
			h.hero.proof.map((p) => `- ${p}`).join('\n'),
			`${h.hero.fine ? `_${h.hero.fine}_ ` : ''}[${PRIMARY_CTA.label}](${link(PRIMARY_CTA.href)}) · [Pricing](${O}/pricing)`,
			`## Works with\n\n${TOOLS.map((t) => `- ${t.name}${t.note ? ` (${t.note})` : ''}`).join('\n')}`,
			`## ${h.features.heading}\n\n${h.features.lead}\n\n${FEATURES.map((f) => `- **${f.title}:** ${f.body}`).join('\n')}`,
			`## ${h.s3.heading}\n\n${h.s3.lead}\n\n${h.s3.facts.map(([k, v]) => `- **${k}:** ${v}`).join('\n')}\n\n` +
				TOOL_EXAMPLES.map(
					(t) => `### ${t.name} (${t.kind})\n\n${t.blurb}\n\n\`\`\`sh\n${t.code}\n\`\`\``
				).join('\n\n') +
				`\n\nFull guides: [documentation](${O}/docs).`,
			`## ${h.pricing.heading}\n\n${h.pricing.lead} ${EXAMPLE_NOTE}\n\n` +
				table(
					['Plan', 'Storage', 'Downloads', 'API requests', 'Smallest bill'],
					PLAN_SUMMARY.map((r) => [r.label, ...r.values.map(cell)])
				) +
				`\n\nDetails: [pricing](${O}/pricing).`,
			`## ${h.security.heading}\n\n${h.security.lead}\n\n${SECURITY.map((s) => `- **${s.title}:** ${s.body}`).join('\n')}`,
			`## ${h.faq.heading}\n\n${faq(FAQ_HOME)}\n\nAll questions: [FAQ](${O}/faq).`,
			`## ${h.cta.heading}\n\n${h.cta.lead}`
		].join('\n\n')
	);
}

export function pricingMarkdown(): string {
	return doc(
		PRICING.heading,
		PRICING.lead,
		[
			...(!PRICES_FINAL ? [`> ${EXAMPLE_NOTE}`] : []),
			`[${CALCULATOR.label}](${O}/calculator)`,
			'## Plans',
			PLANS.map(
				(p) =>
					`### ${p.name}: ${p.price} ${p.unit}\n\n${p.blurb}\n\n[${p.cta.label}](${link(p.cta.href)})\n\n${p.features.map((f) => `- ${f}`).join('\n')}`
			).join('\n\n'),
			`## ${FOUNDING_BLOCKS.heading}`,
			`${FOUNDING_BLOCKS.lead} ${FOUNDING_BLOCKS.availability}`,
			...(!PRICES_FINAL ? ['**Example prices**'] : []),
			table(
				[FOUNDING_BLOCKS.rowHeader, ...FOUNDING_BLOCKS.columns],
				FOUNDING_BLOCKS.rows.map((r) => [r.label, ...r.values.map(cell)])
			),
			FOUNDING_BLOCKS.terms,
			'## Compare pay-as-you-go plans',
			table(
				['Feature', ...PLANS.map((p) => p.name)],
				COMPARE.map((r) => [r.label, ...r.values.map(cell)])
			),
			`## ${EXAMPLE_BILL.title}`,
			table(
				['Item', 'Usage', 'Amount'],
				[
					...EXAMPLE_BILL.lines.map((l) => [l.item, l.usage, money(l.amount)]),
					['**Total for the month**', '', `**${money(EXAMPLE_BILL.total)}**`]
				]
			),
			`## ${PRICING.how.heading}\n\n${PRICING.how.lines.map((l) => `- ${l}`).join('\n')}`,
			`## ${PRICING.faqHeading}\n\n${faq(FAQ_PRICING)}`
		].join('\n\n')
	);
}

export function calculatorMarkdown(): string {
	return doc(
		CALCULATOR.heading,
		CALCULATOR.lead,
		[
			CALCULATOR.priceNote ? `> ${CALCULATOR.priceNote}` : '',
			`## ${CALCULATOR.usageHeading}

Example usage: ${USAGE.storage.initial} TB stored and ${USAGE.downloads.initial.toLocaleString('en-US')} GB downloaded per month.`,
			`- Average storage: ${STORAGE_RANGE}
- Downloads: ${DOWNLOAD_RANGE}`,
			'## Estimated monthly bill',
			`${CALCULATOR.kofraPlan} **${formatCost(INITIAL_ESTIMATE.kofra)}** per month.`,
			table(
				['Provider', 'Monthly bill', 'With Kofra'],
				ESTIMATE_ROWS.map((row) => [row.name, row.cost, row.savings])
			),
			'## How the estimates work',
			toMarkdown(ESTIMATE_NOTES, O),
			`## ${CALCULATOR.migrationHeading}

${CALCULATOR.migrationLead}`,
			`Kofra bucket names: ${BUCKET_FORMAT}`,
			`[${CALCULATOR.migrationLink}](${O}/calculator#migration) for your buckets.`,
			toMarkdown(MIGRATION_NOTES, O),
			toMarkdown(
				[
					{
						type: 'ul',
						items: MIGRATION_SOURCES.map((source) => `**${source.name}:** ${source.setup}`)
					}
				],
				O
			),
			'The commands below show an AWS S3 source bucket as an example.',
			toMarkdown(
				MIGRATION_METHODS.flatMap(({ title, help, code }): Block[] => [
					{ type: 'h3', text: title },
					{ type: 'p', text: help },
					{ type: 'code', lang: 'sh', code }
				]),
				O
			),
			`[${PRIMARY_CTA.label}](${link(PRIMARY_CTA.href)})`
		]
			.filter(Boolean)
			.join('\n\n')
	);
}

export function faqMarkdown(): string {
	return doc(
		FAQ_PAGE.heading,
		absolutise(FAQ_PAGE.lead, O),
		[
			`## General\n\n${faq(FAQ_GENERAL)}`,
			`## Pricing and billing\n\n${faq(FAQ_PRICING)}`,
			`## Your data\n\n${faq(FAQ_DATA)}`
		].join('\n\n')
	);
}

export function securityMarkdown(): string {
	return doc(
		SECURITY_PAGE.heading,
		SECURITY_PAGE.lead,
		`## ${SECURITY_PAGE.protectionsHeading}\n\n${SECURITY.map((s) => `- **${s.title}:** ${s.body}`).join('\n')}\n\n` +
			toMarkdown(SECURITY_BLOCKS, O)
	);
}

export function licencesMarkdown(
	works: { name: string; use: string; licence: string; text: string }[]
): string {
	return doc(
		LICENCES.heading,
		LICENCES.lead,
		works
			.map((w) => `## ${w.name}\n\n${w.use}. ${w.licence}.\n\n\`\`\`text\n${w.text.trim()}\n\`\`\``)
			.join('\n\n')
	);
}

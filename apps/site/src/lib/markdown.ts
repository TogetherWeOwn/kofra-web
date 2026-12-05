// Markdown twins of the structured pages. Prose pages use
// toMarkdown(blocks) directly. Everything reads the same content modules as the HTML templates.
import { absolutise, toMarkdown, type Block } from '#lib/blocks.js';
import { savingsSummary } from '#lib/calculator.js';
import {
	FAQ_DATA,
	FAQ_GENERAL,
	FAQ_HOME,
	FAQ_PRICING,
	FEATURES,
	FOUNDING_BLOCKS,
	HOME_HERO_ACTIONS,
	PRIMARY_CTA,
	SECURITY,
	SWITCH_TO_KOFRA,
	TOOL_EXAMPLES,
	TOOLS
} from '#lib/content.js';
import { BENCHMARKS } from '#lib/pages/benchmarks.js';
import {
	BUCKET_FORMAT,
	CALCULATOR,
	DEFAULT_COMPARISON_PROVIDER,
	DOWNLOAD_RANGE,
	ESTIMATE_NOTES,
	estimateRows,
	MIGRATION_METHODS,
	MIGRATION_NOTES,
	MIGRATION_SOURCES,
	PLANNED_ESTIMATE_NOTE,
	STORAGE_RANGE,
	USAGE
} from '#lib/pages/calculator.js';
import { HOME } from '#lib/pages/home.js';
import { FAQ_PAGE, LICENCES, SECURITY_BLOCKS, SECURITY_PAGE } from '#lib/pages/misc.js';
import {
	PAYG_START,
	PAYG_START_BLOCKS,
	PLAN_COMPARISON,
	PLAN_COMPARISON_BLOCKS,
	PRICING
} from '#lib/pages/pricing.js';
import { SITE } from '#lib/site.js';

const O = SITE.origin;
/** Absolute URL: site paths get the canonical origin, other hosts pass through. */
const link = (href: string) => (href.startsWith('/') ? `${O}${href}` : href);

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

export const prose = (heading: string, lead: string | undefined, blocks: Block[]) =>
	doc(heading, lead, toMarkdown(blocks, O));

export function homeMarkdown(): string {
	const h = HOME;
	const actions = HOME_HERO_ACTIONS.map(({ label, href }) => `[${label}](${link(href)})`).join(
		' · '
	);
	return doc(
		h.hero.heading,
		h.hero.lead,
		[
			h.hero.proof.map((p) => `- ${p}`).join('\n'),
			`${h.hero.fine ? `_${h.hero.fine}_ ` : ''}${actions}`,
			`## Works with\n\n${TOOLS.map((t) => `- ${t.name}${t.note ? ` (${t.note})` : ''}`).join('\n')}`,
			`## ${h.features.heading}\n\n${h.features.lead}\n\n${FEATURES.map((f) => `- **${f.title}:** ${f.body}`).join('\n')}`,
			`## ${h.s3.heading}\n\n${h.s3.lead}\n\n${h.s3.facts.map(([k, v]) => `- **${k}:** ${v}`).join('\n')}\n\n` +
				TOOL_EXAMPLES.map(
					(t) => `### ${t.name} (${t.kind})\n\n${t.blurb}\n\n\`\`\`sh\n${t.code}\n\`\`\``
				).join('\n\n') +
				`\n\nFull guides: [documentation](${O}/docs).`,
			`## ${h.pricing.heading}\n\n${h.pricing.lead}\n\n[View pricing](${O}/pricing)`,
			`## ${h.security.heading}\n\n${h.security.lead}\n\n${SECURITY.map((s) => `- **${s.title}:** ${s.body}`).join('\n')}\n\n${absolutise(h.security.recoveryProof, O)}`,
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
			`## ${PLAN_COMPARISON.heading}\n\n${toMarkdown(PLAN_COMPARISON_BLOCKS, O)}`,
			`## ${PRICING.how.heading}\n\n${PRICING.how.plannedRate}\n\n${PRICING.how.lines.map((line) => `- ${line}`).join('\n')}`,
			`## ${PAYG_START.heading}\n\n${toMarkdown(PAYG_START_BLOCKS, O)}`,
			`## ${PRICING.prepaid.heading}\n\n${PRICING.prepaid.terms} ${PRICING.prepaid.discount}\n\n${PRICING.prepaid.availability}`,
			`## ${FOUNDING_BLOCKS.heading}\n\n${FOUNDING_BLOCKS.lead}\n\n${FOUNDING_BLOCKS.availability}`,
			`## ${PRICING.faqHeading}\n\n${faq(FAQ_PRICING)}`,
			`[${SWITCH_TO_KOFRA.label}](${link(SWITCH_TO_KOFRA.href)})`,
			`[${BENCHMARKS.label}](${link(BENCHMARKS.path)})`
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
			savingsSummary(null, null, DEFAULT_COMPARISON_PROVIDER.name),
			`[${CALCULATOR.guideLink.label}](${link(CALCULATOR.guideLink.href)}) for ${DEFAULT_COMPARISON_PROVIDER.name}.`,
			'## Estimated monthly costs',
			table(
				['Provider', 'Monthly cost'],
				estimateRows(null).map((row) => [row.name, row.cost])
			),
			PLANNED_ESTIMATE_NOTE,
			`[${CALCULATOR.pricingLink.label}](${link(CALCULATOR.pricingLink.href)})`,
			`[${SWITCH_TO_KOFRA.label}](${link(SWITCH_TO_KOFRA.href)})`,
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
			`## Pricing and billing\n\n${absolutise(FAQ_PAGE.billingLead, O)}\n\n${faq(FAQ_PRICING)}`,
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

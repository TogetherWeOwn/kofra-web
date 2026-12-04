// Every page of the site, once. Navigation metadata, <head> tags, structured data, the sitemap,
// the Markdown twins and llms.txt are all generated from this list.
import { FOUNDING_BLOCKS, SWITCH_TO_KOFRA } from '#lib/content.js';
import {
	calculatorMarkdown,
	faqMarkdown,
	homeMarkdown,
	licencesMarkdown,
	pricingMarkdown,
	prose,
	securityMarkdown
} from '#lib/markdown.js';
import { API_DOCS, API_DOCS_BLOCKS } from '#lib/pages/api.js';
import { AWS_CLI, AWS_CLI_BLOCKS } from '#lib/pages/aws-cli.js';
import { BENCHMARKS, BENCHMARKS_BLOCKS } from '#lib/pages/benchmarks.js';
import { CALCULATOR } from '#lib/pages/calculator.js';
import { DOCS, DOCS_BLOCKS } from '#lib/pages/docs.js';
import { HOME } from '#lib/pages/home.js';
import { LEGAL_DOCUMENTS, legalDocument } from '#lib/pages/legal.js';
import {
	MIGRATION,
	MIGRATION_BLOCKS,
	MIGRATION_PROVIDERS,
	migrationGuide,
	migrationPath
} from '#lib/pages/migrate.js';
import type { LegalConfig } from '../../../../packages/billing-policy/legal-config.js';
import {
	EARLY,
	EARLY_BLOCKS,
	FAQ_PAGE,
	LICENCE_WORKS,
	LICENCES,
	SECURITY_PAGE
} from '#lib/pages/misc.js';
import { PRICING } from '#lib/pages/pricing.js';
import { RCLONE, RCLONE_BLOCKS } from '#lib/pages/rclone.js';
import { S3, S3_BLOCKS } from '#lib/pages/s3.js';
import { SUPPORT, SUPPORT_BLOCKS } from '#lib/pages/support.js';
import { WEBDAV, WEBDAV_BLOCKS } from '#lib/pages/webdav.js';
import { SIGNUP_OPEN, SITE, pageTitle } from '#lib/site.js';
import { supportPath } from '../../../../packages/billing-policy/seller.js';

export type PageKind = 'home' | 'page' | 'docs' | 'legal';
export type LlmsSection = 'Docs' | 'Product' | 'Optional';

export interface PageMetadata {
	path: string;
	/** Short name for breadcrumbs and llms.txt. */
	name: string;
	/** Full document title. */
	title: string;
	description: string;
	/** Last content change (sitemap lastmod, structured data dateModified). */
	updated: string;
	kind: PageKind;
	/** Path of the parent page in the breadcrumb trail (home is implied). */
	parent?: string;
	/** Where the page goes in llms.txt, with a one-line note. */
	llms: { section: LlmsSection; note: string };
}

export interface PageEntry extends PageMetadata {
	/** The page as a complete Markdown document. */
	markdown: () => string;
}

export const PAGES: PageEntry[] = [
	{
		path: '/',
		name: 'Home',
		title: HOME.title,
		description: HOME.description,
		updated: '2026-11-21',
		kind: 'home',
		llms: { section: 'Product', note: 'what Kofra is, features, and S3 settings' },
		markdown: homeMarkdown
	},
	{
		path: '/pricing',
		name: 'Pricing',
		title: pageTitle(PRICING.heading),
		description: PRICING.description,
		updated: '2026-12-04',
		kind: 'page',
		llms: {
			section: 'Product',
			note: `pay-as-you-go plans and planned ${FOUNDING_BLOCKS.heading}`
		},
		markdown: pricingMarkdown
	},
	{
		path: '/calculator',
		name: CALCULATOR.label,
		title: pageTitle(CALCULATOR.heading),
		description: CALCULATOR.description,
		updated: '2026-12-04',
		kind: 'page',
		parent: '/pricing',
		llms: {
			section: 'Product',
			note: 'monthly storage and download estimates, plus migration commands'
		},
		markdown: calculatorMarkdown
	},
	{
		path: BENCHMARKS.path,
		name: BENCHMARKS.label,
		title: pageTitle('Storage benchmarks'),
		description: BENCHMARKS.description,
		updated: '2026-12-04',
		kind: 'page',
		llms: { section: 'Product', note: 'measured S3 performance, recovery and Riaklo Mail' },
		markdown: () => prose(BENCHMARKS.heading, BENCHMARKS.lead, BENCHMARKS_BLOCKS)
	},
	{
		path: '/docs',
		name: 'Documentation',
		title: pageTitle(DOCS.heading),
		description: DOCS.description,
		updated: '2026-12-04',
		kind: 'docs',
		llms: {
			section: 'Docs',
			note: 'connection settings, recommended upload settings, and quick-starts for restic, Cyberduck and SDKs'
		},
		markdown: () => prose(DOCS.heading, DOCS.lead, DOCS_BLOCKS)
	},
	{
		path: SWITCH_TO_KOFRA.href,
		name: MIGRATION.heading,
		title: pageTitle(MIGRATION.heading),
		description: MIGRATION.description,
		updated: '2026-12-04',
		kind: 'docs',
		parent: '/docs',
		llms: { section: 'Docs', note: 'provider guides, rclone commands, verification and cutover' },
		markdown: () => prose(MIGRATION.heading, MIGRATION.lead, MIGRATION_BLOCKS)
	},
	...MIGRATION_PROVIDERS.map((provider): PageEntry => {
		const guide = migrationGuide(provider);
		return {
			path: migrationPath(provider.slug),
			name: provider.name,
			title: pageTitle(guide.heading),
			description: guide.description,
			updated: '2026-12-04',
			kind: 'docs',
			parent: SWITCH_TO_KOFRA.href,
			llms: { section: 'Docs', note: `copy, verify and cut over from ${provider.name}` },
			markdown: () => prose(guide.heading, guide.lead, guide.blocks)
		};
	}),
	{
		path: '/docs/api',
		name: 'Management API',
		title: pageTitle(API_DOCS.heading),
		description: API_DOCS.description,
		updated: '2026-12-01',
		kind: 'docs',
		parent: '/docs',
		llms: {
			section: 'Docs',
			note: 'bearer tokens, scope verification, buckets, S3 access keys, and usage'
		},
		markdown: () => prose(API_DOCS.heading, API_DOCS.lead, API_DOCS_BLOCKS)
	},
	{
		path: '/docs/aws-cli',
		name: 'aws-cli',
		title: pageTitle(AWS_CLI.heading),
		description: AWS_CLI.description,
		updated: '2026-11-21',
		kind: 'docs',
		parent: '/docs',
		llms: {
			section: 'Docs',
			note: 'aws-cli profile with the recommended upload settings, commands, large files, errors'
		},
		markdown: () => prose(AWS_CLI.heading, AWS_CLI.lead, AWS_CLI_BLOCKS)
	},
	{
		path: '/docs/rclone',
		name: 'rclone',
		title: pageTitle(RCLONE.heading),
		description: RCLONE.description,
		updated: '2026-12-04',
		kind: 'docs',
		parent: '/docs',
		llms: {
			section: 'Docs',
			note: 'rclone remote with the recommended upload settings, copy, sync, mount, migration'
		},
		markdown: () => prose(RCLONE.heading, RCLONE.lead, RCLONE_BLOCKS)
	},
	{
		path: '/docs/webdav',
		name: 'WebDAV',
		title: pageTitle(WEBDAV.heading),
		description: WEBDAV.description,
		updated: '2026-11-21',
		kind: 'docs',
		parent: '/docs',
		llms: { section: 'Docs', note: 'WebDAV settings, clients and limits (coming soon)' },
		markdown: () => prose(WEBDAV.heading, WEBDAV.lead, WEBDAV_BLOCKS)
	},
	{
		path: '/docs/s3-compatibility',
		name: 'S3 compatibility',
		title: pageTitle(S3.heading),
		description: S3.description,
		updated: '2026-11-21',
		kind: 'docs',
		parent: '/docs',
		llms: { section: 'Docs', note: 'supported S3 operations, limits and error codes' },
		markdown: () => prose(S3.heading, S3.lead, S3_BLOCKS)
	},
	{
		path: '/faq',
		name: 'Questions and answers',
		title: pageTitle(FAQ_PAGE.heading),
		description: FAQ_PAGE.description,
		updated: '2026-11-21',
		kind: 'page',
		llms: { section: 'Product', note: 'short answers about tools, billing and data' },
		markdown: faqMarkdown
	},
	{
		path: supportPath,
		name: SUPPORT.heading,
		title: pageTitle(SUPPORT.heading),
		description: SUPPORT.description,
		updated: '2026-12-01',
		kind: 'page',
		llms: { section: 'Product', note: 'contact Kofra support' },
		markdown: () => prose(SUPPORT.heading, SUPPORT.lead, SUPPORT_BLOCKS)
	},
	{
		path: '/security',
		name: 'Security',
		title: pageTitle(SECURITY_PAGE.heading),
		description: SECURITY_PAGE.description,
		updated: '2026-11-19',
		kind: 'page',
		llms: { section: 'Product', note: 'encryption, integrity checks and access control' },
		markdown: securityMarkdown
	},
	{
		path: '/early-access',
		name: EARLY.heading,
		title: pageTitle(EARLY.heading),
		description: EARLY.description,
		updated: '2026-11-21',
		kind: 'page',
		llms: {
			section: 'Optional',
			note: SIGNUP_OPEN ? 'how to create an account' : 'sign-up status'
		},
		markdown: () => prose(EARLY.heading, EARLY.lead, EARLY_BLOCKS)
	},
	{
		path: '/licences',
		name: 'Licences',
		title: pageTitle(LICENCES.heading),
		description: LICENCES.description,
		updated: '2026-11-19',
		kind: 'page',
		llms: { section: 'Optional', note: 'open-source fonts and icons used on the site' },
		markdown: () => licencesMarkdown(LICENCE_WORKS)
	}
];

export function legalMetadata(
	document: Pick<(typeof LEGAL_DOCUMENTS)[number], 'slug' | 'heading' | 'description'>,
	updated: string
): PageMetadata {
	return {
		path: `/legal/${document.slug}`,
		name: document.heading,
		title: pageTitle(document.heading),
		description: document.description,
		updated,
		kind: 'legal',
		llms: { section: 'Optional', note: document.description }
	};
}

export function legalPages(config: LegalConfig | null): PageEntry[] {
	if (!config) return [];
	return LEGAL_DOCUMENTS.map((document) => {
		const page = legalDocument(document.slug, config)!;
		return {
			...legalMetadata(page, config.LEGAL_EFFECTIVE_DATE),
			markdown: () => prose(page.heading, page.lead, page.blocks)
		};
	});
}

const BY_PATH = new Map(PAGES.map((p) => [p.path, p]));

/** The entry for a URL path (trailing slash ignored), or undefined for unknown paths. */
export function pageFor(path: string): PageEntry | undefined {
	const p = path.length > 1 ? path.replace(/\/+$/, '') : path;
	return BY_PATH.get(p || '/');
}

/** URL path of a page's Markdown twin: "/" -> "/index.md", "/docs" -> "/docs.md". */
export const twinPath = (path: string) => (path === '/' ? '/index.md' : `${path}.md`);

/** Absolute canonical URL of a page. */
export const canonical = (path: string) => `${SITE.origin}${path === '/' ? '/' : path}`;

/** Markdown twin with a short provenance header, as served at twinPath(). */
export function twinDocument(entry: PageEntry): string {
	const body = entry.markdown();
	const note = `<!-- ${SITE.name}: ${canonical(entry.path)} (Markdown version of this page, updated ${entry.updated}) -->`;
	return `${note}\n\n${body}`;
}

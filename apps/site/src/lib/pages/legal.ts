import { parseInline, type Block } from '#lib/blocks.js';
import {
	legalMarker,
	type LegalConfig
} from '../../../../../packages/billing-policy/legal-config.js';
import billingTerms from '../../../../../packages/billing-policy/terms.json';
import seller from '../../../../../packages/billing-policy/seller-defaults.json';

const BILLING_BLOCKS: Block[] = [
	{ type: 'h3', id: 'billing', text: 'Billing Terms' },
	{ type: 'ol', items: billingTerms.map(({ title, text }) => `**${title}** ${text}`) }
];

export const TERMS = {
	heading: 'Kofra Terms of Service',
	lead: 'Effective {LEGAL_EFFECTIVE_DATE}',
	description: 'The agreement for using Kofra cloud object storage.'
};

export const TERMS_BLOCKS: Block[] = [
	{
		type: 'h2',
		text: '1. Who we are and this agreement'
	},
	{
		type: 'p',
		text: 'Kofra is provided by {SELLER_LEGAL_NAME}, a Texas limited liability company, {SELLER_ADDRESS} ("Kofra", "we"). Contact: {SUPPORT_EMAIL}. These Terms, the Billing Terms (§6), our [Privacy Policy](/legal/privacy) and, for business customers, the [Data Processing Agreement](/legal/dpa) are the whole agreement between you and us. You accept them when you create an account or pay. If you accept for a company, you confirm you may bind it, and "you" means the company.'
	},
	{
		type: 'h2',
		text: '2. The service'
	},
	{
		type: 'p',
		text: 'Kofra is cloud object storage that you use through an S3-compatible API, the console and related tools. Features, limits and prices of each plan are on the [pricing page](/pricing) and in the [documentation](/docs). Kofra has no free plan: every account needs a paid plan before uploading. We may improve or change features; if we end or materially reduce the service, Billing Terms point 5 applies.'
	},
	{
		type: 'h2',
		text: '3. Your account'
	},
	{
		type: 'p',
		text: 'You must be 18 or over, give accurate details and keep your password, passkeys and access keys secret. You are responsible for everything done with your account and keys, including by team members you invite. Tell us at once at {SUPPORT_EMAIL} if you think your account or keys are compromised. One person or business may hold several accounts only if each pays for its own plan.'
	},
	{
		type: 'h2',
		text: '4. Your data'
	},
	{
		type: 'p',
		text: "You keep all rights in what you store. You give Kofra only the permission needed to store, copy, encrypt, transmit, back up and delete it to provide the service to you. We do not access your files' contents except to provide the service, to fix a problem you ask us to look at, or when the law requires. **Keep your own copy of anything important:** we work hard to keep your data safe and durable, but no storage service can promise it will never lose data."
	},
	{
		type: 'h2',
		text: '5. Acceptable use'
	},
	{
		type: 'p',
		text: 'You must not use Kofra to:'
	},
	{
		type: 'ul',
		items: [
			'store or share content that is illegal where you or we are, including child sexual abuse material (which we report to the authorities), or content that infringes copyright or other rights;',
			'distribute malware, run phishing, spam or fraud, or host stolen data;',
			"attack, probe or overload Kofra or anyone else, get around limits or billing, or access other customers' data;",
			'break export-control or sanctions laws, or use Kofra if you are in, or owned by someone in, a sanctioned country or list;',
			'resell Kofra as a bare storage service under another name without our written agreement.'
		]
	},
	{
		type: 'p',
		text: '**Notices and takedowns.** Report content that breaks these rules or infringes your rights to {SUPPORT_EMAIL} (copyright: our designated agent, {DMCA_AGENT}). We may remove or block access to it and will tell the customer. We end the accounts of repeat infringers.'
	},
	{
		type: 'h2',
		text: '6. Prices, billing, cancellation and refunds'
	},
	{
		type: 'p',
		text: 'Prices are on the pricing page, in US dollars, per decimal terabyte-month (1 TB = 1,000 GB). The **Billing Terms** below (cancel any time, usage charges, annual blocks, 14-day money-back and EU/UK withdrawal right, ending the service, failed payments, your data after your plan ends, price changes, taxes, refunds) are part of these Terms. If they and these Terms differ, the Billing Terms win.'
	},
	...BILLING_BLOCKS,
	{
		type: 'h2',
		text: '7. Suspension and ending'
	},
	{
		type: 'p',
		text: 'You can close your account any time in the console. We may suspend or close an account, after notice where reasonable, if it breaks §5, puts the service or others at risk, or stays unpaid as the Billing Terms describe; for serious or illegal abuse we may act at once. After an account ends, Billing Terms point 7 decides what happens to your data. Sections 4, 8, 9, 10 and 12 continue after the end.'
	},
	{
		type: 'h2',
		text: '8. Warranties'
	},
	{
		type: 'p',
		text: 'We provide Kofra with reasonable skill and care. Apart from that, and to the extent the law allows, Kofra is provided "as is" and "as available", without other warranties, such as that it will be uninterrupted or error-free. There is no uptime commitment (SLA) unless we agree one in writing.'
	},
	{
		type: 'h2',
		text: '9. Liability'
	},
	{
		type: 'p',
		text: 'Nothing in these Terms limits liability that the law does not allow to be limited (for example for death or injury caused by negligence, fraud, or wilful misconduct). Otherwise:'
	},
	{
		type: 'ul',
		items: [
			'Neither side is liable for indirect or consequential loss, or lost profits, revenue, business or goodwill.',
			'Our total liability for all claims in any 12 months is limited to the fees you paid us in those 12 months.',
			'For lost or damaged data, our liability is limited to making reasonable efforts to restore it from our backups, plus the cap above.'
		]
	},
	{
		type: 'p',
		text: '**If you are a consumer in the EU or UK**, you keep every right your local consumer law gives you, and these limits apply only as far as that law allows; we are responsible for foreseeable loss caused by our breach.'
	},
	{
		type: 'h2',
		text: '10. Your responsibility to us (business customers)'
	},
	{
		type: 'p',
		text: 'If you use Kofra for a business, you will cover our reasonable costs and losses from claims by others that arise from content you store or your breach of §5.'
	},
	{
		type: 'h2',
		text: '11. Changes to these Terms'
	},
	{
		type: 'p',
		text: "We email you at least 30 days before a change that affects you takes effect. If you don't agree, you can cancel before then and the Billing Terms refund rules apply. Price changes follow Billing Terms point 8."
	},
	{
		type: 'h2',
		text: '12. Law and disputes'
	},
	{
		type: 'p',
		text: "These Terms are governed by the laws of {SELLER_JURISDICTION} and applicable United States federal law, without regard to conflict-of-law rules. Disputes go to {SELLER_VENUE}, and both sides accept those courts' jurisdiction. If you are a consumer, you also keep the protection of the mandatory laws of the country where you live and may bring a claim in your local courts. Please contact {SUPPORT_EMAIL} first; most problems can be fixed quickly."
	},
	{
		type: 'h2',
		text: '13. General'
	},
	{
		type: 'p',
		text: 'Neither side is responsible for delays caused by events beyond its reasonable control. You may not transfer this agreement without our consent; we may transfer it to a company that takes over Kofra, and we will tell you. If part of these Terms is invalid, the rest still applies. Not enforcing a right is not giving it up.'
	},
	{
		type: 'p',
		text: '**Notices.** We send notices to the email address on your account. Send notices to us at {SUPPORT_EMAIL}; formal legal notices (such as legal process) go by mail to {SELLER_LEGAL_NAME}, {SELLER_ADDRESS}.'
	}
];

export const PRIVACY = {
	heading: 'Kofra Privacy Policy',
	lead: 'Effective {LEGAL_EFFECTIVE_DATE}',
	description: 'How Kofra processes personal data and how you can exercise your rights.'
};

const WEB_ANALYTICS_RETENTION =
	'Cloudflare keeps the full measurements for 7 days. After that, it keeps a sample, typically about 10% of the measurements, that we can see for up to 6 months.';

const WEB_ANALYTICS_BLOCKS: Block[] = [
	{
		type: 'p',
		text: 'When Cloudflare Web Analytics (Real User Monitoring) is enabled on the Kofra website and console, including signed-in pages, a script in your browser measures visits, page load speed, responsiveness and layout stability. We use these measurements to see how the site is used, find performance problems and improve the site.'
	},
	{
		type: 'p',
		text: 'Cloudflare receives the page address and referring page, when available, along with performance timings, browser, operating system, device type and country. Reports can include details about which page elements were slow or shifted during loading. Web Analytics does not log query strings. In the console, the page address can include the name of the bucket you are viewing. Avoid putting personal information in bucket names.'
	},
	{
		type: 'p',
		text: `Cloudflare Web Analytics uses no cookies or browser storage, does not store your IP address in Web Analytics and does not track you across websites. ${WEB_ANALYTICS_RETENTION}`
	}
];

const WEBSITE_PRIVACY_NOTICE = {
	slug: 'privacy',
	heading: 'Kofra website privacy notice',
	lead: 'This notice describes how Kofra measures visits and performance on its website and console.',
	description: 'How Kofra uses Cloudflare Web Analytics to measure website visits and performance.',
	updated: '2026-12-04',
	blocks: [
		...WEB_ANALYTICS_BLOCKS,
		{
			type: 'p',
			text: 'We rely on our legitimate interest in keeping the site working and fast. Cloudflare processes these measurements for us as our service provider and may do so in the United States under its data-transfer safeguards. You can object at any time by contacting us or by blocking `static.cloudflareinsights.com` in your browser. The site works without the analytics script. You may also complain to your local data protection authority.'
		},
		{
			type: 'p',
			text: `For privacy questions about website measurement, contact ${seller.SELLER_LEGAL_NAME} at [${seller.SUPPORT_EMAIL}](mailto:${seller.SUPPORT_EMAIL}).`
		}
	] satisfies Block[]
} as const;

export const PRIVACY_BLOCKS: Block[] = [
	{
		type: 'h2',
		text: '1. Who we are'
	},
	{
		type: 'p',
		text: 'Kofra is run by {SELLER_LEGAL_NAME}, a Texas limited liability company, {SELLER_ADDRESS} ("Kofra", "we"). We are responsible (the "controller") for the personal data described here. Privacy questions and requests: {PRIVACY_EMAIL}.'
	},
	{
		type: 'h2',
		text: '2. Two kinds of data'
	},
	{
		type: 'ul',
		items: [
			'**Your account data** — who you are as our customer, how you pay, how you use the service. We decide how this is used, and this policy explains it.',
			"**The files you store** — we process these only on your instructions, to provide the service. If your files contain other people's personal data, you are responsible for it, and for business customers our [Data Processing Agreement](/legal/dpa) applies. We do not look at, scan, analyse, sell or use the contents of your files for anything else, and we never use them to train AI models."
		]
	},
	{
		type: 'h2',
		text: '3. What we collect'
	},
	{
		type: 'ul',
		items: [
			'**Account:** email address, password (stored only as an Argon2id hash), passkeys and two-step codes you set up, workspace names, team members you invite and their roles, and the access keys you create.',
			'**Billing:** our payment provider, Stripe, collects your card or payment details; we never see the full card number. We keep your billing name and address, tax ID if you give one, plan, invoices, payments, refunds, and your consent to automatic renewal.',
			'**Usage:** how much you store, how many requests you make and how much you download each day, per workspace and bucket. We use this to bill you and run the service.',
			'**Security records:** sign-ins, failed sign-ins, password, passkey and key changes, and administrative actions, with the IP address and browser (user agent) involved.',
			'**Service logs:** for each request to our website, console and storage API: the address or operation, response, timings, the Cloudflare data center, browser and device details, error details and a request reference code. For storage API requests, bucket names appear only in a hashed form. These logs never contain passwords, secret keys, signed-link signatures or file contents.',
			'**Messages:** what you send us by email or support, and the service emails we send you (receipts, renewal and deletion warnings, security alerts).',
			'**Early access list** (only if open): your email address and your consent, until you leave the list.'
		]
	},
	{
		type: 'p',
		text: 'Our hosting provider, Cloudflare, processes your IP address and request details to deliver pages, protect the service and find and fix errors. These logs, which can include a request reference code, are kept for up to 7 days.'
	},
	{
		type: 'p',
		text: 'We do not use advertising trackers or sell or "share" personal data for advertising. The website sets no cookies; the console uses only the cookies needed to keep you signed in and secure. Your light/dark theme choice stays in your browser.'
	},
	{ type: 'h3', id: 'website-measurement', text: 'Website measurement' },
	...WEB_ANALYTICS_BLOCKS,
	{
		type: 'h2',
		text: '4. Why we use it, and our legal basis'
	},
	{
		type: 'table',
		caption: '4. Why we use it, and our legal basis',
		head: ['Use', 'Legal basis (EU/UK)'],
		rows: [
			['Providing your account, storage and support', 'Contract'],
			['Billing, invoices, tax and accounting', 'Contract; legal obligation'],
			[
				'Keeping the service and accounts secure, preventing fraud and abuse',
				'Legitimate interests (keeping Kofra and its customers safe)'
			],
			[
				'Finding and fixing errors, measuring and improving speed and reliability, planning capacity and cost',
				'Legitimate interests (running a reliable service)'
			],
			[
				'Service emails (receipts, renewals, price changes, deletion warnings, security alerts)',
				'Contract; legal obligation'
			],
			['Product news by email', 'Your consent (unsubscribe any time)'],
			['Answering legal requests, enforcing our Terms', 'Legal obligation; legitimate interests']
		]
	},
	{
		type: 'h2',
		text: '5. Who we share it with'
	},
	{
		type: 'p',
		text: 'We never sell personal data. Service providers process it for us under contract and only to run Kofra:'
	},
	{
		type: 'ul',
		items: [
			'**Cloudflare, Inc.** (United States, global network): hosting, computing, primary file storage, logs and website measurement.',
			'**PlanetScale, Inc.** ({DB_REGION}): account database.',
			'**Stripe** (United States / Ireland): payments, tax calculation and fraud checks. Stripe also acts as an independent controller for its own legal duties.',
			'**Our email delivery provider:** sending service emails.',
			"**Encrypted backup storage networks:** independent third-party storage networks keep extra copies of your files so they survive outages. Before a file leaves our systems we encrypt it, with a separate key for each file. The providers never get the keys. They, and anyone else who can reach these networks, see only unreadable encrypted pieces, never file names, account details or contents. These networks copy data between servers around the world and we can't erase copies from them. When you delete a file, we destroy its key, so those copies can never be read again by anyone, including us."
		]
	},
	{
		type: 'p',
		text: 'Names and locations of every provider: email {PRIVACY_EMAIL}. Business customers receive the list under our DPA. We also disclose data when the law requires it (a valid court order or similar) or to protect people from serious harm; where allowed, we tell you first.'
	},
	{
		type: 'h2',
		text: '6. International transfers'
	},
	{
		type: 'p',
		text: "We are based in {SELLER_JURISDICTION} and some providers are in the United States and elsewhere. For personal data from the EEA, UK or Switzerland we rely on adequacy decisions (including the EU–US Data Privacy Framework and its UK and Swiss extensions where the provider is certified) or the European Commission's Standard Contractual Clauses (with the UK Addendum). Copies on encrypted backup storage networks are encrypted before they leave our systems, and only Kofra holds the keys."
	},
	{
		type: 'h2',
		text: '7. How long we keep it'
	},
	{
		type: 'table',
		caption: '7. How long we keep it',
		head: ['Data', 'Kept for'],
		rows: [
			[
				'Account data',
				'While your account is open, then 30 days after your plan ends (your download window), then deleted'
			],
			[
				'Your files',
				'Until you delete them, or 30 days after your plan ends; then deleted. Removed from our backups within {BACKUP_PURGE_DAYS} days. Copies on encrypted backup networks become permanently unreadable within {KEY_ERASURE_DAYS} days, when we destroy their keys'
			],
			[
				'Billing records, invoices, usage records used for billing',
				'7 years after the year of the transaction (tax and accounting law; longer only where a tax authority requires)'
			],
			[
				'Automatic-renewal consent and terms acceptance records',
				'Account life + 3 years (proof in a dispute)'
			],
			[
				'Security records',
				'400 days. The IP address and browser in them are cleared after 12 months. A deleted record can stay up to 30 more days in database backups'
			],
			['Service logs', '7 days'],
			['Website measurement', WEB_ANALYTICS_RETENTION],
			['Support emails', '3 years after the conversation ends'],
			[
				'Totals with no link to any person (for example storage per day across all customers)',
				'Indefinitely'
			]
		]
	},
	{
		type: 'p',
		text: 'We may keep data longer only where the law requires it or to deal with a legal claim, and only for that.'
	},
	{
		type: 'h2',
		text: '8. Security'
	},
	{
		type: 'p',
		text: 'Encryption in transit (TLS) and at rest, a separate key for each stored object, Argon2id password hashing, passkeys and two-step sign-in, least-privilege staff access, security logging, and tested backups. No system is perfectly secure; if a breach puts you at risk we will tell you and the authorities as the law requires.'
	},
	{
		type: 'h2',
		text: '9. Your rights'
	},
	{
		type: 'p',
		text: 'Wherever you live, you can ask us to **access, correct, export or delete** your personal data, and to stop product emails. In the EU, EEA, UK and Switzerland you can also **object** to uses based on legitimate interests, **restrict** use, **withdraw consent** at any time, and **complain** to your data protection authority. US state residents (for example California, Colorado, Virginia) have the rights their state gives, including to know, delete, correct and opt out of sale, sharing or targeted advertising (we do none of those, and we honour Global Privacy Control signals). We will not treat you differently for using your rights.'
	},
	{
		type: 'p',
		text: "Most of this you can do yourself in the console (download your data, delete files, close your account). Otherwise email {PRIVACY_EMAIL}. We answer within one month (45 days for US state requests) and may need to confirm it's you. Someone acting for you needs your written permission."
	},
	{
		type: 'p',
		text: 'For files you store on behalf of others: we pass requests to the customer who controls them.'
	},
	{
		type: 'h2',
		text: '10. Age'
	},
	{
		type: 'p',
		text: 'Kofra is for people aged 18 or over and businesses. We do not knowingly collect data from anyone under 16; if we learn we have, we delete it.'
	},
	{
		type: 'h2',
		text: '11. Changes'
	},
	{
		type: 'p',
		text: 'We will post every change here with a new effective date. If a change matters to you (for example a new use of your data or a longer retention period), we email account holders at least 30 days before it takes effect. A longer retention period applies only to data collected after the change.'
	}
];

export const DPA = {
	heading: 'Kofra Data Processing Agreement',
	lead: 'Effective {LEGAL_EFFECTIVE_DATE}',
	description: 'The agreement for processing data stored by business customers.'
};

export const DPA_BLOCKS: Block[] = [
	{
		type: 'p',
		text: 'This DPA is between {SELLER_LEGAL_NAME}, a Texas limited liability company, {SELLER_ADDRESS}, which provides Kofra ("Kofra"), and every customer that stores personal data as a business or organisation ("Customer"). It forms part of the Terms. No signature is needed; a countersigned copy is available on request from {PRIVACY_EMAIL}. It meets Art. 28 GDPR, the UK GDPR, the Swiss FADP and US state privacy laws (CCPA "service provider" and similar).'
	},
	{
		type: 'h2',
		text: '1. Roles and scope'
	},
	{
		type: 'p',
		text: 'Customer is the controller (or a processor for its own customers) of personal data in the files and objects it stores ("Customer Data"). Kofra is its processor (or sub-processor). Kofra\'s own account, billing and security data about Customer\'s users is covered by the Privacy Policy, not this DPA.'
	},
	{
		type: 'h2',
		text: '2. Instructions'
	},
	{
		type: 'p',
		text: "Kofra processes Customer Data only on Customer's documented instructions — these Terms, this DPA, and Customer's use and configuration of the service — unless the law requires otherwise (Kofra will tell Customer first unless the law forbids it). Kofra tells Customer if it thinks an instruction breaks data protection law. Kofra does not sell or share Customer Data, use it for its own purposes, combine it with other data, or use it to train AI models."
	},
	{
		type: 'h2',
		text: '3. Confidentiality'
	},
	{
		type: 'p',
		text: "Everyone at Kofra who can access Customer Data is bound by confidentiality. Access to contents happens only to provide the service, at Customer's request, or as the law requires."
	},
	{
		type: 'h2',
		text: '4. Security'
	},
	{
		type: 'p',
		text: 'Kofra keeps the measures in Annex 2 and may improve them, but will not lower the overall level of protection.'
	},
	{
		type: 'h2',
		text: '5. Sub-processors'
	},
	{
		type: 'ul',
		items: [
			"Customer gives general authorisation for the sub-processors on Kofra's Sub-processor List (Annex 3). The list is Kofra confidential information, available in the console or on request; Customer may share it with its auditors, its regulators and the people whose data it holds where the law requires.",
			"Kofra gives at least 30 days' email notice before adding or replacing a sub-processor. Customer may object on reasonable data protection grounds within that time. If the objection isn't resolved, Customer may end the affected service and receives a pro-rata refund of prepaid fees.",
			'Kofra binds each sub-processor to data protection terms at least as protective as this DPA and remains responsible for it.',
			'Encrypted backup storage networks (Annex 3, category d) receive only data Kofra has encrypted within its own systems, with a separate key per object that only Kofra holds. These networks automatically copy that encrypted data to server operators worldwide; neither Kofra nor its sub-processors has a contract with those operators, and the copies cannot be erased. Kofra deletes Customer Data from those networks by destroying its keys, which makes every copy permanently unreadable (§9).'
		]
	},
	{
		type: 'h2',
		text: '6. International transfers'
	},
	{
		type: 'p',
		text: 'Where Customer Data from the EEA, UK or Switzerland is transferred to a country without an adequacy decision, the parties agree to the EU Standard Contractual Clauses (Commission Decision 2021/914): Module 2 (controller to processor) and Module 3 (processor to processor), with: clause 7 docking clause included; clause 9 option 2 (general authorisation, 30 days\' notice); clause 11 optional language omitted; clauses 17 and 18 — Irish law and Irish courts. For UK transfers the UK International Data Transfer Addendum applies; for Swiss transfers the SCCs apply with the FDPIC as competent authority and "Member State" read to include Switzerland. Annexes 1–3 of this DPA complete the SCC annexes. The SCCs win over this DPA if they conflict.'
	},
	{
		type: 'h2',
		text: "7. Help with people's rights and compliance"
	},
	{
		type: 'p',
		text: "Kofra gives Customer tools in the service to find, export, correct and delete stored data, and otherwise helps with reasonable requests from people about their data, and with Customer's impact assessments and consultations with authorities, as far as Kofra can given the nature of the processing. Requests Kofra receives directly are passed to Customer."
	},
	{
		type: 'h2',
		text: '8. Personal data breaches'
	},
	{
		type: 'p',
		text: 'Kofra tells Customer without undue delay, and in any case within 48 hours after becoming aware of a breach affecting Customer Data, with what is known (what happened, data and people affected, likely consequences, measures taken), and keeps Customer updated. Notice is not an admission of fault.'
	},
	{
		type: 'h2',
		text: '9. Deletion and return'
	},
	{
		type: 'p',
		text: 'During the subscription Customer can download and delete its data at any time. After the plan ends, Customer has 30 days to download it; Kofra then deletes Customer Data from live systems, removes it from backups within {BACKUP_PURGE_DAYS} days, and destroys the keys of copies on encrypted backup networks within {KEY_ERASURE_DAYS} days, except where the law requires Kofra to keep it. On request Kofra confirms deletion in writing.'
	},
	{
		type: 'h2',
		text: '10. Audits'
	},
	{
		type: 'p',
		text: "Kofra makes available the information needed to show compliance with this DPA: on request, its security summary and answers to reasonable security questionnaires (once a year, or after a breach). If that isn't enough, or a regulator requires it, Customer (or an independent auditor bound by confidentiality) may audit once a year with 30 days' notice, during business hours, at Customer's cost, without access to other customers' data."
	},
	{
		type: 'h2',
		text: '11. Liability and order of precedence'
	},
	{
		type: 'p',
		text: "Liability under this DPA is subject to the Terms' liability section, except where the law or the SCCs do not allow it. Order of precedence: SCCs, then this DPA, then the Terms."
	},
	{
		type: 'h2',
		text: '12. Term'
	},
	{
		type: 'p',
		text: 'This DPA lasts as long as Kofra processes Customer Data.'
	},
	{
		type: 'h2',
		text: 'Annex 1 — Details of processing'
	},
	{
		type: 'ul',
		items: [
			'**Parties:** Customer (data exporter, controller or processor), contact as in its account. Kofra, {SELLER_LEGAL_NAME}, {SELLER_ADDRESS}, {PRIVACY_EMAIL} (data importer, processor).',
			'**Subject matter and nature:** storing, encrypting, replicating, backing up, serving and deleting objects Customer uploads; automated processing only, no human review of contents.',
			'**Purpose:** providing the Kofra storage service to Customer.',
			'**Duration:** the subscription plus the deletion periods in §9.',
			"**People:** whoever Customer's stored files concern (decided by Customer).",
			'**Personal data:** whatever Customer stores (decided by Customer). Customer must not store special-category data or criminal-record data unless it has its own lawful basis and considers Annex 2 adequate.',
			'**Frequency:** continuous.',
			"**Competent supervisory authority:** as SCC clause 13 decides from Customer's establishment."
		]
	},
	{
		type: 'h2',
		text: 'Annex 2 — Security measures'
	},
	{
		type: 'p',
		text: 'TLS in transit; encryption at rest with a separate key per object; keys never given to backup networks; Argon2id password hashing, passkeys and two-step sign-in for console users; scoped access keys; least-privilege, logged staff access; network protection and rate limiting through Cloudflare; integrity checksums on uploads; security event logging (400 days); service logs 7 days without secrets or contents; tested backups; dependency and code scanning in CI; documented breach response; deletion by key destruction.'
	},
	{
		type: 'h2',
		text: 'Annex 3 — Sub-processors (categories; full list with names and locations in the console or on request)'
	},
	{
		type: 'table',
		caption:
			'Annex 3 — Sub-processors (categories; full list with names and locations in the console or on request)',
		head: ['Category', 'Purpose', 'Location'],
		rows: [
			[
				'(a) Hosting, computing and primary storage — Cloudflare, Inc.',
				'Run the service, store objects',
				'United States and worldwide network'
			],
			['(b) Account database — PlanetScale, Inc.', 'Object index and metadata', '{DB_REGION}'],
			['(c) Payments — Stripe', 'Billing (no Customer Data)', 'United States / Ireland'],
			[
				'(d) Encrypted backup storage networks',
				'Extra encrypted copies for durability',
				'Worldwide'
			]
		]
	}
];

export const LEGAL_DOCUMENTS = [
	{ slug: 'terms', ...TERMS, blocks: TERMS_BLOCKS },
	{ slug: 'privacy', ...PRIVACY, blocks: PRIVACY_BLOCKS },
	{ slug: 'dpa', ...DPA, blocks: DPA_BLOCKS }
] as const;

export function legalDocument(slug: string, config: LegalConfig | null) {
	if (!config) return slug === 'privacy' ? WEBSITE_PRIVACY_NOTICE : undefined;

	const document = LEGAL_DOCUMENTS.find((item) => item.slug === slug);
	if (!document) return undefined;

	const fill = (text: string) => {
		const value = text.replace(/\{([A-Z_]+)\}/g, (token, key: string) =>
			Object.hasOwn(config, key) ? config[key as keyof LegalConfig] : token
		);
		if (
			parseInline(value).some(
				(part) => legalMarker.test(part.v) || (part.t === 'link' && legalMarker.test(part.href))
			)
		)
			throw new Error('Unresolved legal document marker');
		return value;
	};

	const blocks = document.blocks.map((block): Block => {
		switch (block.type) {
			case 'p':
			case 'h2':
			case 'h3':
				return { ...block, text: fill(block.text) };
			case 'ul':
			case 'ol':
				return { ...block, items: block.items.map(fill) };
			case 'table':
				return {
					...block,
					caption: fill(block.caption),
					head: block.head.map(fill),
					rows: block.rows.map((row) => row.map(fill))
				};
			default:
				throw new Error('Unsupported legal document block');
		}
	});

	return {
		...document,
		updated: config.LEGAL_EFFECTIVE_DATE,
		heading: fill(document.heading),
		lead: fill(document.lead),
		description: fill(document.description),
		blocks
	};
}

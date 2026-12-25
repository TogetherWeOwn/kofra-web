import {
	ChartColumn,
	Database,
	KeyRound,
	KeySquare,
	LayoutDashboard,
	ReceiptText,
	Rocket,
	Settings
} from '#lib/icons.js';
import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';
import type { Snippet } from 'svelte';

export interface NavEntry {
	label: string;
	href: ResolvedPathname;
	icon: Snippet;
}

export const NAV: NavEntry[] = [
	{ label: 'Overview', href: resolve('/(app)'), icon: LayoutDashboard },
	{ label: 'Get started', href: resolve('/(app)/start'), icon: Rocket },
	{ label: 'Buckets', href: resolve('/(app)/buckets'), icon: Database },
	{ label: 'Access keys', href: resolve('/(app)/keys'), icon: KeyRound },
	{ label: 'API tokens', href: resolve('/(app)/tokens'), icon: KeySquare },
	{ label: 'Usage', href: resolve('/(app)/usage'), icon: ChartColumn },
	{ label: 'Billing', href: resolve('/(app)/billing'), icon: ReceiptText },
	{ label: 'Settings', href: resolve('/(app)/settings'), icon: Settings }
];

export function currentEntry(path: string): NavEntry | undefined {
	if (path === '/') return NAV[0];
	return NAV.slice(1).find((e) => path === e.href || path.startsWith(`${e.href}/`));
}

export interface Crumb {
	label: string;
	href?: ResolvedPathname;
}

export const DOCS_URL = 'https://kofra.app/docs';
export const LICENCES_URL = 'https://kofra.app/licences';

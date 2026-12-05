// The Lucide icons the console draws, as data for Icon.svelte: Lucide's own components add a
// wrapper and a configurable renderer per icon to the browser bundle. Copied from @lucide/svelte
// (ISC licence); icons.spec.ts fails when the installed package draws any of them differently.

/** An icon's shapes: SVG element names and their attributes, drawn in a 24 by 24 box. */
export type IconNode = [tag: string, attrs: Record<string, string>][];

export const BookOpen: IconNode = [
	['path', { d: 'M12 5v16' }],
	[
		'path',
		{
			d: 'M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z'
		}
	]
];
export const ChartColumn: IconNode = [
	['path', { d: 'M3 3v16a2 2 0 0 0 2 2h16' }],
	['path', { d: 'M18 17V9' }],
	['path', { d: 'M13 17V5' }],
	['path', { d: 'M8 17v-3' }]
];
export const CircleAlert: IconNode = [
	['circle', { cx: '12', cy: '12', r: '10' }],
	['line', { x1: '12', x2: '12', y1: '8', y2: '12' }],
	['line', { x1: '12', x2: '12.01', y1: '16', y2: '16' }]
];
export const CircleCheck: IconNode = [
	['circle', { cx: '12', cy: '12', r: '10' }],
	['path', { d: 'm16 9-5.5 5.5L8 12' }]
];
export const Copy: IconNode = [
	['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }],
	['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }]
];
export const CreditCard: IconNode = [
	['rect', { width: '20', height: '14', x: '2', y: '5', rx: '2' }],
	['line', { x1: '2', x2: '22', y1: '10', y2: '10' }],
	['path', { d: 'M6 14h2' }]
];
export const Database: IconNode = [
	['ellipse', { cx: '12', cy: '5', rx: '9', ry: '3' }],
	['path', { d: 'M3 5V19A9 3 0 0 0 21 19V5' }],
	['path', { d: 'M3 12A9 3 0 0 0 21 12' }]
];
export const Download: IconNode = [
	['path', { d: 'M12 15V3' }],
	['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
	['path', { d: 'm7 10 5 5 5-5' }]
];
export const File: IconNode = [
	[
		'path',
		{
			d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z'
		}
	],
	['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }]
];
export const Folder: IconNode = [
	[
		'path',
		{
			d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z'
		}
	]
];
export const Info: IconNode = [
	['circle', { cx: '12', cy: '12', r: '10' }],
	['path', { d: 'M12 16v-4' }],
	['path', { d: 'M12 8h.01' }]
];
export const KeyRound: IconNode = [
	[
		'path',
		{
			d: 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z'
		}
	],
	['circle', { cx: '16.5', cy: '7.5', r: '.5', fill: 'currentColor' }]
];
export const KeySquare: IconNode = [
	[
		'path',
		{
			d: 'M12.4 2.7a2.5 2.5 0 0 1 3.4 0l5.5 5.5a2.5 2.5 0 0 1 0 3.4l-3.7 3.7a2.5 2.5 0 0 1-3.4 0L8.7 9.8a2.5 2.5 0 0 1 0-3.4z'
		}
	],
	['path', { d: 'm14 7 3 3' }],
	[
		'path',
		{
			d: 'm9.4 10.6-6.814 6.814A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814'
		}
	]
];
export const LayoutDashboard: IconNode = [
	['rect', { width: '7', height: '9', x: '3', y: '3', rx: '1' }],
	['rect', { width: '7', height: '5', x: '14', y: '3', rx: '1' }],
	['rect', { width: '7', height: '9', x: '14', y: '12', rx: '1' }],
	['rect', { width: '7', height: '5', x: '3', y: '16', rx: '1' }]
];
export const LogIn: IconNode = [
	['path', { d: 'm10 17 5-5-5-5' }],
	['path', { d: 'M15 12H3' }],
	['path', { d: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4' }]
];
export const LogOut: IconNode = [
	['path', { d: 'm16 17 5-5-5-5' }],
	['path', { d: 'M21 12H9' }],
	['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }]
];
export const Menu: IconNode = [
	['path', { d: 'M4 5h16' }],
	['path', { d: 'M4 12h16' }],
	['path', { d: 'M4 19h16' }]
];
export const Plus: IconNode = [
	['path', { d: 'M5 12h14' }],
	['path', { d: 'M12 5v14' }]
];
export const ReceiptText: IconNode = [
	['path', { d: 'M13 16H8' }],
	['path', { d: 'M14 8H8' }],
	['path', { d: 'M16 12H8' }],
	[
		'path',
		{
			d: 'M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z'
		}
	]
];
export const Rocket: IconNode = [
	['path', { d: 'M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5' }],
	[
		'path',
		{
			d: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09'
		}
	],
	[
		'path',
		{
			d: 'M9 12a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.4 22.4 0 0 1-4 2z'
		}
	],
	['path', { d: 'M9 12H4s.55-3.03 2-4c1.62-1.08 5 .05 5 .05' }]
];
export const Settings: IconNode = [
	[
		'path',
		{
			d: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915'
		}
	],
	['circle', { cx: '12', cy: '12', r: '3' }]
];
export const TriangleAlert: IconNode = [
	['path', { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' }],
	['path', { d: 'M12 9v4' }],
	['path', { d: 'M12 17h.01' }]
];
export const Upload: IconNode = [
	['path', { d: 'M12 3v12' }],
	['path', { d: 'm17 8-5-5-5 5' }],
	['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }]
];
export const X: IconNode = [
	['path', { d: 'M18 6 6 18' }],
	['path', { d: 'm6 6 12 12' }]
];
export const Trash2: IconNode = [
	['path', { d: 'M10 11v6' }],
	['path', { d: 'M14 11v6' }],
	['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }],
	['path', { d: 'M3 6h18' }],
	['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
];

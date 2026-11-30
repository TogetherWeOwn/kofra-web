export const services = [
	{ id: 'uploads', label: 'Uploads' },
	{ id: 'downloads', label: 'Downloads' },
	{ id: 'console', label: 'Console' },
	{ id: 'billing', label: 'Billing' }
] as const;

export const statusLabels = {
	operational: 'Operational',
	degraded: 'Degraded',
	unavailable: 'Unavailable',
	maintenance: 'Maintenance'
} as const;

type Service = (typeof services)[number]['id'];
type State = keyof typeof statusLabels;
type Update = Record<Service, State> & { updatedAt: string };

export function readStatus(value: string | undefined): Update | null {
	if (!value) return null;

	try {
		const data = JSON.parse(value);
		if (
			typeof data?.updatedAt !== 'string' ||
			!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(data.updatedAt) ||
			new Date(data.updatedAt).toISOString() !== data.updatedAt.replace('Z', '.000Z') ||
			!services.every(
				({ id }) => typeof data[id] === 'string' && Object.hasOwn(statusLabels, data[id])
			)
		) {
			return null;
		}

		const { updatedAt, uploads, downloads, console, billing } = data;
		return { updatedAt, uploads, downloads, console, billing };
	} catch {
		return null;
	}
}

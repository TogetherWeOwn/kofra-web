import { sitemapXml } from '#lib/discovery.js';
import { legalDiscovery } from '#lib/server/legal.js';

export const prerender = false;
export const GET = () => legalDiscovery(sitemapXml, 'application/xml');

import { assert, describe } from '@effect/vitest';

import { createOxlintRuleHarness } from '../test/utils.ts';

const rule = createOxlintRuleHarness('kofra/no-silent-page-cap', {
	filename: 'apps/console/src/fixture.ts'
});

describe('kofra/no-silent-page-cap', () => {
	rule.invalid(
		'reports a token list that ends the same way at the end and at the cap',
		`
      async function list() {
        const all = [];
        let cursor = null;
        for (let i = 0; i < MAX_PAGES; i++) {
          const page = await call(cursor);
          all.push(...page.data);
          cursor = page.next_cursor;
          if (!cursor) break;
        }
        return all;
      }
    `,
		(output) => assert.match(output, /return null or mark the result incomplete/)
	);

	rule.invalid(
		'reports usage counters that stay complete at the cap',
		`
      async function usage() {
        const buckets = [];
        let seeded = true;
        let after = "";
        for (let i = 0; i < MAX_PAGES; i++) {
          const page = await admin(after);
          if (!page) break;
          seeded = seeded && page.seeded === true;
          buckets.push(...page.buckets);
          if (!page.next_after || page.next_after === after) break;
          after = page.next_after;
        }
        return { seeded, buckets };
      }
    `
	);

	rule.invalid(
		'reports a cursor read into its own variable first',
		`
      async function openUploads() {
        const out = [];
        let marker = null;
        for (let i = 0; i < maxPages; i++) {
          const xml = await call(marker);
          out.push(...blocks(xml));
          const nextKey = text(xml, "NextKeyMarker");
          if (!nextKey) break;
          marker = [nextKey, text(xml, "NextUploadIdMarker") ?? ""];
        }
        return out;
      }
    `
	);

	rule.valid(
		'allows a cap that the result reports',
		`
      async function list() {
        const all = [];
        let cursor = null;
        for (let i = 0; i < MAX_PAGES; i++) {
          const page = await call(cursor);
          for (const row of page.data) {
            if (!row) break;
            all.push(row);
          }
          cursor = page.next_cursor;
          if (!cursor) return all;
        }
        throw new Error("More rows than the page cap.");
      }
    `
	);

	rule.valid(
		'allows a loop without a cap and a counted loop without a cursor',
		`
      async function rows() {
        let cursor;
        for (;;) {
          const page = await call(cursor);
          if (!page.next_cursor) break;
          cursor = page.next_cursor;
        }
        for (let i = 0; i < users.length; i++) {
          let cursor = null;
          do {
            const page = await call(users[i], cursor);
            cursor = page.next_cursor;
          } while (cursor);
          if (await ready(i)) break;
        }
      }
    `
	);
});

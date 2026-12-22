/**
 * @fileoverview Text from the catalog stays text. Anyone can propose a change to endoflife.date, so a
 * catalog in which every free text holds line breaks and block syntax is loaded, and each tool's
 * `content[]` is read as CommonMark: nothing in it may turn into a heading, a link, or an image.
 * @module tests/tools/upstream-text.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { listReferenceTool } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { type CatalogBody, catalogBody } from '../helpers/catalog.js';
import { readMarkdown } from '../helpers/commonmark.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

/** Ends a code span, a heading, and a list item, then starts blocks of its own. */
const breakOut = (field: string) =>
  `${field}\n\n# ${field} heading\n\n[${field} link](https://evil.test/a) ![i](https://evil.test/i.png)`;

/** A tag that would leave the bold text a label is set in. */
const BOLD_TAG = 'x** [tag link](https://evil.test/b) **';

/** One product whose every free text is hostile, beside the first products of the fixture. */
function hostileCatalog(): CatalogBody {
  const body = structuredClone({ ...catalogBody(), result: catalogBody().result.slice(0, 5) });
  const python = structuredClone(catalogBody().result.find(({ name }) => name === 'python'));
  const [release, second] = python?.releases ?? [];
  if (!python || !release || !second) throw new Error('The fixture has no Python.');
  const product = {
    ...python,
    name: breakOut('name'),
    aliases: ['hostile', breakOut('alias')],
    label: breakOut('label'),
    category: breakOut('category'),
    tags: [breakOut('tag'), BOLD_TAG],
    versionCommand: breakOut('command'),
    identifiers: [{ type: breakOut('type'), id: breakOut('identifier') }],
    labels: { ...python.labels, eol: breakOut('phase') },
    releases: [
      {
        ...release,
        name: breakOut('release'),
        label: breakOut('release label'),
        codename: breakOut('codename'),
        latest: { name: breakOut('latest'), date: null, link: breakOut('url') },
        custom: { [breakOut('key')]: breakOut('value') },
      },
      { ...second, eolFrom: '2027-01-15' },
    ],
  };
  return { ...body, result: [...body.result, product], total: 6 };
}

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService(JSON.stringify(hostileCatalog()));
});

afterAll(() => service.stop());

describe('a catalog whose texts hold block syntax', () => {
  it.each([
    [
      'lifecycle_check_versions',
      () => callTool(checkVersionsTool, { items: [{ product: 'hostile' }] }),
      ['name', 'command'],
    ],
    [
      'lifecycle_check_versions with a version',
      () => callTool(checkVersionsTool, { items: [{ product: 'hostile', version: '2027' }] }),
      ['name'],
    ],
    [
      'lifecycle_get_product',
      () =>
        callTool(getProductTool, {
          product: 'hostile',
          include_ended: true,
          include_identifiers: true,
        }),
      ['name', 'alias', 'tag', 'category', 'identifier', 'release', 'latest', 'codename', 'value'],
    ],
    [
      'lifecycle_search_products',
      () => callTool(searchProductsTool, { text: 'hostile' }),
      ['name', 'tag', 'category'],
    ],
    [
      'lifecycle_list_expiring',
      () =>
        callTool(listExpiringTool, {
          products: ['hostile'],
          from: '2020-01-01',
          to: '2040-01-01',
        }),
      ['name', 'release', 'phase'],
    ],
    [
      'lifecycle_list_reference tags',
      () => callTool(listReferenceTool, { topic: 'tags' }),
      ['tag', 'label'],
    ],
    [
      'lifecycle_list_reference categories',
      () => callTool(listReferenceTool, { topic: 'categories' }),
      ['category'],
    ],
  ])('stays text in %s', async (_, call, fields) => {
    const { text } = await call();
    const [page = ''] = readMarkdown([text]);
    // The parser shows a tag no tool writes, an h1 or an image among them, as ⟨tag⟩.
    expect(page).not.toMatch(/⟨(?!a\b)/);
    expect(page).not.toMatch(/ <https:\/\/evil\.test/);
    for (const field of fields) expect(page).toContain(`# ${field} heading`);
    for (const field of fields) expect(page).toContain(`[${field} link](https://evil.test/a)`);
  });

  it('keeps a tag inside the bold label it is set in', async () => {
    const { text } = await callTool(listReferenceTool, { topic: 'tags' });
    expect(readMarkdown([text])[0]).toContain(`${BOLD_TAG}:`);
  });
});

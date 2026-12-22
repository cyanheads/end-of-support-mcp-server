/**
 * @fileoverview How results read in `content[]`: the layout, text of callers and upstream that holds
 * Markdown or line breaks, values that are null, and the fields every tool adds. Each text is parsed as
 * CommonMark first, so an expectation is what a client shows.
 * @module tests/tools/rendered-text.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { searchProductsTool } from '@/mcp-server/tools/definitions/search-products.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody } from '../helpers/catalog.js';
import { readMarkdown } from '../helpers/commonmark.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

const read = (text: string) => readMarkdown([text])[0] ?? '';

/** The lines a reader sees, blank ones left out. */
const linesOf = (text: string) =>
  read(text)
    .split('\n')
    .filter((line) => line.trim() !== '');

async function check(...items: { product: string; version?: string }[]) {
  const { data, text } = await callTool(checkVersionsTool, { items });
  return { data, text, page: read(text) };
}

describe('the parser these tests read with', () => {
  it('shows text as it is and syntax as syntax', () => {
    expect(
      readMarkdown([
        '**Name:** `a*b` \\*c\\* &amp; &#160;d',
        '- one *two* [three](<https://x.test/a_b>)\n- <i>four</i>',
        '```\na\n\nb\n```',
        'a\\\nb',
      ]),
    ).toEqual([
      'Name: a*b *c* & \u00a0d\n',
      '\none ⟨em⟩two⟨/em⟩ three <https://x.test/a_b>\n⟨i⟩four⟨/i⟩\n\n',
      'a\n\nb\n\n',
      'a\nb\n',
    ]);
  });
});

describe('the layout of a check', () => {
  it('has the facts of the item, then its lists, then products and notes', async () => {
    const { text } = await check({ product: 'Galaxy S21' });
    expect(linesOf(text)).toEqual([
      '0. matched',
      'Product sent: Galaxy S21',
      'Product: samsung-mobile (Samsung Mobile)',
      'Cycle: galaxy-s21-5g (Galaxy S21 5G), matched by model, released 2021-01-29, LTS: no',
      'Status: ended · Standard support: ended',
      'Notes: product:samsung-mobile',
      'Support:',
      'active (Android Upgrades): over, until 2025-10-06 (published), 442 days ago',
      'standard (Security Updates): over, until 2026-02-21 (published), 304 days ago',
      'Also possible (3 of 3):',
      'galaxy-s21-fe-5g (Galaxy S21 FE 5G): maintenance, standard support until: 2027-01-07',
      'galaxy-s21-ultra-5g (Galaxy S21 Ultra 5G): ended, standard support until: 2026-02-21',
      'galaxy-s21+-5g (Galaxy S21+ 5G): ended, standard support until: 2026-02-21',
      'Products',
      'Product: samsung-mobile (Samsung Mobile), category device',
      'Source: product page <https://endoflife.date/samsung-mobile>, release policy <https://security.samsungmobile.com/workScope.smsb>',
      'Find the version: Settings, About phone: the model name and Android version.',
      'Notes',
      'product:samsung-mobile: Most dates are approximate and vary by country. Source <https://endoflife.date/samsung-mobile>',
      'Checked on: 2026-12-22',
      'Catalog built: 2026-12-22T00:08:37+00:00',
      'Attribution: Data: endoflife.date contributors (MIT), https://endoflife.date',
      'Outcomes: matched 1, ambiguous_cycle 0, version_needed 0, cycle_not_found 0, ambiguous_product 0, product_not_found 0',
      'Statuses: supported 0, maintenance 0, extended_only 0, ended 1',
    ]);
  });

  it('keeps the lists in one order', async () => {
    const titles = (page: string) =>
      page.match(/^(?:Support|Move to|Related|Candidates|Possible products|Also possible)\b.*:$/gm);
    const { page } = await check({ product: 'openssl', version: '3.0.2-0ubuntu1.18' });
    expect(titles(page)).toEqual(['Support:', 'Related:']);
    const freebsd = await check({ product: 'FreeBSD 14' });
    expect(titles(freebsd.page)).toEqual(['Support:', 'Move to:', 'Also possible (5 of 6):']);
    const nginx = await check({ product: 'nginx on Ubuntu 20.04' });
    expect(titles(nginx.page)).toEqual(['Related:', 'Candidates (2 of 2):']);
    const windows = await check({ product: 'Windows 10' });
    expect(titles(windows.page)).toEqual(['Candidates (20 of 28):']);
  });

  it('numbers the results as the items were sent', async () => {
    const { page } = await check({ product: 'Zoom' }, { product: 'nodejs' }, { product: 'Zoom' });
    expect(page.match(/^\d+\. \w+$/gm)).toEqual([
      '0. product_not_found',
      '1. version_needed',
      '2. product_not_found',
    ]);
  });

  it('says once that the newest release is also the newest long-term one', async () => {
    const same = await check({ product: 'node 20' });
    expect(same.page).toContain(
      'newest and newest LTS: 26 (26 (LTS)): supported, standard support until: 2029-04-30',
    );
    expect(same.page).not.toContain('\nnewest LTS:');
    const two = await check({ product: 'ubuntu', version: '22.04' });
    expect(two.page).toMatch(/^newest: 26\.10 /m);
    expect(two.page).toMatch(/^newest LTS: 26\.04 /m);
  });
});

describe('text sent by the caller', () => {
  const HOSTILE = [
    ['emphasis and a link', '*bold* _it_ ~~no~~ [click](https://evil.test) ![x](y)'],
    ['raw HTML and entities', '<b>x</b> &copy; <!-- y --> <script>'],
    ['backticks', 'a `b` ``c`` ```'],
    ['a table and a pipe', 'a | b'],
    ['line breaks with block syntax', 'one\n# two\n- three\n> four\n\n```\nfive\n1. six'],
    ['a fence that would close its own', 'x\n````\n```\ny'],
  ] as const;

  it.each(HOSTILE)('comes back as sent by the check: %s', async (_, sent) => {
    const { data, page } = await check({ product: sent, version: sent });
    expect(data.results[0]?.input).toEqual({ product: sent, version: sent });
    expect(page.split(sent).length - 1).toBeGreaterThanOrEqual(2);
    // Whatever it held, the lines after it are still there.
    expect(page).toContain('Next step: ');
    expect(page).toContain('Checked on: 2026-12-22');
  });

  it('keeps the spaces around a version', async () => {
    const { data, text } = await check({ product: 'nodejs', version: '  20.11.1 ' });
    expect(data.results[0]?.input.version).toBe('  20.11.1 ');
    expect(read(text)).toContain('Version sent:   20.11.1 \n');
  });

  it.each(HOSTILE)('comes back in guidance that quotes it: %s', async (_, sent) => {
    const { data, page } = await check({ product: 'postgresql', version: `99 ${sent}` });
    const guidance = data.results[0]?.guidance ?? '';
    expect(guidance).not.toBe('');
    expect(page).toContain(`Next step: ${guidance}`);
  });

  it.each(HOSTILE)('comes back in a notice, line by line: %s', async (_, sent) => {
    const filter = sent.slice(0, 100);
    const { data, text } = await callTool(getProductTool, {
      product: 'python',
      cycle_filter: filter,
    });
    expect(data.notice).toContain(filter);
    const page = read(text);
    for (const line of data.notice?.split('\n') ?? []) expect(page).toContain(line);
    expect(page).not.toContain('⟨');
  });

  it.each(HOSTILE)('comes back in the entries of products: %s', async (_, sent) => {
    const { data, text } = await callTool(listExpiringTool, {
      products: [sent, `Windows 10 on ${sent}`, 'nodejs'],
    });
    const page = read(text);
    for (const { guidance, input } of data.unresolved_products ?? []) {
      expect(page).toContain(`${input}: ${guidance}`);
    }
    for (const { input } of data.scope ?? []) expect(page).toContain(`${input}: `);
    expect((data.scope?.length ?? 0) + (data.unresolved_products?.length ?? 0)).toBe(3);
    expect(page).not.toContain('⟨');
  });
});

describe('text written upstream', () => {
  it.each([
    ['asterisks', 'nvidia-gpu', 'Professional Fermi (GF1xx)**'],
    ['one asterisk', 'nvidia-gpu', 'Consumer Fermi (GF1xx)*'],
    ['a no-break space', 'sony-xperia', 'Xperia 5\u00a0II'],
    ['an ampersand', 'samsung-galaxy-tab', 'Galaxy Tab A 9.7 & S Pen'],
  ])('keeps a label with %s', async (_, product, label) => {
    const { data, text } = await callTool(getProductTool, {
      product,
      include_ended: true,
      limit: 500,
    });
    const cycle = data.cycles?.find((found) => found.label === label);
    expect(cycle).toBeDefined();
    expect(read(text)).toContain(`${cycle?.name} (${label})\n`);
  });

  it.each([
    ['a blank line and a comment', 'apache-http-server'],
    ['a line break at its end', 'amazon-neptune'],
    ['a comment first', 'cert-manager'],
  ])('keeps a version command with %s', async (_, product) => {
    const command = catalogBody().result.find(({ name }) => name === product)?.versionCommand;
    expect(command).toContain('\n');
    const got = await callTool(getProductTool, { product });
    expect(got.data.product?.version_command).toBe(command);
    expect(read(got.text)).toContain(`Version command:\n${command}`);
    expect(read(got.text)).toContain('Aliases: ');
    const checked = await check({ product });
    expect(checked.data.products[0]?.version_command).toBe(command);
    expect(checked.page).toContain(`Version command:\n${command}`);
  });

  it('shows the fields only one product has, names, links, and gaps included', async () => {
    const { data } = await callTool(getProductTool, { product: 'python', limit: 1 });
    const [cycle] = data.cycles ?? [];
    if (!cycle) throw new Error('Expected a cycle.');
    const custom = {
      '*latest* <b>|': 'a_b_ *c* & `d`',
      latestLink: 'https://x.test/a_(b)?c=1&d=2',
      ftp: 'ftp://x.test/a',
      none: null,
    };
    const blocks = getProductTool.format?.({ ...data, cycles: [{ ...cycle, custom }] }) ?? [];
    const page = read(blocks.map((block) => (block.type === 'text' ? block.text : '')).join('\n'));
    expect(page).toContain(
      'Source fields: *latest* <b>|: a_b_ *c* & `d`; latestLink: link <https://x.test/a_(b)?c=1&d=2>; ftp: ftp://x.test/a; none: not recorded\n',
    );
  });
});

describe('what is not recorded', () => {
  it('reads as words, never as a gap', async () => {
    const { text } = await callTool(getProductTool, { product: 'iPhone', limit: 1 });
    const page = read(text);
    expect(page).toContain('standard (Supported): in_effect, no date (not_published)');
    expect(page).toContain('Latest: not recorded');
    expect(page).toContain('Discontinued: no, no date');
    expect(page).toContain('Phases: active (none), standard (Supported), extended (none)');
    expect(page).not.toMatch(/\bnull\b|\bundefined\b|\bNaN\b/);
  });

  it('reads as words in a list of ends and a search', async () => {
    const expiring = await callTool(listExpiringTool, { products: ['Galaxy S22'] });
    expect(read(expiring.text)).toContain('extended support until: none or not published');
    expect(read(expiring.text)).toContain('move to: none named');
    const found = await callTool(searchProductsTool, { text: 'angularjs' });
    expect(read(found.text)).toContain('Newest supported: none');
    const upcoming = await callTool(searchProductsTool, { text: 'redis' });
    expect(read(upcoming.text)).toContain('standard support until: no date published');
  });

  it('is told apart from a date that is only a lower bound', async () => {
    const { page } = await check({ product: 'claude-haiku-4-5-20251001' });
    expect(page).toContain('in_effect, at least until 2026-10-15 (earliest), 68 days ago');
  });
});

describe('an end date', () => {
  it('has ended, ends, or could end', async () => {
    const verbs = async (products: string[], window: { from: string; to: string }) => {
      const { text } = await callTool(listExpiringTool, { products, ...window });
      return linesOf(text).filter((line) => /^\d{4}-/.test(line));
    };
    const [past] = await verbs(['nodejs 20'], { from: '2026-04-01', to: '2026-05-01' });
    expect(past).toContain('2026-04-30 (published, 236 days ago): ');
    expect(past).toContain('standard (Security Support) ended; ');
    const [ahead] = await verbs(['nodejs 22'], { from: '2027-04-30', to: '2027-04-30' });
    expect(ahead).toContain('2027-04-30 (published, 129 days left): ');
    expect(ahead).toContain('standard (Security Support) ends; ');
    // Its earliest date has passed and the model is still served, so it has not ended.
    const [open] = await verbs(['claude-haiku-4-5-20251001'], {
      from: '2026-10-01',
      to: '2026-10-31',
    });
    expect(open).toContain('could end from then on; ');
    expect(open).not.toMatch(/ ended; | ends; /);
  });

  it('is the last day when it is today', async () => {
    const { text } = await callTool(listExpiringTool, { products: ['discourse 2026.10'] });
    expect(read(text)).toContain('2026-12-22 (published, last day): ');
  });
});

describe('paging', () => {
  it('has the range, the total, and the next offset', async () => {
    const first = await callTool(searchProductsTool, { limit: 3 });
    expect(linesOf(first.text)[0]).toBe('Products: 3 of 490. Next page: offset 3');
    const last = await callTool(searchProductsTool, { limit: 3, offset: 488 });
    expect(linesOf(last.text)[0]).toBe('Products: 2 of 490');
    const cycles = await callTool(getProductTool, { product: 'python', limit: 2 });
    expect(read(cycles.text)).toContain('Listed: 2 of 5. Next page: offset 2');
  });

  it('says how many matching cycles are not named', async () => {
    const { text } = await callTool(searchProductsTool, { text: 'python' });
    expect(read(text)).toMatch(/^Matching cycles: 11: .+, and 1 more cycle$/m);
  });
});

describe('the fields every tool adds', () => {
  it.each([
    ['lifecycle_check_versions', () => callTool(checkVersionsTool, { items: ['nodejs'] as never })],
    ['lifecycle_get_product', () => callTool(getProductTool, { product: 'nodejs' })],
    ['lifecycle_search_products', () => callTool(searchProductsTool, { text: 'nodejs' })],
    ['lifecycle_list_expiring', () => callTool(listExpiringTool, {})],
  ])('close the text of %s', async (_, call) => {
    const lines = linesOf((await call()).text);
    expect(lines).toContain('Checked on: 2026-12-22');
    expect(lines).toContain('Catalog built: 2026-12-22T00:08:37+00:00');
    expect(lines).toContain(
      'Attribution: Data: endoflife.date contributors (MIT), https://endoflife.date',
    );
  });

  it('have the window and the phases that were searched', async () => {
    const { text } = await callTool(listExpiringTool, { phases: ['extended', 'standard'] });
    const lines = linesOf(text);
    expect(lines).toContain('Window: 2026-12-22 to 2027-03-22');
    expect(lines).toContain('Phases searched: standard, extended');
  });

  it('have the counts of a batch', async () => {
    const { text } = await check(
      { product: 'node 20' },
      { product: 'node 22' },
      { product: 'node 22' },
      { product: 'Zoom' },
    );
    const lines = linesOf(text);
    expect(lines).toContain(
      'Outcomes: matched 3, ambiguous_cycle 0, version_needed 0, cycle_not_found 0, ambiguous_product 0, product_not_found 1',
    );
    expect(lines).toContain('Statuses: supported 0, maintenance 2, extended_only 1, ended 0');
  });
});

/**
 * @fileoverview Tests for `lifecycle_list_expiring`: the window, the phases, what `products` narrows it
 * to, what is left out and how the caller learns of it, and paging. Dates and counts are the frozen
 * catalog's own.
 * @module tests/tools/list-expiring.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody } from '../helpers/catalog.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

type Input = Parameters<typeof callTool<typeof listExpiringTool>>[1];
type Reply = Awaited<ReturnType<typeof list>>;

const list = async (input: Input) => (await callTool(listExpiringTool, input)).data;

/** An event in one line. */
const lineOf = ({ cycle, date, phase, product }: Reply['events'][number]) =>
  `${date} ${product} ${cycle} ${phase}`;

const NEVER = { from: '0001-01-01', to: '9999-12-31' };

describe('the window', () => {
  it('is the next 90 days of standard support by default', async () => {
    const result = await list({});
    expect(result).toMatchObject({
      window: { from: '2026-12-22', to: '2027-03-22' },
      applied_phases: ['standard'],
      total: 183,
      next_offset: 25,
    });
    expect(result.events).toHaveLength(25);
    expect(result.events.every(({ phase }) => phase === 'standard')).toBe(true);
  });

  it('includes its first day and its last', async () => {
    const { events } = await list({ limit: 500 });
    expect(events[0]).toMatchObject({ date: '2026-12-22', days_from_today: 0 });
    expect(events.at(-1)).toMatchObject({ date: '2027-03-22', days_from_today: 90 });
    const oneDay = await list({ from: '2026-12-31', to: '2026-12-31', limit: 500 });
    expect(oneDay.total).toBe(35);
    expect(new Set(oneDay.events.map(({ date }) => date))).toEqual(new Set(['2026-12-31']));
  });

  it('ends 90 days after from when only that is sent', async () => {
    const { window } = await list({ from: '2026-01-01' });
    expect(window).toEqual({ from: '2026-01-01', to: '2026-04-01' });
  });

  it('starts today when only to is sent', async () => {
    const { window } = await list({ to: '2027-01-31' });
    expect(window).toEqual({ from: '2026-12-22', to: '2027-01-31' });
  });

  it('can be in the past', async () => {
    const { events, total } = await list({ from: '2026-11-01', to: '2026-11-30', limit: 500 });
    expect(total).toBe(76);
    expect(events[0]).toMatchObject({
      product: 'alpine-linux',
      cycle: '3.21',
      date: '2026-11-01',
      days_from_today: -51,
    });
  });

  it.each(['', '  '])('takes the default for a blank date, %j', async (blank) => {
    expect((await list({ from: blank, to: blank })).window).toEqual({
      from: '2026-12-22',
      to: '2027-03-22',
    });
  });
});

describe('a window that makes no sense', () => {
  it.each([
    [
      'from after to',
      { from: '2027-02-01', to: '2027-01-01' },
      'from (2027-02-01) is after to (2027-01-01).',
    ],
    [
      'a past end without a start',
      { to: '2026-01-01' },
      'from (2026-12-22, the default) is after to (2026-01-01).',
    ],
    ['words', { from: 'tomorrow' }, 'from "tomorrow" is not a calendar date.'],
    [
      'a month that does not exist',
      { to: '2026-13-01' },
      'to "2026-13-01" is not a calendar date.',
    ],
    [
      'a day that does not exist',
      { from: '2027-02-29' },
      'from "2027-02-29" is not a calendar date.',
    ],
    ['another date order', { from: '01/02/2027' }, 'from "01/02/2027" is not a calendar date.'],
    [
      'a time of day',
      { to: '2027-01-01T00:00:00Z' },
      'to "2027-01-01T00:00:00Z" is not a calendar date.',
    ],
  ])('is refused: %s', async (_, input, message) => {
    const recovery =
      'Call lifecycle_list_expiring again with from on or before to, both as YYYY-MM-DD. For a past window send both dates.';
    const failure = await failTool(listExpiringTool, input);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message,
      data: { reason: 'invalid_window', recovery: { hint: recovery } },
    });
    expect(failure.text).toContain(recovery);
  });

  it('names a value of up to 50 characters', async () => {
    const value = 'x'.repeat(50);
    const { data, message } = await failTool(listExpiringTool, { from: value });
    expect(data).toMatchObject({ reason: 'invalid_window' });
    expect(message).toBe(`from "${value}" is not a calendar date.`);
  });

  it.each(['from', 'to'])('refuses a longer %s without repeating it', async (field) => {
    const { code, message, text } = await failTool(listExpiringTool, { [field]: 'x'.repeat(1000) });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(message).toContain(field);
    expect(message.length).toBeLessThan(500);
    expect(text.length).toBeLessThan(500);
  });

  it('trims a date before it is measured', async () => {
    const { window } = await list({ from: `${' '.repeat(100)}2026-12-31` });
    expect(window.from).toBe('2026-12-31');
  });
});

describe('phases', () => {
  it.each([
    [['active'], 29],
    [['standard'], 183],
    [['extended'], 12],
    [['extended', 'active', 'standard'], 224],
  ] as const)('%j end %i times in the next 90 days', async (phases, total) => {
    const result = await list({ phases: [...phases], limit: 500 });
    expect(result.total).toBe(total);
    expect(new Set(result.events.map(({ phase }) => phase))).toEqual(new Set(phases));
  });

  it('are named in one order, whatever was sent', async () => {
    const { applied_phases } = await list({ phases: ['extended', 'active', 'extended'] });
    expect(applied_phases).toEqual(['active', 'extended']);
  });

  it.each([[[]], [['']], [['', ' ']]])('fall back to standard for %j', async (phases) => {
    const { applied_phases, total } = await list({ phases: phases as never });
    expect(applied_phases).toEqual(['standard']);
    expect(total).toBe(183);
  });

  it('come from other columns for AWS Lambda', async () => {
    const lambda = catalogBody().result.find(({ name }) => name === 'aws-lambda');
    const release = lambda?.releases.find(({ name }) => name === 'nodejs20.x');
    const { events } = await list({
      ...NEVER,
      products: ['aws-lambda nodejs20.x'],
      phases: ['active', 'standard', 'extended'],
    });
    expect(events.map(({ date, phase }) => [phase, date])).toEqual([
      ['standard', release?.eoasFrom],
      ['extended', release?.eolFrom],
    ]);
  });
});

describe('an event', () => {
  it('has the dates to plan with and the release to move to', async () => {
    const { events } = await list({ products: ['EKS 1.35'], to: '2027-12-31' });
    expect(events).toEqual([
      {
        product: 'amazon-eks',
        product_label: 'Amazon EKS',
        cycle: '1.35',
        cycle_label: '1.35',
        phase: 'standard',
        phase_label: 'End of Support',
        date: '2027-03-27',
        date_status: 'published',
        days_from_today: 95,
        extended_until: '2028-03-27',
        move_to: { name: '1.37', label: '1.37', status: 'supported', standard_until: '2027-12-01' },
        product_url: 'https://endoflife.date/amazon-eks',
      },
    ]);
  });

  it('says when its date is only a lower bound', async () => {
    const { events } = await list({ products: ['FreeBSD 14.4'] });
    expect(events[0]).toMatchObject({ date: '2026-12-31', date_status: 'earliest' });
  });

  it('has no target for a device', async () => {
    const { events } = await list({ products: ['Galaxy S22'] });
    expect(events.length).toBeGreaterThan(0);
    for (const event of events)
      expect(event).toMatchObject({ move_to: null, extended_until: null });
  });

  it('has the replacement of an AI model as its target', async () => {
    const { events } = await list({ products: ['gpt-4o'], ...NEVER });
    expect(events[0]?.move_to).toMatchObject({ name: 'gpt-6-luna', status: 'supported' });
  });

  it('sends a long-term release to the next long-term one', async () => {
    const { events } = await list({
      products: ['quarkus 3.33', 'Ubuntu 22.04'],
      from: '2027-01-01',
      to: '2027-12-31',
    });
    expect(events.map(({ cycle, move_to }) => [cycle, move_to?.name])).toEqual([
      ['3.33', '3.40'],
      ['22.04', '26.04'],
    ]);
  });

  it('has no target when every later release ends first', async () => {
    const { events } = await list({ products: ['apache-spark 4.1', 'corretto 25'], ...NEVER });
    expect(events.map(({ cycle, move_to }) => [cycle, move_to?.name ?? null])).toEqual([
      ['4.1', '4.2'],
      ['25', null],
    ]);
  });

  it('has a target for extended support only when that one lasts beyond it', async () => {
    const { data, text } = await callTool(listExpiringTool, {
      products: ['rabbitmq 4.2', 'EKS 1.33'],
      phases: ['standard', 'extended'],
      ...NEVER,
    });
    expect(data.events.map((event) => [lineOf(event), event.move_to?.name ?? null])).toEqual([
      ['2026-07-29 amazon-eks 1.33 standard', '1.37'],
      // RabbitMQ 4.4 is supported until July 2027, and with extended support until October 2028.
      ['2026-07-31 rabbitmq 4.2 standard', '4.4'],
      ['2027-07-29 amazon-eks 1.33 extended', '1.37'],
      ['2030-06-30 rabbitmq 4.2 extended', null],
    ]);
    expect(text.match(/move to: [^;]*/g)).toHaveLength(4);
    expect(text).toMatch(/\*\*2030-06-30\*\*.*; move to: none named;/);
    expect(text).toMatch(/\*\*2027-07-29\*\*.*; move to: [^;]*1\.37/);
  });

  it('has no target for a package its distribution replaces', async () => {
    const packaged = 'nginx 1.22.1-9+deb12u1';
    const { events } = await list({ products: [packaged], ...NEVER });
    expect(events).toMatchObject([{ product: 'nginx', cycle: '1.22', move_to: null }]);
    // Sent once more as upstream's own build, the release has a target again.
    for (const products of [
      [packaged, 'nginx 1.22.1'],
      ['nginx', packaged],
    ]) {
      const { events: both } = await list({ products, ...NEVER, limit: 500 });
      expect(both.find(({ cycle }) => cycle === '1.22')?.move_to).toMatchObject({ name: '1.31' });
    }
  });
});

describe('order and paging', () => {
  it('is by date, then product, then upstream order, then phase', async () => {
    const { events } = await list({
      from: '2026-01-01',
      to: '2027-12-31',
      phases: ['active', 'standard', 'extended'],
      limit: 2500,
    });
    const position = new Map(
      catalogBody().result.flatMap(({ name, releases }) =>
        releases.map((release, i) => [`${name} ${release.name}`, i] as const),
      ),
    );
    const phases = ['active', 'standard', 'extended'];
    const keys = events.map(({ cycle, date, phase, product }) => [
      date,
      product,
      position.get(`${product} ${cycle}`) ?? -1,
      phases.indexOf(phase),
    ]);
    const sorted = keys.toSorted((a, b) => {
      const i = a.findIndex((part, at) => part !== b[at]);
      return i === -1 ? 0 : (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1;
    });
    expect(keys.length).toBeGreaterThan(1000);
    expect(keys).toEqual(sorted);
  });

  it('walks in pages to the same list as one large call', async () => {
    const window = { from: '2027-01-01', to: '2027-12-31' };
    const whole = await list({ ...window, limit: 2500 });
    expect(whole.next_offset).toBeUndefined();
    expect(whole.events).toHaveLength(whole.total);

    const walked: string[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const page: Reply = await list({ ...window, limit: 90, offset });
      expect(page.total).toBe(whole.total);
      walked.push(...page.events.map(lineOf));
      offset = page.next_offset;
    }
    expect(walked).toEqual(whole.events.map(lineOf));
    expect(new Set(walked).size).toBe(whole.total);
  });

  it('counts every dated end in the catalog and pages past the cap', async () => {
    const all = {
      ...NEVER,
      phases: ['active', 'standard', 'extended'] as ('active' | 'standard' | 'extended')[],
    };
    const first = await list({ ...all, limit: 2500 });
    expect(first).toMatchObject({ total: 11_473, next_offset: 2500 });
    const last = await list({ ...all, limit: 2500, offset: 10_000 });
    expect(last.events).toHaveLength(1473);
    expect(last).not.toHaveProperty('next_offset');
  });

  it('has the notes of the products on the page only', async () => {
    const window = { from: '2027-01-01', to: '2027-12-31', products: ['EKS', 'Windows 11'] };
    const both = await list(window);
    expect(both.notes?.map(({ product }) => product)).toEqual(['amazon-eks', 'windows']);
    const first = await list({ ...window, limit: 1 });
    expect(first.events.map(({ product }) => product)).toEqual(['amazon-eks']);
    expect(first.notes?.map(({ product }) => product)).toEqual(['amazon-eks']);
  });
});

describe('products', () => {
  it('reports current extensions independently of the event window and page', async () => {
    const products = [
      'RDS for PostgreSQL 13',
      'RDS for MySQL 8.0.44',
      'Windows 10 Home 22H2',
      'Lambda nodejs20.x',
      'Node.js 20',
      'postgresql 13 rds',
    ];
    for (const offset of [0, 1]) {
      const { data, text } = await callTool(listExpiringTool, {
        products,
        from: '2027-01-01',
        to: '2027-12-31',
        phases: ['standard', 'extended'],
        limit: 1,
        offset,
      });
      expect(data.total).toBe(1);
      expect(data.events).toHaveLength(1 - offset);
      expect(data.undated).toEqual([{ product: 'nodejs', cycles: ['20'] }]);
      expect(data.scope?.map((row) => row.current_extension?.until)).toEqual([
        '2029-02-28',
        '2029-07-31',
        '2028-10-10',
        '2027-08-31',
        null,
        '2029-02-28',
      ]);
      expect(data.scope?.[4]?.current_extension).toMatchObject({
        date_status: 'not_published',
        days_left: null,
      });
      expect(data.notes?.map((n) => n.product)).toEqual([
        'amazon-rds-mysql',
        'amazon-rds-postgresql',
        'aws-lambda',
        'windows',
      ]);
      expect(text).toContain('extended (Deprecated Support): in_effect');
      expect(text).toContain('for organizations');
      expect(text).toContain('no date (not_published)');
    }
  });

  it('leaves generic, ambiguous and excluded entries alone', async () => {
    const data = await list({
      products: ['EKS', 'Windows 10', 'Java 17', 'EKS 1.34', 'Windows 10 Home 22H2'],
      tag: 'microsoft',
      from: '2027-01-01',
      to: '2027-01-01',
    });
    expect(data.events).toEqual([]);
    expect(data.scope?.map((row) => row.current_extension?.until)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      '2028-10-10',
    ]);
    expect(data.notes?.map((n) => n.product)).toEqual(['windows']);
    expect(data.notice).toContain('amazon-eks');
  });

  it('keeps per-input counts when aliases cover the same cycle', async () => {
    const { scope, total } = await list({
      products: ['postgresql 13 rds', 'RDS for PostgreSQL 13'],
      phases: ['extended'],
      from: '2029-01-01',
      to: '2029-12-31',
    });
    expect(total).toBe(1);
    expect(scope?.map(({ event_count }) => event_count)).toEqual([1, 1]);
  });

  it('narrow the list to the versions sent, and say how each was read', async () => {
    const { events, scope } = await list({
      products: ['EKS 1.34', 'EKS 1.35'],
      to: '2027-12-31',
    });
    expect(events.map(lineOf)).toEqual(['2027-03-27 amazon-eks 1.35 standard']);
    // 1.34 lost standard support on 2026-12-02, which no event in the window would tell.
    expect(scope).toEqual([
      {
        input: 'EKS 1.34',
        products: ['amazon-eks'],
        cycles: ['1.34'],
        status: 'extended_only',
        current_extension: {
          phase: 'extended',
          label: 'Extended Support',
          state: 'in_effect',
          until: '2027-12-02',
          date_status: 'published',
          days_left: 345,
        },
        event_count: 0,
      },
      {
        input: 'EKS 1.35',
        products: ['amazon-eks'],
        cycles: ['1.35'],
        status: 'supported',
        event_count: 1,
      },
    ]);
  });

  it('count whole without a version', async () => {
    const { events, scope } = await list({ products: ['EKS'], to: '2027-12-31' });
    expect(events.map(({ cycle }) => cycle)).toEqual(['1.35', '1.36', '1.37']);
    expect(scope).toEqual([{ input: 'EKS', products: ['amazon-eks'], event_count: 3 }]);
  });

  it('count the events of the window, not of the page', async () => {
    const { events, scope } = await list({ products: ['EKS'], to: '2027-12-31', limit: 1 });
    expect(events).toHaveLength(1);
    expect(scope?.[0]?.event_count).toBe(3);
  });

  it('count whole when sent both with a version and without', async () => {
    const { scope, total } = await list({ products: ['EKS 1.35', 'EKS'], to: '2027-12-31' });
    expect(total).toBe(3);
    expect(scope?.map(({ event_count }) => event_count)).toEqual([1, 3]);
  });

  it('cover every cycle the words fit, past the twenty another tool shows', async () => {
    const { scope } = await list({ products: ['Windows 10'] });
    expect(scope?.[0]?.cycles).toHaveLength(28);
    // Three of them still have support, so there is no one status.
    expect(scope?.[0]).not.toHaveProperty('status');
  });

  it('cover that version of every product that shares the name', async () => {
    const { events, scope } = await list({ products: ['Java 17'], to: '2030-01-01' });
    expect(new Set(events.map(({ cycle }) => cycle))).toEqual(new Set(['17']));
    expect(new Set(events.map(({ product }) => product)).size).toBe(8);
    expect(scope?.[0]).toMatchObject({ cycles: ['17'], event_count: 8 });
    expect(scope?.[0]?.products).toContain('eclipse-temurin');
    expect(scope?.[0]?.products).not.toContain('mandrel');
  });

  it('have the entries that were not found beside the rest', async () => {
    const result = await list({ products: ['EKS 1.35', 'Zoom', 'elasticsearch 8.11.1'] });
    expect(result.scope?.map(({ input }) => input)).toEqual(['EKS 1.35']);
    expect(result.unresolved_products?.map(({ input }) => input)).toEqual([
      'Zoom',
      'elasticsearch 8.11.1',
    ]);
  });

  it('leave scope and unresolved_products out when not sent', async () => {
    const result = await list({ category: 'database' });
    for (const field of ['scope', 'unresolved_products', 'undated']) {
      expect(result).not.toHaveProperty(field);
    }
  });

  it('drop blank entries', async () => {
    const result = await list({ products: ['', 'EKS 1.35', '  '], to: '2027-12-31' });
    expect(result.scope?.map(({ input }) => input)).toEqual(['EKS 1.35']);
    expect(result).not.toHaveProperty('unresolved_products');
    // Nothing but blanks is the same as no list.
    expect(await list({ products: ['', '  '] })).toMatchObject({ total: 183 });
  });

  it('take 500 entries and refuse one more', async () => {
    const entries = Array.from({ length: 501 }, () => 'EKS 1.35');
    const { scope, total } = await list({ products: entries.slice(1), to: '2027-12-31' });
    expect(scope).toHaveLength(500);
    expect(total).toBe(1);
    const { code } = await failTool(listExpiringTool, { products: entries });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

describe('category and tag', () => {
  it('narrow the catalog', async () => {
    const os = await list({ category: 'OS', limit: 100 });
    expect(os.total).toBe(12);
    const both = await list({ category: 'os', tag: 'microsoft', limit: 100 });
    expect(both.events.map(lineOf)).toEqual([
      '2027-01-12 windows 10-21h2-e-lts standard',
      '2027-01-12 windows-server 2016 standard',
      '2027-01-12 windows-server-core 2016 standard',
    ]);
  });

  it('narrow a list of products and explain what was excluded', async () => {
    const { data, text } = await callTool(listExpiringTool, {
      products: ['EKS', 'Windows 10'],
      tag: 'microsoft',
      to: '2027-12-31',
    });
    expect(new Set(data.events.map(({ product }) => product))).toEqual(new Set(['windows']));
    expect(data.scope?.map(({ event_count }) => event_count)).toEqual([0, data.events.length]);
    expect(data.notice).toBe(
      'amazon-eks does not have tag "microsoft", so it was not checked. Drop tag to include it.',
    );
    expect(text).toContain(
      'amazon-eks does not have tag "microsoft", so it was not checked. Drop tag to include it.',
    );
  });

  it('explains products excluded by category, by both filters, or from a multi-product group', async () => {
    const byCategory = await callTool(listExpiringTool, {
      products: ['php', 'ubuntu'],
      category: 'os',
    });
    expect(byCategory.data.notice?.split('\n')).toEqual([
      'php is not in category "os", so it was not checked. Drop category to include it.',
      "Nothing in scope ends between 2026-12-22 and 2027-03-22. The nearest end date is 2027-06-01 (Ubuntu 22.04 'Jammy Jellyfish' (LTS), standard).",
    ]);
    expect(byCategory.text).toContain(
      'php is not in category "os", so it was not checked. Drop category to include it.',
    );

    const byBoth = await callTool(listExpiringTool, {
      products: ['php', 'windows'],
      category: 'os',
      tag: 'microsoft',
    });
    expect(byBoth.data.notice).toBe(
      'php is not in category "os" and does not have tag "microsoft", so it was not checked. Drop category and tag to include it.',
    );
    expect(byBoth.text).toContain(
      'php is not in category "os" and does not have tag "microsoft", so it was not checked. Drop category and tag to include it.',
    );

    const mixed = await callTool(listExpiringTool, {
      products: ['php', 'ubuntu', 'mssqlserver', 'windows'],
      category: 'os',
      tag: 'microsoft',
    });
    expect(mixed.data.notice?.split('\n')).toEqual([
      'php is not in category "os" and does not have tag "microsoft", so it was not checked. Drop category and tag to include it.',
      'mssqlserver is not in category "os", so it was not checked. Drop category to include it.',
      'ubuntu does not have tag "microsoft", so it was not checked. Drop tag to include it.',
    ]);

    const group = await callTool(listExpiringTool, {
      products: ['java'],
      tag: 'microsoft',
    });
    expect(group.data.notice).toContain('eclipse-temurin');
    expect(group.data.notice).toContain(
      'do not have tag "microsoft", so they were not checked. Drop tag to include them.',
    );
    expect(group.data.notice).not.toContain('microsoft-build-of-openjdk');
    expect(group.text).toContain('eclipse-temurin');
  });

  it('documents that event_count 0 can come from category or tag filtering', () => {
    const scopeItem = listExpiringTool.output.shape.scope.unwrap().element;
    expect(scopeItem.shape.event_count.description).toContain('category');
    expect(scopeItem.shape.event_count.description).toContain('notice');
  });
});

describe('cycles without an end date', () => {
  it('are counted across the catalog, with the way to name them', async () => {
    const result = await list({});
    expect(result.undated_count).toBe(731);
    expect(result.notice).toBe(
      '731 releases have no published end date. Send products to see which.',
    );
  });

  it('are named for the products sent', async () => {
    const result = await list({ products: ['redis', 'postgresql', 'nginx'] });
    expect(result.undated_count).toBe(4);
    expect(result.undated).toEqual([
      { product: 'nginx', cycles: ['1.31', '1.30'] },
      { product: 'redis', cycles: ['8.12', '8.10'] },
    ]);
    expect(result).not.toHaveProperty('notice');
  });

  it('are only those whose phase was asked for', async () => {
    const node = { products: ['nodejs 20'] };
    expect(await list(node)).toMatchObject({ undated_count: 0 });
    expect(await list(node)).not.toHaveProperty('undated');
    expect(await list({ ...node, phases: ['extended'] })).toMatchObject({
      undated_count: 1,
      undated: [{ product: 'nodejs', cycles: ['20'] }],
    });
  });
});

describe('the notice', () => {
  const NOTHING = 'Nothing in scope ends between 2026-12-22 and 2027-03-22';

  it.each<[string, Input, string]>([
    [
      'the nearest end date before the window',
      { products: ['nodejs 20'] },
      `${NOTHING}. The nearest end date is 2026-04-30 (Node.js 20 (LTS), standard).`,
    ],
    [
      'the nearest end date after the window',
      { products: ['nodejs'] },
      `${NOTHING}. The nearest end date is 2027-04-30 (Node.js 22 (LTS), standard).`,
    ],
    [
      'the product beside the name of a model',
      { products: ['iphone'] },
      `${NOTHING}. The nearest end date is 2026-04-22 (Apple iPhone XS Max, standard).`,
    ],
    [
      'phases without any date',
      { products: ['nodejs 20'], phases: ['extended'] },
      `${NOTHING}, and no end date is published for the phases asked for.`,
    ],
    [
      'a list of which nothing was found',
      { products: ['Zoom'] },
      'No entry of products was found, so nothing is in scope. unresolved_products says why.',
    ],
    [
      'an unknown category',
      { category: 'nope' },
      'No category is named "nope". Call lifecycle_list_reference with topic categories.',
    ],
    [
      'an unknown tag beside products that were found',
      { products: ['EKS'], tag: 'nope' },
      'No tag is named "nope". Call lifecycle_list_reference with topic tags.',
    ],
    [
      'an unknown category beside multiple products',
      { products: ['php', 'ubuntu'], category: 'nope' },
      'No category is named "nope". Call lifecycle_list_reference with topic categories.',
    ],
    [
      'products outside the category',
      { products: ['EKS'], category: 'os' },
      'No product passes every filter. Drop category.',
    ],
    [
      'products outside the tag',
      { products: ['EKS'], tag: 'microsoft' },
      'No product passes every filter. Drop tag.',
    ],
    [
      'a category and a tag no product has together',
      { category: 'database', tag: 'mobile-phone' },
      'No product passes every filter. Drop category or tag.',
    ],
  ])('names %s', async (_, input, notice) => {
    const result = await list(input);
    expect(result).toMatchObject({ events: [], total: 0, notice });
    expect(result).not.toHaveProperty('next_offset');
    expect(result).not.toHaveProperty('notes');
  });

  it('is about the offset when the page starts past the end', async () => {
    const { events, notice } = await list({ products: ['EKS'], to: '2027-12-31', offset: 3 });
    expect(events).toEqual([]);
    expect(notice).toBe('offset 3 is past the last of 3 events. Start again at offset 0.');
  });

  it('distinguishes family-wide dates from a named operating system', async () => {
    const { data, text } = await callTool(listExpiringTool, { products: ['iPhone iOS 17'] });
    expect(data.scope).toEqual([expect.objectContaining({ products: ['iphone'] })]);
    expect(data.scope?.[0]).not.toHaveProperty('cycles');
    expect(data.notice).toContain('whole device family');
    expect(text).toContain('iOS 17');
    expect(text).not.toContain("A distribution's packages");
    const together = await list({ products: ['iPhone iOS 17', 'iOS 17'] });
    expect(together.notice).not.toContain('whose dates are not listed');
    const excluded = await list({ products: ['iPhone iOS 17'], category: 'os' });
    expect(excluded.notice).not.toContain('whole device family');
  });

  it('names the systems whose dates are not listed', async () => {
    const { notice } = await list({
      products: ['nginx on Ubuntu 20.04', 'node:20-alpine3.18'],
    });
    expect(notice?.split('\n')[0]).toBe(
      "products also names systems whose dates are not listed: Ubuntu 20.04 'Focal Fossa' (LTS), Alpine Linux 3.18. Send each as an entry of its own. A distribution's packages follow its dates, not the ones listed here.",
    );
  });

  it('covers both lines of a release that a version number cannot tell apart', async () => {
    const { events, scope } = await list({
      products: ['Mule Runtime 4.9.16'],
      from: '2026-02-01',
      to: '2028-03-01',
    });
    expect(events.map(lineOf)).toEqual([
      '2026-02-28 mulesoft-runtime 4.9 standard',
      '2028-02-29 mulesoft-runtime 4.9-lts standard',
    ]);
    expect(scope?.[0]?.cycles).toEqual(['4.9-lts', '4.9']);
  });

  it('covers every release a range allows', async () => {
    const { scope } = await list({ products: ['node >=22'] });
    expect(scope?.[0]?.cycles).toEqual(['26', '25', '24', '23', '22']);
  });

  it('names what an entry lists behind its first product', async () => {
    const { notice, scope } = await list({ products: ['nginx 1.18, postgres 12'] });
    expect(scope?.[0]?.products).toEqual(['nginx']);
    expect(notice?.split('\n')[0]).toBe(
      'Each entry of products is read as one product. These parts of entries were left out: "postgres 12". Send every product among them as an entry of its own.',
    );
  });

  it('names what stands behind a product the catalog lacks', async () => {
    const products = ['Zoom 5, Redis 6', 'nginx 1.18'];
    const { notice, unresolved_products: unresolved } = await list({ products });
    expect(unresolved?.map(({ input }) => input)).toEqual(['Zoom 5, Redis 6']);
    expect(notice).toContain('These parts of entries were left out: "Redis 6".');
  });

  it.each([
    ['that release', 'ubuntu 20.04', false],
    ['the whole system', 'ubuntu', false],
    ['another release', 'ubuntu 24.04', true],
  ])('counts a system as listed when an entry covers %s', async (_, entry, isNamed) => {
    const { notice = '' } = await list({ products: ['nginx on Ubuntu 20.04', entry] });
    expect(notice.includes('whose dates are not listed')).toBe(isNamed);
  });
});

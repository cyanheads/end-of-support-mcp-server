/**
 * @fileoverview Inputs built to exhaust or confuse the resolver: the longest texts the tools accept,
 * shaped to make a pattern backtrack, and names that exist on every JavaScript object.
 * @module tests/services/resolver/hostile-input.test
 */

import { describe, expect, it, vi } from 'vitest';
import { resolve } from '@/services/resolver/resolve.js';
import { tidy } from '@/services/resolver/tidy-text.js';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { parseCatalog } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, catalogIndex } from '../../helpers/catalog.js';
import { outline } from '../../helpers/resolution.js';

const MAX_PRODUCT = 300;
const MAX_VERSION = 1000;

const fill = (unit: string, length: number) => unit.repeat(length).slice(0, length);

/** Runs that a nested or overlapping quantifier would try to divide in every possible way. */
const RUNS = [
  ...['a', '1', '1.', '1-', 'a-', 'a_', 'a/', '1.1 ', 'v=', '= ', '(', '"', '.', '+', '%25', 'a:'],
  ...[
    'kafka_2.1',
    'nginx/',
    'nginx 1.',
    '10.6-mariadb-',
    'distrib 1',
    'ltsc 2',
    'x86_64-',
    '64-bit ',
  ],
  ...[' on ', 'on debian 99 ', '1 debian 99 ', 'running on the ', 'release 8 ', 'service pack 3 '],
  ...['galaxy s21 ', 'z flip ', 'java ', 'é ', '\\:', '5:', '@1'],
  ...['mac os 1', 'mac os x 1.', 'sql 16 ', 'sql-', '4:', 'sp 3 ', '24h2 (', 'x debian 12 '],
];

/** One product for each set of rules a version text can go through. */
const PRODUCTS = [
  ...['nginx', 'mariadb', 'windows', 'windows-server', 'linux', 'samsung-mobile', 'java'],
  ...['office', 'mssqlserver', 'msexchange', 'ffmpeg', 'visual-studio'],
];

describe('texts of the greatest length', () => {
  // A pattern with exponential backtracking never finishes at these lengths, so returning is the test.
  it.each(RUNS)('%j is read to the end', (unit) => {
    const product = fill(unit, MAX_PRODUCT);
    const version = fill(unit, MAX_VERSION);
    for (const head of ['', 'nginx ', 'pkg:deb/', 'cpe:2.3:a:', 'kafka_2.']) {
      expect(outline(`${head}${product}`.slice(0, MAX_PRODUCT), version)).toHaveProperty('outcome');
    }
    for (const name of PRODUCTS) expect(outline(name, version)).toHaveProperty('outcome');
  });

  it.each(['zqxj ', '1 debian 99 ', ' on debian 99', 'nginx '])(
    'looks up names in proportion to the length of %j',
    (unit) => {
      const index = catalogIndex();
      const countLookups = (length: number) => {
        let lookups = 0;
        const names = new Proxy(index.names, {
          get(target, property) {
            const member = Reflect.get(target, property);
            if (typeof member !== 'function') return member;
            if (property === 'get' || property === 'has') lookups++;
            return member.bind(target);
          },
        });
        resolve({ ...index, names }, fill(unit, length), fill(unit, length));
        return lookups;
      };
      expect(countLookups(500)).toBeGreaterThan(0);
      expect(countLookups(1000)).toBeLessThanOrEqual(countLookups(500) * 2.5);
    },
  );
});

/** What one item costs, counted so that a slow machine changes nothing. */
interface Work {
  /** Texts normalized, whole or in part. */
  folds: number;
  /** Keys looked up in the index. */
  lookups: number;
  /** Times the cycles of a product were gone through. */
  passes: number;
}

/** Resolves against a copy of the catalog that counts what is asked of it. */
function countWork(product: string, version: string): Work {
  const work: Work = { folds: 0, lookups: 0, passes: 0 };
  const index = catalogIndex();
  const counted = new Map(
    index.products.map((own) => [
      own,
      new Proxy(own, {
        get(target, property) {
          if (property === 'cycles') work.passes++;
          return Reflect.get(target, property);
        },
      }),
    ]),
  );
  const swap = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(swap);
    return counted.get(value as Product) ?? value;
  };
  const countLookups = <T extends object>(keyed: T): T =>
    new Proxy(keyed, {
      get(target, property) {
        const member = Reflect.get(target, property);
        if (typeof member !== 'function') return member;
        if (property === 'get' || property === 'has') work.lookups++;
        return member.bind(target);
      },
    });
  const copy = Object.fromEntries(
    Object.entries(index).map(([field, value]) => {
      if (value instanceof Map) {
        return [field, countLookups(new Map([...value].map(([key, own]) => [key, swap(own)])))];
      }
      return [field, value instanceof Set ? countLookups(value) : swap(value)];
    }),
  ) as unknown as SnapshotIndex;

  const normalize = vi.spyOn(String.prototype, 'normalize');
  try {
    resolve(copy, product, version);
    work.folds = normalize.mock.calls.length;
  } finally {
    normalize.mockRestore();
  }
  return work;
}

describe('the work for one item', () => {
  it.each<[string, string, string]>([
    ['a Mac and connectors', 'macbook on 1 on 1 ', 'macbook on 1 on 1 '],
    ['a Mac and part of a codename', 'imac 22h2 ', 'imac big v1 big v1 '],
    ['a Mac and words that hold a codename', 'imac lions ', 'imac lions '],
    ['letters that fold to many', '\uFDFA ', '\uFDFA '],
    ['a service and a year', 'aws lambda 2016 ', 's os x under '],
    ['a brand and its models', 'samsung galaxy s21 z flip ', 'galaxy '],
    ['words that name nothing', 'zqxj ', 'zqxj '],
    ['single letters', 'a ', 'a '],
    ['a name on every word', 'nginx ', 'nginx '],
    ['a vendor of many products', 'microsoft 8.0 ', 'postgres on rds '],
    ['a name of many products', 'java 8 ', 'temurin 1.2 '],
    ['a number for a service', 'postgres on rds 14 14 14 ', '14 '],
  ])('stays under a fixed bound for the longest text: %s', (_, product, version) => {
    const { folds, lookups, passes } = countWork(
      fill(product, MAX_PRODUCT),
      fill(version, MAX_VERSION),
    );
    // The two fields hold 1,300 characters, so 650 words at most, each looked up at most 12 times.
    expect(lookups).toBeLessThanOrEqual(650 * 12);
    expect(passes).toBeLessThanOrEqual(120);
    expect(folds).toBeLessThanOrEqual(1100);
  });

  it('reads no more than 3,000 folded characters, which cuts no text of ordinary letters', () => {
    const korean = '각'.repeat(MAX_VERSION);
    expect(tidy(korean)).toBe(korean);
    expect(tidy('\uFDFA'.repeat(MAX_VERSION)).normalize('NFKD').length).toBeLessThanOrEqual(3000);
    expect(tidy(`1.28 ${'\uFDFA '.repeat(498)}`)).toMatch(/^1\.28 \uFDFA/);
  });

  it('compares only models that hold the words of the text, however often it repeats them', () => {
    const index = buildSnapshotIndex(parseCatalog(catalogBody()));
    let compared = 0;
    for (const { keys } of index.byName.get('samsung-mobile')?.cycles ?? []) {
      const { labelTokens } = keys;
      Object.defineProperty(keys, 'labelTokens', {
        get: () => {
          compared++;
          return labelTokens;
        },
      });
    }
    const countCompared = (product: string, version: string) => {
      compared = 0;
      resolve(index, product, version);
      return compared;
    };
    // Samsung has 448 phones, and the text is read for them more than once.
    expect(countCompared('Samsung Galaxy S21', 'Ultra')).toBeGreaterThan(0);
    expect(countCompared('Samsung Galaxy S21', 'Ultra')).toBeLessThan(200);
    expect(countCompared('Samsung Galaxy S21', 'x1')).toBeLessThan(200);
    expect(countCompared(`Samsung ${'Galaxy S21 '.repeat(20)}`, 'Ultra '.repeat(100))).toBeLessThan(
      200,
    );
  });
});

describe.each(['__proto__', 'constructor', 'toString', 'hasOwnProperty'])('the name %s', (name) => {
  it.each([
    name,
    `${name} 1.0`,
    `${name}:1.0`,
    `${name}/${name}:1.0`,
    `pkg:npm/${name}@1.0`,
    `pkg:deb/debian/${name}@1.0`,
    `pkg:docker/${name}@1.0`,
    `cpe:2.3:a:${name}:${name}:1.0:*:*:*:*:*:*:*`,
  ])('is no product as %s', (text) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [] });
  });

  it.each([
    'nginx',
    'windows',
    'windows-server',
    'windows-server-core',
    'mssqlserver',
    'iphone',
    'claude',
    'office',
  ])('is no version of %s', (product) => {
    expect(outline(product, name)).toEqual({ outcome: 'cycle_not_found', product, nearest: [] });
  });
});

describe('texts without a word', () => {
  it.each([
    '',
    ' ',
    '...',
    '()',
    '™',
    '\u0000',
    'pkg:',
    'pkg:npm/',
    'pkg:%E0%A4%A',
    'cpe:',
    'cpe:2.3:a',
  ])('%j is no product', (text) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [] });
  });
});

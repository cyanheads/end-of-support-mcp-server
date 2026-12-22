/**
 * @fileoverview Inputs built to exhaust or confuse the resolver: the longest texts the tools accept,
 * shaped to make a pattern backtrack, and names that exist on every JavaScript object.
 * @module tests/services/resolver/hostile-input.test
 */

import { describe, expect, it } from 'vitest';
import { resolve } from '@/services/resolver/resolve.js';
import { catalogIndex } from '../../helpers/catalog.js';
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

/**
 * @fileoverview Inputs built to exhaust or confuse the resolver: the longest texts the tools accept,
 * shaped to make a pattern backtrack, and names that exist on every JavaScript object.
 * @module tests/services/resolver/hostile-input.test
 */

import { describe, expect, it, vi } from 'vitest';
import { confirmsDeviceSystem } from '@/services/resolver/find-host.js';
import { findImage } from '@/services/resolver/find-image.js';
import { findOthers } from '@/services/resolver/find-others.js';
import { inventoryRows } from '@/services/resolver/inventory-rows.js';
import { isSystemDetail } from '@/services/resolver/known-words.js';
import { firstRequirement, splitList } from '@/services/resolver/list-parts.js';
import { packageRows } from '@/services/resolver/package-tree.js';
import { resolve } from '@/services/resolver/resolve.js';
import type { CycleHit } from '@/services/resolver/resolver-types.js';
import { tidy } from '@/services/resolver/tidy-text.js';
import { findInRange, splitRange } from '@/services/resolver/version-range.js';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { parseCatalog } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, catalogIndex, productNamed } from '../../helpers/catalog.js';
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
  ...['|', '&', '| ', ', ', '>=', '>=1 ', '1, ', '1|', '1 - ', '1a', 'v1', '1 or later ', ' or '],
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

describe('a list of products', () => {
  it.each([
    ...RUNS,
    '\n',
    '\r\n',
    ' and ',
    '[',
    '(]',
    '(a, b) ',
    'a: ',
    '- ',
    '"',
    'zqxj, ',
    'x\n',
  ])('of %j is read to the end', (unit) => {
    for (const head of ['', 'nginx 1.18, ', 'pkg:deb/a ']) {
      const text = `${head}${fill(unit, MAX_PRODUCT)}`.slice(0, MAX_PRODUCT);
      expect(findOthers(catalogIndex(), text, resolve(catalogIndex(), text))).toBeInstanceOf(Array);
    }
  });

  // A pattern that starts again at every sign needs billions of steps here, so returning is the test.
  it.each([
    ' ',
    '\n',
    ' \n',
    ' ,',
    '(',
    '(]',
    '()',
    ' and',
    ' with ',
    '"',
    '- ',
    'copyrigh',
    '(c) ',
  ])('far longer than any text the tools take is split in one pass: %j', (unit) => {
    const [first] = splitList(`nginx 1.18;${fill(unit, 300_000)}`);
    expect(first?.text).toBe('nginx 1.18');
  });
});

describe('a range or list far longer than any text the tools take', () => {
  // A pattern that starts again at every digit needs billions of steps here, so returning is the test.
  const LENGTH = 300_000;
  const ENDS = ['', ' x', ' or later', ' or later x', ' or older', ' - 3.12', ' - 3.12 x'];

  it.each(['1', '1.', '1a', 'v1', '1a1_', '|', '&', ' - ', '1 - ', '1 or ', ', '])(
    '%j is read in one pass',
    // Nothing can stop a synchronous test, so a time limit would only fail it on a busy machine.
    { timeout: 0 },
    (unit) => {
      const python = productNamed('python');
      for (const end of ENDS) {
        const text = fill(unit, LENGTH) + end;
        const read = vi.fn((): CycleHit => ({ kind: 'none', nearest: [] }));
        expect(() => findInRange(python, text, read)).not.toThrow();
        expect(splitRange(`python ${text}`, 0)?.name ?? 'python').toBe('python');
      }
    },
  );

  it('looks up equal entries once', () => {
    const python = productNamed('python');
    const read = vi.fn((): CycleHit => ({ kind: 'ambiguous', cycles: python.cycles }));
    findInRange(python, `${fill('3.8, ', 995)}3.9`, read);
    expect(read.mock.calls).toEqual([['3.8'], ['3.9']]);
  });

  it('scales linearly across new range, HCL block, and lockfile scanners', { timeout: 0 }, () => {
    const index = catalogIndex();
    const python = productNamed('python');
    const terraform = productNamed('terraform');
    const read = (): CycleHit => ({ kind: 'none', nearest: [] });
    const cpuUs = (fn: () => void, calls: number) => {
      const start = process.threadCpuUsage();
      for (let i = 0; i < calls; i++) fn();
      const diff = process.threadCpuUsage(start);
      return diff.user + diff.system;
    };
    const cases: readonly (readonly [string, (n: number) => () => void])[] = [
      ['range bounds', (n) => () => findInRange(python, `>=1~${'+'.repeat(n)}!`, read)],
      [
        'hcl block',
        (n) => () =>
          findInRange(terraform, `terraform { ${'required_version '.repeat(n / 20)} }`, read),
      ],
      ['lockfile multiline', (n) => () => packageRows(`vue@2.7.16:\n${'  \r\n'.repeat(n / 4)}`)],
      [
        'single line break',
        (n) => () => findInRange(python, `${'python3 (>= 3.8~), '.repeat(n / 20)}\ny`, read),
      ],
      [
        'manifest comparison',
        (n) => () => findInRange(python, `Version: "${',<a:'.repeat(n / 4)}>"`, read),
      ],
      [
        'prompt scanner long line',
        (n) => () => inventoryRows(`user@host:~$ ${'a'.repeat(n)}\n3.8.10`, index, 'python'),
      ],
      [
        'prompt scanner unclosed opener',
        (n) => () => inventoryRows(`[${'a'.repeat(n)}\n3.8.10`, index, 'python'),
      ],
      [
        'prompt scanner unclosed paren venv',
        (n) => () =>
          inventoryRows(`(${'a'.repeat(n)} user@host:~$ node -v\nv18.16.0`, index, 'nodejs'),
      ],
      [
        'prompt scanner repeated line breaks',
        (n) => () =>
          inventoryRows(`1> select @@version\n${'  \r\n'.repeat(n / 4)}`, index, 'mssqlserver'),
      ],
      [
        'prompt scanner SQL borders',
        (n) => () =>
          inventoryRows(`mysql> select @@version;\n${'| '.repeat(n / 2)}`, index, 'mysql'),
      ],
      [
        'prompt scanner repeated REPL and SQL continuations',
        (n) => () => inventoryRows(`${'>>> x\n'.repeat(n / 6)}3.8.10`, index, 'python'),
      ],
      [
        'prompt scanner section marks',
        (n) => () => inventoryRows(`${'§1 x'.repeat(n / 4)}\ny`, index, 'python'),
      ],
      [
        'name/version repeated colons',
        (n) => () =>
          findInRange(
            python,
            `Name: a ${'k:v '.repeat(n / 4)}Version: 3.8.10`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'name/version multi-record CRLF',
        (n) => () =>
          inventoryRows(`Name: a\n${'  \r\n'.repeat(n / 4)}Version: 3.8.10`, index, 'python'),
      ],
      [
        'apt madison repeated pipes',
        (n) => () => findInRange(python, `${'|'.repeat(n)}`, read, undefined, index),
      ],
      [
        'apt madison long package',
        (n) => () =>
          findInRange(
            python,
            `${'a'.repeat(n / 3)} | 1.0 | http://x y Packages`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'maven bare repeated tags',
        (n) => () =>
          findInRange(
            productNamed('log4j'),
            `<groupId>a</groupId>${'<x>1</x>'.repeat(n / 8)}<version>2.17.1</version>`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'maven unclosed comment',
        (n) => () =>
          findInRange(
            productNamed('log4j'),
            `<groupId>a</groupId><!--${'-'.repeat(n)}`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'inventory bare xml trailing',
        (n) => () =>
          inventoryRows(
            `<groupId>${'a'.repeat(n / 2)}</groupId>\n${'  \r\n'.repeat(n / 8)}`,
            index,
            'log4j',
          ),
      ],
      [
        'lockfile long array',
        (n) => () =>
          findInRange(
            productNamed('react'),
            `{"lockfileVersion":3,"packages":{"":{"os":[${'"a",'.repeat(n / 4)}"b"]},"node_modules/react":{"version":"17.0.2"}}}`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'lockfile unclosed array',
        (n) => () =>
          findInRange(
            productNamed('react'),
            `{"packages":{"":{"os":[${'"a",'.repeat(n / 4)}`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'lockfile repeated empty keys and colons',
        (n) => () =>
          findInRange(
            productNamed('react'),
            `{"packages":{${'"":1,'.repeat(n / 5)}}}`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'suffixed version foreign guard',
        (n) => () =>
          findInRange(
            productNamed('redis'),
            `"ioredis": "5.0.0a${'-a'.repeat(n / 2)}!"`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'version label key splitter',
        (n) => () =>
          findInRange(
            productNamed('postgresql'),
            `"${'aA'.repeat(n / 2)}Version": "13.4"`,
            read,
            undefined,
            index,
          ),
      ],
      [
        'prose requirement prefix',
        (n) => () => firstRequirement(`Supports ${'1'.repeat(n)} minimum`),
      ],
      [
        'spoken minimum range scan',
        (n) => () => findInRange(python, `${'minimum : '.repeat(n / 10)}x`, read, undefined, index),
      ],
      ['spoken splitRange scan', (n) => () => splitRange(`python ${'min '.repeat(n / 4)}x`, 6)],
      [
        'centos stream tag',
        (n) => () => findImage(index, `centos:centos${'stream'.repeat(n / 6)}`, ''),
      ],
      [
        'device OS parenthesized detail list',
        (n) => () => {
          const pixel = productNamed('pixel');
          const android = productNamed('android');
          const cycle = android.cycles.find((c) => c.name === '14');
          if (cycle) {
            confirmsDeviceSystem(
              index,
              pixel,
              { product: android, cycle },
              `Android 14 (${'KB1, '.repeat(n / 5)}KB2)`,
              true,
            );
          }
        },
      ],
      ['system detail build slash', (n) => () => isSystemDetail(`Build/${'A'.repeat(n)}`)],
      [
        'shell prompt branch spaces',
        (n) => () =>
          inventoryRows(`alice@mac${' '.repeat(n)} (main) % node -v\nv20.11.1`, index, 'nodejs'),
      ],
      [
        'root prompt spaces',
        (n) => () =>
          inventoryRows(`root@srv-01:~${' '.repeat(n)}# node -v\nv20.11.1`, index, 'nodejs'),
      ],
      [
        'prose preposition spaces',
        (n) => () => firstRequirement(`Supports Python from${' '.repeat(n)}x`),
      ],
      [
        'maven xml leading comments',
        (n) => () => inventoryRows(`${'<!--x-->\n'.repeat(n / 9)}a`, index, 'log4j'),
      ],
      [
        'name/version epoch colons',
        (n) => () =>
          findInRange(
            python,
            `Name: a ${'1:2 '.repeat(n / 4)}Version: 1:3.11.4`,
            read,
            undefined,
            index,
          ),
      ],
    ];
    for (const [label, build] of cases) {
      const baseN = 5_000;
      const baseFn = build(baseN);
      const largeN = 320_000;
      let cur = baseN * 2;
      while (cur <= largeN) {
        const curFn = build(cur);
        const span = cur / baseN;
        let bestRatio = Infinity;
        for (let trial = 0; trial < 3; trial++) {
          const basePerCall = Math.max(cpuUs(baseFn, 5) / 5, 50);
          const curTime = cpuUs(curFn, 1);
          bestRatio = Math.min(bestRatio, curTime / basePerCall);
        }
        expect(bestRatio, `${label} at ${cur}`).toBeLessThan(span * 4);
        cur *= 2;
      }
    }
  });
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
    ['a list of versions', 'python 3.8, ', '3.8, '],
    ['a range of many bounds', 'python >=3.8 ', '>=3.8 '],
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

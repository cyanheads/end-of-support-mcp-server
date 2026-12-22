/**
 * @fileoverview Runs the resolver over every recorded case and over the whole catalog. What upstream
 * records about a cycle (its name, codename, newest patch, identifiers) is the expected answer.
 * @module tests/services/resolver/resolver-cases.test
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { UpstreamRelease } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, productNamed } from '../../helpers/catalog.js';
import { type Outline, outline } from '../../helpers/resolution.js';

interface ResolverCase {
  expect: { cycle?: string; outcome: Outline['outcome']; product?: string };
  product: string;
  version?: string;
}

const cases: ResolverCase[] = JSON.parse(
  readFileSync(new URL('../../fixtures/resolver-cases.json', import.meta.url), 'utf8'),
);
const products = catalogBody().result;
const releases = products.flatMap((product) =>
  product.releases.map((release) => ({ product, release })),
);

/** Cycles whose bare name people use for a whole series, so naming one exactly does not settle it. */
const SERIES_NAMES = [
  'mssqlserver 10.00',
  'mssqlserver 10.50-r2',
  'mssqlserver 11.0',
  'mssqlserver 12.0',
  'mssqlserver 13.0',
  'mssqlserver 9.0',
  'samsung-galaxy-tab galaxy-tab-active',
  'samsung-mobile galaxy-z-flip',
  'samsung-mobile gear-s',
  'surface go',
  'surface pro',
  'windows-server 2003',
];

/** Every product a result names as an answer. */
const productsIn = (found: Outline) =>
  found.product ? [found.product] : Object.keys(found.candidates ?? {});

/** The cycles, as `product cycle`, that `ask` does not match. */
function unmatched(
  listed: typeof releases,
  ask: (product: string, release: UpstreamRelease) => Outline,
): string[] {
  return listed
    .filter(({ product, release }) => {
      const found = ask(product.name, release);
      return found.product !== product.name || found.cycle !== release.name;
    })
    .map(({ product, release }) => `${product.name} ${release.name}`)
    .toSorted();
}

describe('recorded cases', () => {
  it.each(
    cases.map((item) => ({
      ...item,
      title: [item.product, item.version].filter(Boolean).join(' | '),
    })),
  )('$title', ({ expect: expected, product, version }) => {
    expect(outline(product, version)).toMatchObject(expected);
  });

  it('never match when a miss is expected', () => {
    const misses = cases.filter(({ expect: { outcome } }) => outcome.endsWith('_not_found'));
    expect(misses.length).toBeGreaterThan(200);
    const matched = misses.filter((item) => outline(item.product, item.version).cycle);
    expect(matched).toEqual([]);
  });
});

describe('every product of the catalog', () => {
  it('is found by its name, label, and aliases', () => {
    const lost = products.flatMap(({ aliases, label, name }) =>
      [name, label, ...aliases].filter((spelling) => outline(spelling).product !== name),
    );
    expect(lost).toEqual([]);
  });

  it('is found by each of its CPEs and purls', () => {
    const lost = products.flatMap(({ identifiers, name }) =>
      identifiers
        .filter(({ type }) => type === 'cpe' || type === 'purl')
        .filter(({ id }) => !productsIn(outline(id)).includes(name))
        .map(({ id }) => `${name}: ${id}`),
    );
    expect(lost).toEqual([]);
  });

  it.each<[string, (name: string, label: string, cycle: string) => string]>([
    ['between its name and the version', (_, label, cycle) => `${label} zqxj ${cycle}`],
    ['in front of its name', (_, label, cycle) => `zqxj ${label} ${cycle}`],
    ['as the namespace of its image', (name) => `zqxj/${name}:1.2.3`],
  ])('is missed when an unknown word stands %s', (_, write) => {
    const found = products
      .map(({ label, name, releases: [newest] }) => write(name, label, newest?.name ?? '1'))
      .filter((text) => !outline(text).outcome.endsWith('_not_found'));
    expect(found).toEqual([]);
  });

  it('is not found by name for the package of a language registry', () => {
    const listed = new Set(
      products.flatMap(({ identifiers }) => identifiers.map(({ id }) => id.toLowerCase())),
    );
    const found = products
      .flatMap(({ name }) => ['npm', 'maven', 'pypi', 'nuget'].map((type) => `pkg:${type}/${name}`))
      // Upstream does not list Electron's own package, so the server does.
      .filter((base) => !listed.has(base) && base !== 'pkg:npm/electron')
      .filter((base) => outline(`${base}@1.2.3`).outcome !== 'product_not_found');
    expect(found).toEqual([]);
  });
});

describe('every cycle of the catalog', () => {
  it('is found by its name, except the twelve that name a series', () => {
    expect(releases).toHaveLength(9618);
    expect(unmatched(releases, (product, { name }) => outline(product, name))).toEqual(
      SERIES_NAMES,
    );
  });

  it('keeps itself among the candidates when its name means a series', () => {
    for (const listed of SERIES_NAMES) {
      const [product = '', cycle] = listed.split(' ');
      const found = outline(product, cycle);
      expect(found.outcome, listed).toBe('ambiguous_cycle');
      expect(found.cycles, listed).toContain(cycle);
    }
  });

  it('is found when its name follows the product in one text', () => {
    // `SQLite 3` and `pgAdmin 4` are also what the products are called.
    const alsoProductNames = ['pgadmin 4', 'sqlite 3'];
    expect(unmatched(releases, (product, { name }) => outline(`${product} ${name}`))).toEqual(
      [...SERIES_NAMES, ...alsoProductNames].toSorted(),
    );
  });

  it('is found by its newest patch', () => {
    const numbered = releases.filter(({ product, release: { latest, name } }) => {
      const number = /^\d+(?:\.\d+)*/.exec(name)?.[0];
      const isScaled = number && latest && `${latest.name}.`.startsWith(`${number}.`);
      // Editions of Windows share a build, and Java before 5 has a test of its own.
      const isApart =
        product.name === 'windows' || (product.name === 'oracle-jdk' && /^1\./.test(name));
      return isScaled && !isApart && !productNamed(product.name).hasModels;
    });
    expect(numbered.length).toBeGreaterThan(6000);
    // A finer cycle, or the plain one beside an LTS, covers the newest patch of these.
    expect(unmatched(numbered, (product, { latest }) => outline(product, latest?.name))).toEqual([
      'amazon-rds-mysql 8.0',
      'horizon 7',
      'mulesoft-runtime 4.6-lts',
      'mulesoft-runtime 4.9-lts',
      'unity 2021',
    ]);
  });

  it('is an answer to its codename', () => {
    const lost = releases
      .filter(({ release: { codename } }) => codename)
      .filter(({ product, release: { codename, name } }) => {
        const { cycle, cycles = [] } = outline(product.name, codename ?? '');
        return cycle !== name && !cycles.includes(name);
      })
      .map(({ product, release }) => `${product.name} ${release.name} '${release.codename}'`);
    expect(lost).toEqual([]);
  });
});

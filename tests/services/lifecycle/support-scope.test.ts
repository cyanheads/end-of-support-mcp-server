/**
 * @fileoverview Tests for which cycles a list covers. A product that falls out of the scope unnoticed
 * would be missing from a renewal plan.
 * @module tests/services/lifecycle/support-scope.test
 */

import { describe, expect, it } from 'vitest';
import {
  readEntry,
  readScope,
  type ScopeRequest,
  type SupportScope,
} from '@/services/lifecycle/support-scope.js';
import { catalogIndex, namesOf, productNamed } from '../../helpers/catalog.js';

const ALL_POSTGRES = namesOf(productNamed('postgresql').cycles);
const SQL_SERVER_2016 = ['13.0-sp3-acp', '13.0-sp3', '13.0-sp2', '13.0-sp1', '13.0'];

function scopeOf(request: Partial<ScopeRequest>): SupportScope {
  const index = catalogIndex();
  const readings = (request.products ?? []).map((text) => readEntry(index, text));
  return readScope(index, { products: [], ...request }, readings);
}

/** The cycles in scope by product, as `[product, cycles]` pairs in order. */
function covered({ cycles }: SupportScope): [string, string[]][] {
  return [...cycles].map(([product, own]) => [product.name, namesOf(own)]);
}

/** The products in scope, in order. */
function products(request: Partial<ScopeRequest>): string[] {
  return namesOf(scopeOf(request).cycles.keys());
}

describe('without a limit', () => {
  it('is the whole catalog, by name', () => {
    const { cycles, entries, unresolved } = scopeOf({});
    const names = namesOf(cycles.keys());
    expect(names).toHaveLength(490);
    expect(names).toEqual(names.toSorted());
    expect([...cycles.values()].flat()).toHaveLength(9618);
    expect(entries).toEqual([]);
    expect(unresolved).toEqual([]);
  });
});

describe('a named product', () => {
  it('counts whole without a version', () => {
    const scope = scopeOf({ products: ['PostgreSQL'] });
    expect(covered(scope)).toEqual([['postgresql', ALL_POSTGRES]]);
    expect(scope.entries).toMatchObject([
      { input: 'PostgreSQL', meanings: [{ product: { name: 'postgresql' } }], systems: [] },
    ]);
    // No cycles on a meaning says that the whole product counts.
    expect(scope.entries[0]?.meanings[0]).not.toHaveProperty('cycles');
  });

  it('counts as the release its version means', () => {
    const scope = scopeOf({ products: ['EKS 1.35'] });
    expect(covered(scope)).toEqual([['amazon-eks', ['1.35']]]);
    expect(scope.entries[0]?.meanings[0]?.cycles).toHaveLength(1);
  });

  it('counts as every release an open version fits', () => {
    const scope = scopeOf({ products: ['SQL Server 2016'] });
    expect(covered(scope)).toEqual([['mssqlserver', SQL_SERVER_2016]]);
    expect(namesOf(scope.entries[0]?.meanings[0]?.cycles ?? [])).toEqual(SQL_SERVER_2016);
  });

  it('counts as all of them, past the twenty candidates an answer shows', () => {
    const [entry] = scopeOf({ products: ['Windows 10'] }).entries;
    const listed = namesOf(entry?.meanings[0]?.cycles ?? []);
    const windows10 = namesOf(productNamed('windows').cycles).filter((name) =>
      name.startsWith('10-'),
    );
    expect(windows10).toHaveLength(28);
    expect(listed).toEqual(windows10);
  });

  it('counts whole when it is named once with a version and once without', () => {
    for (const inputs of [
      ['PostgreSQL 14', 'postgres'],
      ['postgres', 'PostgreSQL 14'],
    ]) {
      const scope = scopeOf({ products: inputs });
      expect(covered(scope)).toEqual([['postgresql', ALL_POSTGRES]]);
      expect(scope.entries.map(({ input }) => input)).toEqual(inputs);
    }
  });

  it('adds up over several entries, in upstream order and without repeats', () => {
    const scope = scopeOf({
      products: ['PostgreSQL 14', 'nginx 1.30', 'pg 17', 'PostgreSQL 14.2'],
    });
    expect(covered(scope)).toEqual([
      ['nginx', ['1.30']],
      ['postgresql', ['17', '14']],
    ]);
    expect(scope.entries).toHaveLength(4);
  });
});

describe('a name that several products share', () => {
  it('means each product that has the version', () => {
    const scope = scopeOf({ products: ['Java 8'] });
    expect(covered(scope)).toEqual([
      ['alibaba-dragonwell', ['8']],
      ['amazon-corretto', ['8']],
      ['azul-zulu', ['8']],
      ['bellsoft-liberica', ['8']],
      ['eclipse-temurin', ['8']],
      ['ibm-semeru-runtime', ['8']],
      ['oracle-jdk', ['8']],
      ['redhat-build-of-openjdk', ['8']],
    ]);
    expect(scope.entries).toHaveLength(1);
    expect(scope.entries[0]?.meanings).toHaveLength(8);
  });

  it('means each of them whole without a version', () => {
    const scope = scopeOf({ products: ['java'] });
    expect([...scope.cycles.keys()]).toHaveLength(14);
    for (const [product, cycles] of scope.cycles) expect(cycles).toEqual(product.cycles);
  });

  it('means nothing when none of them has the version', () => {
    const scope = scopeOf({ products: ['Java 99'] });
    expect(covered(scope)).toEqual([]);
    expect(scope.entries).toEqual([]);
    expect(scope.unresolved).toMatchObject([
      { input: 'Java 99', resolution: { outcome: 'ambiguous_product' } },
    ]);
  });
});

describe('a text that adds nothing', () => {
  it.each([
    ['Frobnicator 3', 'product_not_found'],
    ['elasticsearch 8.11.1', 'cycle_not_found'],
    ['PostgreSQL 99', 'cycle_not_found'],
  ])('is reported: %s', (input, outcome) => {
    const scope = scopeOf({ products: [input] });
    expect(scope).toMatchObject({ entries: [], unresolved: [{ input, resolution: { outcome } }] });
    // It must not fall back to the whole catalog.
    expect(scope.cycles.size).toBe(0);
  });

  it('leaves the other entries alone', () => {
    const scope = scopeOf({ products: ['Frobnicator 3', 'EKS 1.35'] });
    expect(covered(scope)).toEqual([['amazon-eks', ['1.35']]]);
    expect(scope.unresolved.map(({ input }) => input)).toEqual(['Frobnicator 3']);
  });
});

describe('a category and a tag', () => {
  it.each<[string, Partial<ScopeRequest>, string[]]>([
    ['a category', { category: 'standard' }, ['pci-dss', 'tls']],
    ['a category in another casing', { category: 'Standard' }, ['pci-dss', 'tls']],
    [
      'a tag with a space for its hyphen',
      { tag: 'Red Hat' },
      [
        'ansible',
        'ansible-core',
        'keycloak',
        'red-hat-ansible-automation-platform',
        'red-hat-openshift',
        'redhat-build-of-openjdk',
        'redhat-jboss-eap',
        'redhat-satellite',
        'rhel',
      ],
    ],
    [
      'both at once',
      { category: 'os', tag: 'microsoft' },
      [
        'windows',
        'windows-embedded',
        'windows-nano-server',
        'windows-server',
        'windows-server-core',
      ],
    ],
    ['a category nothing has', { category: 'spaceship' }, []],
    ['a tag nothing has', { tag: 'spaceship' }, []],
    ['a category and a tag no product has together', { category: 'standard', tag: 'apple' }, []],
  ])('limit the catalog: %s', (_, request, expected) => {
    expect(products(request)).toEqual(expected);
  });

  it('keep every cycle of a product they let through', () => {
    const { cycles } = scopeOf({ category: 'database' });
    expect(cycles.size).toBe(27);
    for (const [product, own] of cycles) expect(own).toEqual(product.cycles);
  });

  it('limit named products as well, without calling them unresolved', () => {
    const scope = scopeOf({ products: ['PostgreSQL 14', 'nginx'], category: 'database' });
    expect(covered(scope)).toEqual([['postgresql', ['14']]]);
    expect(scope.entries.map(({ input }) => input)).toEqual(['PostgreSQL 14', 'nginx']);
    expect(scope.unresolved).toEqual([]);
    expect(scope.excluded).toMatchObject([
      { product: { name: 'nginx' }, byCategory: true, byTag: false },
    ]);
  });

  it('records deduplicated excluded products with the filters that dropped them', () => {
    const byCategory = scopeOf({ products: ['php 8.2', 'php 8.3', 'ubuntu'], category: 'os' });
    expect(byCategory.excluded).toMatchObject([
      { product: { name: 'php' }, byCategory: true, byTag: false },
    ]);

    const byTag = scopeOf({ products: ['EKS', 'Windows 10'], tag: 'microsoft' });
    expect(byTag.excluded).toMatchObject([
      { product: { name: 'amazon-eks' }, byCategory: false, byTag: true },
    ]);

    const byBoth = scopeOf({
      products: ['php', 'ubuntu', 'mssqlserver', 'windows'],
      category: 'os',
      tag: 'microsoft',
    });
    expect(
      byBoth.excluded.map(({ byCategory: cat, byTag: t, product }) => [product.name, cat, t]),
    ).toEqual([
      ['mssqlserver', true, false],
      ['php', true, true],
      ['ubuntu', false, true],
    ]);

    const group = scopeOf({ products: ['java'], tag: 'microsoft' });
    expect(namesOf(group.cycles.keys())).toEqual(['microsoft-build-of-openjdk']);
    expect(group.excluded).toHaveLength(13);
    expect(group.excluded.every(({ byCategory: cat, byTag: t }) => !cat && t)).toBe(true);

    // Without products, no product is reported as excluded.
    expect(scopeOf({ category: 'os' }).excluded).toEqual([]);
  });

  it('do not add products beside the named ones', () => {
    expect(products({ products: ['PostgreSQL'], tag: 'database' })).toEqual(['postgresql']);
  });
});

describe('the systems an entry names', () => {
  const systemsOf = (input: string) =>
    scopeOf({ products: [input] }).entries[0]?.systems.map(({ cycle, product }) =>
      [product.name, cycle?.name].filter(Boolean).join(' '),
    );

  it.each([
    ['its host', 'nginx on Ubuntu 20.04', ['ubuntu 20.04']],
    ['its packager', 'nginx 1.22.1-9+deb12u1', ['debian 12']],
    ['the base of its image', 'postgres:14-bullseye', ['debian 11']],
    ['none', 'PostgreSQL 14', []],
  ])('are listed: %s', (_, input, systems) => {
    expect(systemsOf(input)).toEqual(systems);
  });

  it('do not join the scope', () => {
    expect(products({ products: ['nginx on Ubuntu 20.04'] })).toEqual(['nginx']);
  });

  it('leave out the system a device runs, which the text does not name', () => {
    expect(systemsOf('iPhone 12')).toEqual([]);
  });
});

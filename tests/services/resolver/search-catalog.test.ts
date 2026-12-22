/**
 * @fileoverview Tests for finding products by words, category, tag, or identifier, and for naming the
 * filter to blame when nothing is left.
 * @module tests/services/resolver/search-catalog.test
 */

import { describe, expect, it } from 'vitest';
import { filterCycles } from '@/services/resolver/filter-cycles.js';
import {
  type CatalogSearch,
  type SearchFilters,
  searchCatalog,
} from '@/services/resolver/search-catalog.js';
import { catalogIndex } from '../../helpers/catalog.js';
import { namesOf } from '../../helpers/lifecycle.js';

const search = (filters: SearchFilters): CatalogSearch => searchCatalog(catalogIndex(), filters);

/** The products found, in order. */
function found(filters: SearchFilters): string[] {
  return search(filters).matches.map(({ product }) => product.name);
}

/** The products a text finds, each with the cycles that hold the rest of its words. */
function withCycles(text: string): Record<string, string[] | undefined> {
  return Object.fromEntries(
    search({ text }).matches.map(({ cycles, product }) => [
      product.name,
      cycles && namesOf(cycles),
    ]),
  );
}

describe('without filters', () => {
  it('lists the whole catalog by name', () => {
    const { matches, toDrop, unmatched } = search({});
    const names = matches.map(({ product }) => product.name);
    expect(names).toHaveLength(490);
    expect(names).toEqual(names.toSorted());
    expect(matches.every(({ cycles }) => cycles === undefined)).toBe(true);
    expect({ toDrop, unmatched }).toEqual({ toDrop: undefined, unmatched: [] });
  });
});

describe('text found in the names of products', () => {
  it('puts the exact name or alias first, then the others by name', () => {
    expect(found({ text: 'postgres' })).toEqual([
      'postgresql',
      'amazon-aurora-postgresql',
      'amazon-rds-postgresql',
      'azure-database-for-postgresql',
      'heroku-postgres',
    ]);
    expect(found({ text: 'windows' }).slice(0, 6)).toEqual([
      'windows',
      'windows-embedded',
      'windows-nano-server',
      'windows-powershell',
      'windows-server',
      'windows-server-core',
    ]);
  });

  it('puts products matched only by a cycle last', () => {
    // GitHub's Windows runner images hold the word in their releases, not in the product's name.
    const names = found({ text: 'windows' });
    expect(names.indexOf('github-actions-runner-images')).toBeGreaterThanOrEqual(6);
  });

  it.each([
    ['an alias', 'pgsql', 'postgresql'],
    ['the label', 'Node.js', 'nodejs'],
    ['a name with other separators', 'amazon eks', 'amazon-eks'],
    ['a name in another casing', 'NGINX', 'nginx'],
    ['a name this server adds', 'sql server', 'mssqlserver'],
  ])('knows %s: %s', (_, text, product) => {
    const [first] = search({ text }).matches;
    expect(first?.product.name).toBe(product);
    expect(first).not.toHaveProperty('cycles');
  });

  it('matches the beginning of a word and not its middle', () => {
    expect(found({ text: 'postg' })).toContain('postgresql');
    expect(found({ text: 'gresql' })).toEqual([]);
  });

  it('takes a group name as a name of each of its products', () => {
    expect(found({ text: 'jdk' })).toEqual([
      'alibaba-dragonwell',
      'amazon-corretto',
      'azul-zulu',
      'bellsoft-liberica',
      'eclipse-temurin',
      'graalvm-ce',
      'ibm-semeru-runtime',
      'mandrel',
      'microsoft-build-of-openjdk',
      'openjdk-builds-from-oracle',
      'oracle-graalvm',
      'oracle-jdk',
      'redhat-build-of-openjdk',
      'sapmachine',
    ]);
  });
});

describe('text found in the names of cycles', () => {
  it('finds a phone by its model', () => {
    expect(withCycles('galaxy s21')).toEqual({
      'samsung-mobile': [
        'galaxy-s21-fe-5g',
        'galaxy-s21-ultra-5g',
        'galaxy-s21+-5g',
        'galaxy-s21-5g',
      ],
    });
    expect(withCycles('fold 4')).toEqual({ 'samsung-mobile': ['galaxy-z-fold4'] });
  });

  it('finds a release by its codename, in every product that has it', () => {
    expect(withCycles('noble')).toEqual({ opnsense: ['21.7'], ubuntu: ['24.04'] });
  });

  it('looks for the words the product lacks in one cycle', () => {
    expect(withCycles('ubuntu noble')).toEqual({ ubuntu: ['24.04'] });
    expect(withCycles('windows 24h2')).toEqual({
      windows: ['11-24h2-iot-lts', '11-24h2-e-lts', '11-24h2-e', '11-24h2-w'],
    });
    expect(withCycles('ubuntu jammy noble')).toEqual({});
  });

  it('finds Windows 11 in Windows and in the runner images built on it', () => {
    const { windows, ...others } = withCycles('windows 11');
    expect(windows).toHaveLength(16);
    expect(others).toEqual({
      'github-actions-runner-images': ['windows-11-vs2026-arm64', 'windows-11-arm64'],
    });
  });

  it.each([
    ['rhel9', 'rhel', ['9']],
    ['node18', 'nodejs', ['18']],
    ['debian12', 'debian', ['12']],
    ['ubuntu22.04', 'ubuntu', ['22.04']],
    ['centos7', 'centos', ['7']],
    ['ios17', 'ios', ['17']],
    ['win11 24h2', 'windows', ['11-24h2-iot-lts', '11-24h2-e-lts', '11-24h2-e', '11-24h2-w']],
  ])('splits a name from the number written against it: %s', (text, product, cycles) => {
    expect(withCycles(text)[product]).toEqual(cycles);
  });

  it('does not split what one release is called', () => {
    expect(Object.keys(withCycles('fold4'))).toEqual(['samsung-mobile']);
    expect(Object.keys(withCycles('s21'))).not.toContain('samsung-galaxy-tab');
  });

  it('joins a number to the word before it, even when that word names the product', () => {
    expect(withCycles('galaxy watch 4')).toEqual({
      'samsung-galaxy-watch': ['galaxy-watch4-classic', 'galaxy-watch4'],
    });
    expect(withCycles('galaxy watch 7')).toEqual({ 'samsung-galaxy-watch': ['galaxy-watch7'] });
  });

  it('finds the release of a patch when the text names the product', () => {
    expect(withCycles('ubuntu 22.04.3')).toEqual({ ubuntu: ['22.04'] });
    // Cisco's system has a release 17.5 of its own.
    expect(withCycles('ios 17.5')).toMatchObject({ ios: ['17'], 'cisco-ios-xe': ['17.5'] });
    // Without a name, every product with a release 22 would fit.
    expect(withCycles('22.04.3')).toEqual({});
  });

  it('knows the editions of Windows', () => {
    expect(withCycles('windows 11 24h2 enterprise')).toEqual({ windows: ['11-24h2-e'] });
    expect(withCycles('windows 10 home').windows).toHaveLength(14);
  });

  it('takes a number for the releases under it', () => {
    const cycles = withCycles('python 3').python;
    expect(cycles).toHaveLength(16);
    expect(cycles).not.toContain('2.7');
  });
});

describe('the cycles of a product found by text', () => {
  const PRODUCTS = catalogIndex().products;

  /** What people write for the newest release of a product, in one form per product. */
  const phrases = PRODUCTS.filter((_, i) => i % 6 === 0).flatMap(({ aliases, cycles, name }, i) => {
    const [newest] = cycles;
    if (!newest) return [];
    const spelling = aliases[0] ?? name;
    const number = newest.latest?.name ?? newest.name;
    if (i % 3 === 0) return [`${spelling} ${newest.name}`];
    return [i % 3 === 1 ? `${spelling}${newest.name}` : `${name} ${number}`];
  });

  it.each([
    'rhel9',
    'rhel 9.4',
    'java 17.0.9',
    'jdk 17',
    'jdk17',
    'Django6.1',
    'kube 1.30',
    'aurora mysql 8.0',
    'mysql 8',
    'galaxy watch 4',
    'windows 10 home',
    'win11 24h2',
    'windows server 2019',
    'sql server 2022',
    ...phrases,
  ])('are the ones the same text narrows it to: %s', (text) => {
    const matches = searchCatalog(catalogIndex(), { text }).matches.filter(({ cycles }) => cycles);
    const narrowed = matches.map(({ product }) =>
      namesOf(filterCycles(catalogIndex(), product, text)),
    );
    expect(narrowed).toEqual(matches.map(({ cycles }) => namesOf(cycles ?? [])));
  });

  it.each([
    ['go 1.21.5', ['go']],
    ['vue 3.5.2', ['vue']],
  ])(
    'belong to products with that name, not to ones whose name begins like it: %s',
    (text, names) => {
      expect(found({ text })).toEqual(names);
    },
  );
});

describe('a category or a tag', () => {
  it.each<[string, SearchFilters, number]>([
    ['a category', { category: 'database' }, 27],
    ['a category in another casing', { category: 'Database' }, 27],
    ['a category with a space for its hyphen', { category: 'Server App' }, 177],
    ['a tag', { tag: 'microsoft' }, 21],
    ['a tag in another casing', { tag: 'Microsoft' }, 21],
    ['a tag with a space for its hyphen', { tag: 'java distribution' }, 14],
  ])('finds every product with it: %s', (_, filters, count) => {
    const names = found(filters);
    expect(names).toHaveLength(count);
    expect(names).toEqual(names.toSorted());
  });

  it('is the whole word', () => {
    expect(search({ tag: 'micro' })).toMatchObject({ matches: [], unmatched: ['tag'] });
    expect(search({ category: 'data' })).toMatchObject({ matches: [], unmatched: ['category'] });
  });
});

describe('an identifier', () => {
  it.each([
    ['cpe:2.3:a:postgresql:postgresql:14.2:*:*:*:*:*:*:*', ['postgresql']],
    ['cpe:/a:postgresql:postgresql:14.2', ['postgresql']],
    ['CPE:2.3:a:PostgreSQL:PostgreSQL:14.2:*:*:*:*:*:*:*', ['postgresql']],
    ['cpe:2.3:a:postgresql:postgresql', ['postgresql']],
    ['cpe:2.3:o:microsoft:windows_server_2012:r2:*:*:*:*:*:x64:*', ['windows-server']],
    ['pkg:npm/express@4.18.2', ['express']],
    ['pkg:npm/express', ['express']],
    ['pkg:npm/%40angular/core@17.0.0', ['angular']],
    ['pkg:deb/debian/nginx@1.22.1-9?distro=debian-12', ['nginx']],
    ['pkg:docker/library/postgres@14-bullseye', ['postgresql']],
    ['  pkg:npm/express@4.18.2  ', ['express']],
  ])('finds its product, whatever version is inside: %s', (identifier, products) => {
    expect(found({ identifier })).toEqual(products);
  });

  it.each([
    'cpe:2.3:a:redhat:ansible:2.9.27:*:*:*:*:*:*:*',
    'cpe:2.3:a:redhat:ansible',
    'pkg:github/ansible/ansible@v2.16.0',
  ])('finds every product that shares it: %s', (identifier) => {
    expect(found({ identifier })).toEqual(['ansible', 'ansible-core']);
  });

  it.each(['pkg:npm/openssl@1.0.0', 'cpe:2.3:a:acme:postgresql:1.0:*:*:*:*:*:*:*', 'postgresql'])(
    'finds nothing for %s',
    (identifier) => {
      expect(search({ identifier })).toEqual({ matches: [], unmatched: ['identifier'] });
    },
  );
});

describe('several filters', () => {
  it('all have to hold', () => {
    expect(found({ category: 'os', tag: 'microsoft' })).toEqual([
      'windows',
      'windows-embedded',
      'windows-nano-server',
      'windows-server',
      'windows-server-core',
    ]);
    expect(found({ category: 'os', tag: 'microsoft', text: 'server' })).toEqual([
      'windows-nano-server',
      'windows-server',
      'windows-server-core',
    ]);
    expect(found({ identifier: 'pkg:npm/express@4.18.2', category: 'framework' })).toEqual([
      'express',
    ]);
  });

  it('keep the order and the cycles of the text', () => {
    expect(found({ text: 'postgres', tag: 'database' })[0]).toBe('postgresql');
    const [match] = search({ text: 'ubuntu noble', category: 'os' }).matches;
    expect(match?.product.name).toBe('ubuntu');
    expect(namesOf(match?.cycles ?? [])).toEqual(['24.04']);
  });
});

describe('when nothing is left', () => {
  it.each<[string, SearchFilters, CatalogSearch['unmatched']]>([
    ['the text', { text: 'frobnicator' }, ['text']],
    ['a text without a word', { text: ' -- ' }, ['text']],
    ['the category', { category: 'spaceship' }, ['category']],
    ['the text beside a good category', { text: 'frobnicator', category: 'os' }, ['text']],
    ['two filters', { category: 'spaceship', tag: 'nobody' }, ['category', 'tag']],
  ])('names what matches nothing alone: %s', (_, filters, unmatched) => {
    expect(search(filters)).toEqual({ matches: [], unmatched });
  });

  it.each<[string, SearchFilters, CatalogSearch['toDrop']]>([
    // 2 products are standards, 21 are Microsoft's.
    ['the narrower of two', { category: 'standard', tag: 'microsoft' }, 'category'],
    // SQLite is a database, and no database is by Palo Alto Networks, so only dropping the tag helps.
    [
      'the only one that helps, though another is narrower',
      { text: 'sqlite', category: 'database', tag: 'palo-alto-networks' },
      'tag',
    ],
    ['the text', { text: 'postgres', category: 'os' }, 'text'],
  ])('names the filter to drop: %s', (_, filters, toDrop) => {
    expect(search(filters)).toEqual({ matches: [], unmatched: [], toDrop });
  });

  it('names none when dropping one is not enough', () => {
    const { matches, toDrop, unmatched } = search({
      category: 'standard',
      tag: 'microsoft',
      text: 'python',
    });
    expect({ matches, toDrop, unmatched }).toEqual({
      matches: [],
      toDrop: undefined,
      unmatched: [],
    });
  });

  it('names nothing when there is a result', () => {
    expect(search({ category: 'standard' })).not.toHaveProperty('toDrop');
  });
});

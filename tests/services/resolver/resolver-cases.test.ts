/**
 * @fileoverview Runs the resolver over every recorded case and over the whole catalog. What upstream
 * records about a cycle (its name, codename, newest patch, identifiers) is the expected answer.
 * @module tests/services/resolver/resolver-cases.test
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CYCLE_PREFIXES } from '@/services/resolver/resolver-tables.js';
import type { UpstreamProduct, UpstreamRelease } from '@/services/snapshot/upstream-schema.js';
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

/** One case per product, so no test walks the whole catalog. */
const catalog = products.map((product) => [product.name, product] as const);

/** The longest list one case asks for. Phone makers have hundreds of models. */
const CHUNK_SIZE = 100;

/** Every release, in one case for each product or for each part of a long one. */
const releaseChunks = products.flatMap((product) => {
  const { name, releases } = product;
  const starts = releases.flatMap((_, i) => (i % CHUNK_SIZE === 0 ? [i] : []));
  return starts.map((start) => ({
    name,
    product,
    releases: releases.slice(start, start + CHUNK_SIZE),
    title: starts.length > 1 ? `${name} from ${start}` : name,
  }));
});

/** Cycles whose bare name people use for a whole series, so naming one exactly does not settle it. */
const SERIES_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
  ['mssqlserver', ['10.00', '10.50-r2', '11.0', '12.0', '13.0', '9.0']],
  ['mulesoft-runtime', ['4.6', '4.9']],
  ['samsung-galaxy-tab', ['galaxy-tab-active']],
  ['samsung-mobile', ['galaxy-z-flip', 'gear-s']],
  ['surface', ['go', 'pro']],
  ['windows-server', ['2003']],
]);

/** Cycles that are also what the product is called: `SQLite 3`, `pgAdmin 4`. */
const PRODUCT_NAMES: ReadonlyMap<string, readonly string[]> = new Map([
  ['pgadmin', ['4']],
  ['sqlite', ['3']],
]);

/** Cycles whose newest patch belongs to a finer one, or is that of two lines at once. */
const COVERED_PATCHES: ReadonlyMap<string, readonly string[]> = new Map([
  ['amazon-rds-mysql', ['8.0']],
  ['horizon', ['7']],
  ['mulesoft-runtime', ['4.6', '4.6-lts', '4.9', '4.9-lts']],
  ['unity', ['2021']],
]);

/** Every product a result names as an answer. */
const productsIn = (found: Outline) =>
  found.product ? [found.product] : Object.keys(found.candidates ?? {});

/** The names of the releases that `ask` does not match. */
function unmatched(
  product: UpstreamProduct,
  releases: readonly UpstreamRelease[],
  ask: (release: UpstreamRelease) => Outline,
): string[] {
  return releases
    .filter((release) => {
      const found = ask(release);
      return found.product !== product.name || found.cycle !== release.name;
    })
    .map(({ name }) => name)
    .toSorted();
}

/** The releases whose newest patch counts on from their name. */
function listPatched({ name: product, releases }: UpstreamProduct): UpstreamRelease[] {
  // Editions of Windows share a build, and a model has no patches.
  if (product === 'windows' || productNamed(product).hasModels) return [];
  return releases.filter(({ latest, name }) => {
    const number = /^\d+(?:\.\d+)*/.exec(name)?.[0];
    // Java before 5 has a test of its own.
    if (product === 'oracle-jdk' && /^1\./.test(name)) return false;
    return number !== undefined && latest && `${latest.name}.`.startsWith(`${number}.`);
  });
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

/** Products' own packages that upstream does not list, so the server does. */
const OWN_PACKAGES = ['pkg:npm/electron', 'pkg:pypi/ansible-core', 'pkg:pypi/plone'];

describe('every product of the catalog', () => {
  it.each(catalog)('%s is found by its name, label, and aliases', (_, product) => {
    const { aliases, label, name } = product;
    const lost = [name, label, ...aliases].filter((spelling) => outline(spelling).product !== name);
    expect(lost).toEqual([]);
  });

  it.each(catalog)('%s is found by each of its CPEs and purls', (_, { identifiers, name }) => {
    const lost = identifiers
      .filter(({ type }) => type === 'cpe' || type === 'purl')
      .filter(({ id }) => !productsIn(outline(id)).includes(name));
    expect(lost).toEqual([]);
  });

  it('keeps the number in its name out of a version behind a sign', () => {
    const texts = products.flatMap(({ aliases, label, name, releases: [newest] }) =>
      [name, label, ...aliases]
        .filter((spelling) => newest && /\d/.test(spelling))
        .flatMap((spelling) =>
          [', ', '; ', ': ', ' - ', ' '].map((sign) => ({
            cycle: newest?.name,
            product: name,
            text: `${spelling}${sign}${newest?.name}`,
          })),
        ),
    );
    expect(texts.length).toBeGreaterThan(100);
    const lost = texts.filter(({ cycle, product, text }) => {
      const found = outline(text);
      return found.product !== product || found.cycle !== cycle;
    });
    expect(lost.map(({ text }) => text)).toEqual([]);
  });

  it.each(catalog)('%s is missed beside an unknown word', (_, { label, name, releases }) => {
    const cycle = releases[0]?.name ?? '1';
    const found = [`${label} zqxj ${cycle}`, `zqxj ${label} ${cycle}`, `zqxj/${name}:1.2.3`].filter(
      (text) => !outline(text).outcome.endsWith('_not_found'),
    );
    expect(found).toEqual([]);
  });

  it('is not found by name for the package of a language registry', () => {
    const listed = new Set(
      products.flatMap(({ identifiers }) => identifiers.map(({ id }) => id.toLowerCase())),
    );
    const found = products
      .flatMap(({ name }) => ['npm', 'maven', 'pypi', 'nuget'].map((type) => `pkg:${type}/${name}`))
      .filter((base) => !listed.has(base) && !OWN_PACKAGES.includes(base))
      .filter((base) => outline(`${base}@1.2.3`).outcome !== 'product_not_found');
    expect(found).toEqual([]);
  });
});

describe('every cycle of the catalog', () => {
  it('is covered by the tests below', () => {
    expect(releaseChunks.flatMap(({ releases }) => releases)).toHaveLength(9618);
    expect([...SERIES_NAMES.values()].flat()).toHaveLength(14);
    expect(products.flatMap(listPatched).length).toBeGreaterThan(6000);
    const names = new Set(products.map(({ name }) => name));
    for (const exceptions of [SERIES_NAMES, PRODUCT_NAMES, COVERED_PATCHES]) {
      expect([...exceptions.keys()].filter((name) => !names.has(name))).toEqual([]);
    }
  });

  /** The exceptions among the releases of one case. */
  const among = (releases: readonly UpstreamRelease[], exceptions: readonly string[] = []) =>
    exceptions.filter((exception) => releases.some(({ name }) => name === exception));

  it.each(releaseChunks)('of $title is found by its name', ({ name, product, releases }) => {
    const lost = unmatched(product, releases, (release) => outline(name, release.name));
    expect(lost).toEqual(among(releases, SERIES_NAMES.get(name)));
  });

  it.each([...SERIES_NAMES].flatMap(([name, cycles]) => cycles.map((cycle) => [name, cycle])))(
    'stays among the candidates when its name means a series: %s %s',
    (product, cycle) => {
      const found = outline(product, cycle);
      expect(found.outcome).toBe('ambiguous_cycle');
      expect(found.cycles).toContain(cycle);
    },
  );

  it.each(releaseChunks)(
    'of $title is found when its name follows the product',
    ({ name, product, releases }) => {
      const lost = unmatched(product, releases, (release) => outline(`${name} ${release.name}`));
      expect(lost).toEqual(among(releases, SERIES_NAMES.get(name) ?? PRODUCT_NAMES.get(name)));
    },
  );

  it.each(catalog.filter(([, product]) => listPatched(product).length > 0))(
    'of %s is found by its newest patch',
    (name, product) => {
      const lost = unmatched(product, listPatched(product), ({ latest }) =>
        outline(name, latest?.name),
      );
      expect(lost).toEqual(COVERED_PATCHES.get(name) ?? []);
    },
  );

  it.each([...CYCLE_PREFIXES])(
    'of %s is found by its newest patch behind the name, with %s in front',
    (name, prefix) => {
      const product = products.find((candidate) => candidate.name === name);
      const patched = (product?.releases ?? []).filter(
        (release) => release.latest && release.name.startsWith(prefix),
      );
      expect(patched.length).toBeGreaterThan(10);
      const lost = patched.filter((release) => {
        const patch = `${prefix}${release.latest?.name.replace(prefix, '')}`;
        const { cycle, cycles = [] } = outline(`${product?.label} ${patch}`);
        return cycle !== release.name && !cycles.includes(release.name);
      });
      expect(lost.map((release) => release.name)).toEqual([]);
    },
  );

  it.each(
    catalog.filter(([name]) =>
      ['msexchange', 'mssqlserver', 'nvidia', 'sharepoint'].includes(name),
    ),
  )('of %s is an answer to its newest build', (name, { releases }) => {
    expect(releases.every(({ latest }) => latest)).toBe(true);
    const lost = releases.filter(({ latest, name: own }) => {
      const { cycle, cycles = [] } = outline(name, latest?.name);
      return cycle !== own && !cycles.includes(own);
    });
    expect(lost.map(({ name: own }) => own)).toEqual([]);
  });

  it.each(catalog.filter(([, { releases }]) => releases.some(({ codename }) => codename)))(
    'of %s is an answer to its codename',
    (product, { releases }) => {
      const lost = releases.filter(({ codename, name }) => {
        if (!codename) return false;
        const { cycle, cycles = [] } = outline(product, codename);
        return cycle !== name && !cycles.includes(name);
      });
      expect(lost.map(({ name }) => name)).toEqual([]);
    },
  );
});

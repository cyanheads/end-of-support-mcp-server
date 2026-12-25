/**
 * @fileoverview Checks the server's own names and identifiers against the catalog: every target has
 * to exist, and every entry has to lead to it.
 * @module tests/services/resolver/resolver-tables.test
 */

import { describe, expect, it } from 'vitest';
import { cpeKey, isPurl, parseCpe, parsePurl } from '@/services/resolver/identifiers.js';
import {
  BUILD_NUMBERED,
  CPE_PRODUCTS,
  CYCLE_PREFIXES,
  DEVICE_ATTRIBUTES,
  EDITION_WORDS,
  IMAGE_REPOSITORIES,
  JAVA_GROUP_NAMES,
  JAVA_VENDOR_MARKERS,
  LTSC_RELEASES,
  PRODUCT_ALIASES,
  PRODUCT_GROUPS,
  PROGRAM_ALIASES,
  PURL_PACKAGES,
  SEPARATE_LIFECYCLE_COMPONENTS,
  SEPARATE_MAC_EDITIONS,
  SEPARATE_PRODUCT_WORDS,
  WINDOWS_FAMILY,
  YEAR_EDITIONS,
} from '@/services/resolver/resolver-tables.js';
import { catalogBody, catalogIndex, productNamed } from '../../helpers/catalog.js';
import { outline } from '../../helpers/resolution.js';

const JAVA_DISTRIBUTIONS = [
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
];

describe('server tables', () => {
  it.each<[string, Iterable<string>]>([
    ['aliases', PRODUCT_ALIASES.keys()],
    ['installed-program aliases', PROGRAM_ALIASES.keys()],
    ['groups', [...PRODUCT_GROUPS.values()].flat()],
    ['CPEs', CPE_PRODUCTS.values()],
    ['packages', PURL_PACKAGES.keys()],
    ['repositories', IMAGE_REPOSITORIES.values()],
    ['Java vendors', JAVA_VENDOR_MARKERS.map(([, product]) => product)],
    ['editions', EDITION_WORDS.keys()],
    ['editions of a year', YEAR_EDITIONS.keys()],
    ['separate products', SEPARATE_PRODUCT_WORDS.keys()],
    ['separate lifecycle components', SEPARATE_LIFECYCLE_COMPONENTS.keys()],
    ['Mac editions', SEPARATE_MAC_EDITIONS],
    ['build numbers', BUILD_NUMBERED],
    ['the Windows family', WINDOWS_FAMILY],
    ['cycle prefixes', CYCLE_PREFIXES.keys()],
  ])('%s name only products of the catalog', (_, targets) => {
    expect([...targets].filter((name) => !catalogIndex().byName.has(name))).toEqual([]);
  });

  it('servicing years name releases of Windows', () => {
    const releases = productNamed('windows').cycles.filter(({ name }) => name.endsWith('-lts'));
    for (const [year, release] of LTSC_RELEASES) {
      expect(
        releases.some(({ name }) => name.includes(release)),
        year,
      ).toBe(true);
    }
  });

  it.each(
    [...PRODUCT_ALIASES, ...PROGRAM_ALIASES].flatMap(([product, names]) =>
      names.map((name) => [name, product]),
    ),
  )('the alias "%s" is %s', (alias, product) => {
    expect(outline(alias)).toMatchObject({ outcome: 'version_needed', product });
  });

  it('no alias is a name upstream uses for another product', () => {
    const upstream = new Map(
      catalogBody().result.flatMap(({ aliases, label, name }) =>
        [name, label, ...aliases].map((spelling) => [spelling.toLowerCase(), name] as const),
      ),
    );
    const taken = [...PRODUCT_ALIASES, ...PROGRAM_ALIASES].flatMap(([product, names]) =>
      names.filter((name) => (upstream.get(name) ?? product) !== product),
    );
    expect(taken).toEqual([]);
  });

  it.each([...CPE_PRODUCTS])('the CPE %s is %s', (name, product) => {
    const id = `cpe:2.3:a:${name}:*:*:*:*:*:*:*:*`;
    expect(outline(id)).toMatchObject({ outcome: 'version_needed', product });
  });

  it('no CPE is one upstream records', () => {
    const recorded = new Set(
      catalogBody().result.flatMap(({ identifiers }) =>
        identifiers.filter(({ type }) => type === 'cpe').map(({ id }) => cpeKey(parseCpe(id))),
      ),
    );
    expect(recorded.has('apple:macos')).toBe(true);
    expect([...CPE_PRODUCTS.keys()].filter((name) => recorded.has(name))).toEqual([]);
  });

  it.each([...PURL_PACKAGES].flatMap(([product, ids]) => ids.map((id) => [id, product])))(
    '%s is %s',
    (id, product) => {
      expect(outline(id)).toMatchObject({ outcome: 'version_needed', product });
    },
  );

  it('no package is one upstream records', () => {
    const recorded = new Set(
      catalogBody().result.flatMap(({ identifiers }) =>
        identifiers.filter(({ id }) => isPurl(id)).map(({ id }) => parsePurl(id).base),
      ),
    );
    expect(recorded.has('pkg:npm/react')).toBe(true);
    const listed = [...PURL_PACKAGES.values()].flat();
    expect(listed.filter((id) => recorded.has(parsePurl(id).base))).toEqual([]);
  });

  it.each([...IMAGE_REPOSITORIES])('the image %s is %s', (path, product) => {
    expect(outline(`${path}:latest`)).toMatchObject({ outcome: 'version_needed', product });
  });

  it.each(JAVA_GROUP_NAMES)('"%s" is every Java distribution', (name) => {
    const { candidates = {}, outcome } = outline(name);
    expect(outcome).toBe('ambiguous_product');
    expect(Object.keys(candidates).toSorted()).toEqual(JAVA_DISTRIBUTIONS);
  });

  it('vSphere is ESXi and vCenter', () => {
    expect(outline('vSphere 7').candidates).toEqual({ esxi: ['7.0'], vcenter: ['7.0'] });
  });

  it('DEVICE_ATTRIBUTES holds lowercase single-word device attributes with no unexpected device-vocabulary overlap', () => {
    expect([...DEVICE_ATTRIBUTES].every((word) => /^[a-z]+$/.test(word))).toBe(true);
    for (const required of [
      'midnight',
      'blue',
      'black',
      'obsidian',
      'phantom',
      'space',
      'gray',
      'aluminum',
      'titanium',
      'stainless',
      'steel',
      'gps',
      'cellular',
      'wi',
      'fi',
      'wifi',
    ]) {
      expect(DEVICE_ATTRIBUTES.has(required), required).toBe(true);
    }
    const devices = catalogIndex().products.filter((product) => product.category === 'device');
    const overlaps = [...DEVICE_ATTRIBUTES].flatMap((word) =>
      devices
        .filter((device) => device.terms.vocabulary.has(word))
        .map((device) => `${device.name}:${word}`),
    );
    expect(overlaps.toSorted()).toEqual(['surface:fi', 'surface:wi']);
  });
});

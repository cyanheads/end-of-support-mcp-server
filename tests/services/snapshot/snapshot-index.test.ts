/**
 * @fileoverview Tests for the in-memory catalog: that nothing upstream records is lost or invented,
 * and that identifiers shared by several products keep all of them.
 * @module tests/services/snapshot/snapshot-index.test
 */

import { describe, expect, it } from 'vitest';
import type { ProductIndex } from '@/services/snapshot/snapshot-types.js';
import { catalogBody, catalogIndex, productNamed } from '../../helpers/catalog.js';

const index = catalogIndex();
const cycles = index.products.flatMap((product) => product.cycles);
const namesAt = (map: ProductIndex, key: string) => map.get(key)?.map(({ name }) => name);
const cycleOf = (product: string, name: string) =>
  productNamed(product).cycles.find((cycle) => cycle.name === name);

describe('the catalog in memory', () => {
  it('holds every product and cycle, in upstream order', () => {
    expect(index.products).toHaveLength(490);
    expect(index.byName.size).toBe(490);
    expect(cycles).toHaveLength(9618);
    expect(
      index.products.map(({ cycles: own, name }) => [name, own.map((cycle) => cycle.name)]),
    ).toEqual(
      catalogBody().result.map(({ name, releases }) => [name, releases.map((cycle) => cycle.name)]),
    );
  });

  it('keeps what is not recorded as null', () => {
    const count = (isMissing: (cycle: (typeof cycles)[number]) => boolean) =>
      cycles.filter(isMissing).length;
    expect(count(({ codename }) => codename === null)).toBe(9135);
    expect(count(({ eol }) => eol.date === null)).toBe(1282);
    expect(count(({ custom }) => custom === null)).toBe(8197);
    expect(index.products.filter(({ versionCommand }) => versionCommand === null)).toHaveLength(
      201,
    );
    expect(index.products.filter(({ links }) => links.releasePolicy === null)).toHaveLength(76);
  });

  it('reads an empty patch name as none recorded', () => {
    // 2,453 are null upstream, and nine old PAN-OS cycles have an empty name.
    expect(cycles.filter(({ latest }) => latest === null)).toHaveLength(2453 + 9);
  });

  it('carries dates and flags over unchanged', () => {
    expect(cycleOf('debian', '11')).toMatchObject({
      codename: 'Bullseye',
      label: '11 (Bullseye)',
      releaseDate: '2021-08-14',
      eoas: { reached: true, date: '2024-08-14' },
      eol: { reached: true, date: '2026-08-31' },
      eoes: { reached: false, date: '2031-06-30' },
      latest: { name: '11.11', date: '2024-08-31' },
    });
  });

  it('tells a phase the product lacks from one the cycle was not offered', () => {
    expect(cycleOf('nginx', '1.24')).not.toHaveProperty('eoes');
    expect(cycleOf('nginx', '1.24')).not.toHaveProperty('discontinued');
    const notOffered = cycles.filter(({ eoes }) => eoes?.reached === null && eoes.date === null);
    expect(notOffered).toHaveLength(544);
  });
});

describe('identifier indexes', () => {
  it.each([
    ['cpe', 'redhat:ansible', ['ansible-core', 'ansible']],
    ['cpe', 'varnish_cache_project:varnish_cache', ['varnish', 'vinyl-cache']],
    ['purl', 'pkg:github/ansible/ansible', ['ansible-core', 'ansible']],
    ['purl', 'pkg:brew/varnish', ['varnish', 'vinyl-cache']],
    ['image', 'library/varnish', ['varnish', 'vinyl-cache']],
  ] as const)('%s %s keeps both owners', (kind, key, owners) => {
    expect(namesAt(index[kind], key)).toEqual(owners);
  });

  it('share nothing else', () => {
    const shared = [index.cpe, index.purl, index.image].flatMap((map) =>
      [...map].filter(([, owners]) => owners.length > 1).map(([key]) => key),
    );
    expect(shared).toHaveLength(5);
  });
});

describe('the name index', () => {
  it.each([
    ['postgres', 'postgresql'],
    ['microsoftsqlserver', 'mssqlserver'],
    ['kibana', 'kibana'],
    ['node.js', 'nodejs'],
  ])('finds %s', (key, product) => {
    expect(namesAt(index.names, key)).toEqual([product]);
  });

  it.each(['watch', 'driver', 'database', 'one'])('leaves the common noun "%s" out', (noun) => {
    expect(index.names.has(noun)).toBe(false);
  });

  it('knows every beginning of a name, and of the names of services and years', () => {
    for (const key of ['', 'n', 'ngin', 'nginx', 'elastickubernetesserv', 'microsoftsq']) {
      expect(index.nameStarts.has(key)).toBe(true);
    }
    for (const key of ['nginxx', 'zqxj', '1.28']) expect(index.nameStarts.has(key)).toBe(false);
    expect([...index.names.keys()].filter((key) => !index.nameStarts.has(key))).toEqual([]);
  });

  it('lets a group replace the product that had its name', () => {
    expect(namesAt(index.names, 'jdk')).toHaveLength(14);
  });
});

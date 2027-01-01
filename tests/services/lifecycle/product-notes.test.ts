/**
 * @fileoverview Tests for the static notes and version hints: every product they name exists, and what
 * they say cannot go stale.
 * @module tests/services/lifecycle/product-notes.test
 */

import { describe, expect, it } from 'vitest';
import {
  explainsExtendedPhase,
  findProductNote,
  findVersionHint,
  getGeneralNote,
  listNotes,
} from '@/services/lifecycle/product-notes.js';
import { catalogIndex, productNamed } from '../../helpers/catalog.js';

const PRODUCTS_WITH_NOTE = [
  'almalinux',
  'amazon-aurora-mysql',
  'amazon-aurora-postgresql',
  'amazon-documentdb',
  'amazon-eks',
  'amazon-elasticache-redis',
  'amazon-elasticsearch',
  'amazon-opensearch',
  'amazon-rds-mysql',
  'amazon-rds-postgresql',
  'android',
  'apple-watch',
  'aws-lambda',
  'azure-database-for-mysql',
  'claude',
  'ghc',
  'github-actions-runner-images',
  'ios',
  'ipad',
  'ipados',
  'iphone',
  'linux',
  'liquibase-secure',
  'macos',
  'openai-api-models',
  'oracle-linux',
  'pci-dss',
  'raspberry-pi',
  'red-hat-ansible-automation-platform',
  'rhel',
  'rocky-linux',
  'samsung-galaxy-tab',
  'samsung-galaxy-watch',
  'samsung-mobile',
  'tls',
  'watchos',
  'windows',
];

const GENERAL_NOTES = [
  'extended_support',
  'earliest_date',
  'distribution_build',
  'host_distribution',
  'image_os_not_named',
  'no_supported_release',
  'replacement_ended',
];

describe('listNotes', () => {
  it('lists the product notes by name, then the general ones', () => {
    expect(listNotes().map(({ id }) => id)).toEqual([
      ...PRODUCTS_WITH_NOTE.map((name) => `product:${name}`),
      ...GENERAL_NOTES,
    ]);
  });

  it('names only products of the catalog', () => {
    const { byName } = catalogIndex();
    expect(PRODUCTS_WITH_NOTE.filter((name) => !byName.has(name))).toEqual([]);
  });

  it('states no date, since dates go stale', () => {
    const dated = listNotes().filter(({ text }) => /\b(?:19|20)\d\d\b/.test(text));
    expect(dated).toEqual([]);
  });
});

describe('findProductNote', () => {
  it('links to the product page unless the vendor has a better one', () => {
    expect(findProductNote('raspberry-pi')?.url).toBe('https://endoflife.date/raspberry-pi');
    expect(findProductNote('amazon-eks')?.url).toBe('https://endoflife.date/amazon-eks');
    expect(findProductNote('windows')?.url).toBe(
      'https://www.microsoft.com/windows/extended-security-updates',
    );
    expect(findProductNote('claude')?.url).toBe(
      'https://platform.claude.com/docs/en/about-claude/model-deprecations',
    );
    expect(findProductNote('openai-api-models')?.url).toBe(
      'https://developers.openai.com/api/docs/deprecations',
    );
  });

  it('is absent for a product whose dates mean what they say', () => {
    expect(findProductNote('postgresql')).toBeUndefined();
    expect(findProductNote('constructor')).toBeUndefined();
  });
});

describe('getGeneralNote', () => {
  it('has no link', () => {
    expect(getGeneralNote('no_supported_release')).toEqual({
      id: 'no_supported_release',
      text: 'No release of this product has standard support. Plan a move to a different product.',
      url: null,
    });
  });
});

describe('explainsExtendedPhase', () => {
  it('holds for a product whose note says what the phase is', () => {
    for (const name of ['windows', 'aws-lambda', 'amazon-eks', 'liquibase-secure']) {
      expect(explainsExtendedPhase(name)).toBe(true);
    }
  });

  it('does not hold for a note on something else, or for no note', () => {
    for (const name of ['linux', 'android', 'samsung-mobile', 'debian']) {
      expect(explainsExtendedPhase(name)).toBe(false);
    }
  });
});

describe('findVersionHint', () => {
  it.each([
    ['windows', 'winver'],
    ['windows-server', 'winver'],
    ['macos', 'About This Mac'],
    ['iphone', 'Settings, General, About'],
    ['ios', 'Settings, General, About'],
    ['ipad', 'Settings, General, About'],
    ['samsung-mobile', 'About phone'],
    ['pixel', 'About phone'],
    ['apple-watch', 'Watch app'],
    ['linux', 'uname -r'],
    ['ubuntu', '/etc/os-release'],
    ['rhel', '/etc/os-release'],
    ['alpine-linux', '/etc/os-release'],
  ])('tells where to read the version of %s', (name, place) => {
    expect(findVersionHint(productNamed(name))).toContain(place);
  });

  it('covers every Linux distribution', () => {
    const missing = catalogIndex().products.filter(
      (product) => product.tags.includes('linux-distribution') && !findVersionHint(product),
    );
    expect(missing).toEqual([]);
  });

  it('is absent where only a command knows', () => {
    expect(findVersionHint(productNamed('nginx'))).toBeNull();
    expect(findVersionHint(productNamed('postgresql'))).toBeNull();
  });
});

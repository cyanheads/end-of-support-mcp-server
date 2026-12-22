/**
 * @fileoverview Tests for narrowing a product's cycles by the words of a text.
 * @module tests/services/resolver/filter-cycles.test
 */

import { describe, expect, it } from 'vitest';
import { filterCycles, searchWords } from '@/services/resolver/filter-cycles.js';
import { catalogIndex, productNamed } from '../../helpers/catalog.js';
import { namesOf } from '../../helpers/lifecycle.js';

function filter(product: string, text: string): string[] {
  return namesOf(filterCycles(catalogIndex(), productNamed(product), text));
}

const WINDOWS_11 = namesOf(productNamed('windows').cycles).filter((name) => name.startsWith('11-'));
const GALAXY_S21 = ['galaxy-s21-fe-5g', 'galaxy-s21-ultra-5g', 'galaxy-s21+-5g', 'galaxy-s21-5g'];

describe('a number', () => {
  it('covers the releases under it', () => {
    expect(filter('python', '3')).toEqual([
      '3.15',
      '3.14',
      '3.13',
      '3.12',
      '3.11',
      '3.10',
      '3.9',
      '3.8',
      '3.7',
      '3.6',
      '3.5',
      '3.4',
      '3.3',
      '3.2',
      '3.1',
      '3.0',
    ]);
  });

  it.each([
    ['3.1', ['3.1']],
    ['3.14', ['3.14']],
    ['2', ['2.7', '2.6', '2.5', '2.4', '2.3', '2.2', '2.1']],
  ])('is compared by component, not by text: %s', (text, cycles) => {
    expect(filter('python', text)).toEqual(cycles);
  });

  it.each([
    ['python', '3.14.2', ['3.14']],
    ['ubuntu', '22.04.3', ['22.04']],
    ['ios', '17.5', ['17']],
  ])('finds the release a patch belongs to: %s %s', (product, text, cycles) => {
    expect(filter(product, text)).toEqual(cycles);
  });

  it('finds nothing for a patch of a release that does not exist', () => {
    expect(filter('python', '3.99.1')).toEqual([]);
    expect(filter('python', '3.14.2 nope')).toEqual([]);
  });

  it('is found in the middle of a name', () => {
    expect(filter('windows', '24h2')).toEqual([
      '11-24h2-iot-lts',
      '11-24h2-e-lts',
      '11-24h2-e',
      '11-24h2-w',
    ]);
  });
});

describe('an edition of Windows', () => {
  const LONG_TERM = namesOf(productNamed('windows').cycles).filter((name) => /-lts$/.test(name));

  it.each(['ltsc', 'LTSB', 'lts'])('is long-term servicing: %s', (text) => {
    expect(LONG_TERM).toHaveLength(7);
    expect(filter('windows', text)).toEqual(LONG_TERM);
  });

  it.each([
    ['enterprise 24h2', ['11-24h2-e']],
    ['24h2 home', ['11-24h2-w']],
    // One release for every edition.
    ['10 22h2 pro', ['10-22h2']],
    ['iot 24h2', ['11-24h2-iot-lts']],
  ])('narrows a release: %s', (text, cycles) => {
    expect(filter('windows', text)).toEqual(cycles);
  });

  it('leaves out the cycles of other editions', () => {
    const home = filter('windows', 'home');
    expect(home).toContain('11-26h2-w');
    expect(home).toContain('10-22h2');
    expect(home.filter((name) => /-(?:e|lts|iot)(?:-|$)/.test(name))).toEqual([]);
  });

  it('means nothing for another product', () => {
    expect(filter('python', 'home')).toEqual([]);
  });
});

describe('a word', () => {
  it.each([
    ['of the name', 'samsung-mobile', 's21', GALAXY_S21],
    ['in another casing', 'samsung-mobile', 'S21 ULTRA', ['galaxy-s21-ultra-5g']],
    ['joined to the next', 'samsung-mobile', 'fold 4', ['galaxy-z-fold4']],
    ['joined in the text', 'samsung-mobile', 'Fold4', ['galaxy-z-fold4']],
    ['of the label', 'mssqlserver', 'Azure Connect', ['13.0-sp3-acp']],
    ['of the codename', 'ubuntu', 'jammy', ['22.04']],
    ['of a whole codename', 'ubuntu', 'Jammy Jellyfish', ['22.04']],
    ['of the codename beside the number', 'debian', '12 bookworm', ['12']],
    ['spelled out', 'mssqlserver', '2016 Service Pack 3', ['13.0-sp3-acp', '13.0-sp3']],
    ['in any order', 'samsung-mobile', 'ultra s21', ['galaxy-s21-ultra-5g']],
  ])('%s: %s "%s"', (_, product, text, cycles) => {
    expect(filter(product, text)).toEqual(cycles);
  });

  it('is a whole word', () => {
    const folds = filter('samsung-mobile', 'fold');
    expect(folds).toContain('galaxy-fold');
    expect(folds).toContain('galaxy-z-fold-2');
    expect(folds).not.toContain('galaxy-folder');
    expect(folds).not.toContain('galaxy-z-trifold');
    expect(filter('ubuntu', 'jam')).toEqual([]);
  });

  it('finds the long-term releases of Windows', () => {
    expect(filter('windows', 'lts')).toEqual([
      '11-24h2-iot-lts',
      '11-24h2-e-lts',
      '10-21h2-iot-lts',
      '10-21h2-e-lts',
      '10-1809-e-lts',
      '10-1607-e-lts',
      '10-1507-e-lts',
    ]);
  });
});

describe("the product's own name", () => {
  it('is no condition', () => {
    expect(WINDOWS_11).toHaveLength(16);
    expect(filter('windows', '11')).toEqual(WINDOWS_11);
    expect(filter('windows', 'Windows 11')).toEqual(WINDOWS_11);
    expect(filter('ubuntu', 'Ubuntu jammy')).toEqual(['22.04']);
    expect(filter('postgresql', 'postgres 14')).toEqual(['14']);
  });

  it.each([
    ['joined to the number', 'rhel', 'rhel9', ['9']],
    ['joined to the number', 'nodejs', 'node18', ['18']],
    ['joined to a patch', 'django', 'Django5.2.3', ['5.2']],
    ['of the group it belongs to', 'eclipse-temurin', 'jdk 17', ['17']],
    ['of the group it belongs to', 'amazon-corretto', 'java 17.0.9', ['17']],
    ['cut short', 'kubernetes', 'kube 1.30', ['1.30']],
  ])('may be %s: %s "%s"', (_, product, text, cycles) => {
    expect(filter(product, text)).toEqual(cycles);
  });

  it('alone leaves every cycle', () => {
    expect(filter('postgresql', 'PostgreSQL')).toEqual(namesOf(productNamed('postgresql').cycles));
  });

  it('is a condition when a cycle has the word too', () => {
    // Aurora names its older releases after the MySQL version: `3 (MySQL 8.0)`, but `8.4`.
    expect(filter('amazon-aurora-mysql', 'mysql')).toEqual(['3', '2', '1']);
    expect(filter('amazon-aurora-mysql', 'Aurora MySQL 8.0')).toEqual(['3']);
  });
});

describe('no match', () => {
  it.each([
    ['a word no cycle has', 'postgresql', 'enterprise'],
    ['words of two cycles', 'ubuntu', 'jammy noble'],
    ['the name of another product', 'postgresql', 'mysql 14'],
    ['a number no cycle has', 'postgresql', '99'],
    ['nothing', 'postgresql', ''],
    ['only punctuation', 'postgresql', ' -- '],
  ])('%s: %s "%s"', (_, product, text) => {
    expect(filter(product, text)).toEqual([]);
  });
});

describe('searchWords', () => {
  it.each([
    ['Service Pack 3', ['sp3']],
    ['  Galaxy S21+  ', ['galaxy', 's21+']],
    ['Node.js, (LTS)', ['node.js', 'lts']],
    ['—', []],
  ])('reads "%s"', (text, words) => {
    expect(searchWords(text)).toEqual(words);
  });
});

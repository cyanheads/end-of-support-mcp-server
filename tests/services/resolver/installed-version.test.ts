/**
 * @fileoverview Tests for the installed version a match carries. It is compared with the newest patch,
 * so a number on another scale than the cycle's must never reach the comparison.
 * @module tests/services/resolver/installed-version.test
 */

import { describe, expect, it } from 'vitest';
import { compareWithLatest } from '@/services/lifecycle/behind-latest.js';
import { outline, resolveText } from '../../helpers/resolution.js';

/** Whether the install is behind the newest patch of the cycle the text means. */
function behindLatest(product: string, version?: string) {
  const found = resolveText(product, version);
  if (found.outcome !== 'matched') throw new Error(`${product} ${version} is ${found.outcome}.`);
  return compareWithLatest(found, false);
}

describe('a number that only names the cycle', () => {
  it.each([
    ['mssqlserver', '2019'],
    ['metabase', '58'],
    ['chef-workstation', '2024'],
    ['commvault', '2024E'],
    ['oracle-database', '26ai'],
    ['unity', '6.7'],
    ['debian:bullseye-20240110-slim', undefined],
  ])('%s %s is no installed version, so nothing is compared', (product, version) => {
    expect(outline(product, version)).not.toHaveProperty('installed');
    expect(behindLatest(product, version)).toBe('unknown');
  });

  it('gives way to one on the scale of the cycle', () => {
    expect(outline('visual-studio', '2022 17.8').installed).toBe('17.8');
    expect(behindLatest('visual-studio', '2022 17.8')).toBe('unknown');
    expect(behindLatest('visual-studio', '2022 17.8.3')).toBe('yes');
    expect(behindLatest('mssqlserver', '2019 (15.0.4316.3)')).toBe('yes');
    expect(behindLatest('SQL Server 2019', '15.0.4520.7')).toBe('no');
  });
});

describe('two fields that name the same cycle', () => {
  it.each([
    ['Python 3.9', '3.9.7', '3.9.7', 'yes'],
    ['Alpine 3.24', '3.24.4', '3.24.4', 'no'],
    ['PostgreSQL 14.12', '14', '14.12', 'yes'],
    ['Exchange 2019', '15.2.1544.4', '15.2.1544.4', 'yes'],
  ])('%s with %s carry the longer number', (product, version, installed, behind) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
    expect(behindLatest(product, version)).toBe(behind);
  });
});

describe('Java before 5', () => {
  it.each([
    ['1.4.2_42', '1.4.2'],
    ['1.1.8_010', '1.1.8'],
    ['1.0.2', '1.0.2'],
  ])('%s keeps its leading 1', (version, installed) => {
    expect(outline('oracle-jdk', version)).toMatchObject({ outcome: 'matched', installed });
  });

  it('is not what 1.5 and later are', () => {
    expect(outline('oracle-jdk', '1.5.0_22')).toMatchObject({ cycle: '5', installed: '5.0' });
    expect(outline('oracle-jdk', '1')).toMatchObject({
      outcome: 'ambiguous_cycle',
      cycles: ['1.4', '1.3', '1.2', '1.1', '1.0'],
    });
  });
});

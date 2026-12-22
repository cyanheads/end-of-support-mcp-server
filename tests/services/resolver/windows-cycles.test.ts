/**
 * @fileoverview Tests for reading a Windows edition on its own, without a version beside it.
 * @module tests/services/resolver/windows-cycles.test
 */

import { describe, expect, it } from 'vitest';
import { keepWindowsEdition } from '@/services/resolver/windows-cycles.js';
import { productNamed } from '../../helpers/catalog.js';

/** The cycles of Windows 10 and 11 that an edition leaves, by name. */
function kept(text: string, version: '10' | '11' = '11'): string[] {
  const cycles = productNamed('windows').cycles.filter(({ name }) => name.startsWith(version));
  return keepWindowsEdition(cycles, text)
    .map(({ name }) => name)
    .toSorted();
}

describe('the cycles of a Windows edition', () => {
  it.each(['ltsc', 'ltsb'])('%s keeps the long-term servicing releases', (text) => {
    expect(kept(text)).toEqual(['11-24h2-e-lts', '11-24h2-iot-lts']);
    expect(kept(text, '10')).toEqual([
      '10-1507-e-lts',
      '10-1607-e-lts',
      '10-1809-e-lts',
      '10-21h2-e-lts',
      '10-21h2-iot-lts',
    ]);
  });

  it('enterprise ltsc leaves the IoT release out, and iot keeps only that', () => {
    expect(kept('enterprise ltsc')).toEqual(['11-24h2-e-lts']);
    expect(kept('iot')).toEqual(['11-24h2-iot-lts']);
  });

  it.each(['home', 'pro', 'windows pro'])('%s keeps no Enterprise release', (text) => {
    const names = kept(text);
    expect(names).toContain('11-24h2-w');
    expect(names.filter((name) => /-(?:e|iot|lts)(?:-|$)/.test(name))).toEqual([]);
  });

  it('enterprise keeps no Home or long-term release', () => {
    const names = kept('enterprise');
    expect(names).toContain('11-24h2-e');
    expect(names.filter((name) => /-(?:w|iot|lts)(?:-|$)/.test(name))).toEqual([]);
  });

  it('two editions that contradict each other keep both', () => {
    const names = kept('home enterprise');
    expect(names).toEqual(expect.arrayContaining(['11-24h2-w', '11-24h2-e']));
    expect(names).not.toContain('11-24h2-e-lts');
  });

  it.each(['', 'windows', '24h2', 'latest', 'constructor'])('"%s" names no edition', (text) => {
    expect(kept(text)).toEqual([]);
  });
});

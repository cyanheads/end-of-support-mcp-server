/**
 * @fileoverview Tests for the spelling rules both sides of every comparison go through.
 * @module tests/services/resolver/normalize.test
 */

import { describe, expect, it } from 'vitest';
import { compact, contract, fold, modelTokens, words } from '@/services/resolver/normalize.js';

describe('normalization', () => {
  it('folds case, accents, and trademark signs', () => {
    expect(fold('Café™')).toBe('cafe');
    expect(fold('Java(TM) Ω®')).toBe('java ω');
  });

  it('splits words and keeps the dots inside them', () => {
    expect(words('Node.js, (LTS)')).toEqual(['node.js', 'lts']);
    expect(words('v20.11.1.')).toEqual(['v20.11.1']);
    expect(words('Xperia\u00a05\u00a0II')).toEqual(['xperia', '5', 'ii']);
  });

  it.each([
    ['Note 20', 'note20', true],
    ['S21 Plus', 's21+', true],
    ['1.1', '11', false],
  ])('%s and %s have one key: %s', (a, b, same) => {
    expect(compact(a) === compact(b)).toBe(same);
  });

  it.each([
    ['2016 Service Pack 3', '2016 sp3'],
    ['cumulative update 5', 'cu5'],
    ['2016 SP 3 CU 5', '2016 sp3 cu5'],
    ['sp', 'sp'],
    ['update 2', 'u2'],
    ['12c Release 2', '12c r2'],
    ['2012R2', '2012 r2'],
    ['2008R2SP2', '2008 r2 sp2'],
    ['2008-R2SP1', '2008 r2 sp1'],
    ['2012 R2Standard', '2012 r2 standard'],
    ['r535', 'r535'],
    ['release 8.9', 'release 8.9'],
    ['8 release 8.9', '8 release 8.9'],
  ])('contracts "%s" to "%s"', (text, short) => {
    expect(contract(text)).toBe(short);
  });

  it('turns ordinals and plus signs into tokens', () => {
    expect(modelTokens('2nd generation')).toEqual(['2', 'generation']);
    expect(modelTokens('Galaxy S21+')).toEqual(['galaxy', 's21', 'plus']);
  });
});

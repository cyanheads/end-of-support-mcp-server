/**
 * @fileoverview Tests for the list of days on which support phases end, and the window over it.
 * @module tests/services/lifecycle/phase-ends.test
 */

import { describe, expect, it } from 'vitest';
import {
  findNearestEnd,
  isWithin,
  listPhaseEnds,
  type PhaseEnd,
} from '@/services/lifecycle/phase-ends.js';
import { PHASES, type Phase } from '@/services/lifecycle/support-status.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { catalogIndex, productNamed, TODAY } from '../../helpers/catalog.js';
import { cycleOf, namesOf } from '../../helpers/lifecycle.js';

const NEXT_90_DAYS = { from: '2026-12-22', to: '2027-03-22' };

/** Whole products by name, in the order given. */
function scopeOf(...names: string[]): Map<Product, readonly Cycle[]> {
  return new Map(names.map(productNamed).map((product) => [product, product.cycles]));
}

/** Single cycles of one product, in the order given. */
function cyclesOf(name: string, ...cycles: string[]): Map<Product, readonly Cycle[]> {
  const product = productNamed(name);
  return new Map([[product, cycles.map((cycle) => cycleOf(product, cycle))]]);
}

function outline({ cycle, date, phase, product }: PhaseEnd): string {
  return `${date} ${product.name} ${cycle.name} ${phase.phase}`;
}

const wholeCatalog = () =>
  new Map(catalogIndex().products.map((product) => [product, product.cycles] as const));

describe('the whole catalog', () => {
  it.each<[Phase, number]>([
    ['active', 29],
    ['standard', 183],
    ['extended', 12],
  ])('has the recorded number of %s ends in the 90 days after the build', (phase, count) => {
    const { ends } = listPhaseEnds(wholeCatalog(), [phase], TODAY);
    expect(ends.filter(({ date }) => isWithin(NEXT_90_DAYS, date))).toHaveLength(count);
  });

  it('has the recorded number of dated ends, soonest first', () => {
    const { ends } = listPhaseEnds(wholeCatalog(), PHASES, TODAY);
    expect(ends).toHaveLength(11_473);
    const dates = ends.map(({ date }) => date);
    expect(dates).toEqual(dates.toSorted());
  });

  it('counts the supported cycles without an end date', () => {
    const { undated } = listPhaseEnds(wholeCatalog(), ['standard'], TODAY);
    expect([...undated.values()].flat()).toHaveLength(731);
  });

  it('includes what ends on the first and on the last day of the window', () => {
    const { ends } = listPhaseEnds(wholeCatalog(), ['standard'], TODAY);
    const on = (day: string) => ends.filter(({ date }) => date === day).map(outline);
    const listed = ends.filter(({ date }) => isWithin(NEXT_90_DAYS, date)).map(outline);
    expect(on('2026-12-22')).toEqual([
      '2026-12-22 discourse 2026.10 standard',
      '2026-12-22 nvidia r590-windows standard',
      '2026-12-22 nvidia r590-linux standard',
    ]);
    expect(on('2027-03-22')).toEqual(['2027-03-22 samsung-galaxy-tab galaxy-tab-s8 standard']);
    expect(listed.slice(0, 3)).toEqual(on('2026-12-22'));
    expect(listed.at(-1)).toBe('2027-03-22 samsung-galaxy-tab galaxy-tab-s8 standard');
  });
});

describe('listPhaseEnds', () => {
  it('lists only the phases asked for', () => {
    const scope = cyclesOf('nodejs', '26');
    expect(listPhaseEnds(scope, ['active'], TODAY).ends.map(outline)).toEqual([
      '2027-10-27 nodejs 26 active',
    ]);
    expect(listPhaseEnds(scope, ['standard', 'active'], TODAY).ends.map(outline)).toEqual([
      '2027-10-27 nodejs 26 active',
      '2029-04-30 nodejs 26 standard',
    ]);
    expect(listPhaseEnds(scope, [], TODAY).ends).toEqual([]);
  });

  it('orders ends on one day by product, then cycle, then phase', () => {
    const scope = new Map([
      ...cyclesOf('nvidia', 'r590-windows', 'r590-linux'),
      ...cyclesOf('ubuntu', '26.10'),
    ]);
    expect(listPhaseEnds(scope, PHASES, TODAY).ends.map(outline)).toEqual([
      '2026-12-22 nvidia r590-windows standard',
      '2026-12-22 nvidia r590-linux standard',
      '2027-07-15 ubuntu 26.10 active',
      '2027-07-15 ubuntu 26.10 standard',
    ]);
  });

  it('dates the phases of a Lambda runtime by the columns that hold them', () => {
    const { ends } = listPhaseEnds(cyclesOf('aws-lambda', 'nodejs22.x'), PHASES, TODAY);
    expect(ends.map(outline)).toEqual([
      '2027-05-30 aws-lambda nodejs22.x standard',
      '2027-08-31 aws-lambda nodejs22.x extended',
    ]);
  });

  it('keeps an end that has passed, with the state it left behind', () => {
    const { ends } = listPhaseEnds(cyclesOf('amazon-eks', '1.34'), PHASES, TODAY);
    expect(ends.map(outline)).toEqual([
      '2026-12-02 amazon-eks 1.34 standard',
      '2027-12-02 amazon-eks 1.34 extended',
    ]);
    expect(ends.map(({ phase }) => phase.state)).toEqual(['over', 'in_effect']);
    expect(ends[0]?.support.status).toBe('extended_only');
  });

  it('says when a date is only the earliest possible one', () => {
    const { ends } = listPhaseEnds(cyclesOf('freebsd', '14.4'), ['standard'], TODAY);
    expect(ends.map(({ date, phase }) => [date, phase.dateStatus])).toEqual([
      ['2026-12-31', 'earliest'],
    ]);
  });
});

describe('cycles without an end date', () => {
  it('are listed by product while the phase is in effect', () => {
    const { ends, undated } = listPhaseEnds(
      new Map([...cyclesOf('iphone', '12', '5s'), ...scopeOf('postgresql')]),
      ['standard'],
      TODAY,
    );
    expect([...undated].map(([product, cycles]) => [product.name, namesOf(cycles)])).toEqual([
      ['iphone', ['12']],
    ]);
    expect(ends.map(outline)).toContain('2023-01-23 iphone 5s standard');
  });

  it('are listed while the phase is still upcoming', () => {
    const { ends, undated } = listPhaseEnds(cyclesOf('angular', '22'), ['extended'], TODAY);
    expect(ends).toEqual([]);
    expect([...undated.values()].map(namesOf)).toEqual([['22']]);
  });

  it('are left out once the phase is over or when it is not offered', () => {
    expect(
      listPhaseEnds(cyclesOf('samsung-mobile', 'galaxy-fold'), PHASES, TODAY).undated.size,
    ).toBe(0);
    expect(listPhaseEnds(cyclesOf('ubuntu', '26.10'), ['extended'], TODAY)).toEqual({
      ends: [],
      undated: new Map(),
    });
  });

  it('are listed beside the dated end of another phase', () => {
    const { ends, undated } = listPhaseEnds(
      cyclesOf('liquibase-secure', '6.0'),
      ['standard', 'extended'],
      TODAY,
    );
    expect(ends.map(outline)).toEqual(['2028-11-24 liquibase-secure 6.0 extended']);
    expect([...undated.values()].map(namesOf)).toEqual([['6.0']]);
  });

  it('are listed once when two of their phases are open', () => {
    const { undated } = listPhaseEnds(cyclesOf('amazon-documentdb', '5.0'), PHASES, TODAY);
    expect([...undated.values()].map(namesOf)).toEqual([['5.0']]);
  });
});

describe('isWithin', () => {
  it.each([
    ['2026-12-21', false],
    ['2026-12-22', true],
    ['2027-01-31', true],
    ['2027-03-22', true],
    ['2027-03-23', false],
  ])('%s is %s', (day, expected) => {
    expect(isWithin(NEXT_90_DAYS, day)).toBe(expected);
  });

  it('holds for a window of one day', () => {
    expect(isWithin({ from: '2027-01-01', to: '2027-01-01' }, '2027-01-01')).toBe(true);
  });
});

describe('findNearestEnd', () => {
  // PostgreSQL 14 ended on 2026-11-12 and 15 ends on 2027-11-11, 364 days apart.
  const { ends } = listPhaseEnds(scopeOf('postgresql'), ['standard'], TODAY);
  const nearest = (from: string, to: string) => {
    const end = findNearestEnd(ends, { from, to });
    return end && outline(end);
  };
  const [PAST, NEXT] = ['2026-11-12 postgresql 14 standard', '2027-11-11 postgresql 15 standard'];

  it('is the closer of the last end before the window and the first after it', () => {
    expect(nearest('2026-12-22', '2027-03-22')).toBe(PAST);
    expect(nearest('2027-08-01', '2027-10-01')).toBe(NEXT);
  });

  it('is the later one at the same distance', () => {
    expect(nearest('2026-11-22', '2027-11-01')).toBe(NEXT);
    expect(nearest('2026-11-21', '2027-11-01')).toBe(PAST);
  });

  it('is the only one there is on either side of all ends', () => {
    expect(nearest('2040-01-01', '2040-12-31')).toBe('2031-11-19 postgresql 19 standard');
    expect(nearest('1990-01-01', '1990-12-31')).toBe(ends[0] && outline(ends[0]));
  });

  it('is absent when nothing has a date', () => {
    expect(findNearestEnd([], NEXT_90_DAYS)).toBeUndefined();
  });
});

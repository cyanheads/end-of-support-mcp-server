/**
 * @fileoverview Tests for the support phases of a cycle on a day and the status they add up to. The
 * dates are the fixture's own, and the counts are the ones the design records for its build date.
 * @module tests/services/lifecycle/support-status.test
 */

import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  hasStandardSupport,
  isLongTerm,
  listSupported,
  type Phase,
  phaseLabels,
  readSupport,
} from '@/services/lifecycle/support-status.js';
import type { UpstreamRelease } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, catalogIndex, productNamed, TODAY } from '../../helpers/catalog.js';
import {
  cycleOf,
  namesOf,
  phaseOf,
  productWithRelease,
  supportOf,
} from '../../helpers/lifecycle.js';

describe('the last day of a phase', () => {
  it.each<[string, string, Phase, string, string, string]>([
    ['postgresql', '15', 'standard', '2027-11-10', '2027-11-11', '2027-11-12'],
    ['nodejs', '26', 'active', '2027-10-26', '2027-10-27', '2027-10-28'],
    ['amazon-eks', '1.34', 'extended', '2027-12-01', '2027-12-02', '2027-12-03'],
    ['debian', '12', 'standard', '2028-06-29', '2028-06-30', '2028-07-01'],
    ['aws-lambda', 'nodejs22.x', 'standard', '2027-05-29', '2027-05-30', '2027-05-31'],
    ['aws-lambda', 'nodejs20.x', 'extended', '2027-08-30', '2027-08-31', '2027-09-01'],
    ['apache-pulsar', '4.0', 'active', '2026-10-20', '2026-10-21', '2026-10-22'],
    ['apache-pulsar', '4.0', 'standard', '2027-10-20', '2027-10-21', '2027-10-22'],
  ])('%s %s %s is still supported', (product, cycle, phase, before, last, after) => {
    const on = (day: string) => phaseOf(supportOf(product, cycle, day), phase);
    const dated = { until: last, dateStatus: 'published' };
    expect(on(before)).toMatchObject({ ...dated, state: 'in_effect', daysLeft: 1 });
    expect(on(last)).toMatchObject({ ...dated, state: 'in_effect', daysLeft: 0 });
    expect(on(after)).toMatchObject({ ...dated, state: 'over', daysLeft: -1 });
  });

  it('counts as supported on the day itself', () => {
    expect(supportOf('discourse', '2026.10', '2026-12-22').status).toBe('supported');
    expect(supportOf('discourse', '2026.10', '2026-12-23').status).toBe('ended');
  });
});

describe('the status over a lifetime', () => {
  it.each<[string, string, [string, string][]]>([
    [
      'nodejs',
      '26',
      [
        ['2027-10-27', 'supported'],
        ['2027-10-28', 'maintenance'],
        ['2029-04-30', 'maintenance'],
        ['2029-05-01', 'ended'],
      ],
    ],
    [
      'amazon-eks',
      '1.35',
      [
        ['2027-03-27', 'supported'],
        ['2027-03-28', 'extended_only'],
        ['2028-03-27', 'extended_only'],
        ['2028-03-28', 'ended'],
      ],
    ],
    [
      'debian',
      '12',
      [
        ['2026-07-11', 'supported'],
        ['2026-07-12', 'maintenance'],
        ['2028-06-30', 'maintenance'],
        ['2028-07-01', 'extended_only'],
        ['2033-06-30', 'extended_only'],
        ['2033-07-01', 'ended'],
      ],
    ],
    [
      'aws-lambda',
      'nodejs22.x',
      [
        ['2027-05-30', 'supported'],
        ['2027-05-31', 'extended_only'],
        ['2027-08-31', 'extended_only'],
        ['2027-09-01', 'ended'],
      ],
    ],
    [
      'liquibase-secure',
      '5.2',
      [
        ['2026-09-29', 'supported'],
        ['2026-09-30', 'extended_only'],
        ['2028-08-12', 'extended_only'],
        ['2028-08-13', 'ended'],
      ],
    ],
    [
      'apache-pulsar',
      '4.0',
      [
        ['2026-10-21', 'supported'],
        ['2026-10-22', 'maintenance'],
        ['2027-10-21', 'maintenance'],
        ['2027-10-22', 'ended'],
      ],
    ],
  ])('of %s %s changes the day after each phase ends', (product, cycle, days) => {
    expect(days.map(([day]) => [day, supportOf(product, cycle, day).status])).toEqual(days);
  });
});

describe('a phase without a date', () => {
  it('is in effect while the source says it has not been reached', () => {
    const support = supportOf('iphone', '12');
    expect(support.status).toBe('supported');
    expect(support.standard).toMatchObject({
      state: 'in_effect',
      dateStatus: 'not_published',
      until: null,
      daysLeft: null,
    });
  });

  it('is over once the source says it has been reached', () => {
    const support = supportOf('samsung-mobile', 'galaxy-fold');
    const over = { state: 'over', dateStatus: 'ended_date_unknown', until: null, daysLeft: null };
    expect(support.status).toBe('ended');
    expect(phaseOf(support, 'active')).toMatchObject(over);
    expect(support.standard).toMatchObject(over);
  });

  it('is not offered when the source says nothing about it', () => {
    const support = supportOf('ubuntu', '26.10');
    expect(phaseOf(support, 'extended')).toMatchObject({
      state: 'not_offered',
      dateStatus: 'not_applicable',
      until: null,
      daysLeft: null,
    });
    // Nothing takes over from standard support, so it does not end in extended support.
    expect(supportOf('ubuntu', '26.10', '2027-07-16').status).toBe('ended');
  });

  it('never becomes over by itself, however late the check', () => {
    expect(supportOf('iphone', '12', '2099-01-01').status).toBe('supported');
  });

  it('ends extended support when the source says so', () => {
    const support = supportOf('aws-lambda', 'dotnet9');
    expect(support.status).toBe('ended');
    expect(phaseOf(support, 'extended')).toMatchObject({
      state: 'over',
      dateStatus: 'ended_date_unknown',
    });
  });
});

describe('a date and a boolean that disagree', () => {
  it.each([
    ['a stale false after the date', { isEol: false, eolFrom: '2026-12-21' }, 'ended'],
    ['an early true before the date', { isEol: true, eolFrom: '2026-12-22' }, 'supported'],
  ])('leave the decision to the date: %s', (_, changes, status) => {
    const product = productWithRelease('postgresql', '15', changes);
    expect(readSupport(product, cycleOf(product, '15'), TODAY).status).toBe(status);
  });

  it('is not settled by isMaintained, which stays true on some ended releases', () => {
    const phones = catalogBody().result.find(({ name }) => name === 'samsung-mobile');
    const release = phones?.releases.find(({ name }) => name === 'galaxy-a04');
    expect(release).toHaveProperty('isMaintained', true);
    expect(supportOf('samsung-mobile', 'galaxy-a04').status).toBe('ended');
  });
});

describe('extended support that standard support still precedes', () => {
  it('is upcoming with a date and takes effect the day after standard support ends', () => {
    const on = (day: string) => phaseOf(supportOf('amazon-eks', '1.35', day), 'extended');
    const dated = { until: '2028-03-27', dateStatus: 'published' };
    expect(on('2027-03-26')).toMatchObject({ ...dated, state: 'upcoming', daysLeft: 367 });
    expect(on('2027-03-27')).toMatchObject({ ...dated, state: 'upcoming' });
    expect(on('2027-03-28')).toMatchObject({ ...dated, state: 'in_effect' });
    expect(on('2028-03-28')).toMatchObject({ ...dated, state: 'over' });
  });

  it('is upcoming without a date and takes effect the day after standard support ends', () => {
    const on = (day: string) => phaseOf(supportOf('angular', '22', day), 'extended');
    const undated = { until: null, dateStatus: 'not_published', daysLeft: null };
    expect(on('2028-06-30')).toMatchObject({ ...undated, state: 'upcoming' });
    expect(on('2028-07-01')).toMatchObject({ ...undated, state: 'in_effect' });
    expect(supportOf('angular', '22', '2028-07-01').status).toBe('extended_only');
  });

  it('follows the standard column of a product that maps differently', () => {
    const on = (day: string) => phaseOf(supportOf('aws-lambda', 'nodejs22.x', day), 'extended');
    expect(on('2027-05-30').state).toBe('upcoming');
    expect(on('2027-05-31').state).toBe('in_effect');
  });

  it('is the only phase that is ever upcoming', () => {
    const upcoming = new Set<string>();
    let [dated, undated] = [0, 0];
    for (const product of catalogIndex().products) {
      if (['aws-lambda', 'liquibase-secure'].includes(product.name)) continue;
      for (const cycle of product.cycles) {
        for (const { dateStatus, phase, state } of readSupport(product, cycle, TODAY).phases) {
          if (state !== 'upcoming') continue;
          upcoming.add(phase);
          if (dateStatus === 'published') dated++;
          else undated++;
        }
      }
    }
    expect([...upcoming]).toEqual(['extended']);
    // Releases with isEol false and isEoes false: 144, 25 of them without an eoesFrom.
    expect({ dated, undated }).toEqual({ dated: 119, undated: 25 });
  });
});

describe('active support the source still marks as on after standard support ended', () => {
  const CONTRADICTORY = [
    'samsung-mobile galaxy-a04e',
    'samsung-mobile galaxy-a04',
    'samsung-mobile galaxy-a04s',
    'samsung-mobile galaxy-m13-5g',
    'samsung-mobile galaxy-m23-5g',
    'samsung-mobile galaxy-a03',
    'samsung-mobile galaxy-a03-core',
    'samsung-mobile w22-5g',
    'samsung-mobile galaxy-f42-5g',
    'samsung-mobile galaxy-m32-5g',
    'samsung-mobile galaxy-a03s',
    'samsung-mobile galaxy-m21-2021',
    'samsung-mobile galaxy-m32',
    'samsung-mobile galaxy-f52-5g',
    'samsung-mobile galaxy-m42-5g',
    'veeam-backup-for-microsoft-365 8',
  ];

  it.each(CONTRADICTORY)('is over for %s', (text) => {
    const [product = '', cycle = ''] = text.split(' ');
    const support = supportOf(product, cycle);
    expect(support.status).toBe('ended');
    expect(phaseOf(support, 'active')).toMatchObject({
      state: 'over',
      dateStatus: 'ended_date_unknown',
      until: null,
    });
  });

  it('was in effect until standard support ended', () => {
    const on = (day: string) => supportOf('samsung-mobile', 'galaxy-a04', day);
    expect(phaseOf(on('2026-12-02'), 'active').state).toBe('in_effect');
    expect(on('2026-12-02').status).toBe('supported');
    expect(phaseOf(on('2026-12-03'), 'active').state).toBe('over');
  });

  it('is never reported in effect after standard support, on any product', () => {
    const wrong = catalogIndex().products.flatMap((product) =>
      product.cycles.filter((cycle) => {
        const { phases, standard } = readSupport(product, cycle, TODAY);
        return (
          standard.state === 'over' &&
          phases.some(({ phase, state }) => phase === 'active' && state === 'in_effect')
        );
      }),
    );
    expect(namesOf(wrong)).toEqual([]);
  });
});

describe('the products whose columns mean something else', () => {
  it('reads a Lambda runtime AWS stopped patching as past standard support', () => {
    const support = supportOf('aws-lambda', 'nodejs14.x');
    expect(support.status).toBe('extended_only');
    expect(support.standard).toMatchObject({
      state: 'over',
      until: '2023-12-04',
      label: 'Standard Support',
    });
    expect(phaseOf(support, 'extended')).toMatchObject({
      state: 'in_effect',
      until: '2027-08-31',
      label: 'Deprecated Support',
    });
    expect(support.phases.map(({ phase }) => phase)).toEqual(['standard', 'extended']);
  });

  it('reads the end of fixes in Liquibase Secure as the end of standard support', () => {
    const support = supportOf('liquibase-secure', '5.2');
    expect(support.status).toBe('extended_only');
    expect(support.standard).toMatchObject({ until: '2026-09-29', label: 'Fixes' });
    expect(phaseOf(support, 'extended')).toMatchObject({
      until: '2028-08-12',
      label: 'Technical Support',
    });
  });

  it('keeps the newest Liquibase Secure supported without a date for its fixes', () => {
    const support = supportOf('liquibase-secure', '6.0');
    expect(support.status).toBe('supported');
    expect(support.standard).toMatchObject({ state: 'in_effect', dateStatus: 'not_published' });
    expect(phaseOf(support, 'extended')).toMatchObject({
      state: 'upcoming',
      until: '2028-11-24',
    });
  });

  it('reads the free security support of Pulsar as standard support', () => {
    const support = supportOf('apache-pulsar', '4.0');
    expect(support.status).toBe('maintenance');
    expect(support.standard).toMatchObject({
      state: 'in_effect',
      until: '2027-10-21',
      label: 'Security Support',
    });
    expect(phaseOf(support, 'active')).toMatchObject({
      state: 'over',
      until: '2026-10-21',
      label: 'Active Support',
    });
    expect(support.phases.map(({ phase }) => phase)).toEqual(['active', 'standard']);
  });

  it('ends a Pulsar cycle without security support with its general support', () => {
    const product = productWithRelease('apache-pulsar', '4.0', { isEoes: null, eoesFrom: null });
    const { standard, status } = readSupport(product, cycleOf(product, '4.0'), TODAY);
    expect(status).toBe('ended');
    expect(standard).toMatchObject({ state: 'over', until: '2026-10-21' });
  });

  it('labels each phase with the words of its own column', () => {
    expect(phaseLabels(productNamed('debian'))).toEqual({
      active: 'Debian Security Support',
      standard: 'Debian LTS',
      extended: 'ELTS',
    });
    expect(phaseLabels(productNamed('postgresql'))).toEqual({
      active: null,
      standard: 'Support Status',
      extended: null,
    });
    expect(phaseLabels(productNamed('aws-lambda'))).toEqual({
      active: null,
      standard: 'Standard Support',
      extended: 'Deprecated Support',
    });
    expect(phaseLabels(productNamed('liquibase-secure'))).toEqual({
      active: null,
      standard: 'Fixes',
      extended: 'Technical Support',
    });
    expect(phaseLabels(productNamed('apache-pulsar'))).toEqual({
      active: 'Active Support',
      standard: 'Security Support',
      extended: null,
    });
  });
});

describe('a standard date that is only the earliest possible one', () => {
  it('keeps Claude Haiku 4.5 supported after its date, since no retirement is scheduled', () => {
    const support = supportOf('claude', 'claude-haiku-4-5-20251001');
    expect(support.status).toBe('supported');
    expect(support.standard).toMatchObject({
      state: 'in_effect',
      dateStatus: 'earliest',
      until: '2026-10-15',
      daysLeft: -68,
    });
    expect(phaseOf(support, 'active')).toMatchObject({
      state: 'in_effect',
      dateStatus: 'not_published',
    });
  });

  it('marks a Claude model whose date is still ahead', () => {
    expect(supportOf('claude', 'claude-opus-5-5')).toMatchObject({
      status: 'supported',
      standard: { state: 'in_effect', dateStatus: 'earliest', until: '2027-09-22' },
    });
  });

  it('reads the date of a deprecated Claude model as scheduled', () => {
    const on = (day: string) => supportOf('claude', 'claude-opus-4-5-20251101', day);
    expect(on(TODAY)).toMatchObject({
      status: 'maintenance',
      standard: { state: 'in_effect', dateStatus: 'published', until: '2027-01-22' },
    });
    expect(on('2027-01-22').status).toBe('maintenance');
    expect(on('2027-01-23')).toMatchObject({ status: 'ended', standard: { state: 'over' } });
  });

  it('reads the date as scheduled from the moment active support has an end date', () => {
    const product = productWithRelease('claude', 'claude-opus-5-5', {
      isEoas: false,
      eoasFrom: '2027-07-20',
    });
    const on = (day: string) => readSupport(product, cycleOf(product, 'claude-opus-5-5'), day);
    expect(on(TODAY).standard.dateStatus).toBe('published');
    expect(on('2027-09-23')).toMatchObject({
      status: 'ended',
      standard: { state: 'over', dateStatus: 'published' },
    });
  });

  it.each([
    ['freebsd', '14.4', '2026-12-31', '2027-01-01'],
    ['microsoft-build-of-openjdk', '17', '2027-09-30', '2027-10-01'],
    ['eclipse-temurin', '17', '2029-01-31', '2029-02-01'],
  ])('ends %s %s all the same once its date has passed', (product, cycle, last, after) => {
    expect(supportOf(product, cycle, last)).toMatchObject({
      status: 'supported',
      standard: { state: 'in_effect', dateStatus: 'earliest', until: last, daysLeft: 0 },
    });
    expect(supportOf(product, cycle, after)).toMatchObject({
      status: 'ended',
      standard: { state: 'over', dateStatus: 'published', until: last },
    });
  });

  it('leaves the date of a short-term Temurin release as it is', () => {
    expect(supportOf('eclipse-temurin', '27').standard).toMatchObject({
      state: 'in_effect',
      dateStatus: 'published',
      until: '2027-03-09',
    });
  });

  it('applies to four products and no other', () => {
    const marked = catalogIndex().products.filter((product) =>
      product.cycles.some(
        (cycle) => readSupport(product, cycle, TODAY).standard.dateStatus === 'earliest',
      ),
    );
    expect(namesOf(marked)).toEqual([
      'claude',
      'eclipse-temurin',
      'freebsd',
      'microsoft-build-of-openjdk',
    ]);
  });

  it('never marks another phase', () => {
    const phases = catalogIndex().products.flatMap((product) =>
      product.cycles.flatMap((cycle) =>
        readSupport(product, cycle, TODAY)
          .phases.filter(({ dateStatus }) => dateStatus === 'earliest')
          .map(({ phase }) => phase),
      ),
    );
    expect(new Set(phases)).toEqual(new Set(['standard']));
  });
});

describe('the whole catalog on the day it was built', () => {
  /** Upstream's own columns for each phase, as the design maps them. */
  const COLUMNS = {
    default: { active: 'eoas', standard: 'eol', extended: 'eoes' },
    'apache-pulsar': { active: 'eol', standard: 'eoes', extended: null },
    'aws-lambda': { active: null, standard: 'eoas', extended: 'eol' },
    'liquibase-secure': { active: null, standard: 'eoas', extended: 'eol' },
  } as const;
  const COLUMN_FIELDS = {
    eoas: { reached: 'isEoas', date: 'eoasFrom' },
    eoes: { reached: 'isEoes', date: 'eoesFrom' },
    eol: { reached: 'isEol', date: 'eolFrom' },
  } as const satisfies Record<
    string,
    { reached: keyof UpstreamRelease; date: keyof UpstreamRelease }
  >;

  it('adds up to the recorded number of cycles for each status', () => {
    const counts = { supported: 0, maintenance: 0, extended_only: 0, ended: 0 };
    for (const product of catalogIndex().products) {
      for (const cycle of product.cycles) counts[readSupport(product, cycle, TODAY).status]++;
    }
    expect(counts).toEqual({
      supported: 1632,
      maintenance: 321,
      extended_only: 219,
      ended: 7446,
    });
  });

  it('agrees with upstream about every dated phase, except the model with no scheduled end', () => {
    const disagreements: string[] = [];
    let dated = 0;
    for (const source of catalogBody().result) {
      const product = productNamed(source.name);
      const columns = COLUMNS[source.name as keyof typeof COLUMNS] ?? COLUMNS.default;
      for (const release of source.releases) {
        const support = readSupport(product, cycleOf(product, release.name), TODAY);
        for (const phase of ['active', 'standard', 'extended'] as const) {
          const column = columns[phase];
          const fields = column && COLUMN_FIELDS[column];
          const date = fields && release[fields.date];
          if (!fields || !date) continue;
          dated++;
          const read = phaseOf(support, phase);
          const isAgreed =
            read.until === date && (read.state === 'over') === release[fields.reached];
          if (!isAgreed) disagreements.push(`${source.name} ${release.name} ${phase}`);
        }
      }
    }
    expect(dated).toBe(11_473);
    expect(disagreements).toEqual(['claude claude-haiku-4-5-20251001 standard']);
  });

  it('has the recorded number of cycles without a date for the end of standard support', () => {
    let [open, ended] = [0, 0];
    for (const product of catalogIndex().products) {
      for (const cycle of product.cycles) {
        const { standard } = readSupport(product, cycle, TODAY);
        if (standard.until !== null) continue;
        if (standard.state === 'over') ended++;
        else open++;
      }
    }
    expect({ open, ended }).toEqual({ open: 731, ended: 549 });
  });

  it('gives every product its phases in the order a cycle goes through them', () => {
    const orders = new Set(
      catalogIndex().products.flatMap((product) =>
        product.cycles.map((cycle) =>
          readSupport(product, cycle, TODAY)
            .phases.map(({ phase }) => phase)
            .join(' '),
        ),
      ),
    );
    expect([...orders].toSorted()).toEqual([
      'active standard',
      'active standard extended',
      'standard',
      'standard extended',
    ]);
  });
});

describe('hasStandardSupport and listSupported', () => {
  it('says no once only paid support is left', () => {
    const windows = productNamed('windows');
    expect(hasStandardSupport(windows, cycleOf(windows, '10-22h2'), '2025-10-14')).toBe(true);
    expect(hasStandardSupport(windows, cycleOf(windows, '10-22h2'), '2025-10-15')).toBe(false);
  });

  it('lists the supported cycles newest first', () => {
    expect(namesOf(listSupported(productNamed('postgresql'), TODAY))).toEqual([
      '19',
      '18',
      '17',
      '16',
      '15',
    ]);
    expect(namesOf(listSupported(productNamed('amazon-eks'), TODAY))).toEqual([
      '1.37',
      '1.36',
      '1.35',
    ]);
  });

  it('leaves out a release until the day it comes out', () => {
    const postgres = productNamed('postgresql');
    expect(namesOf(listSupported(postgres, '2026-11-18'))).not.toContain('19');
    expect(namesOf(listSupported(postgres, '2026-11-19'))[0]).toBe('19');
  });

  it('finds nothing for the fourteen products nobody supports any more', () => {
    const abandoned = catalogIndex().products.filter(
      (product) => listSupported(product, TODAY).length === 0,
    );
    expect(namesOf(abandoned)).toEqual([
      'angularjs',
      'centos',
      'chef-infra-server',
      'clear-linux',
      'dce',
      'eurolinux',
      'google-nexus',
      'gorilla',
      'isc-dhcp',
      'oniguruma',
      'protractor',
      'ros',
      'veeam-backup-for-microsoft-365',
      'windows-embedded',
    ]);
  });
});

describe('isLongTerm', () => {
  it('starts on the day a release becomes a long-term one', () => {
    const ember = cycleOf(productNamed('emberjs'), '7.4');
    expect(isLongTerm(ember, '2027-01-16')).toBe(false);
    expect(isLongTerm(ember, '2027-01-17')).toBe(true);
  });

  it('is what the source says otherwise', () => {
    const node = productNamed('nodejs');
    expect(isLongTerm(cycleOf(node, '24'), TODAY)).toBe(true);
    expect(isLongTerm(cycleOf(node, '25'), TODAY)).toBe(false);
  });
});

describe('daysBetween', () => {
  it.each([
    ['2026-12-22', '2026-12-22', 0],
    ['2026-12-22', '2026-12-23', 1],
    ['2026-12-22', '2026-12-21', -1],
    ['2027-12-31', '2028-12-31', 366],
    ['2027-03-01', '2027-04-01', 31],
  ])('from %s to %s is %i', (from, to, days) => {
    expect(daysBetween(from, to)).toBe(days);
  });
});

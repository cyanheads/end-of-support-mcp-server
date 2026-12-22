/**
 * @fileoverview Tests for what to move to: a supported, released cycle on the same track, or the
 * replacement a provider names for an AI model. A wrong target is worse than none.
 * @module tests/services/lifecycle/move-to.test
 */

import { describe, expect, it } from 'vitest';
import { checkVersion } from '@/mcp-server/tools/shared/version-check.js';
import { findMoveTo, findRenewalTarget } from '@/services/lifecycle/move-to.js';
import { listPhaseEnds, type PhaseEnd } from '@/services/lifecycle/phase-ends.js';
import {
  hasStandardSupport,
  isLongTerm,
  PHASES,
  type Phase,
  readSupport,
} from '@/services/lifecycle/support-status.js';
import { catalogIndex, productNamed, TODAY } from '../../helpers/catalog.js';
import { cycleOf, namesOf } from '../../helpers/lifecycle.js';

interface Targets {
  newest?: string;
  newestLts?: string;
  replacement?: { cycles: string[]; text: string };
}

/** The targets of a cycle by name. Absent ones are left out. */
function targetsOf(product: string, cycle: string, checkedOn = TODAY): Targets {
  const found = productNamed(product);
  const { newest, newestLts, replacement } = findMoveTo(found, cycleOf(found, cycle), checkedOn);
  return {
    ...(newest && { newest: newest.name }),
    ...(newestLts && { newestLts: newestLts.name }),
    ...(replacement && {
      replacement: { text: replacement.text, cycles: namesOf(replacement.cycles) },
    }),
  };
}

describe('the newest supported release', () => {
  it.each([
    ['postgresql', '14', { newest: '19' }],
    ['nodejs', '18', { newest: '26', newestLts: '26' }],
    ['nodejs', '25', { newest: '26', newestLts: '26' }],
    ['ubuntu', '22.04', { newest: '26.10', newestLts: '26.04' }],
    ['eclipse-temurin', '24', { newest: '27', newestLts: '25' }],
    ['openssl', '1.1.1', { newest: '4.1', newestLts: '3.5' }],
  ])('from %s %s', (product, cycle, expected) => {
    expect(targetsOf(product, cycle)).toEqual(expected);
  });

  it('is not named from itself', () => {
    expect(targetsOf('postgresql', '19')).toEqual({});
    expect(targetsOf('nodejs', '26')).toEqual({});
    expect(targetsOf('eclipse-temurin', '25')).toEqual({ newest: '27' });
  });

  it('is released: the day before PostgreSQL 19 came out it was 18', () => {
    expect(targetsOf('postgresql', '14', '2026-11-18')).toEqual({ newest: '18' });
    expect(targetsOf('postgresql', '14', '2026-11-19')).toEqual({ newest: '19' });
  });

  it('still has standard support: paid support does not make a target', () => {
    // Standard support of EKS 1.37, the newest of all, ends on 2027-12-01. Extended runs a year longer.
    expect(targetsOf('amazon-eks', '1.31', '2027-12-01')).toEqual({ newest: '1.37' });
    expect(targetsOf('amazon-eks', '1.31', '2027-12-02')).toEqual({});
  });
});

describe('the newest long-term release', () => {
  it('is left out when it came out before the installed one', () => {
    expect(targetsOf('eclipse-temurin', '26')).toEqual({ newest: '27' });
    expect(targetsOf('ubuntu', '26.10')).toEqual({});
  });

  it('counts from the day a release becomes a long-term one', () => {
    expect(targetsOf('emberjs', '7.4', '2027-01-16').newestLts).toBeUndefined();
    const ember = productNamed('emberjs');
    const older = ember.cycles.find(({ releaseDate }) => releaseDate < '2024-01-01');
    if (!older) throw new Error('The fixture has no old Ember.js release.');
    expect(targetsOf('emberjs', older.name, '2027-01-16').newestLts).not.toBe('7.4');
    expect(targetsOf('emberjs', older.name, '2027-01-17').newestLts).toBe('7.4');
  });
});

describe('parallel lines', () => {
  it.each([
    ['a language', 'aws-lambda', 'nodejs20.x', { newest: 'nodejs26.x' }],
    ['a language', 'aws-lambda', 'nodejs', { newest: 'nodejs26.x' }],
    ['a language', 'aws-lambda', 'python3.9', { newest: 'python3.15' }],
    ['a language', 'aws-lambda', 'ruby3.2', { newest: 'ruby4.0' }],
    ['a language under two names', 'aws-lambda', 'dotnetcore3.1', { newest: 'dotnet10' }],
    ['a language under two names', 'aws-lambda', 'dotnet6', { newest: 'dotnet10' }],
    ['an operating system alone', 'aws-lambda', 'provided.al2', { newest: 'provided.al2023' }],
    ['a system', 'github-actions-runner-images', 'windows-2022', { newest: 'windows-2025-vs2026' }],
    ['a system', 'github-actions-runner-images', 'macos-14', { newest: 'macos-26' }],
    ['a system', 'github-actions-runner-images', 'ubuntu-20.04', { newest: 'ubuntu-26.04' }],
    [
      'a system and architecture',
      'github-actions-runner-images',
      'macos-14-arm64',
      { newest: 'macos-26-arm64' },
    ],
    [
      'a system and architecture',
      'github-actions-runner-images',
      'ubuntu-22.04-arm64',
      { newest: 'ubuntu-26.04-arm64' },
    ],
    ['a driver', 'nvidia', 'r535-linux', { newest: 'r620-linux', newestLts: 'r620-linux' }],
    ['a driver', 'nvidia', 'r535-windows', { newest: 'r620-windows', newestLts: 'r620-windows' }],
    ['a Debian edition', 'linuxmint', 'lmde6', { newest: 'lmde7' }],
    ['the Ubuntu edition', 'linuxmint', '21.3', { newest: '27', newestLts: '27' }],
    ['a critical-environment line', 'cortex-xdr', '7.9-ce', { newest: '7.9.103-ce' }],
    ['the regular line', 'cortex-xdr', '7.9', { newest: '9.4' }],
  ])('stay on %s: %s %s', (_, product, cycle, expected) => {
    expect(targetsOf(product, cycle)).toEqual(expected);
  });

  it.each([
    ['aws-lambda', 'go1.x'],
    ['cortex-xdr', '8.3-ce'],
    ['internet-explorer', '11'],
  ])('have no target when nothing on them is supported: %s %s', (product, cycle) => {
    expect(targetsOf(product, cycle)).toEqual({});
  });

  it('never step down to a lower version that was added later', () => {
    // Java 17 on a new base came out in July 2026, eight months after Java 25.
    expect(targetsOf('aws-lambda', 'java21')).toEqual({ newest: 'java25' });
    expect(targetsOf('aws-lambda', 'java25')).toEqual({});
    expect(targetsOf('aws-lambda', 'java8')).toEqual({ newest: 'java25' });
    expect(targetsOf('aws-lambda', 'java17')).toEqual({ newest: 'java25' });
  });
});

describe('Windows', () => {
  it.each([
    ['Home and Pro', '11-24h2-w', { newest: '11-26h2-w' }],
    ['every edition', '10-22h2', { newest: '11-26h2-w' }],
    ['every edition', '7-sp1', { newest: '11-26h2-w' }],
    ['Enterprise', '11-23h2-e', { newest: '11-26h2-e' }],
    ['LTSC', '10-1809-e-lts', { newest: '11-24h2-e-lts', newestLts: '11-24h2-e-lts' }],
    ['IoT LTSC', '10-21h2-iot-lts', { newest: '11-24h2-iot-lts', newestLts: '11-24h2-iot-lts' }],
  ])('stays on the track of %s: %s', (_, cycle, expected) => {
    expect(targetsOf('windows', cycle)).toEqual(expected);
  });

  it.each(['11-26h2-w', '11-26h2-e', '11-24h2-e-lts', '11-24h2-iot-lts'])(
    'has no target from the newest of a track: %s',
    (cycle) => {
      expect(targetsOf('windows', cycle)).toEqual({});
    },
  );
});

describe('devices', () => {
  it.each([
    ['iphone', '5s'],
    ['pixel', '4a'],
    ['samsung-mobile', 'galaxy-s21-5g'],
  ])('are never told to become another device: %s %s', (product, cycle) => {
    expect(targetsOf(product, cycle)).toEqual({});
  });

  it('have no target anywhere in the catalog', () => {
    const devices = catalogIndex().products.filter(({ category }) => category === 'device');
    expect(devices).toHaveLength(21);
    for (const product of devices) {
      for (const cycle of product.cycles) expect(findMoveTo(product, cycle, TODAY)).toEqual({});
    }
  });
});

describe('AI models', () => {
  it.each([
    ['claude', 'claude-opus-4-1-20250805', 'claude-opus-4-8', ['claude-opus-4-8']],
    ['openai-api-models', 'gpt-4', 'gpt-5.6-sol', ['gpt-5.6-sol']],
    ['openai-api-models', 'o1-pro', 'gpt-5.6-sol ( reasoning.mode: pro )', ['gpt-5.6-sol']],
    [
      'openai-api-models',
      'gpt-image-1',
      'gpt-image-2.5-sunburst or gpt-image-2.5-flare',
      ['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare'],
    ],
    [
      'openai-api-models',
      'whisper-1',
      'gpt-live-transcribe or gpt-transcribe',
      ['gpt-live-transcribe', 'gpt-transcribe'],
    ],
  ])('get the replacement the provider names: %s %s', (product, cycle, text, cycles) => {
    expect(targetsOf(product, cycle)).toEqual({ replacement: { text, cycles } });
  });

  it.each([
    ['a dash', 'openai-api-models', 'sora-2'],
    ['N/A', 'claude', 'claude-opus-5'],
    ['nothing', 'openai-api-models', 'gpt-image-2.6-flare'],
  ])('have none when the source records %s', (_, product, cycle) => {
    expect(targetsOf(product, cycle)).toEqual({});
  });

  it('keep the text of a replacement the source does not list', () => {
    expect(targetsOf('openai-api-models', 'codex-mini-latest')).toEqual({
      replacement: { text: 'gpt-5-codex-mini', cycles: [] },
    });
  });

  it('do not point to themselves when the text names their own newer snapshot', () => {
    expect(targetsOf('openai-api-models', 'gpt-4o-mini-transcribe')).toEqual({
      replacement: { text: 'gpt-4o-mini-transcribe-2025-12-15', cycles: [] },
    });
  });

  it('name a replacement that has itself ended in the two recorded cases only', () => {
    const ended = new Set<string>();
    let recorded = 0;
    for (const name of ['claude', 'openai-api-models']) {
      const product = productNamed(name);
      for (const cycle of product.cycles) {
        const { replacement } = findMoveTo(product, cycle, TODAY);
        if (!replacement) continue;
        recorded++;
        for (const other of replacement.cycles) {
          if (readSupport(product, other, TODAY).status === 'ended') ended.add(other.name);
        }
      }
    }
    expect(recorded).toBe(78);
    expect([...ended].toSorted()).toEqual(['gpt-5.1-chat-latest', 'o4-mini']);
  });
});

describe('software without a target', () => {
  it.each(['centos', 'angularjs', 'protractor'])(
    'has none because no release is supported: %s',
    (name) => {
      const product = productNamed(name);
      for (const cycle of product.cycles) expect(findMoveTo(product, cycle, TODAY)).toEqual({});
    },
  );

  it('has none because a distribution packaged it', () => {
    const { check } = checkVersion(
      catalogIndex(),
      { product: 'nginx', version: '1.22.1-9+deb12u1' },
      TODAY,
    );
    expect(check).toMatchObject({ outcome: 'matched', cycle: { name: '1.22' }, status: 'ended' });
    expect(check).not.toHaveProperty('move_to');

    const upstream = checkVersion(catalogIndex(), { product: 'nginx', version: '1.22.1' }, TODAY);
    expect(upstream.check).toMatchObject({ move_to: { newest: { name: '1.31' } } });
  });
});

describe('the one release to plan a renewal around', () => {
  /** The end of one phase of a cycle, as the expiring list holds it. */
  const endOf = (product: string, cycle: string, phase: Phase): PhaseEnd => {
    const found = productNamed(product);
    const scope = new Map([[found, [cycleOf(found, cycle)]]]);
    const [end] = listPhaseEnds(scope, [phase], TODAY).ends;
    if (!end) throw new Error(`${product} ${cycle} has no dated end of its ${phase} phase.`);
    return end;
  };
  const renewalOf = (product: string, cycle: string, phase: Phase = 'standard') =>
    findRenewalTarget(endOf(product, cycle, phase), TODAY)?.name;

  it.each([
    // Java 27 is the newest, and ends in 2027. Java 25 is the next long-term release, until 2032.
    ['a long-term release goes to the next one', 'amazon-corretto', '21', '25'],
    ['a long-term release goes to the next one', 'ubuntu', '22.04', '26.04'],
    ['a long-term release goes to the next one', 'quarkus-framework', '3.33', '3.40'],
    ['any other release goes to the newest', 'postgresql', '18', '19'],
    ['any other release goes to the newest', 'eclipse-temurin', '26', '27'],
    // Spark 4.3 is the newest, and ends before 4.1 does. 4.2 runs until 2028.
    ['a newest release that ends first is passed over', 'apache-spark', '4.1', '4.2'],
    // The end of 5.0 is not published, but it is supported today, and 2.6 ended years ago.
    ['a long-term release that has ended goes to any supported one', 'wireshark', '2.6', '5.0'],
    ['an AI model goes to its replacement', 'openai-api-models', 'gpt-4o', 'gpt-6-luna'],
  ])('%s: %s %s', (_, product, cycle, target) => {
    expect(renewalOf(product, cycle)).toBe(target);
  });

  it.each([
    ['no later release outlasts it', 'amazon-corretto', '25'],
    ['no later release outlasts it', 'ubuntu', '26.04'],
    ['the only one that outlasts it came out before it', 'cockroachdb', '26.4'],
    ['the newest ends on the same day', 'aws-lambda', 'java21'],
    // The innovation releases before 26.10 were supported for three months each, 9.7 is until 2034.
    ['a long-term release would go to one without a published end', 'mysql', '9.7'],
    ['a long-term release would go to one without a published end', 'linux', '6.18'],
    ['a long-term release would go to one without a published end', 'visual-studio', '17.14'],
    ['a long-term release would go to one without a published end', 'bind-9', '9.20'],
  ])('has none when %s: %s %s', (_, product, cycle) => {
    expect(renewalOf(product, cycle)).toBeUndefined();
  });

  it('has none for a device', () => {
    expect(renewalOf('samsung-mobile', 'galaxy-s22')).toBeUndefined();
  });

  it.each([
    // Extended support of RabbitMQ 4.4, the newest, ends in 2028, and that of 4.2 in 2030.
    ['rabbitmq', '4.2', undefined],
    ['spring-boot', '3.5', undefined],
    // Free support of both ends sooner than that.
    ['amazon-eks', '1.33', '1.37'],
    ['rhel', '8', '10'],
  ])('lasts beyond extended support when that is what ends: %s %s', (product, cycle, target) => {
    expect(renewalOf(product, cycle, 'extended')).toBe(target);
  });

  it('is released later and supported longer, for every end in the catalog', () => {
    const software = catalogIndex().products.filter(({ hasModels }) => !hasModels);
    const scope = new Map(software.map((product) => [product, product.cycles]));
    const wrong: string[] = [];
    let targets = 0;
    for (const phaseEnd of listPhaseEnds(scope, PHASES, TODAY).ends) {
      const { cycle, phase, product, support } = phaseEnd;
      const target = findRenewalTarget(phaseEnd, TODAY);
      if (!target) continue;
      targets++;
      const { phases, standard } = readSupport(product, target, TODAY);
      const extended = phases.find((other) => other.phase === 'extended');
      const isExtended = phase.phase === 'extended';
      const isOver = isExtended ? phaseEnd.date < TODAY : support.standard.state === 'over';
      const ends = isExtended ? phaseEnd.date : support.standard.until;
      const lasts =
        isExtended && extended && extended.state !== 'not_offered'
          ? extended.until
          : standard.until;
      const isGood =
        target.releaseDate >= cycle.releaseDate &&
        standard.state !== 'over' &&
        (isOver ||
          (ends !== null && lasts !== null
            ? lasts > ends
            : !isLongTerm(cycle, TODAY) || isLongTerm(target, TODAY)));
      if (!isGood) wrong.push(`${product.name} ${cycle.name} ${phase.phase} -> ${target.name}`);
    }
    expect(wrong).toEqual([]);
    expect(targets).toBeGreaterThan(1000);
  });
});

describe('every target in the catalog', () => {
  it('is released, has standard support, and is not the cycle itself', () => {
    const wrong: string[] = [];
    for (const product of catalogIndex().products) {
      for (const cycle of product.cycles) {
        const { newest, newestLts } = findMoveTo(product, cycle, TODAY);
        for (const target of [newest, newestLts]) {
          if (!target) continue;
          const isGood =
            target !== cycle &&
            target.releaseDate <= TODAY &&
            hasStandardSupport(product, target, TODAY);
          if (!isGood) wrong.push(`${product.name} ${cycle.name} -> ${target.name}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

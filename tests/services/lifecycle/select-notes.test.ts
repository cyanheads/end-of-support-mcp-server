/**
 * @fileoverview Tests for which notes go with an answer and which one replaces another. The version
 * check wires the facts together, so the texts go through it.
 * @module tests/services/lifecycle/select-notes.test
 */

import { describe, expect, it } from 'vitest';
import { checkVersion } from '@/mcp-server/tools/shared/version-check.js';
import { findProductNote } from '@/services/lifecycle/product-notes.js';
import { isDistributionBuild, selectNotes } from '@/services/lifecycle/select-notes.js';
import { readSupport, type SupportStatus } from '@/services/lifecycle/support-status.js';
import { catalogIndex, productNamed, TODAY } from '../../helpers/catalog.js';
import { relatedTo } from '../../helpers/lifecycle.js';

/** The status of an answer and the ids of its notes, in order. */
function noted(product: string, version?: string, checkedOn = TODAY) {
  const { check, notes } = checkVersion(
    catalogIndex(),
    { product, ...(version !== undefined && { version }) },
    checkedOn,
  );
  return { status: check.status, notes: notes.map(({ id }) => id) };
}

describe('extended support', () => {
  it('keeps related eligibility separate from the primary status', () => {
    expect(noted('Zoom on Windows 10 Home 22H2').notes).toEqual(['product:windows']);
    expect(noted('Zoom on Windows').notes).toEqual([]);
  });

  it.each([
    ['Debian 11', undefined, ['extended_support']],
    ['RHEL 7', undefined, ['product:rhel', 'extended_support']],
    ['openssl', '1.1.1k', ['extended_support']],
    ['OpenSSL 1.1.1k on Windows Server 2019', undefined, ['extended_support']],
  ] as const)('is explained when it is all that is left: %s %s', (product, version, notes) => {
    expect(noted(product, version)).toEqual({
      status: 'extended_only',
      notes,
    });
  });

  it.each([
    ['Windows 10 22H2', 'product:windows'],
    ['EKS 1.34', 'product:amazon-eks'],
    ['aws-lambda nodejs20.x', 'product:aws-lambda'],
    ['liquibase-secure 5.2', 'product:liquibase-secure'],
  ])('is explained by the product instead: %s', (text, note) => {
    expect(noted(text)).toEqual({ status: 'extended_only', notes: [note] });
  });

  it.each([
    ['PostgreSQL 17', 'supported'],
    ['PostgreSQL 14', 'ended'],
    ['Debian 12', 'maintenance'],
  ])('is not mentioned otherwise: %s', (text, status) => {
    expect(noted(text)).toEqual({ status, notes: [] });
  });

  it('is explained from the day after standard support ends', () => {
    expect(noted('RHEL 8', undefined, '2029-05-31').notes).toEqual(['product:rhel']);
    expect(noted('RHEL 8', undefined, '2029-06-01').notes).toEqual([
      'product:rhel',
      'extended_support',
    ]);
  });

  it('is explained when no single release is settled but all that fit agree', () => {
    const facts = {
      product: productNamed('debian'),
      related: [],
      source: { kind: 'text' },
    } as const;
    const ids = (status?: SupportStatus) =>
      selectNotes({ ...facts, status }, TODAY).map(({ id }) => id);
    expect(ids('extended_only')).toEqual(['extended_support']);
    expect(ids('ended')).toEqual([]);
    expect(ids(undefined)).toEqual([]);
  });

  it('always has exactly one explanation, for every cycle that depends on it', () => {
    const EXPLAINED_BY_PRODUCT = new Set([
      'amazon-aurora-mysql',
      'amazon-aurora-postgresql',
      'amazon-documentdb',
      'amazon-eks',
      'amazon-elasticache-redis',
      'amazon-elasticsearch',
      'amazon-opensearch',
      'amazon-rds-mysql',
      'amazon-rds-postgresql',
      'aws-lambda',
      'azure-database-for-mysql',
      'liquibase-secure',
      'red-hat-ansible-automation-platform',
      'windows',
    ]);
    const wrong: string[] = [];
    let checked = 0;
    for (const product of catalogIndex().products) {
      for (const cycle of product.cycles) {
        const support = readSupport(product, cycle, TODAY);
        if (support.status !== 'extended_only') continue;
        checked++;
        const facts = { product, related: [], source: { kind: 'text' }, support } as const;
        const ids = selectNotes({ ...facts, status: support.status }, TODAY).map(({ id }) => id);
        const isGeneral = ids.includes('extended_support');
        const isOwn = EXPLAINED_BY_PRODUCT.has(product.name);
        if (isGeneral === isOwn || (isOwn && !ids.includes(`product:${product.name}`))) {
          wrong.push(`${product.name} ${cycle.name}`);
        }
      }
    }
    expect(checked).toBe(219);
    expect(wrong).toEqual([]);
  });
});

describe('a distribution', () => {
  it.each([
    ['openssl', '1.1.1k-12.el8_9'],
    ['nginx', '1.22.1-9+deb12u1'],
    ['nginx/1.18.0 (Ubuntu)', undefined],
  ])('that built the software replaces the note on extended support: %s %s', (product, version) => {
    expect(noted(product, version).notes).toEqual(['distribution_build']);
  });

  it('that hosts the software replaces the note on extended support', () => {
    expect(noted('OpenSSL 1.1.1k on RHEL 8.10')).toEqual({
      status: 'extended_only',
      notes: ['host_distribution', 'product:rhel'],
    });
    expect(noted('nginx on Ubuntu 20.04').notes).toEqual(['host_distribution']);
  });

  it('that hosts what another one built gets both notes', () => {
    expect(noted('nginx 1.18.0-6ubuntu14.4 on Debian 11').notes).toEqual([
      'distribution_build',
      'host_distribution',
    ]);
  });

  it('is not what Windows is', () => {
    expect(noted('nginx 1.31.2 on Windows Server 2019').notes).toEqual([]);
  });
});

describe('an earliest date', () => {
  it.each(['FreeBSD 14.4', 'eclipse-temurin 21', 'microsoft-build-of-openjdk 21'])(
    'is explained: %s',
    (text) => {
      expect(noted(text)).toEqual({ status: 'supported', notes: ['earliest_date'] });
    },
  );

  it.each([
    ['FreeBSD 15.0', 'ended'],
    ['eclipse-temurin 27', 'supported'],
  ])('is not claimed for a date that is certain: %s', (text, status) => {
    expect(noted(text)).toEqual({ status, notes: [] });
  });

  it('is explained by the note on Claude, whose dates mean something else', () => {
    expect(noted('claude-haiku-4-5-20251001')).toEqual({
      status: 'supported',
      notes: ['product:claude'],
    });
  });
});

describe('an image', () => {
  it.each(['nginx:1.31', 'node:lts'])('without a named system gets a note: %s', (image) => {
    expect(noted(image).notes).toEqual(['image_os_not_named']);
  });

  it.each(['nginx:1.31-alpine', 'node:alpine3.18', 'postgres:17-bookworm'])(
    'with a named system does not: %s',
    (image) => {
      expect(noted(image).notes).toEqual([]);
    },
  );

  it.each(['debian:12', 'alpine:3.24'])('of a system does not: %s', (image) => {
    expect(noted(image).notes).toEqual([]);
  });

  it('gets the note beside the one on extended support', () => {
    expect(noted('mariadb:10.6')).toEqual({
      status: 'extended_only',
      notes: ['extended_support', 'image_os_not_named'],
    });
  });

  it('is not what plain text is', () => {
    expect(noted('nginx 1.31').notes).toEqual([]);
  });
});

describe('a product without a supported release', () => {
  it('is said to have none', () => {
    expect(noted('CentOS 7')).toEqual({ status: 'ended', notes: ['no_supported_release'] });
    expect(noted('AngularJS 1.8')).toEqual({
      status: 'extended_only',
      notes: ['extended_support', 'no_supported_release'],
    });
  });

  it('is said to have none even when no release is named', () => {
    expect(noted('CentOS').notes).toEqual(['no_supported_release']);
  });

  it('is not one whose installed release has ended', () => {
    expect(noted('PostgreSQL 9.6').notes).toEqual([]);
  });

  it('depends on the day', () => {
    expect(noted('CentOS 7', undefined, '2024-06-30').notes).toEqual([]);
    expect(noted('CentOS 7', undefined, '2024-07-01').notes).toEqual(['no_supported_release']);
  });
});

describe('the replacement of an AI model', () => {
  it.each(['o1-mini', 'chatgpt-4o-latest'])('that has itself ended is flagged: %s', (model) => {
    expect(noted('openai-api-models', model)).toEqual({
      status: 'ended',
      notes: ['product:openai-api-models', 'replacement_ended'],
    });
  });

  it('that is still served is not', () => {
    expect(noted('openai-api-models', 'gpt-4').notes).toEqual(['product:openai-api-models']);
  });

  it('that is past its earliest date but has no scheduled retirement is not', () => {
    expect(noted('claude-3-5-haiku-20241022')).toEqual({
      status: 'ended',
      notes: ['product:claude'],
    });
  });

  it('is flagged from the day after the replacement ends', () => {
    expect(noted('openai-api-models', 'o1-mini', '2026-10-23').notes).not.toContain(
      'replacement_ended',
    );
    expect(noted('openai-api-models', 'o1-mini', '2026-10-24').notes).toContain(
      'replacement_ended',
    );
  });
});

describe('the note on a product', () => {
  it('comes first and is the one the product has', () => {
    const { notes } = checkVersion(catalogIndex(), { product: 'openai o1-mini' }, TODAY);
    expect(notes[0]).toEqual(findProductNote('openai-api-models'));
  });

  it('goes with an answer that needs a version', () => {
    expect(noted('Windows').notes).toEqual(['product:windows']);
  });

  it('is absent when no single product was found', () => {
    expect(noted('Frobnicator 3').notes).toEqual([]);
    expect(noted('Java 8').notes).toEqual([]);
  });
});

describe('isDistributionBuild', () => {
  it.each([
    ['a package of a distribution', 'nginx 1.22.1-9+deb12u1', true],
    ['software on a Linux distribution', 'nginx 1.30 on Ubuntu 20.04', true],
    ['software on Windows', 'nginx 1.30 on Windows Server 2019', false],
    ['software in an image on Alpine', 'nginx:1.30-alpine', false],
    ['software alone', 'nginx 1.30', false],
    ['a device with a system', 'iPhone 12', false],
  ])('for %s', (_, text, expected) => {
    expect(isDistributionBuild(relatedTo(text))).toBe(expected);
  });
});

/**
 * @fileoverview Tests for the comparison of an installed version with the newest patch of its cycle.
 * Texts go through the resolver first, since it decides which number in them is the installed one.
 * @module tests/services/lifecycle/behind-latest.test
 */

import { describe, expect, it } from 'vitest';
import { compareWithLatest } from '@/services/lifecycle/behind-latest.js';
import { isDistributionBuild } from '@/services/lifecycle/select-notes.js';
import { matchText, relatedTo } from '../../helpers/lifecycle.js';

/** Compares the way the version check does. */
function behind(product: string, version?: string): string {
  return compareWithLatest(
    matchText(product, version),
    isDistributionBuild(relatedTo(product, version)),
  );
}

/** The newest patch the fixture records for the cycle a text means. */
function latestOf(product: string, version?: string): string | undefined {
  return matchText(product, version).cycle.latest?.name;
}

describe('numbers on the scale of the newest patch', () => {
  it.each([
    ['a lower last component', 'nginx', '1.30.2', '1.30.9', 'yes'],
    ['the same number', 'nginx', '1.30.9', '1.30.9', 'no'],
    ['a higher last component', 'nginx', '1.30.12', '1.30.9', 'no'],
    ['a lower number that is the higher text', 'postgresql', '14.9', '14.25', 'yes'],
    ['a lower middle component', 'nodejs', 'v20.11.1', '20.20.2', 'yes'],
    ['a higher middle component', 'nodejs', '20.21.0', '20.20.2', 'no'],
    ['a component more than the newest patch', 'nginx', '1.30.9.1', '1.30.9', 'no'],
    ['the cycle alone', 'postgresql', '14', '14.25', 'unknown'],
    ['a component less than the newest patch', 'nodejs', '20.20', '20.20.2', 'unknown'],
    ['a component less, but a lower one', 'nodejs', '20.11', '20.20.2', 'yes'],
  ])('%s: %s %s against %s', (_, product, version, latest, expected) => {
    expect(latestOf(product, version)).toBe(latest);
    expect(behind(product, version)).toBe(expected);
  });

  it('are found inside pasted output', () => {
    expect(
      behind(
        'PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit',
      ),
    ).toBe('yes');
    expect(behind('OpenSSL 1.1.1k  25 Mar 2021')).toBe('yes');
    expect(behind('OpenSSL 1.1.1w  11 Sep 2023')).toBe('no');
  });
});

describe('what follows the number', () => {
  it.each([
    'registry.k8s.io/kube-apiserver:v1.35.0-rc.1',
    'quay.io/argoproj/argocd:v3.0.0-rc1',
    'mcr.microsoft.com/dotnet/aspnet:11.0.0-preview.6-alpine3.24',
    'python:3.15.3-rc.1',
    'pkg:docker/python@3.15.3-rc.1',
    'pkg:oci/python?tag=3.15.3-rc.1',
  ])('keeps a prerelease marker in %s', (image) => {
    expect(behind(image)).toBe('unknown');
  });

  it.each([
    ['node:20.20.1-alpine3.19', 'yes'],
    ['node:20.20.2-alpine3.19', 'no'],
    ['python:3.15.3-slim-bookworm', 'no'],
    ['python:3.15.3-alpine3.18-rc.1', 'no'],
  ])('ignores the image variant in %s', (image, expected) => {
    expect(behind(image)).toBe(expected);
  });

  it.each([
    ['an earlier letter', 'openssl', '1.1.1k', '1.1.1w', 'yes'],
    ['the same letter', 'openssl', '1.1.1w', '1.1.1w', 'no'],
    ['an earlier letter of another cycle', 'openssl', '1.0.2k', '1.0.2u', 'yes'],
    ['no letter', 'openssl', '1.1.1', '1.1.1w', 'unknown'],
    ['a letter the newest patch lacks', 'nginx', '1.30.9a', '1.30.9', 'unknown'],
    ['the same update spelled out', 'vcenter', '7.0 Update 3w', '7.0 U3w', 'no'],
    ['the same update shortened', 'esxi', '7.0 U3w', '7.0 Update 3w', 'no'],
    ['another update', 'esxi', '7.0 Update 2a', '7.0 Update 3w', 'unknown'],
    ['an update written as a component', 'esxi', '7.0.3', '7.0 Update 3w', 'unknown'],
  ])('%s: %s %s against %s', (_, product, version, latest, expected) => {
    expect(latestOf(product, version)).toBe(latest);
    expect(behind(product, version)).toBe(expected);
  });

  it.each([
    ['python', '3.15.0rc1'],
    ['python', '3.15.0b3'],
    ['python', '3.15.3-rc.1'],
    ['kubernetes', '1.38.0-rc.1'],
    ['kubernetes', 'v1.38.0-alpha.2'],
    ['dotnet', '11.0.0-preview.3'],
    ['nodejs', '26.0.0-nightly20260501'],
  ])('is not ordered for a prerelease: %s %s', (product, version) => {
    expect(behind(product, version)).toBe('unknown');
  });
});

describe('nothing to compare', () => {
  it.each([
    ['a codename', 'debian bookworm', undefined],
    ['a year instead of a build', 'mssqlserver', '2019'],
    ['a year instead of a build', 'msexchange', '2019'],
  ])('%s: %s %s', (_, product, version) => {
    expect(latestOf(product, version)).toBeDefined();
    expect(behind(product, version)).toBe('unknown');
  });

  it('no newest patch on record', () => {
    expect(latestOf('fortios', '8.0.1')).toBeUndefined();
    expect(behind('fortios', '8.0.1')).toBe('unknown');
  });

  it.each([
    ['icinga', '2.10.5', '2.12.10'],
    ['couchbase-server', '4.6.2', '5.0.1'],
    ['mautic', '3.2.1', '3.3.2'],
  ])(
    'a newest patch that belongs to another cycle: %s %s against %s',
    (product, version, latest) => {
      expect(latestOf(product, version)).toBe(latest);
      expect(behind(product, version)).toBe('unknown');
    },
  );

  it('a newest patch without a number', () => {
    expect(latestOf('azul-zulu', '6u100')).toBe('N/A');
    expect(behind('azul-zulu', '6u100')).toBe('unknown');
  });
});

describe('Windows', () => {
  it.each([
    ['windows', '10.0.19045.3803'],
    ['windows', 'Version 22H2 (OS Build 19045.3803)'],
    ['windows-server', '10.0.20348.2159'],
  ])('is unknown, since the source records no monthly updates: %s %s', (product, version) => {
    expect(behind(product, version)).toBe('unknown');
  });
});

describe('software a Linux distribution may have patched', () => {
  it.each([
    ['nginx', '1.22.1-9+deb12u1'],
    ['nginx', '1.20.1-14.el9'],
    ['nginx/1.18.0 (Ubuntu)', undefined],
    ['openssl', '3.0.2-0ubuntu1.15'],
    ['linux', '5.15.0-91-generic'],
    ['linux', '6.1.0-17-amd64'],
    ['pkg:apk/alpine/nginx@1.24.0-r6', undefined],
    ['pkg:deb/debian/nginx@1.22.1-9?distro=debian-12', undefined],
    ['OpenSSL 1.1.1k on RHEL 8.10', undefined],
    ['OpenSSL 1.1.1w on Ubuntu', undefined],
  ])('is unknown, whatever the number says: %s %s', (product, version) => {
    expect(behind(product, version)).toBe('unknown');
  });

  it.each([
    ['on another kind of system', 'OpenSSL 1.1.1k on Windows Server 2019', 'yes'],
    ['in an image on Alpine', 'nginx:1.30.2-alpine', 'yes'],
    ['as a build of the project itself', 'PostgreSQL 13.14 (Debian 13.14-1.pgdg110+1)', 'yes'],
  ])('is compared %s: %s', (_, text, expected) => {
    expect(behind(text)).toBe(expected);
  });
});

describe('Symfony', () => {
  it.each([
    ['a component below the newest patch', 'pkg:composer/symfony/http-kernel@6.4.1', 'unknown'],
    ['a component at the newest patch', 'pkg:composer/symfony/http-kernel@6.4.53', 'no'],
    ['the framework itself', 'pkg:composer/symfony/symfony@6.4.1', 'yes'],
    ['the framework by name', 'Symfony 6.4.1', 'yes'],
  ])('%s: %s', (_, text, expected) => {
    expect(latestOf(text)).toBe('6.4.53');
    expect(behind(text)).toBe(expected);
  });
});

describe('.NET', () => {
  it.each([
    ['an older runtime', '8.0.22', 'yes'],
    ['the newest runtime', '8.0.34', 'no'],
    ['the last number that is still a runtime', '8.0.99', 'no'],
    ['the first SDK', '8.0.100', 'unknown'],
    ['a later SDK', '8.0.416', 'unknown'],
  ])('%s: %s', (_, version, expected) => {
    expect(latestOf('dotnet', version)).toBe('8.0.34');
    expect(behind('dotnet', version)).toBe(expected);
  });
});

describe('Java 8 and older', () => {
  it.each([
    ['eclipse-temurin', '8u381', 'yes'],
    ['eclipse-temurin', '8u514', 'no'],
    ['eclipse-temurin', '1.8.0_381', 'yes'],
    ['eclipse-temurin', '1.8.0_514-b01', 'no'],
    ['eclipse-temurin', '8', 'unknown'],
    ['eclipse-temurin', '1.8.0', 'unknown'],
    ['amazon-corretto', '8.392.08.1', 'yes'],
    ['amazon-corretto', '8.514.01.1', 'no'],
    ['redhat-build-of-openjdk', '1.8.0_392', 'yes'],
    ['ibm-semeru-runtime', '8.0.392', 'yes'],
    ['azul-zulu', '8u392', 'yes'],
    ['azul-zulu', '8u514', 'no'],
  ])('compares the update number: %s %s', (product, version, expected) => {
    expect(behind(product, version)).toBe(expected);
  });

  it.each(['8.98.0.201', '8.74.0.17', '8.100.0.201'])(
    "does not take Zulu's own number for an update: %s",
    (version) => {
      expect(behind('azul-zulu', version)).toBe('unknown');
    },
  );
});

describe('Java 9 and later', () => {
  it.each([
    ['eclipse-temurin', '17.0.9+9', 'yes'],
    ['eclipse-temurin', '17.0.21.1+2', 'no'],
    ['eclipse-temurin', '17.0.22+1', 'no'],
    ['amazon-corretto', '21.0.1.12.1', 'yes'],
    ['amazon-corretto', '21.0.13.1.2', 'no'],
    ['microsoft-build-of-openjdk', '21.0.13.1', 'no'],
  ])('compares the version: %s %s', (product, version, expected) => {
    expect(behind(product, version)).toBe(expected);
  });

  it.each([
    ['a Java version against the number of GraalVM', '25.0.1', 'unknown'],
    ['two numbers of GraalVM', '25.6.4.0', 'yes'],
    ['the newest number of GraalVM', '25.6.5.1', 'no'],
  ])('compares like with like: %s', (_, version, expected) => {
    expect(latestOf('graalvm-ce', version)).toBe('25.6.5.1');
    expect(behind('graalvm-ce', version)).toBe(expected);
  });

  it.each([
    ['a Java version', '17.0.9', 'yes'],
    ['the newest Java version', '17.0.21.1+2', 'no'],
    ["Zulu's own number", '17.54.21', 'unknown'],
  ])('compares Zulu by its Java version: %s', (_, version, expected) => {
    expect(latestOf('azul-zulu', version)).toBe('17.70.201');
    expect(behind('azul-zulu', version)).toBe(expected);
  });
});

describe('NVIDIA drivers', () => {
  // R580 for Windows is at 582.99, and R535 for Linux at 535.309.01.
  it.each([
    ['581.42', 'yes'],
    ['580.88 windows', 'yes'],
    ['582.41', 'yes'],
    ['582.99', 'no'],
    ['535.129.03 linux', 'yes'],
    ['535.309.01 linux', 'no'],
    // Only the branch.
    ['r580-windows', 'unknown'],
    ['582', 'unknown'],
  ])('%s: %s', (version, expected) => {
    expect(behind('nvidia', version)).toBe(expected);
  });
});

describe('SharePoint builds', () => {
  it.each([
    ['16.0.10337.12109', 'yes'],
    ['16.0.10417.20198', 'no'],
    ['16.0.10500.20001', 'no'],
    ['2019', 'unknown'],
  ])('%s: %s', (version, expected) => {
    expect(behind('sharepoint', version)).toBe(expected);
  });
});

describe('SQL Server and Exchange builds', () => {
  // SQL Server 2019: 15.0.2220.5 is the newest security build and 15.0.4520.7 the newest cumulative one.
  it.each([
    ['below the newest security build', '15.0.2000.5', 'yes'],
    ['at the newest security build', '15.0.2220.5', 'no'],
    ['between the two', '15.0.4400.0', 'yes'],
    ['just above the newest security build', '15.0.2220.6', 'yes'],
    ['at the newest cumulative build', '15.0.4520.7', 'no'],
    ['above the newest cumulative build', '15.0.4530.1', 'no'],
    ['only a branch', '15.0', 'unknown'],
  ])('SQL Server %s: %s', (_, version, expected) => {
    expect(behind('mssqlserver', version)).toBe(expected);
  });

  it('compares with the only branch there is when both are one', () => {
    expect(behind('mssqlserver', '13.0.6300.2')).toBe('yes');
    expect(behind('mssqlserver', '13.0.6500.1')).toBe('no');
  });

  it.each([
    ['15.2.1258.12', 'yes'],
    ['15.2.1544.36', 'no'],
    ['15.1.2375.7', 'yes'],
  ])('Exchange %s', (version, expected) => {
    expect(behind('msexchange', version)).toBe(expected);
  });
});

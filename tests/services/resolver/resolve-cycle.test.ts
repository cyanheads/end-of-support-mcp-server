/**
 * @fileoverview Tests for finding the cycle: what decided a match, what a miss names, and how two
 * fields that disagree are answered.
 * @module tests/services/resolver/resolve-cycle.test
 */

import { describe, expect, it } from 'vitest';
import { productNamed } from '../../helpers/catalog.js';
import { outline } from '../../helpers/resolution.js';

const sorted = (names: readonly string[] | undefined) => [...(names ?? [])].toSorted();

describe('a match', () => {
  it.each([
    ['python', 'v3.9', '3.9', 'name'],
    ['debian', 'bullseye', '11', 'codename'],
    ['node', 'v20.11.1', '20', 'version'],
    ['panos', '9.0.9-xfr', '9.0-xfr', 'edition'],
    ['windows', '10.0.19045.3803', '10-22h2', 'build'],
    ['mssqlserver', '13.0.6300.2', '13.0-sp3', 'build_range'],
    ['iphone', '12 Pro Max', '12-pro-max', 'model'],
  ])('%s %s says what decided', (product, version, cycle, by) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, by });
  });

  it.each([
    ['node', 'v20.11.1', '20.11.1'],
    ['openssl', 'OpenSSL 1.1.1k  25 Mar 2021', '1.1.1k'],
    ['oracle-jdk', '1.8.0_392', '8.0'],
    ['sles', '15 SP4', '15.4'],
    ['ibm-aix', '7200-05-03', '7.2.5'],
    ['cisco-ios-xe', '17.09.04a', '17.9.4a'],
    ['visual-studio', '2022 17.8.3', '17.8.3'],
    ['node', '18 npm 9.8', '18'],
    ['docker', '5:24.0.7-1~ubuntu.22.04~jammy', '24.0.7'],
    ['mysql', 'mysql  Ver 14.14 Distrib 5.7.42, for Linux (x86_64)', '5.7.42'],
    ['mariadb', '5.5.5-10.6.16-MariaDB', '10.6.16'],
    ['cos', 'cos-109-17800-66-27', '109'],
    ['mssqlserver', '2019 (15.0.4316.3)', '15.0.4316.3'],
  ])('%s %s carries the installed version %s', (product, version, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
  });

  it.each([
    ['debian', 'bullseye'],
    ['iPhone 12', undefined],
  ])('%s %s carries none, since the text has no version', (product, version) => {
    expect(outline(product, version)).not.toHaveProperty('installed');
  });

  // The version is compared with the newest patch, so a marketing year must not pass for one.
  it.each([
    ['mssqlserver', '2019', '15.0'],
    ['metabase', '58', '0.58'],
    ['visual-studio', '2022 17.8', '17.8'],
    ['chef-workstation', '2024', '24'],
  ])('%s %s carries no version on another scale than %s', (product, version, cycle) => {
    const found = outline(product, version);
    expect(found.cycle).toBe(cycle);
    expect(`${found.installed ?? cycle}.`.startsWith(`${cycle}.`), found.installed).toBe(true);
  });

  it('lists the cycles under its number, and none for a model written out in full', () => {
    expect(sorted(outline('dotnetfx', '4.7').alternatives)).toEqual(['4.7.1', '4.7.2']);
    expect(outline('panos', '9.0.9')).toMatchObject({ cycle: '9.0', alternatives: ['9.0-xfr'] });
    expect(outline('iPhone 12')).toMatchObject({ cycle: '12', alternatives: [] });
    expect(outline('node', '20').alternatives).toEqual([]);
  });

  it('compares numbers by component', () => {
    expect(outline('mariadb', '10.1.48').cycle).toBe('10.1');
    expect(outline('mariadb', '10.10.2').cycle).toBe('10.10');
  });

  it.each(['1.4.2_42', '1.4.2_19', '1.3.1_32'])('finds Oracle JDK %s', (version) => {
    expect(outline('oracle-jdk', version)).toMatchObject({
      outcome: 'matched',
      cycle: version.slice(0, 3),
    });
  });
});

describe('alternatives of a model', () => {
  it.each([
    ['iPad (7th generation)', undefined],
    ['ipad', '7th generation'],
    ['ipad', '7'],
    ['Apple iPad (7th generation) 64 GB', undefined],
    ['iPhone 12 Pro', undefined],
    ['Claude Opus 4', undefined],
    ['gpt-4', undefined],
  ])('%s %s is written out, so there are none', (product, version) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('matched');
    expect(found.alternatives).toEqual([]);
  });

  it('are the others with its words when some of the label was left out', () => {
    expect(sorted(outline('Galaxy S21').alternatives)).toEqual([
      'galaxy-s21+-5g',
      'galaxy-s21-fe-5g',
      'galaxy-s21-ultra-5g',
    ]);
    expect(outline('Galaxy S21 5G')).toMatchObject({ cycle: 'galaxy-s21-5g', alternatives: [] });
  });
});

describe('several cycles', () => {
  it.each([
    ['SQL Server 2016', ['13.0', '13.0-sp1', '13.0-sp2', '13.0-sp3', '13.0-sp3-acp']],
    ['redis 7', ['7.0', '7.2', '7.4']],
    ['iPhone SE', ['se-1', 'se-2', 'se-3']],
    ['Surface Go', ['go', 'go-2', 'go-3', 'go-4']],
  ])('%s', (text, cycles) => {
    const found = outline(text);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it('Windows 10 Home is fourteen', () => {
    expect(outline('Windows 10 Home').cycles).toHaveLength(14);
  });

  it.each([
    ['Windows 10 21H2', ['10-21h2-e', '10-21h2-e-lts', '10-21h2-iot-lts', '10-21h2-w']],
    ['Windows 11 24H2', ['11-24h2-e', '11-24h2-e-lts', '11-24h2-iot-lts', '11-24h2-w']],
  ])('%s is every edition of that release, as its build is', (text, editions) => {
    const build = text.includes('21H2') ? '10.0.19044' : '10.0.26100';
    expect(sorted(outline('windows', build).cycles)).toEqual(editions);
    expect(sorted(outline(text).cycles)).toEqual(editions);
  });
});

describe('a codename beside a number', () => {
  it.each([
    ['debian', '11 bullseye', '11'],
    ['debian', 'bullseye 11', '11'],
    ['macos', 'Sonoma 14.5', '14'],
    ['ubuntu', '22.04.3 LTS (Jammy Jellyfish)', '22.04'],
  ])('%s %s agrees', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['debian', '11 bookworm', ['11', '12']],
    ['debian', 'bookworm 11', ['11', '12']],
    ['ubuntu', '22.04 focal', ['20.04', '22.04']],
    ['ubuntu', 'focal 22.04', ['20.04', '22.04']],
    ['macos', '13 Sonoma', ['13', '14']],
  ])('%s %s contradicts itself, so both stay open', (product, version, cycles) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it('High Sierra is not Sierra', () => {
    expect(outline('macos', 'High Sierra').cycle).toBe('10.13');
    expect(outline('macos', 'Sierra').cycle).toBe('10.12');
  });

  it.each([
    ['SQL Server', 'SQL 16', '13.0-sp3', '16.0'],
    ['SQL Server SQL16', undefined, '13.0-sp3', '16.0'],
    ['SQL Server 2019', 'SQL16', '13.0-sp3', '16.0'],
  ])('%s %s means the codename', (product, version, cycle, other) => {
    const { cycles } = outline(product, version);
    expect(cycles).toContain(cycle);
    expect(cycles).not.toContain(other);
  });

  it.each([
    ['mssqlserver', 'SQL25', '17.0'],
    ['ffmpeg', '4:3', '4.3'],
    ['visual-studio', '2022 17.8.3', '17.8'],
    ['android', 'Snow Cone v2', '12.1'],
  ])('%s %s has a number in its codename', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['mssqlserver', 'CU17'],
    ['mssqlserver', 'CU 17'],
    ['mssqlserver', 'Cumulative Update 17'],
    ['rhel', 'Update 8'],
  ])('%s %s is a patch level, not a version', (product, version) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'cycle_not_found', nearest: [] });
  });

  it('SQL16 is SQL Server 2016, not version 16', () => {
    const found = outline('SQL Server', 'SQL16');
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(found.cycles).toContain('13.0-sp3');
    expect(found.cycles).not.toContain('16.0');
  });
});

describe('product and version', () => {
  it.each([
    ['PostgreSQL 14', '14.12', '14'],
    ['Python 3', '3.12.1', '3.12'],
    ['SQL Server 2016', '13.0.6300.2', '13.0-sp3'],
    ['Windows 11 Pro', '10.0.26100.2314', '11-24h2-w'],
    ['Galaxy', 'S21', 'galaxy-s21-5g'],
  ])('%s with %s are read together', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['iPhone 12', '17', ['12', '17']],
    ['PostgreSQL 14', '15.2', ['14', '15']],
    ['macOS Ventura', '14.2', ['13', '14']],
    ['Windows Server 2019', '10.0.20348', ['2019', '2022']],
    ['SQL Server 2019', '13.0.6300.2', ['13.0-sp3', '15.0']],
    ['iPhone 12', 'SE', ['12', 'se-1', 'se-2', 'se-3']],
  ])('%s with %s name different cycles, so both stay open', (product, version, cycles) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it.each([
    ['PostgreSQL 14', '99', ['14']],
    ['PostgreSQL 99', '14.12', ['14']],
    ['Elasticsearch 8.16', '8.11.1', ['8.16']],
    ['SQL Server 2023', '15.0.2000.5', ['15.0']],
    ['Exchange 2016', '15.2.9999.1', ['2016']],
    ['Exchange 2016', '14.2.247.5', ['2016']],
  ])('%s with %s, where one is no recorded release, is no match', (product, version, cycles) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'ambiguous_cycle', cycles });
  });

  it.each([
    ['Office 2016', '16.0.5413.1000', '2016'],
    ['Exchange 2019', '15.2.9999.1', '2019'],
    ['Exchange 2010', '14.2.247.5', '2010'],
    ['Protractor 5.0', '5.4.4', '5.0'],
    ['Unity 6', '6000.0.30f1', '6000.0'],
    ['SQL Server 2019', 'CU17', '15.0'],
    ['Windows Server 2019', '1809', '2019'],
    ['Windows Server 2016', '1607', '2016'],
  ])('%s with %s, which counts differently, still match', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['.NET Framework 4.7', '4.7.2', '4.7.2'],
    ['.NET Framework 4.7.2', '4.7', '4.7.2'],
    ['PAN-OS 9.0-xfr', '9.0.9', '9.0-xfr'],
    ['iPhone 12', 'Pro', '12-pro'],
    ['iPhone 12 Pro', '12', '12-pro'],
    ['SQL Server 2016', 'SP 3', '13.0-sp3'],
  ])('%s with %s agree on the more exact one', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  // One side naming several cycles is no less of a contradiction than one naming a single cycle.
  it.each([
    ['SQL Server 2019', '2016', '15.0', '13.0-sp3'],
    ['SQL Server 2016', '2019', '13.0-sp3', '15.0'],
    ['Python 3.9', '2', '3.9', '2.7'],
    ['PostgreSQL 14', '9', '14', '9.6'],
    ['redis 6', '7', '6.2', '7.2'],
    ['Windows 10', '11', '10-22h2', '11-25h2-w'],
  ])('%s with %s keep %s and %s open', (product, version, fromProduct, fromVersion) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(found.cycles).toEqual(expect.arrayContaining([fromProduct, fromVersion]));
  });

  it.each([
    ['Pixel 6', 'Android 14', 'pixel', '6'],
    ['iPad Air 2', 'iPadOS 15.8', 'ipad', 'air-2'],
    ['Galaxy S21', 'Android 14', 'samsung-mobile', 'galaxy-s21-5g'],
    ['Moto G54', 'Android 14', 'motorola-mobility', 'moto-g54-5g'],
  ])('%s with %s still finds the device', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({
      outcome: 'ambiguous_cycle',
      product,
      cycles: [cycle],
    });
  });
});

describe('Mac editions', () => {
  it.each([
    ['Office 2011 for Mac', undefined],
    ['Office for Mac', '2011'],
    ['Office 2011 on macOS 10.13', undefined],
    ['office', 'for macOS 2011'],
  ])('%s %s is the Mac release', (product, version) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle: '2011-for-mac' });
  });

  it.each([
    ['Office 2016 for Mac', undefined],
    ['Microsoft Office 2021 on macOS 14', undefined],
    ['Office for Mac', '2016'],
    ['Office 2016', 'Mac'],
    ['office', '2021 on macOS 14'],
  ])('%s %s never offers a Windows release', (product, version) => {
    const { cycle, cycles = [] } = outline(product, version);
    const others = [cycle, ...cycles].filter((name) => name && !name.endsWith('-for-mac'));
    expect(others).toEqual([]);
  });

  it.each([
    ['Office for Mac', undefined, ['2008-for-mac', '2011-for-mac']],
    ['Office 2011 for Mac', '2008', ['2008-for-mac', '2011-for-mac']],
    ['Office 2011 for Mac', '2016', ['2011-for-mac']],
  ])('%s %s leaves the Mac releases open', (product, version, cycles) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it.each([
    ['Office 2019 for MacBook', undefined],
    ['Office for Mac', '16.89'],
    ['Office', '2021 on macOS 14'],
  ])('%s %s is no recorded Mac release', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it('are not meant when the system is another one', () => {
    expect(outline('Office 2016 on Windows 10')).toMatchObject({ cycle: '2016' });
    expect(outline('visual-studio', '17.6 on Windows 11')).toMatchObject({ cycle: '17.6' });
  });

  it.each([
    ['Visual Studio 2022 for Mac', undefined],
    ['visual-studio', '17.6 for Mac'],
    ['Visual Studio 2019 on Mac', undefined],
    ['visual-studio', '17.6 on macOS 14'],
  ])('%s %s is no release of Visual Studio', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });
});

describe('Windows', () => {
  it.each([
    ['Windows 10 Pro Education 1909', '10-1909-w'],
    ['Windows 10 Education 1909', '10-1909-e'],
    ['Windows 10 LTSC 2015', '10-1507-e-lts'],
    ['Windows 10 Enterprise LTSB 2016', '10-1607-e-lts'],
    ['Windows 10 Enterprise LTSC 2019', '10-1809-e-lts'],
    ['Windows 11 IoT Enterprise LTSC 2024', '11-24h2-iot-lts'],
    ['Windows XP SP3', '5-sp3'],
    ['Windows Server 2019 (1809)', '2019'],
    ['Windows Server 2022 23H2', '23h2-ac'],
    ['Windows Server 2012', '2012'],
  ])('%s is %s', (text, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['windows', '10 22H2', '10-22h2'],
    ['windows', '10-22h2', '10-22h2'],
    ['windows', '10-1507', '10-1507'],
    ['Windows 11 Pro 24H2', undefined, '11-24h2-w'],
    ['Windows Server 2012', undefined, '2012'],
    ['windows-server', '2008 R2', '2008-r2-sp1'],
  ])('%s %s names one cycle, so there are no alternatives', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({
      outcome: 'matched',
      cycle,
      alternatives: [],
    });
  });

  it('Windows Server version 1809 is also what 2019 is built on', () => {
    expect(outline('Windows Server, version 1809')).toMatchObject({
      cycle: '1809-sac',
      alternatives: ['2019'],
    });
  });

  it('a label is an answer to itself, with every other cycle it fits', () => {
    const labels = productNamed('windows').cycles.map(({ label, name }) => ({ label, name }));
    const lost = labels.filter(({ label, name }) => {
      const { cycle, cycles = [] } = outline('windows', label);
      return cycle !== name && !cycles.includes(name);
    });
    expect(lost).toEqual([]);
    expect(sorted(outline('Windows 10 1507').cycles)).toEqual([
      '10-1507',
      '10-1507-e-lts',
      '10-1507-iot',
    ]);
    expect(outline('Windows 11 24H2 (E)')).toMatchObject({ cycle: '11-24h2-e' });
    expect(outline('Windows 11 24H2 (E) (LTS)')).toMatchObject({ cycle: '11-24h2-e-lts' });
  });

  it.each([
    ['Windows 11 24H2 Home', 'Enterprise'],
    ['Windows 11 24H2 Enterprise', 'Pro'],
  ])('%s with %s contradict each other, so both editions stay open', (product, version) => {
    expect(sorted(outline(product, version).cycles)).toEqual(['11-24h2-e', '11-24h2-w']);
  });

  it.each([
    ['windows', 'latest'],
    ['windows', '64-bit'],
    ['windows', 'Enterprise multi-session'],
    ['windows-server', 'latest'],
    ['windows-server', 'Datacenter Azure Edition'],
    ['windows-server-core', 'ltsc'],
  ])('%s %s only asks for the version', (product, version) => {
    expect(outline(product, version)).toEqual({ outcome: 'version_needed', product });
  });

  it.each(['windows', 'windows-server', 'windows-server-core', 'windows-nano-server'])(
    '%s has no release called constructor',
    (product) => {
      expect(outline(product, 'constructor')).toMatchObject({ outcome: 'cycle_not_found' });
    },
  );

  it.each(['Windows XP SP2', 'Windows 10 LTSC 2020', 'Windows 10 25H2', 'Windows Server 2019 R2'])(
    '%s is no recorded release',
    (text) => {
      expect(outline(text).outcome).toBe('cycle_not_found');
    },
  );
});

describe('a miss', () => {
  it.each([
    ['elasticsearch', '8.11.1', ['8.16', '7']],
    ['linux', '4.18.0-513.el8', ['4.19', '4.14']],
    ['nodejs', '999', ['26']],
    ['nginx', '0.1', ['1.0']],
    // A year is only near other years: SQL Server 17.0 is the 2025 release, and Office 365 is no year.
    ['mssqlserver', '2023', ['17.0', '16.0']],
    ['office', '365', []],
  ])('%s %s names the nearest cycle on each side', (product, version, nearest) => {
    expect(outline(product, version)).toEqual({ outcome: 'cycle_not_found', product, nearest });
  });

  it.each([
    ['msexchange', '15.2.9999.1', ['subscription', '2019']],
    ['msexchange', 'Version 15.2 (Build 9999.1)', ['subscription', '2019']],
    ['msexchange', '14.3.9999.1', ['2010']],
    ['msexchange', '15.9.1.1', []],
    ['mssqlserver', '18.0.100.1', []],
    ['msexchange', '2022', ['2019']],
  ])('%s %s compares builds only with builds', (product, version, nearest) => {
    expect(outline(product, version)).toEqual({ outcome: 'cycle_not_found', product, nearest });
  });

  it.each([
    ['postgresql', 'Debian 11', 'debian'],
    ['iphone', 'iOS 17', 'ios'],
    ['mysql', '5.5.5-10.6.16-MariaDB', 'mariadb'],
    ['windows', '10.0.20348.2159', 'windows-server'],
    ['windows-server', '10.0.19045', 'windows'],
  ])('%s %s names %s, whose version it is', (product, version, elsewhere) => {
    expect(outline(product, version)).toEqual({
      outcome: 'cycle_not_found',
      product,
      nearest: [],
      elsewhere,
    });
  });

  it('does not take part of its own name for another product', () => {
    expect(outline('amazon-rds-postgresql', 'PostgreSQL 13.4')).toMatchObject({ cycle: '13' });
  });

  it.each(['latest', 'lts', 'stable'])('%s asks for the version', (version) => {
    expect(outline('nodejs', version)).toEqual({ outcome: 'version_needed', product: 'nodejs' });
  });
});

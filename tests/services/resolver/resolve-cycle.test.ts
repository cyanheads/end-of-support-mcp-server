/**
 * @fileoverview Tests for finding the cycle: what decided a match, what a miss names, and how two
 * fields that disagree are answered.
 * @module tests/services/resolver/resolve-cycle.test
 */

import { describe, expect, it } from 'vitest';
import { packageRows } from '@/services/resolver/package-tree.js';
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
    ['node', "{ node: '18.16.0', acorn: '8.8.2', v8: '10.2.154.26-node.26' }", '18.16.0'],
    ['node', '{"npm":"9.5.1","node":"18.16.0","v8":"10.2.154.26-node.26"}', '18.16.0'],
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
    ['iPhone 12', 'iOS 18', 'iphone', '12'],
    ['iPhone 12', '18.1', 'iphone', '12'],
    ['iPhone XR', '18.7.2', 'iphone', 'xr'],
  ])('%s with %s, the version of its system, is the device', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('a whole number beside a device may be another model', () => {
    expect(outline('iPhone 12', '17')).toMatchObject({ outcome: 'ambiguous_cycle' });
    expect(outline('Pixel 6', '15')).toMatchObject({ outcome: 'ambiguous_cycle', cycles: ['6'] });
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

  it.each([
    ['Windows 2016', undefined, '2016'],
    ['Windows 2019 Standard', undefined, '2019'],
    ['Windows 2022 Datacenter', undefined, '2022'],
    ['Windows 2019 Std', undefined, '2019'],
    ['Windows 2019 DC VM', undefined, '2019'],
    ['Windows 2012 R2', undefined, '2012-r2'],
    ['Win2012R2', undefined, '2012-r2'],
    ['Windows Server 2012R2', undefined, '2012-r2'],
    ['Microsoft Windows 2008', undefined, '2008-sp2'],
    ['Windows 2008 Enterprise', undefined, '2008-sp2'],
    ['Windows 2000 Server', undefined, '2000'],
    ['Windows', 'Server 2019', '2019'],
    ['Windows', '2022', '2022'],
    ['windows', '2019 (1809)', '2019'],
    ['Windows 2019', '10.0.17763', '2019'],
    ['Windows 2019', '10.0.17763.5329', '2019'],
    ['Windows', '2019 (OS Build 17763.5329)', '2019'],
    ['Windows 2012 R2', '6.3.9600', '2012-r2'],
    ['Windows 2022 21H2', undefined, '2022'],
    ['Windows 2022 Datacenter Azure Edition', undefined, '2022'],
    ['Windows 2019 Standard Edition 64-bit', undefined, '2019'],
    ['Windows 2016 Datacenter Evaluation x86_64', undefined, '2016'],
    ['Windows Web Server 2008 SP2', undefined, '2008-sp2'],
    ['Windows 2000 Advanced Server', undefined, '2000'],
    ['Windows', 'Server 2019, purchased in May', '2019'],
    ['cpe:/o:microsoft:windows_2003_server:-:sp2', undefined, '2003-sp2'],
  ])('with a year of Windows Server is that release: %s %s', (text, version, cycle) => {
    expect(outline(text, version)).toMatchObject({
      outcome: 'matched',
      product: 'windows-server',
      cycle,
    });
  });

  it.each([
    ['Windows', 'laptop from 2019'],
    ['Windows', 'Dell XPS 2019'],
    ['Windows', 'installed 2019'],
    ['Windows', '2019, purchased'],
    ['Windows', '2022.05'],
    ['Windows', '2022-10-05'],
    ['Windows', 'installed 10/11/2022'],
    ['Windows 2022 laptop', undefined],
    ['Windows 2019 VM on Dell', undefined],
    ['Windows 2016 Nano', undefined],
    ['Windows 2019 2022', undefined],
    ['Windows 2019 R2 build 20348', undefined],
    ['Windows Enterprise 2012', undefined],
    ['Windows Enterprise 2019', undefined],
    ['Windows Enterprise 2022', undefined],
    ['Windows Enterprise 2025', undefined],
    ['Windows 2019 Web', undefined],
  ])(
    'with a year and a word nothing explains only names Windows Server: %s %s',
    (text, version) => {
      expect(outline(text, version)).toEqual({
        outcome: 'cycle_not_found',
        product: 'windows',
        nearest: [],
        elsewhere: 'windows-server',
      });
    },
  );

  const banner = (build: string, year: string) =>
    `Microsoft Windows [Version ${build}]\n(c) ${year} Microsoft Corporation. All rights reserved.`;

  it.each([
    ['windows', banner('6.2.9200', '2012'), '8'],
    [banner('6.2.9200', '2012'), undefined, '8'],
    ['windows', banner('10.0.18362.1', '2019'), '10-1903'],
    ['windows', 'OS Build 19045.3803 installed 2022', '10-22h2'],
    ['windows', '22H2 (OS Build 19045.3803) installed 2022-10-05', '10-22h2'],
  ])(
    'with a year that is no version is the client release beside it: %s %s',
    (text, version, cycle) => {
      expect(outline(text, version)).toMatchObject({
        outcome: 'matched',
        product: 'windows',
        cycle,
      });
    },
  );

  it.each([
    [banner('10.0.18363.1556', '2019'), ['10-1909-e', '10-1909-w']],
    [banner('10.0.14393', '2016'), ['10-1607-e', '10-1607-e-lts', '10-1607-w']],
    [
      'Version 1607 (OS Build 14393.0) © 2016 Microsoft Corporation. All rights reserved.',
      ['10-1607-e', '10-1607-e-lts', '10-1607-w'],
    ],
    ['1809 installed 2019', ['10-1809-e', '10-1809-e-lts', '10-1809-w']],
    ['24H2 2025', ['11-24h2-e', '11-24h2-e-lts', '11-24h2-iot-lts', '11-24h2-w']],
    ['build 26100 2025', ['11-24h2-e', '11-24h2-e-lts', '11-24h2-iot-lts', '11-24h2-w']],
    [
      '21H2 2022',
      ['10-21h2-e', '10-21h2-e-lts', '10-21h2-iot-lts', '10-21h2-w', '11-21h2-e', '11-21h2-w'],
    ],
  ])('with a year behind a client release is every edition of that: %s', (version, cycles) => {
    const found = outline('windows', version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: 'windows' });
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it.each([
    ['Windows 2019 LTSC', undefined, '10-1809-e-lts'],
    ['Windows 2019 Enterprise LTSC', undefined, '10-1809-e-lts'],
    ['windows 2016 ltsb', undefined, '10-1607-e-lts'],
    ['Windows', '2019 LTSC', '10-1809-e-lts'],
    ['Windows 10 2016 LTSB', undefined, '10-1607-e-lts'],
    ['Windows 2004', undefined, '10-2004'],
  ])(
    'with a servicing channel or a client release stays Windows: %s %s',
    (text, version, cycle) => {
      expect(outline(text, version)).toMatchObject({
        outcome: 'matched',
        product: 'windows',
        cycle,
      });
    },
  );

  it.each([
    'Windows 2019 Pro',
    'Windows 2019 Enterprise',
    'Windows 2000 Professional',
    'Windows IoT 2019',
    'Windows 2017',
  ])('names no release: %s', (text) => {
    expect(outline(text)).not.toHaveProperty('cycle');
  });

  it.each(['Windows 2000', 'win2k', 'Windows 2000 SP4'])(
    'of 2000 was both, so %s is a miss that names Windows Server',
    (text) => {
      expect(outline(text)).toEqual({
        outcome: 'cycle_not_found',
        product: 'windows',
        nearest: [],
        elsewhere: 'windows-server',
      });
    },
  );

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

  it.each([
    'Windows XP SP2',
    'Windows Server 2008 SP1',
    'Windows 10 LTSC 2020',
    'Windows 10 25H2',
    'Windows Server 2019 R2',
  ])('%s is no recorded release', (text) => {
    expect(outline(text).outcome).toBe('cycle_not_found');
  });

  it.each([
    ['Windows Server 2008R2SP1', '2008-r2-sp1'],
    ['Windows Server 2008 R2SP1', '2008-r2-sp1'],
    ['win2k8r2sp1', '2008-r2-sp1'],
    ['Windows Server 2012R2SP1', '2012-r2'],
    ['Windows Server 2012R2Datacenter', '2012-r2'],
    ['Windows Server 2008R2x64', '2008-r2-sp1'],
    ['Windows 2012R2Standard', '2012-r2'],
  ])('keeps the R2 joined to what follows it: %s is %s', (text, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product: 'windows-server', cycle });
  });
});

describe('2k and one or two digits', () => {
  it.each([
    ['win2k8r2', undefined, 'windows-server', '2008-r2-sp1'],
    ['Win2k8 R2', undefined, 'windows-server', '2008-r2-sp1'],
    ['win 2k8', undefined, 'windows-server', '2008-sp2'],
    ['w2k8', undefined, 'windows-server', '2008-sp2'],
    ['W2K12R2', undefined, 'windows-server', '2012-r2'],
    ['Windows 2k8', undefined, 'windows-server', '2008-sp2'],
    ['windows', '2k8 r2', 'windows-server', '2008-r2-sp1'],
    ['Windows Server 2k19', undefined, 'windows-server', '2019'],
    ['win2k12r2', undefined, 'windows-server', '2012-r2'],
    ['win2k19', undefined, 'windows-server', '2019'],
    ['Server 2k16', undefined, 'windows-server', '2016'],
    ['win2k server', undefined, 'windows-server', '2000'],
    ['SQL Server 2k19', undefined, 'mssqlserver', '15.0'],
    ['SQL 2k17', undefined, 'mssqlserver', '14.0'],
    ['mssql', '2k22', 'mssqlserver', '16.0'],
    ['Office 2k7', undefined, 'office', '2007'],
    ['Office 2k10', undefined, 'office', '2010'],
    ['Exchange 2k7', undefined, 'msexchange', '2007'],
    ['Exchange 2k13', undefined, 'msexchange', '2013'],
  ])('%s %s is a year: %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('SQL Server 2k8 is every release of 2008', () => {
    expect(outline('SQL Server 2k8')).toEqual(outline('SQL Server 2008'));
    expect(outline('SQL Server 2k8').outcome).toBe('ambiguous_cycle');
  });

  it.each(['win2k10', 'win2k11'])('%s is never Windows 10 or 11', (text) => {
    expect(outline(text).outcome).toBe('cycle_not_found');
  });

  it('is left alone inside another word', () => {
    expect(outline('nginx', '1.24.0-abc2k8')).toMatchObject({ cycle: '1.24' });
    expect(outline('kubernetes', 'v1.29.3-eks-a2k8f1')).toMatchObject({ cycle: '1.29' });
  });
});

describe('SE', () => {
  it.each([
    ['Exchange SE', undefined, 'msexchange'],
    ['Exchange Server SE', undefined, 'msexchange'],
    ['msexchange', 'SE', 'msexchange'],
    ['Microsoft Exchange Server SE RTM', undefined, 'msexchange'],
    ['SharePoint Server SE', undefined, 'sharepoint'],
    ['SharePoint SE', undefined, 'sharepoint'],
  ])('%s %s is the Subscription Edition', (text, version, product) => {
    expect(outline(text, version)).toMatchObject({
      outcome: 'matched',
      product,
      cycle: 'subscription',
    });
  });

  it('beside another year leaves both open', () => {
    const found = outline('Exchange 2019 SE');
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(['2019', 'subscription']);
  });

  it('is no edition of another product', () => {
    expect(outline('Office SE').outcome).not.toBe('matched');
  });
});

describe('a release that has only its service pack recorded', () => {
  it.each([
    ['Windows Embedded Standard 7', undefined],
    ['Windows Embedded Standard 7 SP1', undefined],
    ['windows-embedded', 'Standard 7'],
    ['Windows Embedded', 'Standard 7 x64'],
  ])('is found without it: %s %s', (text, version) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', cycle: 'standard-7-sp1' });
  });

  it('is not found with another one', () => {
    expect(outline('Windows Embedded Standard 7 SP2').outcome).toBe('cycle_not_found');
  });

  it.each([
    ['7', ['compact-7', 'posready-7', 'standard-7-sp1']],
    ['Compact', ['compact-2013', 'compact-7']],
  ])('stays open while the words fit several: %s', (version, cycles) => {
    const found = outline('windows-embedded', version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });
});

describe('two lines with the same number and the same newest build', () => {
  it.each([
    ['4.9.16', ['4.9-lts', '4.9']],
    ['4.9.5', ['4.9-lts', '4.9']],
    ['4.9', ['4.9-lts', '4.9']],
    ['v4.9', ['4.9-lts', '4.9']],
    ['4.6.22', ['4.6-lts', '4.6']],
  ])('stay open for %s, which both report', (version, cycles) => {
    expect(outline('mulesoft-runtime', version)).toEqual({
      outcome: 'ambiguous_cycle',
      product: 'mulesoft-runtime',
      cycles,
    });
    expect(outline(`Mule Runtime ${version}`).cycles).toEqual(cycles);
  });

  it.each([
    ['4.9.16 LTS', '4.9-lts'],
    ['4.9-lts', '4.9-lts'],
    ['4.9 LTS', '4.9-lts'],
    ['4.9.16 Edge', '4.9'],
    ['4.9.16 (Edge)', '4.9'],
    ['4.9 Edge', '4.9'],
    ['4.6.22 Edge', '4.6'],
  ])('are told apart by the name of the line: %s', (version, cycle) => {
    expect(outline('mulesoft-runtime', version)).toMatchObject({ outcome: 'matched', cycle });
    expect(outline(`Mule Runtime ${version}`)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['mulesoft-runtime', '4.8.6', '4.8'],
    ['mulesoft-runtime', '4.13', '4.13'],
    // Each of these has a build of its own, or none recorded.
    ['panos', '9.0.17', '9.0'],
    ['cortex-xdr', '8.3', '8.3'],
    ['office', '2024', '2024'],
  ])('are not what these are: %s %s', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it('are both in a list with another release', () => {
    expect(outline('mulesoft-runtime', '4.8, 4.9').cycles).toEqual(['4.9-lts', '4.9', '4.8']);
  });
});

describe('a build', () => {
  // Microsoft's own lists: SharePoint 2019 begins at 16.0.10337 and Subscription Edition at 16.0.14326,
  // Exchange 2019 CU15 is 15.2.1748 and Subscription Edition begins at 15.2.2562, and the Azure Connect
  // Pack of SQL Server 2016 at 13.0.7000. The catalog records 15.2.1544.36 as the newest Exchange 2019.
  it.each([
    ['sharepoint', '16.0.4351.1000', '2016'],
    ['sharepoint', '16.0.5600.1000', '2016'],
    ['sharepoint', '16.0.10337.12109', '2019'],
    ['sharepoint', '16.0.14325.99999', '2019'],
    ['sharepoint', '16.0.14326.20450', 'subscription'],
    ['sharepoint', '16.0.20326.20440', 'subscription'],
    ['sharepoint', '15.0.4420.1017', '2013'],
    ['msexchange', '15.2.1544.40', '2019'],
    ['msexchange', '15.2.1748.55', '2019'],
    ['msexchange', '15.2.2562.17', 'subscription'],
    ['mssqlserver', '13.0.6505.1', '13.0-sp3'],
    ['mssqlserver', '13.0.7000.253', '13.0-sp3-acp'],
  ])('of %s belongs to the release whose builds began before it: %s', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({
      outcome: 'matched',
      by: 'build_range',
      cycle,
      installed: version,
    });
  });

  it('newer than any recorded is known by the update it patches', () => {
    expect(outline('msexchange', '15.2.2956.9')).toMatchObject({ cycle: 'subscription' });
    expect(outline('sharepoint', '16.0.20326.20500')).toMatchObject({ cycle: 'subscription' });
    expect(outline('sharepoint', '16.0.20400.20001')).toEqual({
      outcome: 'cycle_not_found',
      product: 'sharepoint',
      nearest: ['subscription', '2019', '2016'],
    });
  });

  it.each([
    ['Exchange 2016 15.2.1544.4', ['2019', '2016']],
    ['SharePoint 2016 16.0.10417.20027', ['2019', '2016']],
    ['SQL Server 2019 14.0.3456.2', ['15.0', '14.0']],
  ])('beside the name of another release leaves both open: %s', (text, cycles) => {
    const found = outline(text);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(found.cycles?.toSorted()).toEqual(cycles.toSorted());
  });

  it('beside the number of another program is not one', () => {
    expect(outline('SQL Server 2019 with SSMS 18.12.1')).toMatchObject({ cycle: '15.0' });
  });
});

describe('an NVIDIA driver', () => {
  it.each([
    ['582.99', 'r580-windows'],
    ['581.42', 'r580-windows'],
    ['566.36', 'r565-windows'],
    ['427.45', 'r418-windows'],
    ['392.68', 'r390-windows'],
  ])('for Windows counts on from its branch: %s', (version, cycle) => {
    expect(outline('nvidia', version)).toMatchObject({
      outcome: 'matched',
      by: 'build_range',
      cycle,
      installed: version,
    });
  });

  // 441.66 is R440 and 456.71 is R455, which the catalog lacks, and it has R520 and R465 for Linux only.
  it.each(['441.66', '397.64', '456.71', '522.06', '466.77', '583.10', '389.99', '582.99 linux'])(
    'of a branch the catalog lacks is not one of the branch below: %s',
    (version) => {
      expect(outline('nvidia', version)).toMatchObject({
        outcome: 'cycle_not_found',
        product: 'nvidia',
      });
    },
  );

  it.each([
    ['cpe:2.3:a:nvidia:gpu_display_driver:560.94:*:*:*:*:windows:*:*', undefined, 'r560-windows'],
    ['cpe:2.3:a:nvidia:gpu_display_driver:560.35.03:*:*:*:*:linux:*:*', undefined, 'r560-linux'],
    ['cpe:2.3:a:nvidia:gpu_display_driver:*:*:*:*:*:windows:*:*', '560.94', 'r560-windows'],
    ['NVIDIA driver 560.94 on Windows 11', undefined, 'r560-windows'],
    ['NVIDIA driver', '560.94 on Windows Server 2022', 'r560-windows'],
    ['NVIDIA driver 535.129.03 on Ubuntu 22.04', undefined, 'r535-linux'],
  ])('under the number of its branch goes by the system: %s %s', (text, version, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product: 'nvidia', cycle });
  });

  it.each([
    ['560.94', ['r560-linux', 'r560-windows']],
    ['535.129.03', ['r535-linux', 'r535-windows']],
  ])('under the number of its branch stays open without one: %s', (version, cycles) => {
    expect(outline('nvidia', version)).toEqual({
      outcome: 'ambiguous_cycle',
      product: 'nvidia',
      cycles,
    });
  });

  it.each([
    'cpe:2.3:a:nvidia:gpu_display_driver:*:*:*:*:*:windows:*:*',
    'cpe:2.3:a:nvidia:gpu_display_driver:*:*:*:*:*:linux:*:*',
    'NVIDIA driver on Windows 11',
  ])('without a version needs one: %s', (text) => {
    expect(outline(text)).toMatchObject({ outcome: 'version_needed', product: 'nvidia' });
  });
});

describe('a cycle named after another version of the software', () => {
  it.each([
    ['8.0', '3'],
    ['8.0.36', '3'],
    ['5.7', '2'],
    ['3.04.0', '3'],
    ['8.4', '8.4'],
  ])('Aurora MySQL %s is %s', (version, cycle) => {
    expect(outline('amazon-aurora-mysql', version)).toMatchObject({ outcome: 'matched', cycle });
  });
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
    ['iphone', 'iOS 999', 'ios'],
    ['iphone', 'Django 3.2', 'django'],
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

describe('client version printed before server version', () => {
  it.each<[string, string, string, string, string]>([
    ['postgresql', 'psql (17.2, server 12.17)', 'postgresql', '12', '12.17'],
    [
      'postgresql',
      'psql (16.4 (Ubuntu 16.4-0ubuntu0.24.04.2), server 12.17)',
      'postgresql',
      '12',
      '12.17',
    ],
    [
      'postgresql',
      'psql (17.2 (Ubuntu 17.2-1.pgdg22.04+1), server 12.17 (Debian 12.17-1.pgdg110+1))',
      'postgresql',
      '12',
      '12.17',
    ],
    [
      'docker',
      'Client:\n Version: 29.1.0\n\nServer:\n Engine:\n  Version: 20.10.24',
      'docker-engine',
      '20.10',
      '20.10.24',
    ],
    [
      'docker',
      'Client:\n Version: 27.1.1\n\nServer: Docker Desktop 4.32.0 (157355)\n Engine:\n  Version: 20.10.24\n containerd:\n  Version: 1.7.18\n runc:\n  Version: 1.1.12',
      'docker-engine',
      '20.10',
      '20.10.24',
    ],
    [
      'docker',
      'Server: Docker Desktop 4.32.0 (157355)\n Engine:\n  Version: 20.10.24\n containerd:\n  Version: 1.7.18',
      'docker-engine',
      '20.10',
      '20.10.24',
    ],
    [
      'docker',
      'Client:\n Version: 29.1.0\n Context: default\n\nServer:\n Containers: 5\n Images: 12\n Server Version: 20.10.24\n Storage Driver: overlay2',
      'docker-engine',
      '20.10',
      '20.10.24',
    ],
    [
      'podman',
      'Client: Podman Engine\nVersion: 5.2.0\nAPI Version: 5.2.0\n\nServer: Podman Engine\nVersion: 5.0.3\nAPI Version: 5.0.3',
      'podman',
      '5.0',
      '5.0.3',
    ],
    ['istio', 'client version: 1.32.0\ncontrol plane version: 1.27.1', 'istio', '1.27', '1.27.1'],
    [
      'argo-cd',
      'argocd: v3.6.0+af54ef8\nargocd-server: v2.14.3+3f344d5',
      'argo-cd',
      '2.14',
      '2.14.3',
    ],
    [
      'argo-cd',
      'argocd: v3.6.0+af54ef8\n  BuildDate: 2026-01-15T12:00:00Z\n  GoVersion: go1.23.4\n  Compiler: gc\nargocd-server: v2.14.3+3f344d5\n  BuildDate: 2025-02-10T12:00:00Z',
      'argo-cd',
      '2.14',
      '2.14.3',
    ],
    ['argo-workflows', 'argo: v3.7.0\nargo-server: v3.4.1', 'argo-workflows', '3.4', '3.4.1'],
    [
      'argo-workflows',
      'argo: v3.7.0\n  BuildDate: 2026-02-01T12:00:00Z\n  GoVersion: go1.23.4\nargo-server: v3.4.1\n  BuildDate: 2023-09-01T12:00:00Z',
      'argo-workflows',
      '3.4',
      '3.4.1',
    ],
    ['calico', 'Client Version: v3.32.0\nCluster Version: v3.26.1', 'calico', '3.26', '3.26.1'],
    [
      'mongodb',
      'MongoDB shell version v5.0.3\nMongoDB server version: 4.2.1',
      'mongodb',
      '4.2',
      '4.2.1',
    ],
    [
      'cilium',
      'cilium-cli: v0.18.0\ncilium image (default): v1.18.0\ncilium image (stable): v1.18.0\ncilium image (running): 1.14.2',
      'cilium',
      '1.14',
      '1.14.2',
    ],
    ['mysql', 'mysql  Ver 8.4.0 for Linux\nServer version:\t\t5.7.44', 'mysql', '5.7', '5.7.44'],
    [
      'mariadb',
      'mariadb from 11.4.2-MariaDB, client 15.2 for Linux\nServer version:\t\t10.6.16-MariaDB',
      'mariadb',
      '10.6',
      '10.6.16',
    ],
    ['dapr', 'CLI version: 1.14.0\nRuntime version: 1.12.5', 'dapr', '1.12', '1.12.5'],
    [
      'kubernetes',
      '{"clientVersion":{"gitVersion":"v1.31.0"},"serverVersion":{"gitVersion":"v1.28.3"}}',
      'kubernetes',
      '1.28',
      '1.28.3',
    ],
    [
      'kubernetes',
      '{"clientVersion":{"gitVersion":"v1.31.0"},"serverVersion":{"gitVersion":"v1.29.3-eks-adc7111"}}',
      'amazon-eks',
      '1.29',
      '1.29.3',
    ],
    [
      'cert-manager',
      'Client Version: v1.16.0\nServer Version: v1.15.3',
      'cert-manager',
      '1.15',
      '1.15.3',
    ],
    [
      'red-hat-openshift',
      'Client Version: 4.16.0\nServer Version: 4.14.20',
      'red-hat-openshift',
      '4.14',
      '4.14.20',
    ],
  ])('reads the server version from %s output', (input, version, product, cycle, installed) => {
    expect(outline(input, version)).toMatchObject({
      outcome: 'matched',
      product,
      cycle,
      installed,
    });
  });

  it('never falls back to default or stable when cilium running version is unknown', () => {
    const unknown =
      'cilium-cli: v0.18.0\ncilium image (default): v1.18.0\ncilium image (stable): v1.18.0\ncilium image (running): unknown';
    expect(outline('cilium', unknown).outcome).toBe('cycle_not_found');

    const noRunning = 'cilium image (default): v1.18.0\ncilium image (stable): v1.18.0';
    expect(outline('cilium', noRunning).outcome).toBe('version_needed');
  });

  it('keeps client-only, server-only, and cross-product outputs unchanged', () => {
    expect(outline('docker', 'Docker version 29.1.0, build abc')).toMatchObject({
      outcome: 'matched',
      product: 'docker-engine',
      cycle: '29',
    });
    expect(
      outline('docker', 'Client:\n Version: 29.1.0\nCannot connect to the Docker daemon'),
    ).toMatchObject({ outcome: 'matched', product: 'docker-engine', cycle: '29' });
    expect(outline('postgresql', 'psql (PostgreSQL) 17.2')).toMatchObject({
      outcome: 'matched',
      product: 'postgresql',
      cycle: '17',
    });
    expect(outline('mysql', 'mysql  Ver 14.14 Distrib 5.7.42, for Linux (x86_64)')).toMatchObject({
      outcome: 'matched',
      product: 'mysql',
      cycle: '5.7',
    });
    expect(outline('apache-http-server', 'Server version: Apache/2.4.6 (CentOS)')).toMatchObject({
      outcome: 'matched',
      product: 'apache-http-server',
      cycle: '2.4',
    });
    expect(outline('mysql', 'Server version: 8.0.36')).toMatchObject({
      outcome: 'matched',
      product: 'mysql',
      cycle: '8.0',
    });
    expect(
      outline('mysql', 'mysql  Ver 8.4.0 for Linux\nServer version:\t\t10.6.16-MariaDB'),
    ).toEqual({
      outcome: 'cycle_not_found',
      product: 'mysql',
      nearest: [],
      elsewhere: 'mariadb',
    });
    expect(
      outline('kubernetes', '{"clientVersion":{"gitVersion":"v1.29.3-eks-ae9a62a"}}'),
    ).toMatchObject({ outcome: 'matched', product: 'kubernetes', cycle: '1.29' });
    expect(outline('mongodb', 'Using MongoDB: 4.2.1\nUsing Mongosh: 2.3.1')).toMatchObject({
      outcome: 'matched',
      product: 'mongodb',
      cycle: '4.2',
    });
  });
});

describe('installed packages in dependency trees', () => {
  it.each([
    'Django==3.2.25\n├── asgiref [required: >=3.3.2,<4, installed: 3.8.1]\n└── sqlparse [required: >=0.2.2, installed: 0.5.1]',
    'django v3.2.25\n├── asgiref v3.8.1\n└── sqlparse v0.5.1',
    'project v4.0.0\n└── addon v1.2.0\n    └── django[argon2] v3.2.25 (latest: v5.1.0) (*)',
    'addon==4.2.1\n└── Django [required: >=4.1,<5, installed: 3.2.25, extra: tests]',
    'addon==4.2.1\n└── Django [required: >=3.0, <4, installed: 3.2.25]',
    'addon==4.2.1\n  - Django [required: >=3.1, installed: 3.2.25]',
    'addon==4.2.1\n┗━━ ⚠ ⭐ Django required: >=4.1 installed: 3.2.25',
    'sqlparse==0.5.1\n└── Django==3.2.25 [requires: sqlparse>=0.2.2]',
    'addon==4.2.1\n  Django==3.2.25',
    'Django==3.2.25\n└── addon==1 [requires: Django[argon2]==4.2.1 ; python_version < "3.12"]',
    'addon==1\n  - Django[argon2] [required: >=3, installed: 3.2.25]\nDjango==4.2.1',
  ])('reads Django from %j', (version) => {
    expect(outline('django', version)).toMatchObject({
      outcome: 'matched',
      cycle: '3.2',
      installed: '3.2.25',
    });
  });

  it.each([
    ['ansible-core', 'project v3.0.0\n└── Ansible_Core v2.16.3', '2.16.3'],
    ['django', 'Django==4.2.1\n└── plugin==4.0 [requires: Django==3.2.25]', '4.2.1'],
    ['react', '└─ react@npm:17.0.2\n   ├─ Version: 17.0.2', '17.0.2'],
    ['react', 'react@npm:17.0.2\n   └─ Version: 17.0.2', '17.0.2'],
    [
      'react',
      '└─ app@workspace:.\n   └─ Dependencies\n      └─ react@npm:^17.0.0 → npm:17.0.2',
      '17.0.2',
    ],
    ['nestjs', '└─ @nestjs/core@npm:10.4.1 [abcde]\n   └─ Version: 10.4.1', '10.4.1'],
    ['angularjs', '└─ angular@npm:1.5.8', '1.5.8'],
  ])('reads only the resolved release of %s from %j', (product, version, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
  });

  it.each([
    ['django', 'project v3.2.25\n└── django-debug-toolbar v3.2.25'],
    ['django', 'Django==?\n└── plugin [required: >=3.2, installed: 3.2.25]'],
    ['django', 'Django==?\n└── plugin==4.0 [requires: Django==3.2.25]'],
    [
      'django',
      'project==1\n└── addon==1 [requires: Django[argon2]==4.2.1 ; python_version < "3.12"]',
    ],
    ['django', 'project==1\n  - addon==1 [requires: Django[argon2,bcrypt]==4.2.1, extra: dev]'],
    ['django', 'project==1\n└── addon==1 [requires: Django[argon2]==4.2.1'],
    ['django', 'project v1.0\n└── addon v2.0.0\nDjango v4.2.1'],
    ['django', 'plugin==4.2.1\n└── Django [required: >=3.2, installed: ?]'],
    ['django', 'plugin==4.2.1\n└── Django [required: >=3.2, candidate: 3.2.25]'],
    ['django', 'shop@4.0.0 /srv/shop\n└── django@3.2.25'],
    ['mongodb', 'mongodb v4.0.0\n└── pymongo v3.2.25'],
    ['python', 'Django==3.2.25\n└── sqlparse [required: >=0.2.2, installed: 0.5.1]'],
    ['react', '└─ preact@npm:17.0.2\n   ├─ Version: 17.0.2'],
    ['react', '└─ react@npm:17.0.2 → ✘'],
    ['react', '└─ react@npm:17.0.2 →'],
    ['react', '└─ addon@npm:1.0.0\n   └─ Peer dependencies\n      └─ react@npm:18.2.0'],
    ['react', '└─ addon@npm:1.0.0\n   └─ Dependencies\n      └─ react@npm:18.2.0'],
    ['react', '└─ react@npm:^17.0.0 → preact@npm:17.0.2'],
    ['react', '└─ react@npm:^17.0.0\n   └─ Version: 17.0.2'],
    ['mongodb', '└─ mongodb@npm:7.3.0'],
  ])('leaves %s open without an owned release in %j', (product, version) => {
    expect(outline(product, version)).toEqual({ outcome: 'version_needed', product });
  });

  it.each([
    ['django', 'django v3.2.25\n└── django v4.2.1', ['3.2', '4.2']],
    ['react', '├─ react@npm:17.0.2\n└─ react-dom@npm:18.2.0', ['17', '18']],
  ] as const)('keeps the distinct releases of %s', (product, version, cycles) => {
    const found = outline(product, version);
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(sorted(found.cycles)).toEqual(cycles);
  });

  it('requires a resolved locator for Yarn peer descriptors, but not sibling packages', () => {
    const tree = '└─ react@npm:17.0.2\n   └── Peer dependencies\n      └── react-dom@npm:18.2.0';
    expect(outline('react', tree)).toMatchObject({ outcome: 'matched', installed: '17.0.2' });
    expect(outline('react', `${tree} → npm:18.2.0`).outcome).toBe('ambiguous_cycle');
    expect(outline('react', `${tree}\n└─ react@npm:18.2.0`).outcome).toBe('ambiguous_cycle');
  });
});

describe('resolved Yarn locks', () => {
  it.each([
    [
      'react',
      '"react@npm:^17.0.0":\n  version: 17.0.2\n  resolution: "react@npm:17.0.2"',
      '17.0.2',
    ],
    [
      'react',
      'react@^17, react@^17.0.0:\n  version "17.0.2"\n  dependencies:\n    react-dom "^18"',
      '17.0.2',
    ],
    [
      'nestjs',
      '"@nestjs/core@npm:^10":\n  version: 10.4.1\n  resolution: "@nestjs/core@npm:10.4.1"',
      '10.4.1',
    ],
    ['react', '"ui@npm:react@^17":\n  version: 17.0.2\n  resolution: "react@npm:17.0.2"', '17.0.2'],
    ['vue', 'vue@2.7.16:\n    resolution: {integrity: sha512-xx}', '2.7.16'],
    [
      'nextjs',
      "next@12.3.4:\n    resolution: {integrity: sha512-xx}\n    engines: {node: '>=12.22.0'}",
      '12.3.4',
    ],
    ['angular', "'@angular/core@15.2.10':\n    resolution: {integrity: sha512-xx}", '15.2.10'],
    [
      'angular',
      "'@angular/core@15.2.10(rxjs@7.8.1)(zone.js@0.13.3)':\n    resolution: {integrity: sha512-xx}",
      '15.2.10',
    ],
    [
      'nextjs',
      'next@12.3.4(react-dom@18.2.0(react@18.2.0))(react@18.2.0):\n    dependencies:\n      react: 18.2.0',
      '12.3.4',
    ],
    ['vue', '/vue@2.7.16:\n    resolution: {integrity: sha512-xx}', '2.7.16'],
    ['vue', '/vue@2.7.16-beta.1_foo_bar@1.0.0:\n    resolution: {integrity: sha512-xx}', '2.7.16'],
    ['vue', 'vue@2.7.16:\n    resolution:\n      integrity: sha512-xx', '2.7.16'],
  ])('takes the locked patch for %s from %j', (product, version, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
  });

  it('stops pnpm v6 prerelease extraction at the first peer underscore delimiter', () => {
    expect(
      packageRows('/vue@2.7.16-beta.1_foo_bar@1.0.0:\n    resolution: {integrity: sha512-xx}')
        ?.tree,
    ).toBe('└── vue@npm:2.7.16-beta.1');
  });

  it.each([
    'react@npm:17.x',
    '"react@workspace:.":\n  version: 17.0.2',
    '"react@npm:^17":\n  version: 17.0.2\n  resolution: "react@npm:18.0.1"',
    '"preact@npm:^17":\n  version: 17.0.2\n  resolution: "preact@npm:17.0.2"',
    '"react@npm:^17":\n  version: 17.0.2\n  resolution: "preact@npm:17.0.2"',
    '"react@workspace:.":\n  version: 17.0.2\n  resolution: "react@workspace:."',
    'preact@^17:\n  version "17.0.2"\n  dependencies:\n    react "17.0.2"',
    '"react@npm:^17":\n  version: 17.0.2\n  resolution: "react@npm:^17"',
    'vue@2.7.16:\n    resolution: {integrity: sha512-xx}',
    'next@12.3.4(react@18.2.0):\n    dependencies:\n      react: 18.2.0',
    'react@18.2.0:\n    resolution: {directory: packages/react}',
    'react@18.2.0:\n    resolution: {type: git, repo: https://github.com/facebook/react.git, commit: abc}',
  ])('never guesses from %j', (version) => {
    expect(outline('react', version).outcome).toBe('version_needed');
  });

  it('never takes pnpm engines constraints as an installed Node.js version', () => {
    expect(
      outline(
        'nodejs',
        "next@12.3.4:\n    resolution: {integrity: sha512-xx}\n    engines: {node: '>=12.22.0'}",
      ).outcome,
    ).toBe('version_needed');
  });

  it('keeps distinct resolutions from multiple entries', () => {
    expect(
      outline('react', 'react@^17:\n  version "17.0.2"\nreact@^18:\n  version "18.2.0"').cycles,
    ).toEqual(['18', '17']);
    expect(
      outline(
        'vue',
        '  vue@2.7.16:\n    resolution: {integrity: sha512-xx}\n  vue@3.4.0:\n    resolution: {integrity: sha512-yy}',
      ).cycles,
    ).toEqual(['3.4', '2.7']);
    expect(
      outline(
        'vue',
        "snapshots:\n  vue@2.7.16: {}\n  vue@3.4.0:\n    dependencies:\n      '@vue/shared': 3.4.0",
      ).cycles,
    ).toEqual(['3.4', '2.7']);
    expect(
      packageRows(
        'packages:\n  react@18.2.0:\n    # registry entry\n    resolution: {integrity: sha512-xx}',
      )?.tree,
    ).toBe('└── react@npm:18.2.0');
  });
});

describe('connected roots after the first line', () => {
  it.each([
    'colorama==0.4.6\nDjango==4.2.7\n├── asgiref [required: >=3.6.0,<4, installed: 3.14.0]\n└── sqlparse [required: >=0.3.1, installed: 0.6.1]',
    '$ pipdeptree\nDjango==4.2.7\n  - sqlparse [required: >=0.3.1, installed: 0.6.1]',
    '$ pipdeptree --freeze\nproject==1.0\n  addon==2.0\n    Django==4.2.7',
    'Resolved 6 packages in 6ms\ndjango v4.2.7\n└── sqlparse v0.6.1',
  ])('reads the owned installation from %j', (version) => {
    expect(outline('django', version)).toMatchObject({ outcome: 'matched', installed: '4.2.7' });
  });
  it('keeps distinct installations across roots', () => {
    expect(
      outline('django', 'django v3.2.25\n└── sqlparse v0.5.1\ndjango v4.2.7\n└── sqlparse v0.6.1')
        .cycles,
    ).toEqual(['4.2', '3.2']);
  });
});

describe('npm list and yarn list output', () => {
  it('never uses a workspace or driver release as a server version', () => {
    expect(outline('mongodb', 'shop@4.0.0 /srv/shop\n└── mongodb@7.3.0')).toEqual({
      outcome: 'version_needed',
      product: 'mongodb',
    });
    expect(outline('react', '└─ react@workspace:.\n   └─ Version: 17.0.2')).toEqual({
      outcome: 'version_needed',
      product: 'react',
    });
  });

  it.each<[string, string, string, string, string]>([
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
    ['nestjs', 'api@1.0.0 /srv/api\n└── @nestjs/core@10.4.1', 'nestjs', '10', '10.4.1'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└─┬ nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n`-- nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
    [
      'nuxt',
      'shop@4.0.0 /srv/shop\n├─┬ plugin@1.0.0\n│ └── nuxt@2.17.0 deduped\n└── nuxt@2.17.0',
      'nuxt',
      '2',
      '2.17.0',
    ],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── nuxt@2.17.0 extraneous', 'nuxt', '2', '2.17.0'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── nuxt@2.17.0 -> ./local', 'nuxt', '2', '2.17.0'],
    ['angularjs', 'legacy@2.0.0 /srv/legacy\n└── angular@1.5.8', 'angularjs', '1.5', '1.5.8'],
    ['adonisjs', 'api@1.0.0 /srv/api\n└── @adonisjs/core@6.2.0', 'adonisjs', '6', '6.2.0'],
    ['nuxt', '@acme/shop@4.0.0 /srv/shop\n└── nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
    ['nuxt', '/srv/shop\n└── nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
    ['nuxt', 'yarn list v1.22.19\n└─ nuxt@2.17.0\nDone in 0.45s.', 'nuxt', '2', '2.17.0'],
    ['nuxt', 'shop@2.99.99.9 /srv/shop\n└── nuxt@2.17.0', 'nuxt', '2', '2.17.0'],
  ])('reads %s package version from tree output', (input, version, product, cycle, installed) => {
    expect(outline(input, version)).toMatchObject({
      outcome: 'matched',
      product,
      cycle,
      installed,
    });
  });

  it('keeps several distinct matching copies open as ambiguous_cycle', () => {
    const found = outline(
      'vue',
      'app@1.0.0 /srv/app\n├─┬ some-lib@1.0.0\n│ └── vue@2.7.16\n└── vue@3.4.0',
    );
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: 'vue' });
    expect(sorted(found.cycles)).toEqual(['2.7', '3.4']);
  });

  it.each<[string, string]>([
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── (empty)'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n(empty)'],
    ['nuxt', 'nuxt@4.0.0 /srv/nuxt\n└── (empty)'],
    ['nuxt', 'nuxt@4.0.0 /srv/nuxt\n(empty)'],
    ['nuxt', 'yarn list v1.22.19\nDone in 0.12s.'],
    ['vue', 'app@1.0.0 /srv/app\n└── vue-router@3.6.5'],
    ['nuxt', 'app@1.0.0 /srv/app\n└── my-nuxt@3.12.0'],
    ['vue', 'app@1.0.0 /srv/app\n└── @vue/cli@3.12.1'],
  ])('returns version_needed when tree has no matching package for %s', (product, version) => {
    expect(outline(product, version)).toEqual({ outcome: 'version_needed', product });
  });

  it.each<[string, string]>([
    ['vue', 'vue-router@3.6.5'],
    ['nuxt', 'my-nuxt@4.0.0'],
    ['vue', '@vue/cli@3.12.1'],
    ['nodejs', 'nodejs@18.19.0'],
  ])('never matches standalone other-package %s %s', (product, version) => {
    expect(outline(product, version).outcome).not.toBe('matched');
  });

  it('keeps standalone package, pnpm, and Homebrew version lines unchanged', () => {
    expect(outline('nuxt@2.17.0')).toMatchObject({
      outcome: 'matched',
      product: 'nuxt',
      cycle: '2',
      installed: '2.17.0',
    });
    expect(outline('nuxt', 'nuxt@2.17.0')).toMatchObject({
      outcome: 'matched',
      product: 'nuxt',
      cycle: '2',
      installed: '2.17.0',
    });
    expect(outline('nuxt', 'nuxt 2.17.0')).toMatchObject({
      outcome: 'matched',
      product: 'nuxt',
      cycle: '2',
      installed: '2.17.0',
    });
    expect(outline('nodejs', 'nodejs@18')).toMatchObject({
      outcome: 'matched',
      product: 'nodejs',
      cycle: '18',
    });
    expect(outline('vue', 'vuejs@3.4')).toMatchObject({
      outcome: 'matched',
      product: 'vue',
      cycle: '3.4',
    });
    expect(outline('postgresql', 'postgresql@14 14.9')).toMatchObject({
      outcome: 'matched',
      product: 'postgresql',
      cycle: '14',
      installed: '14.9',
    });
    expect(outline('openssl', 'openssl@3 3.2.0')).toMatchObject({
      outcome: 'matched',
      product: 'openssl',
      cycle: '3.2',
      installed: '3.2.0',
    });
    expect(outline('nodejs', 'node@18 18.19.0')).toMatchObject({
      outcome: 'matched',
      product: 'nodejs',
      cycle: '18',
      installed: '18.19.0',
    });
  });
});

describe('device color, case, and connection words', () => {
  it.each<[string, string, string, string]>([
    ['iPhone 13 128GB Midnight', 'iPhone', '13 128GB Midnight', 'iphone:13'],
    ['iPhone 13, blue', 'iPhone', '13, blue', 'iphone:13'],
    ['iPhone 12 128GB blue', 'iPhone', '12 128GB blue', 'iphone:12'],
    [
      'iPad (9th generation) Wi-Fi 64GB - Space Gray',
      'iPad',
      '(9th generation) Wi-Fi 64GB - Space Gray',
      'ipad:9',
    ],
    [
      'Samsung Galaxy S21 5G 128GB Phantom Gray',
      'samsung-mobile',
      'Galaxy S21 5G 128GB Phantom Gray',
      'samsung-mobile:galaxy-s21-5g',
    ],
    [
      'Galaxy A14 5G, black',
      'samsung-mobile',
      'Galaxy A14 5G, black',
      'samsung-mobile:galaxy-a14-5g',
    ],
    ['Google Pixel 7 128GB Obsidian', 'pixel', '7 128GB Obsidian', 'pixel:7'],
    [
      'Apple Watch Series 6 44mm Aluminum GPS',
      'apple-watch',
      'Series 6 44mm Aluminum GPS',
      'apple-watch:series-6',
    ],
  ])('ignores device attributes in %s', (single, product, version, target) => {
    const [expectedProduct, expectedCycle] = target.split(':');
    expect(outline(single)).toMatchObject({
      outcome: 'matched',
      product: expectedProduct,
      cycle: expectedCycle,
    });
    expect(outline(product, version)).toMatchObject({
      outcome: 'matched',
      product: expectedProduct,
      cycle: expectedCycle,
    });
  });

  it('preserves product vocabulary words, numbered-sibling ambiguity, and non-device products', () => {
    expect(outline('Surface Pro X Wi-Fi')).toMatchObject({
      outcome: 'matched',
      product: 'surface',
      cycle: 'pro-x-wi-fi',
    });
    expect(outline('Surface Pro X Wi-Fi Platinum')).toMatchObject({
      outcome: 'matched',
      product: 'surface',
      cycle: 'pro-x-wi-fi',
    });
    const surfaceProX = outline('Surface Pro X');
    expect(surfaceProX).toMatchObject({ outcome: 'ambiguous_cycle', product: 'surface' });
    expect(sorted(surfaceProX.cycles)).toEqual(['pro-x-sq1', 'pro-x-sq2', 'pro-x-wi-fi']);

    const surfaceGoPlatinum = outline('Surface Go Platinum');
    expect(surfaceGoPlatinum).toMatchObject({ outcome: 'ambiguous_cycle', product: 'surface' });
    expect(sorted(surfaceGoPlatinum.cycles)).toEqual(['go', 'go-2', 'go-3', 'go-4']);

    expect(outline('iPhone 13 Ultra')).toMatchObject({
      outcome: 'cycle_not_found',
      product: 'iphone',
    });
    expect(outline('Microsoft Silver').outcome).toBe('product_not_found');
    expect(outline('Google Coral').outcome).toBe('product_not_found');
    expect(outline('claude', 'claude-opus-4-6 blue')).toMatchObject({
      outcome: 'cycle_not_found',
      product: 'claude',
    });
  });
});

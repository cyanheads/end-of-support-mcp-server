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

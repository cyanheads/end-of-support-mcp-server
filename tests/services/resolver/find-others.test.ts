/**
 * @fileoverview Tests for a product text that lists more than one product. The first is answered, and
 * the others are reported, but nothing a banner prints behind its own version is one of them.
 * @module tests/services/resolver/find-others.test
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { findOthers, findOthersInVersion } from '@/services/resolver/find-others.js';
import { catalogIndex } from '../../helpers/catalog.js';
import { resolveText } from '../../helpers/resolution.js';

const others = (text: string) => findOthers(catalogIndex(), text, resolveText(text));
const othersInVersion = (product: string, version: string) =>
  findOthersInVersion(catalogIndex(), version, resolveText(product, version));

const RECORDED: readonly { product: string; version?: string }[] = JSON.parse(
  readFileSync(new URL('../../fixtures/resolver-cases.json', import.meta.url), 'utf8'),
);

describe('a list of products', () => {
  it.each([
    ['nginx 1.18, postgres 12', ['postgres 12']],
    ['PostgreSQL 14 and Redis 6', ['Redis 6']],
    ['PHP 7.4 + MySQL 5.7', ['MySQL 5.7']],
    ['MySQL 5.7 / PHP 7.4', ['PHP 7.4']],
    ['Python 3.8; Django 2.2', ['Django 2.2']],
    ['Windows 10 and Office 2016', ['Office 2016']],
    ['nginx 1.18, Java 8, Redis 6', ['Java 8', 'Redis 6']],
    ['iPhone 12, iPhone 13', ['iPhone 13']],
    ['Ubuntu 20.04, Debian 11', ['Debian 11']],
    ['nginx 1.18 | Redis 6', ['Redis 6']],
    ['Kubernetes 1.28 with containerd 1.7', ['containerd 1.7']],
    ['nginx 1.18 on Ubuntu 20.04, Redis 6 on Debian 11', ['Redis 6 on Debian 11']],
    ['nginx 1.18 on Ubuntu 20.04, Ubuntu 22.04', ['Ubuntu 22.04']],
  ])('%s has the ones behind the first', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['Windows 10 22H2, Office 2016, Adobe Reader', ['Office 2016', 'Adobe Reader']],
    ['nginx 1.18 and Redis', ['Redis']],
    ['nginx 1.18 and Adobe Reader', ['Adobe Reader']],
    ['Node 18, Redis, 7-Zip, 1Password 8', ['Redis', '7-Zip', '1Password 8']],
  ])('%s has those without a version too', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['Node 18; lodash 4.17', ['lodash 4.17']],
    ['Zoom 5, Redis 6', ['Redis 6']],
    ['Zoom 5, Adobe Reader', ['Adobe Reader']],
    ['lodash 4.17 and express 4.18', ['express 4.18']],
    ['Python 3.8, Barnes & Noble Nook 5', ['Barnes & Noble Nook 5']],
  ])('%s has those the catalog lacks, in front or behind', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['Python 3.8\nDjango 3.2\nCelery 5.2', ['Django 3.2', 'Celery 5.2']],
    ['Python 3.8\r\n\r\n  Django 3.2\r\n', ['Django 3.2']],
    ['- nginx 1.18\n- redis 6\n- Adobe Reader', ['redis 6', 'Adobe Reader']],
    ['nginx 1.18\n2. redis 6\n3) etcd 3.5', ['redis 6', 'etcd 3.5']],
    ['nginx 1.18\nCache: Redis 6\nEditor: Sublime Text', ['Redis 6', 'Editor: Sublime Text']],
  ])('%j has one on each line', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['nginx: 1.18\nredis: 6.2\nlodash: 4.17', ['redis: 6.2', 'lodash: 4.17']],
    ['Python: 3.8, Django: 3.2, Celery: 5.2', ['Django: 3.2', 'Celery: 5.2']],
    ['PostgreSQL: 14 and Redis: 6', ['Redis: 6']],
    ['FortiOS: 7.0\nPAN-OS: 10.1', ['PAN-OS: 10.1']],
    ['Python version: 3.8\nDjango version: 3.2', ['Django version: 3.2']],
    ['nginx 1.18, OS: Windows Server 2019', ['Windows Server 2019']],
    ['nginx 1.18\nProduct: Redis 6', ['Redis 6']],
    [
      '"react": "^17.0.2",\n"next": "12.1.0",\n"lodash": "4.17.21"',
      ['"next": "12.1.0"', '"lodash": "4.17.21"'],
    ],
    ['{ "react": "^17.0.2", "lodash": "4.17.21" }', ['"lodash": "4.17.21"']],
    ['"dependencies": { "react": "^17.0.2", "lodash": "4.17.21" }', ['"lodash": "4.17.21"']],
  ])('%j has the name in front of each colon', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['nginx 1.18 with redis', ['redis']],
    ['Python 3.8, Django 3.2, and Postgres 12', ['Django 3.2', 'Postgres 12']],
    ['Ubuntu 18.04\n[x] nginx 1.18', ['nginx 1.18']],
    ['Django>=3.2,<4.0\ncelery>=5.2', ['celery>=5.2']],
    ['nginx 1.18 with PgBouncer 1.17', ['PgBouncer 1.17']],
    ['PHP 7.4/MySQL 5.7', ['MySQL 5.7']],
    ['Windows 10 22H2, Edge 110, Microsoft Edge', ['Edge 110', 'Microsoft Edge']],
  ])('%j has those behind other words and signs', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['MySQL 5.7, MySQL 8.0', ['MySQL 8.0']],
    ['Exchange 2013, Exchange 2016', ['Exchange 2016']],
    ['Python 3.8, Django 3.2, Python 3.9', ['Django 3.2', 'Python 3.9']],
    ['Galaxy S21, Galaxy A52', ['Galaxy A52']],
    ['1. CentOS 7\n2. Apache 2.4', ['Apache 2.4']],
  ])('%j has those behind a first one that was read by itself', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['Ubuntu 20.04, 22.04, Debian 11', ['Ubuntu 22.04', 'Debian 11']],
    ['Ubuntu 20.04, Debian 11, 12', ['Debian 11, 12']],
    ['nginx,1.18,redis,6', ['redis 6']],
    ['Python\n3.8\nDjango\n3.2', ['Django 3.2']],
    ['AWS Lambda python3.8, nodejs18.x', ['AWS Lambda nodejs18.x']],
    ['Galaxy S21, S22 Ultra, Redis 6', ['S22 Ultra', 'Redis 6']],
  ])('%j names the product a version alone belongs to', (text, expected) => {
    expect(others(text)).toEqual(expected);
  });

  it.each([
    ['pkg:npm/react@17.0.2, pkg:npm/lodash@4.17.21', ['pkg:npm/lodash@4.17.21']],
    [
      'cpe:2.3:a:nginx:nginx:1.18.0:*:*:*:*:*:*:*\npkg:npm/react@17.0.2 pkg:npm/lodash@4',
      ['pkg:npm/react@17.0.2', 'pkg:npm/lodash@4'],
    ],
  ])('%j has the identifiers behind the first', (text, expected) => {
    expect(resolveText(text).outcome).toBe('matched');
    expect(others(text)).toEqual(expected);
  });

  it.each([
    'nginx 1.18, Ubuntu 20.04',
    'nginx 1.18 on Ubuntu 20.04',
    'nginx 1.18, nginx',
    'nginx 1.18 and nothing else',
    'Ubuntu 20.04, 22.04',
    'Ubuntu 20.04 LTS, focal',
    'Windows 10, version 22H2',
    'Windows 10 Pro, 22H2, 64-bit',
    'Windows 10 and later',
    'Office 2019 Home and Business',
    'Veeam Backup & Replication 12',
    'Barnes & Noble Nook 5',
    'Red Hat Enterprise Linux 8.9 (Ootpa, x86_64)',
    'SQL Server 2019, 15.0.4316.3, CU18',
    'Windows Server 2019, 1809',
    'Windows Server 2019, version 1809',
    'Galaxy S21, 5G, unlocked',
    'iPhone 12, 128GB',
    'iPad Air 4, Wi-Fi + Cellular, 64GB',
    'Ubuntu 20.04\nHostname: web01\nMemory: 16 GB\nInstalled: 2021-03-04',
    'SQL Server 2019 with Windows authentication',
    'pkg:deb/debian/nginx@1.22.1?a=1,redis 6',
  ])('%s has none', (text) => {
    expect(others(text)).toEqual([]);
  });

  it.each([
    'PHP 8.1.2 (cli) (built: Jan 2 2022) Zend Engine v4.1.2, Copyright (c) Zend Technologies, with Zend OPcache v8.1.2, Copyright (c)',
    'PHP 8.1.2 (cli) (built: Jan 2 2022 10:11:12) (NTS)\nCopyright (c) The PHP Group\nZend Engine v4.1.2, Copyright (c) Zend Technologies\n    with Zend OPcache v8.1.2, Copyright (c), by Zend Technologies',
    'PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit',
    'Python 3.11.4 (main, Jul  5 2023, 13:45:01) [GCC 11.2.0]',
    'Python 3.11.4 (main, Jul  5 2023, 13:45:01) \n[GCC 11.2.0] on linux',
    'nginx version: nginx/1.18.0 (Ubuntu)\nbuilt with OpenSSL 1.1.1f  31 Mar 2020\nTLS SNI support enabled\nconfigure arguments: --with-http_ssl_module, --with-pcre',
    'Docker version 24.0.7, build afdd53b',
    'mysql  Ver 14.14 Distrib 5.7.42, for Linux (x86_64) using  EditLine wrapper',
    'OpenSSL 1.1.1k, 25 Mar 2021',
    'openjdk version "17.0.9" 2023-10-17\nOpenJDK Runtime Environment Temurin-17.0.9+9 (build 17.0.9+9)\nOpenJDK 64-Bit Server VM Temurin-17.0.9+9 (build 17.0.9+9, mixed mode, sharing)',
    'java version "1.8.0_381"\nJava(TM) SE Runtime Environment (build 1.8.0_381-b09)\nJava HotSpot(TM) 64-Bit Server VM (build 25.381-b09, mixed mode)',
    'gcc (GCC) 12.2.0\nCopyright (C) 2022 Free Software Foundation, Inc.\nThis is free software; see the source for copying conditions.  There is NO\nwarranty; not even for MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.',
    'PRETTY_NAME="Debian GNU/Linux 11 (bullseye)"\nNAME="Debian GNU/Linux"\nVERSION_ID="11"\nHOME_URL="https://www.debian.org/"',
    'Distributor ID:\tUbuntu\nDescription:\tUbuntu 22.04.3 LTS\nRelease:\t22.04\nCodename:\tjammy',
    'ProductName:\t\tmacOS\nProductVersion:\t\t13.4\nBuildVersion:\t\t22F66',
    'Microsoft Windows 11 Pro\nVersion 23H2 (OS Build 22631.2861)\n© Microsoft Corporation. All rights reserved.',
    'Microsoft Windows [Version 10.0.19045.2965]\n(c) Microsoft Corporation. All rights reserved.',
    'Microsoft SQL Server 2017 (RTM-CU31) (KB5016884) - 14.0.3456.2 (X64) \n\tSep  2 2022 11:01:50 \n\tCopyright (C) 2017 Microsoft Corporation\n\tStandard Edition (64-bit) on Windows Server 2016 Standard 10.0 <X64> (Build 14393: )',
    'Elasticsearch Version: 7.17.9, Build: default/deb/ef48222227ee/2023-01-31T05:34:43.305517834Z, JVM: 19.0.1',
    'etcd Version: 3.5.6\nGit SHA: cecbe35ce\nGo Version: go1.16.15\nGo OS/Arch: linux/amd64',
  ])('the output of a version command has none: %j', (text) => {
    expect(others(text)).toEqual([]);
  });

  it('reads equal entries once', () => {
    const text = (count: number) => `nginx 1.18${', Java 8'.repeat(count)}`;
    const lookUp = vi.spyOn(catalogIndex().names, 'get');
    const countLookups = (count: number) => {
      const found = resolveText(text(count));
      lookUp.mockClear();
      expect(findOthers(catalogIndex(), text(count), found)).toEqual(['Java 8']);
      return lookUp.mock.calls.length;
    };
    const once = countLookups(1);
    expect(once).toBeGreaterThan(0);
    expect(countLookups(30)).toBe(once);
    lookUp.mockRestore();
  });

  // Nothing can stop a synchronous test, so a time limit would only fail it on a busy machine.
  it('is what no recorded case is', { timeout: 0 }, () => {
    const listed = RECORDED.filter(({ product }) => others(product).length > 0);
    expect(listed).toEqual([]);
  });
});

describe('a list in the version field', () => {
  it.each([
    ['Windows 10', '22H2, Office 2016', ['Office 2016']],
    ['Windows 10', '22H2, Adobe Reader', ['Adobe Reader']],
    ['nginx', '1.18, redis 6', ['redis 6']],
    ['Node.js', 'v18.16.0, npm 9.5.1', ['npm 9.5.1']],
    ['Ubuntu', '22.04\nnginx 1.18\nredis 6', ['nginx 1.18', 'redis 6']],
    ['Zoom', '5, Redis 6', ['Redis 6']],
  ])('%s with %j has those behind the version', (product, version, expected) => {
    expect(othersInVersion(product, version)).toEqual(expected);
  });

  it.each([
    ['Ubuntu 22.04', 'nginx 1.18', ['nginx 1.18']],
    ['nginx 1.18', 'redis 6, etcd 3.5', ['redis 6', 'etcd 3.5']],
    ['Windows 10', 'Office 2016, 22H2', ['Office 2016']],
  ])('%s with %j has a first one of another product', (product, version, expected) => {
    expect(othersInVersion(product, version)).toEqual(expected);
  });

  it.each([
    ['Python', '3.8, 3.9'],
    ['Windows 11 Pro', '23H2, 22631.2861'],
    ['Exchange 2016', 'CU23, 15.1.2507.6'],
    ['SQL Server', '2019, Standard, CU18'],
    ['PostgreSQL 14', 'PostgreSQL 14.5'],
    ['iPhone 12', 'iOS 17.1, 128GB'],
    ['Galaxy S21', 'Android 13'],
    ['nginx', '1.18.0 on Ubuntu 20.04'],
    ['Ubuntu 22.04', 'Linux 5.15.0-91-generic'],
    ['nginx', 'postgres'],
    ['PostgreSQL', 'Debian 11'],
    [
      'Maven',
      'Apache Maven 3.8.6 (84538c9988a25aec085021c365c560670ad80f63)\nMaven home: /opt/maven\nJava version: 11.0.17, vendor: Eclipse Adoptium, runtime: C:\\Java\nDefault locale: en_US, platform encoding: UTF-8\nOS name: "linux", version: "5.15.0", arch: "amd64", family: "unix"',
    ],
    [
      'Docker',
      'Client: Docker Engine - Community\n Version: 24.0.7\n API version: 1.43\n Go version: go1.20.10\n GitCommit: 61f9fd88f79f081d64d6fa3bb1a0dc71ec870523\n OS/Arch: linux/amd64',
    ],
  ])('%s with %j has none', (product, version) => {
    expect(othersInVersion(product, version)).toEqual([]);
  });

  it('is what no recorded case has', { timeout: 0 }, () => {
    const versioned = RECORDED.filter((one) => one.version !== undefined);
    expect(versioned.length).toBeGreaterThan(300);
    const listed = versioned.filter(
      ({ product, version = '' }) => othersInVersion(product, version).length > 0,
    );
    expect(listed).toEqual([]);
  });
});

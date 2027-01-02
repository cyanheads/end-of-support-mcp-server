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
    ['Windows 10, Storage Explorer 1.2', ['Storage Explorer 1.2']],
    ['Jenkins 2.440, Release Manager 4', ['Release Manager 4']],
    ['Tomcat 9.0.58, Memory Analyzer 1.12', ['Memory Analyzer 1.12']],
    ['Windows 10, Build Tools 2022', ['Build Tools 2022']],
    ['Ubuntu 22.04, Update Manager 7', ['Update Manager 7']],
    ['nginx 1.18, Client Access 5', ['Client Access 5']],
    ['Tomcat 9, Patch Manager 3', ['Patch Manager 3']],
    ['Windows 10, Edition Manager 2', ['Edition Manager 2']],
    ['nginx 1.18, On-Premises Server 2', ['On-Premises Server 2']],
    ['Windows Server 2019, Windows 10', ['Windows 10']],
    [
      'Windows 10, Windows Server 2016, SQL Server 2016',
      ['Windows Server 2016', 'SQL Server 2016'],
    ],
    ['Windows 10 22H2, Windows Server 2016', ['Windows Server 2016']],
    ['Ruby on Rails 6.1, Ruby 2.7', ['Ruby 2.7']],
    ['Apache Tomcat 9.0.58, Apache 2.4.41', ['Apache 2.4.41']],
    ['CentOS Stream 8, CentOS 7', ['CentOS 7']],
    ['Ubuntu 20.04, Alpine Linux 3.18', ['Alpine Linux 3.18']],
    ['Ubuntu 20.04, Amazon Linux 2', ['Amazon Linux 2']],
    ['Amazon Aurora MySQL 3, MySQL 8.0', ['MySQL 8.0']],
    [
      'Windows 10 22H2, Windows Server 2016, Storage Explorer 1.2',
      ['Windows Server 2016', 'Storage Explorer 1.2'],
    ],
    ['Ubuntu 22.04, Blue', ['Blue']],
    ['nginx 1.24, Space 2.0', ['Space 2.0']],
    ['iPhone 13, Ultra', ['Ultra']],
    ['iPhone 13, Office 2016', ['Office 2016']],
    ['iPhone 13, blue, Storage Explorer 1.2', ['Storage Explorer 1.2']],
    ['Claude 3.5 Sonnet, Midnight', ['Midnight']],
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
    ['Windows 11 Pro 23H2, 24H2', ['Microsoft Windows 24H2']],
    ['Windows 10 21H2, 22H2', ['Microsoft Windows 22H2']],
    ['macOS Monterey, Ventura', ['Apple macOS Ventura']],
    ['Ubuntu 22.04, Mac14,2', ['Mac14,2']],
    ['iPhone11,2, iPhone14,5', ['iPhone14,5']],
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
    'Windows 10, Release Candidate 1',
    'Exchange 2019, Update Rollup 5',
    'Windows 10, Service Pack 3',
    'Ubuntu 20.04, Storage: 128 GB',
    'Ubuntu 20.04, Memory 16 GB',
    'SQL Server 2019, Express',
    'Windows 11 Pro 23H2, Enterprise',
    'Windows 11 Pro 23H2, LTSC',
    'Mule Runtime 4.9 LTS, Edge',
    'Ubuntu 22.04, Linux 5.15.0-91-generic',
    'iPhone 13, blue',
    'iPhone 12, Blue',
    'Galaxy A14 5G, black',
    'Samsung Galaxy A14 5G, black',
    'Apple Watch Series 6, 44mm, Aluminum, GPS',
    'iPad (9th generation), Wi-Fi, 64GB, Space Gray',
    'Eclipse Temurin JDK with Hotspot 11.0.21+9 (x64)',
    'Eclipse Temurin JRE with Hotspot 17.0.9+9 (x64)',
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

describe('metadata beside a release', () => {
  it.each([
    [
      'MongoDB',
      '4.4.6',
      'Build Info: {\n "version": "4.4.6",\n "environment": {"distarch":"x86_64"}\n}',
    ],
    ['Windows 10 Pro', '22H2', 'Update KB5034122'],
    ['Windows 10 Pro', '22H2', 'Update KB 5034122'],
    ['Android', '13', 'Build TQ3A.230805.001'],
    ['Android', '13', 'Build TQ3A.230805.001.S2'],
    ['Android', '7', 'Build N2G48H'],
    ['Android', '2.2', 'Build FRF85B'],
  ])('leaves only the next product after %s %s and %j', (product, release, detail) => {
    const version = `${release}, ${detail}\nStorage Explorer 1.2`;
    expect(others(`${product} ${version}`)).toEqual(['Storage Explorer 1.2']);
    expect(othersInVersion(product, version)).toEqual(['Storage Explorer 1.2']);
  });

  it('keeps products with names that resemble build and patch identifiers', () => {
    const entries = [
      'Build Info Manager 1.2',
      'Update KB5034122 Manager 7',
      'Build TQ3A.230805.001 Tools',
    ];
    expect(others(`Android 13, ${entries.join(', ')}`)).toEqual(entries);
  });
});

describe('a list in the version field', () => {
  it.each([
    ['aws-lambda', 'nodejs26.x (Red Hat Enterprise Linux)'],
    ['aws-lambda', 'python3.9 (Red Hat Enterprise Linux)'],
    ['aws-lambda', 'ruby3.2 (Red Hat Enterprise Linux)'],
    ['angularjs', 'angular>=1.8.3'],
    ['angularjs', 'angular>=1.5'],
  ])('recognizes the primary %s release in %j', (product, version) => {
    expect(othersInVersion(product, version)).toEqual([]);
    expect(othersInVersion(product, `${version}\nRedis 7.2`)).toEqual(['Redis 7.2']);
  });

  it('retains a second runtime or a distinct Angular release', () => {
    expect(othersInVersion('aws-lambda', 'nodejs18.x, Python 3.9')).toEqual([
      'AWS Lambda Python 3.9',
    ]);
    expect(othersInVersion('angularjs', '1.8.3, Angular 17')).toEqual(['Angular 17']);
  });

  it.each([
    ['django', 'project==2.1\n- Django [required: >=3.2, installed: 3.2.25]'],
    ['django', 'project==2.1\n  Django==3.2.25'],
    ['django', 'project==2.1\n└── addon==1 [requires: Django[argon2]==4.2.1, extra: dev]'],
    ['django', 'project v1.0\n└── django v3.2.25 (*)\n(*) Package tree already displayed'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── nuxt@2.17.0'],
    ['nuxt', '@acme/shop@4.0.0 /srv/shop\n+-- nuxt@2.17.0 deduped\n`-- redis@4.6.0'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n(empty)'],
    ['nuxt', 'yarn list v1.22.19\n└─ nuxt@2.17.0\nDone in 0.12s.'],
    ['react', '└─ preact@npm:17.0.2\n   ├─ Version: 17.0.2'],
  ])('reports independent lines after a %s tree in %j', (product, tree) => {
    expect(othersInVersion(product, `${tree}\nnginx 1.18\r\nRedis 7.2`)).toEqual([
      'nginx 1.18',
      'Redis 7.2',
    ]);
  });

  it.each([
    [
      'react',
      'react@^17.0.0:\n  version "17.0.2"\n  resolved "https://registry.yarnpkg.com/react/-/react-17.0.2.tgz"\n  integrity sha512-abc',
    ],
    [
      'react',
      '"react@npm:^17.0.0":\n  version: 17.0.2\n  resolution: "react@npm:17.0.2"\n  dependencies:\n    loose-envify: "npm:^1.1.0"',
    ],
    ['django', 'Resolved 6 packages in 6ms\ndjango v4.2.7\n└── sqlparse v0.6.1'],
    ['react', '$ npm ls react\nshop@1.0.0 /srv/shop\n└── react@17.0.2\nnpm error code ELSPROBLEMS'],
  ])('preserves independent lines after %s output in %j', (product, tree) => {
    expect(othersInVersion(product, `${tree}\nRedis 7.2`)).toEqual(['Redis 7.2']);
  });

  it('keeps flat pins and unconnected lines separate from a tree', () => {
    expect(othersInVersion('django', 'Django==3.2.25\nnumpy==1.26.4')).toEqual(['numpy==1.26.4']);
    expect(othersInVersion('django', 'Django==3.2.25\n- numpy==1.26.4')).toEqual(['numpy==1.26.4']);
    expect(othersInVersion('django', 'project v1.0\n└── django v3.2.25\nnumpy v1.26.4')).toEqual([
      'numpy v1.26.4',
    ]);
  });

  it('keeps uv repetition markers and Yarn list footers with the tree', () => {
    expect(
      othersInVersion(
        'django',
        'project v1.0\n└── django v3.2.25 (*)\n(*) Package tree already displayed',
      ),
    ).toEqual([]);
    expect(othersInVersion('react', 'yarn list v1.22.19\n└─ react@17.0.2\nDone in 0.03s.')).toEqual(
      [],
    );
  });

  it('keeps an inline build record separate from the next product', () => {
    expect(
      othersInVersion(
        'mongodb',
        'db version v4.4.6\nBuild Info: {"version":"4.4.6","modules":[]}\nStorage Explorer 1.2',
      ),
    ).toEqual(['Storage Explorer 1.2']);
    expect(others('Windows 10, Build Info Manager 1.2')).toEqual(['Build Info Manager 1.2']);
  });

  it.each([
    ['Windows 10', '22H2, Office 2016', ['Office 2016']],
    ['Windows 10', '22H2, Adobe Reader', ['Adobe Reader']],
    ['nginx', '1.18, redis 6', ['redis 6']],
    ['Node.js', 'v18.16.0, npm 9.5.1', ['npm 9.5.1']],
    ['Ubuntu', '22.04\nnginx 1.18\nredis 6', ['nginx 1.18', 'redis 6']],
    ['Zoom', '5, Redis 6', ['Redis 6']],
    ['Windows 10', '22H2, Storage Explorer 1.2', ['Storage Explorer 1.2']],
    ['Jenkins', '2.440, Release Manager 4', ['Release Manager 4']],
    ['Tomcat', '9.0.58, Memory Analyzer 1.12', ['Memory Analyzer 1.12']],
    ['Windows 10', '22H2, Build Tools 2022', ['Build Tools 2022']],
    ['Ubuntu', '22.04, Update Manager 7', ['Update Manager 7']],
    ['Windows Server', '2019, Windows 10', ['Windows 10']],
    [
      'Windows',
      '10, Windows Server 2016, SQL Server 2016',
      ['Windows Server 2016', 'SQL Server 2016'],
    ],
    ['Windows 10', '22H2, Windows Server 2016', ['Windows Server 2016']],
    ['Ruby on Rails', '6.1, Ruby 2.7', ['Ruby 2.7']],
    ['Apache Tomcat', '9.0.58, Apache 2.4.41', ['Apache 2.4.41']],
    ['CentOS Stream', '8, CentOS 7', ['CentOS 7']],
    ['Ubuntu', '20.04, Alpine Linux 3.18', ['Alpine Linux 3.18']],
    ['Windows 11 Pro', '23H2, 24H2', ['Microsoft Windows 24H2']],
    ['macOS', 'Monterey, Ventura', ['Apple macOS Ventura']],
    ['rails', 'gem "rails", "~> 7.1", require: false\ngit: 2.43', ['git: 2.43']],
  ])('%s with %j has those behind the version', (product, version, expected) => {
    expect(othersInVersion(product, version)).toEqual(expected);
  });

  it.each([
    ['Ubuntu 22.04', 'nginx 1.18', ['nginx 1.18']],
    ['nginx 1.18', 'redis 6, etcd 3.5', ['redis 6', 'etcd 3.5']],
    ['Windows 10', 'Office 2016, 22H2', ['Office 2016']],
    ['postgresql', 'postgresql (>= 13) | mysql-server (>= 8)', ['mysql-server (>= 8)']],
    ['redis', 'Depends: redis-server (>= 5:7.0~) | other', ['other']],
    ['redis', 'redis-server | other', ['other']],
    ['redis', 'redis-server (>= 5:7.0~) | other (>= 2) | third', ['other (>= 2)', 'third']],
    ['python', ">>> import platform; platform.python_version()\n'3.11.5'\nRedis 7", ['Redis 7']],
    ['python', ">>> import sys as s; s.version\n'3.11.5'\nRedis 7", ['Redis 7']],
    [
      'python',
      ">>> import sys\n>>> sys.version_info\nsys.version_info(major=3, minor=11, micro=5, releaselevel='final', serial=0)\nRedis 7",
      ['Redis 7'],
    ],
    [
      'python',
      ">>> import platform as p; p.python_version()\n'3.11.5'\nDjango 4.2.5",
      ['Django 4.2.5'],
    ],
    ['python', '3.11.5\nRedis 7; Django 4.2.5', ['Redis 7', 'Django 4.2.5']],
    ['python', 'Name: Django\nVersion: 3.2.25\nRequires-Python: >=3.6\nRedis 7', ['Redis 7']],
    [
      'django',
      'Requires-Python: >=3.8\nVersion: 4.2.10\nPython 3.10\nRedis 7',
      ['Python 3.10', 'Redis 7'],
    ],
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
    ['iPhone 13', '128GB, Midnight'],
    ['django', 'Django==3.2.25\n└── asgiref [required: >=3.3.2,<4, installed: 3.8.1]'],
    ['django', 'project==4.0.0\n  - Django [required: >=3.2, installed: 3.2.25]'],
    ['django', 'django v3.2.25\n└── sqlparse v0.5.1'],
    ['react', '└─ react@npm:17.0.2\n   ├─ Version: 17.0.2'],
    ['eclipse-temurin', '11.0.21 (x64)'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── nuxt@2.17.0'],
    ['nestjs', 'api@1.0.0 /srv/api\n└── @nestjs/core@10.4.1'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n└── (empty)'],
    ['nuxt', 'yarn list v1.22.19\n└─ nuxt@2.17.0\nDone in 0.12s.'],
    ['nuxt', 'yarn list v1.22.19\nDone in 0.12s.'],
    ['vue', 'app@1.0.0 /srv/app\n├─┬ legacy@1.0.0\n│ └── vue@2.7.16\n└── vue@3.4.0'],
    ['nuxt', '@acme/shop@4.0.0 /srv/shop\n+-- nuxt@2.17.0 deduped\n`-- redis@4.6.0'],
    ['nuxt', '/srv/shop\n└── nuxt@2.17.0'],
    [
      'cilium',
      'cilium-cli: v0.18.0\ncilium image (default): v1.18.0\ncilium image (stable): v1.18.0\ncilium image (running): 1.14.2',
    ],
    [
      'cilium',
      'cilium-cli: v0.18.0\ncilium image (default): v1.18.0\ncilium image (stable): v1.18.0\ncilium image (running): unknown',
    ],
    ['cilium', 'cilium image (default): v1.18.0\ncilium image (stable): v1.18.0'],
    ['docker', 'Client:\n Version: 29.1.0\n\nServer:\n Engine:\n  Version: 20.10.24'],
    [
      'docker',
      'Client:\n Version: 29.1.0\n API version: 1.47\n\nServer: Docker Desktop 4.32.0 (157355)\n Engine:\n  Version: 20.10.24\n  API version: 1.41\n containerd:\n  Version: 1.6.28\n runc:\n  Version: 1.1.12',
    ],
    [
      'docker',
      'Client:\n Version: 29.1.0\n Context: default\n Debug Mode: false\nServer:\n Containers: 5\n Running: 2\n Paused: 0\n Stopped: 3\n Images: 12\n Server Version: 20.10.24\n Storage Driver: overlay2\n Logging Driver: json-file\n Cgroup Driver: systemd\n Cgroup Version: 2\n OSType: linux\n Architecture: x86_64\n CPUs: 4\n Total Memory: 7.7GiB',
    ],
    [
      'podman',
      'Client:       Podman Engine\nVersion:      5.2.0\nAPI Version:  5.2.0\n\nServer:       Podman Engine\nVersion:      4.9.3\nAPI Version:  4.9.3',
    ],
    ['istio', 'client version: 1.32.0\ncontrol plane version: 1.27.1\ndata plane version: 1.27.1'],
    [
      'argo-cd',
      'argocd: v3.6.0+af54ef8\n  BuildDate: 2026-01-01T00:00:00Z\n  GitTreeState: clean\n  GoVersion: go1.23.0\nargocd-server: v2.14.3+3f344d5\n  BuildDate: 2025-01-01T00:00:00Z\n  GoVersion: go1.22.0',
    ],
    [
      'argo-workflows',
      'argo: v3.7.0\n  BuildDate: 2026-01-01T00:00:00Z\n  GitTag: v3.7.0\n  GoVersion: go1.23.0\nargo-server: v3.4.1\n  BuildDate: 2023-01-01T00:00:00Z',
    ],
    ['calico', 'Client Version: v3.32.0\nCluster Version: v3.26.1'],
    ['mongodb', 'MongoDB shell version v5.0.3\nMongoDB server version: 4.2.1'],
    ['mysql', 'mysql  Ver 8.4.0 for Linux\nServer version:\t\t5.7.44'],
    [
      'mariadb',
      'mariadb from 11.4.2-MariaDB, client 15.2 for Linux (x86_64)\nServer version:\t\t10.6.16-MariaDB',
    ],
    ['dapr', 'CLI version: 1.14.0\nRuntime version: 1.12.0'],
    [
      'kubernetes',
      '{"clientVersion":{"gitVersion":"v1.31.0"},"serverVersion":{"gitVersion":"v1.28.3"}}',
    ],
    ['postgresql', 'psql (17.2, server 12.17)'],
    ['nuxt', 'shop@4.0.0 /srv/shop\n(empty)'],
    ['vue', 'vue@2.7.16:\n    resolution: {integrity: sha512-xx}'],
    [
      'nextjs',
      "next@12.3.4:\n    resolution: {integrity: sha512-xx}\n    engines: {node: '>=12.22.0'}",
    ],
    [
      'nextjs',
      'next@12.3.4(react-dom@18.2.0(react@18.2.0))(react@18.2.0):\n    dependencies:\n      react: 18.2.0',
    ],
    ['terraform', 'terraform {\n  required_version = ">= 1.5.0"\n}'],
    ['packer', '// packer\npacker {\n  # comment with }\n  required_version = "~> 1.14.0"\n}'],
    ['rails', 'gem "rails", ">= 6.1", "< 7.1", require: false'],
    ['jekyll', "gem 'jekyll', '~> 4.3', :group => :development"],
    ['Surface Laptop 5', 'Windows 11 Pro 10.0.22631'],
    ['iPhone 12', 'iOS 17.5.1 21F90'],
    ['Galaxy S23', 'Android 13 (One UI 5.1)'],
    [
      'java',
      '$ java --version\nopenjdk 17.0.9 2023-10-17\nOpenJDK Runtime Environment Temurin-17.0.9+9 (build 17.0.9+9)',
    ],
    [
      'java',
      '$ java --version\nopenjdk 17.0.9 2023-10-17\nOpenJDK 64-Bit Server VM (build 17.0.9+9, mixed mode, sharing)',
    ],
    [
      'php',
      'user@host:~$ php -v\nPHP 8.1.2 (cli) (built: Jan 2 2022 10:11:12) (NTS)\nCopyright (c) The PHP Group\nZend Engine v4.1.2, Copyright (c) Zend Technologies',
    ],
    ['php', 'user@host:~$ php -v\nPHP 8.1.2 (cli) (built: Jan 2 2022)\nZend Engine v4.1.2'],
    [
      'macos',
      'user@mac ~ % sw_vers\nProductName:\t\tmacOS\nProductVersion:\t\t13.4\nBuildVersion:\t\t22F66',
    ],
    ['ubuntu', 'user@host:~$ cat /etc/os-release\nNAME="Ubuntu"\nVERSION_ID="20.04"'],
    ['gradle', '$ gradle -v\n\n-----\nGradle 7.4.2\n-----'],
    [
      'kubernetes',
      'user@host:~$ kubectl version\nClient Version: v1.31.0\nServer Version: v1.28.3',
    ],
    [
      'postgresql',
      'user@host:~$ psql -c "SELECT version();"\n                                                 version\n----------------------------------------------------------------------------------------------------------\n PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit\n(1 row)',
    ],
    ['mariadb', '$ mysql --version\nmysql  Ver 15.1 Distrib 10.6.16-MariaDB'],
    [
      'mssqlserver',
      '1> select @@version\n2> go\nMicrosoft SQL Server 2019 (RTM-CU18) - 15.0.4261.1 (X64)',
    ],
    [
      'log4j',
      '<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>',
    ],
    [
      'log4j',
      '$ cat pom-snippet.xml\n<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/react":{"version":"17.0.2"}}}',
    ],
    [
      'react',
      '$ cat package-lock.json\n{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/react":{"version":"17.0.2"}}}',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}}}}',
    ],
    ['elasticsearch', '$ curl -s localhost:9200\n{"name": "es", "version": {"number": "7.17.9"}}'],
  ])('%s with %j has none', (product, version) => {
    expect(othersInVersion(product, version)).toEqual([]);
  });

  it.each([
    ['nodejs', 'user@host:~$ node -v\nv18.16.0\nPython 3.8.10', ['Python 3.8.10']],
    [
      'firefox',
      'Name: Mozilla Firefox (x64 en-US)\nVersion: 115.0.2\n\nName: Redis\nVersion: 7.0.12',
      ['Name: Redis\nVersion: 7.0.12'],
    ],
    [
      'postgresql',
      'Name: PostgreSQL 13\nVersion: 13.4\n---\nName: Redis\nVersion: 7.0.12',
      ['Name: Redis\nVersion: 7.0.12'],
    ],
    ['mysql', 'test> db.version()\n8.0.21', ['test> db.version()\n8.0.21']],
    ['nginx', 'mydb=> SHOW server_version;\n1.22.1', ['mydb=> SHOW server_version;\n1.22.1']],
    ['nginx', 'mysql> select @@version;\n1.22.1', ['mysql> select @@version;\n1.22.1']],
    ['python', 'user@host:~$ node -v\nv3.10.0', ['user@host:~$ node -v\nv3.10.0']],
    [
      'nodejs',
      'user@host:~$ python3 --version\n3.10.0',
      ['user@host:~$ python3 --version\n3.10.0'],
    ],
    [
      'log4j',
      '<dependency>\n<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>\n</dependency>\nRedis 7',
      ['Redis 7'],
    ],
    [
      'log4j',
      '<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>\nRedis 7',
      ['Redis 7'],
    ],
    [
      'react',
      '{"packages":{"node_modules/other":{"version":"18.2.0"},"node_modules/react":{"version":"17.0.2"}}}',
      ['"node_modules/other":{"version":"18.2.0"}'],
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/other":{"version":"18.2.0"},"node_modules/react":{"version":"17.0.2"}}}',
      ['"node_modules/other":{"version":"18.2.0"}'],
    ],
  ])('reports exact unchecked items for %s in %j', (product, version, expected) => {
    expect(othersInVersion(product, version)).toEqual(expected);
  });

  it('is what no recorded case has', { timeout: 0 }, () => {
    const versioned = RECORDED.filter((one) => one.version !== undefined);
    expect(versioned.length).toBeGreaterThan(300);
    const listed = versioned.filter(
      ({ product, version = '' }) => othersInVersion(product, version).length > 0,
    );
    expect(listed).toEqual([]);
  });

  it.each([
    ['Compatible with PHP under 8.3', 'php'],
    ['Works with Node.js from 18', 'nodejs'],
  ])('keeps prose wrapper with bare preposition clean in version for %s', (version, product) => {
    expect(othersInVersion(product, version)).toEqual([]);
    expect(others(version)).toEqual([]);
  });

  it('keeps product-omitted preposition wrappers clean in version', () => {
    expect(othersInVersion('python', 'Compatible with before 3.12')).toEqual([]);
    expect(othersInVersion('php', 'Works with under 8.3')).toEqual([]);
  });

  it('extracts Maven XML after prose headings without leaking tags or losing separate products', () => {
    const xml =
      '<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>';
    expect(othersInVersion('log4j', `pom.xml:\n${xml}`)).toEqual([]);
    expect(othersInVersion('log4j', `pom.xml:\n<!-- logging -->\n${xml}`)).toEqual([]);
    expect(othersInVersion('log4j', `Python 3.11\n${xml}`)).toEqual(['Python 3.11']);
    expect(othersInVersion('log4j', `Python 3.11\n${xml}\nRedis 7`)).toEqual([
      'Python 3.11',
      'Redis 7',
    ]);
    expect(othersInVersion('log4j', `pom.xml:\n${xml}\nRedis 7`)).toEqual(['Redis 7']);
  });

  it('keeps prose requirement comparatives and device OS build/arch details out of unchecked items', () => {
    for (const text of [
      'Python 3.8 and better',
      'Compatible with Python 3.8 or later',
      'Works with Python 3.8+',
      'Pixel 8 Android 14; Build/UP1A.231005.007',
      'Galaxy S21 Android 13, G991BXXU7EWCA',
      'Surface Pro 9 Windows 11 Pro 23H2, 64-bit',
      'iPhone 15 iOS 17.5.1, arm64e',
    ]) {
      expect(others(text), text).toEqual([]);
    }
    for (const [product, version] of [
      ['Pixel 8', 'Android 14; Build/UP1A.231005.007'],
      ['Galaxy S21', 'Android 13, G991BXXU7EWCA'],
      ['Surface Pro 9', 'Windows 11 Pro 23H2, 64-bit'],
      ['iPhone 15', 'iOS 17.5.1, arm64e'],
    ] as const) {
      expect(othersInVersion(product, version), `${product} ${version}`).toEqual([]);
    }
    expect(others('Android 14, Build/UP1A.231005.007\nStorage Explorer 1.2')).toEqual([
      'Storage Explorer 1.2',
    ]);
    expect(othersInVersion('Surface Pro 9', 'Windows 11 Pro 23H2, Office 2019')).toEqual([
      'Office 2019',
    ]);
  });
});

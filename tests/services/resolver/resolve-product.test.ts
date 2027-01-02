/**
 * @fileoverview Tests for finding the product: identifiers, names, images, models, Java, and vendors,
 * and for what a miss names as closest.
 * @module tests/services/resolver/resolve-product.test
 */

import { describe, expect, it } from 'vitest';
import { findOthers } from '@/services/resolver/find-others.js';
import { isKnownText } from '@/services/resolver/known-words.js';
import { catalogIndex, productNamed } from '../../helpers/catalog.js';
import { outline, resolveText } from '../../helpers/resolution.js';

const cpe = (name: string) => `cpe:2.3:a:${name}:*:*:*:*:*:*:*`;

describe('an identifier that two products share', () => {
  it.each([
    ['pkg:github/ansible/ansible@v2.15.0', 'ansible-core', '2.15'],
    ['pkg:github/ansible/ansible@9.0.0', 'ansible', '9'],
    [cpe('redhat:ansible:2.15'), 'ansible-core', '2.15'],
    [cpe('redhat:ansible:9.0'), 'ansible', '9'],
    ['pkg:brew/varnish@7.4', 'vinyl-cache', '7.4'],
    ['library/varnish:7.4', 'vinyl-cache', '7.4'],
    [cpe('varnish_cache_project:varnish_cache:7.4.0'), 'vinyl-cache', '7.4'],
  ])('%s belongs to the only one with that version', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    'pkg:brew/varnish@8.0',
    'varnish:8.0',
    cpe('varnish_cache_project:varnish_cache:8.0.1'),
  ])('%s stays open when both have the version', (text) => {
    expect(outline(text)).toEqual({
      outcome: 'ambiguous_product',
      candidates: { varnish: ['8.0'], 'vinyl-cache': ['8.0'] },
    });
  });

  it.each(['pkg:github/ansible/ansible', 'pkg:github/ansible/ansible@99', cpe('redhat:ansible:*')])(
    '%s names both when the version does not tell',
    (text) => {
      expect(outline(text)).toEqual({
        outcome: 'ambiguous_product',
        candidates: { ansible: [], 'ansible-core': [] },
      });
    },
  );

  it('is settled by a version sent on its own', () => {
    expect(outline('pkg:github/ansible/ansible', '2.15')).toMatchObject({
      product: 'ansible-core',
      cycle: '2.15',
    });
  });
});

describe('CPEs', () => {
  it.each([
    [cpe('oracle:jdk:1.8.0:update_381'), 'oracle-jdk', '8'],
    ['cpe:/a:oracle:jdk:1.8.0:update_381', 'oracle-jdk', '8'],
    ['cpe:2.3:o:microsoft:windows_xp:-:sp3:*:*:*:*:*:*', 'windows', '5-sp3'],
    ['cpe:2.3:o:microsoft:windows_server_2012:r2:*:*:*:*:*:x64:*', 'windows-server', '2012-r2'],
    [cpe('microsoft:sql_server:2016:sp3'), 'mssqlserver', '13.0-sp3'],
  ])('%s is %s %s', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('take a version from the other field when they have none', () => {
    expect(outline(cpe('postgresql:postgresql:*'), '14.12')).toMatchObject({ cycle: '14' });
  });

  it.each([
    ['cpe:2.3:o:apple:mac_os_x:10.15.7:*:*:*:*:*:*:*', 'macos', '10.15'],
    ['cpe:2.3:o:apple:watchos:10.2:*:*:*:*:*:*:*', 'watchos', '10'],
    ['cpe:/o:redhat:enterprise_linux_server:7.0', 'rhel', '7'],
    [cpe('microsoft:.net_core:3.1'), 'dotnet', '3.1'],
    [cpe('nginx:nginx:1.18.0'), 'nginx', '1.18'],
    ['cpe:2.3:o:suse:linux_enterprise_server:15:sp4:*:*:*:*:*:*', 'sles', '15.4'],
  ])('%s, a name of NVD that the source lacks, is %s %s', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    'cpe:2.3:o:apple:mac_os_x_server:10.6.8:*:*:*:*:*:*:*',
    'cpe:2.3:o:redhat:enterprise_linux_server_aus:7.6:*:*:*:*:*:*:*',
  ])('%s has support dates of its own, so it stays a miss', (text) => {
    expect(outline(text).outcome).toBe('product_not_found');
  });

  it('of Office for a Mac never lead to a Windows release', () => {
    const office = (system: string, version: string) =>
      `cpe:2.3:a:microsoft:office:${version}:*:*:*:*:${system}:*:*`;
    expect(outline(office('macos', '2011'))).toMatchObject({ cycle: '2011-for-mac' });
    expect(outline(office('macos', '2019')).outcome).toBe('cycle_not_found');
    expect(outline(office('mac_os_x', '*'), '2019').outcome).toBe('cycle_not_found');
    expect(outline(office('windows', '2019'))).toMatchObject({ cycle: '2019' });
  });

  it('of another vendor only suggest the product', () => {
    expect(outline(cpe('acme:nginx:1.24'))).toEqual({
      outcome: 'product_not_found',
      closest: ['nginx'],
    });
  });
});

describe('purls', () => {
  it('keep what related records are read from', () => {
    const found = resolveText('pkg:deb/debian/postgresql-15@15.5-0+deb12u1?distro=Debian-12#sub');
    expect(found).toMatchObject({
      outcome: 'matched',
      version: '15.5-0+deb12u1',
      source: {
        kind: 'purl',
        base: 'pkg:deb/debian/postgresql-15',
        type: 'deb',
        distro: 'debian-12',
      },
    });
  });

  it.each([
    ['PKG:NPM/REACT-DOM@18.2.0', 'react', '18'],
    ['pkg:npm/@angular/core@17.0.1', 'angular', '17'],
    ['pkg:deb/debian/redis@5%3A7.0.15-1~deb12u1', 'redis', '7.0'],
  ])('%s is %s %s', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each(['ansible-core', 'Ansible_Core', 'ansible.core', 'ansible-_.core'])(
    'of PyPI are one package in every spelling PyPI takes for the same: %s',
    (name) => {
      expect(outline(`pkg:pypi/${name}@2.17.6`)).toMatchObject({
        outcome: 'matched',
        product: 'ansible-core',
        cycle: '2.17',
      });
    },
  );

  it.each([
    'pkg:pypi/ansiblecore@2.17.6',
    'pkg:npm/react_dom@18.2.0',
    'pkg:maven/org.apache.kafka/kafka-2.13@4.1.0',
    'pkg:maven/org-apache-kafka/kafka-clients@4.1.0',
  ])('of other names are another package: %s', (text) => {
    expect(outline(text).outcome).toBe('product_not_found');
  });

  it('of a language registry only suggest a product of that name', () => {
    expect(outline('pkg:npm/openssl@1.0.0')).toEqual({
      outcome: 'product_not_found',
      closest: ['openssl'],
    });
  });

  it('of Docker are read as images', () => {
    expect(resolveText('pkg:docker/library/node@20-alpine').outcome).toBe('matched');
    expect(resolveText('pkg:docker/library/node@20-alpine')).toMatchObject({
      source: { kind: 'image', tag: '20-alpine' },
    });
    expect(outline('pkg:docker/nginx@sha256:ab12')).toMatchObject({ outcome: 'version_needed' });
  });
});

describe('purls of OCI images', () => {
  const nginx = (rest: string) => `pkg:oci/nginx${rest}`;
  const location = 'repository_url=docker.io%2Flibrary%2Fnginx';

  it.each([
    nginx(`@sha256%3Aab12?${location}&tag=1.24`),
    nginx('@sha256:ab12?tag=1.24-alpine'),
    nginx('?tag=1.24'),
  ])('%s has its version in the tag', (text) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product: 'nginx', cycle: '1.24' });
  });

  it('keep the tag as the source, since it can name the system beneath', () => {
    expect(resolveText(nginx('@sha256:ab12?tag=1.24-bookworm'))).toMatchObject({
      source: { kind: 'image', tag: '1.24-bookworm' },
    });
  });

  it.each([nginx('@1.25?tag=1.24'), nginx('@1.25')])('%s has its own version', (text) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle: '1.25' });
  });

  it.each([
    nginx('@sha256:ab12'),
    nginx('@sha256:ab12?tag='),
    nginx('@sha256:ab12?tag=latest'),
    nginx('@sha256:ab12?tag=1.24%20x'),
  ])('%s says no version', (text) => {
    expect(outline(text)).toEqual({ outcome: 'version_needed', product: 'nginx' });
  });

  it('of an unknown namespace stay a miss', () => {
    const text = 'pkg:oci/vault@sha256:ab12?repository_url=ghcr.io/acme/vault&tag=1.2';
    expect(outline(text).outcome).toBe('product_not_found');
  });
});

describe('a package as npm and Homebrew print it', () => {
  it.each([
    ['node@20.11.0', 'nodejs', '20'],
    ['node@v20.11.0', 'nodejs', '20'],
    ['node@18', 'nodejs', '18'],
    ['vue@2.7.14', 'vue', '2.7'],
    ['react@18.2.0', 'react', '18'],
    ['electron@28.0.0', 'electron', '28'],
    ['angular@1.8.3', 'angularjs', '1.8'],
    ['angular@1.5.8', 'angularjs', '1.5'],
    ['postgresql@14', 'postgresql', '14'],
    ['python@3.9', 'python', '3.9'],
    ['redis@6.2', 'redis', '6.2'],
    ['php@8.2', 'php', '8.2'],
    ['mysql@8.0', 'mysql', '8.0'],
    ['next@13.4.1', 'nextjs', '13'],
    ['@angular/core@15.2.0', 'angular', '15'],
  ])('%s is a release', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('resolves coarse Homebrew formulas like openssl@3 across their minor cycles', () => {
    expect(outline('openssl@3')).toMatchObject({ outcome: 'ambiguous_cycle', product: 'openssl' });
  });

  it.each([
    ['mongodb@7.3.0', 'mongodb'],
    ['mongodb@8.0.0', 'mongodb'],
    ['redis@5.0.1', 'redis'],
    ['couchbase@4.2.0', 'couchbase-server'],
    ['gitlab@1.0.0', 'gitlab'],
    ['consul@1.2.0', 'consul'],
    ['elasticsearch@16.7.0', 'elasticsearch'],
    ['mysql@2.18.1', 'mysql'],
    ['postgres@3.4.5', 'postgresql'],
  ])('unlisted npm client %s misses and suggests %s', (text, closest) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [closest] });
  });

  it.each(['@angular/fire@7', 'claude-3-5-sonnet@20240620', 'lodash@4.17.21', 'acme/vue@2.7.14'])(
    '%s is a miss',
    (text) => {
      expect(outline(text).outcome).toBe('product_not_found');
    },
  );

  it('leaves the digest of an image alone', () => {
    expect(outline('nginx@sha256:abc123')).toMatchObject({
      outcome: 'version_needed',
      product: 'nginx',
    });
  });
});

describe('Repology prefix:name identifiers', () => {
  it.each([
    ['python:django', '3.2.25', 'django', '3.2'],
    ['Python:Django', '3.2.25', 'django', '3.2'],
    ['php:symfony', '7.4.1', 'symfony', '7.4'],
    ['go:gorilla-mux', '1.8.1', 'gorilla', '1'],
    ['ruby:rails', '7.1.0', 'rails', '7.1'],
    ['node:grunt', '1.6.1', 'grunt', '1.6'],
    ['php:laravel-framework', '11.0', 'laravel', '11'],
    ['js:express', '4.18.2', 'express', '4'],
    ['fonts:fontawesome', '6.5.0', 'font-awesome', '6'],
  ])('%s with %s resolves to %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('without a version asks for one on the Repology product', () => {
    expect(outline('python:django')).toEqual({ outcome: 'version_needed', product: 'django' });
  });

  it('keeps image reading for uncataloged prefix:name and standard image tags', () => {
    expect(outline('python:flask', '3.0.0')).toMatchObject({
      outcome: 'matched',
      product: 'python',
      cycle: '3.0',
    });
    expect(outline('python:alpine', '3.12')).toMatchObject({
      outcome: 'matched',
      product: 'python',
      cycle: '3.12',
    });
    expect(outline('node:lts-alpine', '20.11.0')).toMatchObject({
      outcome: 'matched',
      product: 'nodejs',
      cycle: '20',
    });
    expect(outline('php:apache', '8.2')).toMatchObject({
      outcome: 'matched',
      product: 'php',
      cycle: '8.2',
    });
    for (const [image, expected] of [
      ['maven:eclipse-temurin', { outcome: 'version_needed', product: 'apache-maven' }],
      ['wordpress:php8.2', { outcome: 'version_needed', product: 'wordpress' }],
      ['mysql:oracle', { outcome: 'version_needed', product: 'mysql' }],
      ['openjdk:oraclelinux8', { outcome: 'ambiguous_product' }],
      ['tomcat:jdk21-temurin', { outcome: 'version_needed', product: 'tomcat' }],
      ['golang:tip', { outcome: 'version_needed', product: 'go' }],
      ['traefik:ramequin', { outcome: 'version_needed', product: 'traefik' }],
      ['python:myapp', { outcome: 'version_needed', product: 'python' }],
    ] as const) {
      expect(outline(image), image).toMatchObject(expected);
    }
  });

  it.each([
    ['graalvm', 'graalvm-ce'],
    ['sonarqube', 'sonarqube-community'],
    ['varnish', 'varnish'],
  ])('bare Repology name %s keeps its single index.names product %s', (text, product) => {
    expect(outline(text)).toEqual({ outcome: 'version_needed', product });
  });
});

describe('images', () => {
  it.each([
    ['payments/vault:1.2.3', 'hashicorp-vault'],
    ['acme/express:1.2.3', 'express'],
    ['ghcr.io/someone/nginx:1.25', 'nginx'],
  ])('%s is a miss that names %s', (image, closest) => {
    expect(outline(image)).toEqual({ outcome: 'product_not_found', closest: [closest] });
  });

  it('are found behind a registry with a port, and with a digest', () => {
    const image = 'registry.example.com:5000/mirror/nginx:1.24@sha256:ab12';
    expect(outline(image)).toMatchObject({ product: 'nginx', cycle: '1.24' });
  });

  it.each([
    ['mcr.microsoft.com/windows/servercore:ltsc2022', 'windows-server-core', '2022'],
    ['mcr.microsoft.com/dotnet/framework/aspnet:4.8-windowsservercore-ltsc2019', 'dotnetfx', '4.8'],
    ['debian:bullseye-slim', 'debian', '11'],
  ])('%s is %s %s', (image, product, cycle) => {
    expect(outline(image)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['registry.access.redhat.com/ubi9/ubi-minimal:9.4', '9'],
    ['registry.access.redhat.com/ubi9/ubi-minimal', '9'],
    ['registry.access.redhat.com/ubi8/ubi:8.10-1052', '8'],
    ['registry.access.redhat.com/ubi8:latest', '8'],
    ['registry.access.redhat.com/ubi10/ubi-micro', '10'],
    ['registry.redhat.io/ubi9/ubi-init:9.4', '9'],
    ['registry.redhat.io/ubi9-minimal@sha256:ab12', '9'],
    ['redhat/ubi8', '8'],
    ['redhat/ubi9-micro:9.4-15', '9'],
    ['docker.io/redhat/ubi10-init:latest', '10'],
    ['pkg:docker/redhat/ubi8@8.10', '8'],
    ['pkg:oci/ubi-minimal@sha256:ab12?repository_url=registry.access.redhat.com/ubi9&tag=9.4', '9'],
  ])('%s is a base image of RHEL %s', (image, cycle) => {
    expect(outline(image)).toMatchObject({ outcome: 'matched', product: 'rhel', cycle });
  });

  it.each([
    'registry.access.redhat.com/ubi8/nodejs-18:1-71',
    'registry.redhat.io/ubi9/openjdk-17:1.18',
    'acme/ubi9:1.0',
    'registry.example.com/ubi9/ubi-minimal:9.4',
  ])('%s is not a base image of RHEL itself', (image) => {
    expect(outline(image)).toMatchObject({ outcome: 'product_not_found' });
  });

  it.each([
    ['public.ecr.aws/lambda/python:3.9', 'python3.9'],
    ['public.ecr.aws/lambda/python:3.12-arm64', 'python3.12'],
    ['public.ecr.aws/lambda/python:3.9.2024.01.05.16-x86_64', 'python3.9'],
    ['public.ecr.aws/lambda/nodejs:18', 'nodejs18.x'],
    ['public.ecr.aws/lambda/nodejs:18.2024.01.05.16', 'nodejs18.x'],
    ['public.ecr.aws/lambda/java:17', 'java17'],
    ['public.ecr.aws/lambda/java:8', 'java8'],
    ['public.ecr.aws/lambda/java:8.al2', 'java8.al2'],
    ['public.ecr.aws/lambda/java:8.al2-x86_64', 'java8.al2'],
    ['public.ecr.aws/lambda/dotnet:8', 'dotnet8'],
    ['public.ecr.aws/lambda/dotnet:core3.1', 'dotnetcore3.1'],
    ['public.ecr.aws/lambda/dotnet:5.0', 'dotnet5.0'],
    ['public.ecr.aws/lambda/ruby:3.3', 'ruby3.3'],
    ['public.ecr.aws/lambda/go:1', 'go1.x'],
    ['public.ecr.aws/lambda/provided:al2023', 'provided.al2023'],
    ['public.ecr.aws/lambda/provided:al2.2024.01.05.16', 'provided.al2'],
    ['amazon/aws-lambda-python:3.9', 'python3.9'],
    ['docker.io/amazon/aws-lambda-nodejs:18', 'nodejs18.x'],
  ])('%s is the Lambda runtime %s', (image, cycle) => {
    expect(outline(image)).toMatchObject({ outcome: 'matched', product: 'aws-lambda', cycle });
  });

  it('of a Lambda runtime need a tag that says which', () => {
    const python = 'public.ecr.aws/lambda/python';
    for (const image of [python, `${python}:latest`, 'public.ecr.aws/lambda/nodejs:latest']) {
      expect(outline(image), image).toEqual({ outcome: 'version_needed', product: 'aws-lambda' });
    }
    expect(outline(python, '3.9')).toMatchObject({ outcome: 'matched', cycle: 'python3.9' });
    expect(outline(`${python}:3.5`)).toMatchObject({
      outcome: 'cycle_not_found',
      product: 'aws-lambda',
    });
  });

  it.each(['public.ecr.aws/lambda/acme:3.9', 'public.ecr.aws/acme/lambda/python:3.9'])(
    '%s is no image of Lambda',
    (image) => {
      expect(outline(image).outcome).toBe('product_not_found');
    },
  );

  it('are told from a server banner', () => {
    expect(resolveText('nginx/1.22.1')).toMatchObject({ source: { kind: 'text' } });
  });
});

describe('a cycle whose name holds the name of another product', () => {
  it.each([
    ['AWS Lambda dotnet8', 'aws-lambda', 'dotnet8'],
    ['lambda dotnetcore3.1', 'aws-lambda', 'dotnetcore3.1'],
    ['github-actions-runner-images ubuntu-slim', 'github-actions-runner-images', 'ubuntu-slim'],
  ])('%s is found', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle, by: 'name' });
  });

  it('is a miss when there is no such name', () => {
    expect(outline('AWS Lambda ubuntu').outcome).toBe('product_not_found');
    // The words still say that a .NET runtime of Lambda is meant.
    expect(outline('AWS Lambda dotnet4')).toMatchObject({
      outcome: 'cycle_not_found',
      product: 'aws-lambda',
    });
  });
});

describe('names of other products', () => {
  it.each([
    ['MySQL Workbench 8.0', 'mysql'],
    ['HAProxy Enterprise 2.8', 'haproxy'],
    ['HAProxy 2.8 Enterprise', 'haproxy'],
    ['.NET Standard 2.0', 'dotnet'],
    ['macOS Server 5.12', 'macos'],
    ['Windows RT 8.1', 'windows'],
    ['Windows 10 Mobile', 'windows'],
  ])('%s is a miss that names %s', (text, closest) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [closest] });
  });

  it.each([
    ['MongoDB Enterprise 6.0', 'mongodb', '6.0'],
    ['SQL Server 2019 Enterprise', 'mssqlserver', '15.0'],
    ['Confluence Data Center 8.5', 'confluence', '8.5'],
  ])('%s is only an edition', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['HAProxy', '2.8 Enterprise', 'haproxy'],
    ['HAProxy 2.8', 'Enterprise', 'haproxy'],
    ['Redis', '7.2 Enterprise', 'redis'],
    ['Windows', '10 Mobile', 'windows'],
    ['macOS', 'Server 5.12', 'macos'],
  ])('split-field separate product %s + %s misses and suggests %s', (product, version, closest) => {
    expect(outline(product, version)).toEqual({ outcome: 'product_not_found', closest: [closest] });
  });

  it('keeps valid split-field enterprise editions intact', () => {
    expect(outline('SQL Server', '2019 Enterprise')).toMatchObject({
      outcome: 'matched',
      product: 'mssqlserver',
      cycle: '15.0',
    });
    expect(outline('Windows', '10 Enterprise')).toMatchObject({
      outcome: 'ambiguous_cycle',
      product: 'windows',
    });
  });

  it('name every product a text mentions', () => {
    expect(outline('Python Django 3.2').closest).toEqual(['python', 'django']);
  });
});

describe('edition words in version output', () => {
  it.each([
    [
      'httpd',
      'Server version: Apache/2.4.37 (Red Hat Enterprise Linux)',
      'apache-http-server',
      '2.4',
    ],
    [
      'apache-http-server',
      'Server version: Apache/2.4.37 (SUSE Linux Enterprise Server)',
      'apache-http-server',
      '2.4',
    ],
    ['postgresql', '14.9 (Red Hat Enterprise Linux 8.8)', 'postgresql', '14'],
    ['postgresql', 'psql (17.2, server 12.17 (Red Hat Enterprise Linux 8.8))', 'postgresql', '12'],
    ['postgresql 14.9 (RedHat Enterprise Linux)', undefined, 'postgresql', '14'],
    ['HAProxy 2.8 (Red Hat® Enterprise Linux®)', undefined, 'haproxy', '2.8'],
    ['nginx 1.24.0 (SUSE Enterprise Server)', undefined, 'nginx', '1.24'],
    ['nginx', '1.24.0 (SUSE Linux Enterprise)', 'nginx', '1.24'],
    ['nginx 1.24.0 (SUSE Linux Enterprise Desktop)', undefined, 'nginx', '1.24'],
    ['macOS', '14.1 (SUSE Linux Enterprise Server)', 'macos', '14'],
    ['macOS', '14.1 (Red Hat Enterprise Linux Server)', 'macos', '14'],
    ['Redis', '7.2 (SUSE Linux Enterprise Micro)', 'redis', '7.2'],
    [
      'mattermost',
      'Version: 7.8.0\nBuild Number: 7.8.0\nBuild Enterprise Ready: true',
      'mattermost',
      '7.8',
    ],
    [
      'mattermost',
      'Version: 7.8.0 (RED HAT ENTERPRISE LINUX)\nBuild Enterprise Ready: false',
      'mattermost',
      '7.8',
    ],
    ['Exchange Server', '2016 Enterprise', 'msexchange', '2016'],
    ['Exchange Server Enterprise Edition 2016', undefined, 'msexchange', '2016'],
    ['Exchange Standard 2019', undefined, 'msexchange', '2019'],
  ])('recognizes %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    '2.8 Enterprise (Red Hat Enterprise Linux)',
    '2.8 (SUSE Linux Enterprise Server) Enterprise',
    '2.8\nEdition: Enterprise',
    '2.8\nBuild Enterprise Ready: false\nEdition: Enterprise',
    '2.8 Enterprise Linux',
    '2.8 (SUSE Linux) Enterprise',
    '2.8 (SUSE Linux) Enterprise Edition',
    '2.8 Red Hat Enterprise Edition',
    '2.8 Build Enterprise',
  ])('keeps a distinct HAProxy Enterprise signal in %s', (version) => {
    expect(outline('HAProxy', version)).toEqual({
      outcome: 'product_not_found',
      closest: ['haproxy'],
    });
  });

  it('keeps the server version ahead of the client version', () => {
    expect(
      outline('postgresql', 'psql (17.2 (Red Hat Enterprise Linux), server 12.17)'),
    ).toMatchObject({
      outcome: 'matched',
      product: 'postgresql',
      cycle: '12',
    });
  });

  it('keeps macOS Server separate even beside a distribution label', () => {
    expect(outline('macOS', 'Server 5.12 (SUSE Linux Enterprise Server)')).toMatchObject({
      outcome: 'product_not_found',
    });
  });

  it('keeps an edition outside a parenthesized system name in one field', () => {
    expect(outline('HAProxy 2.8 (SUSE Linux) Enterprise').outcome).toBe('product_not_found');
  });
});

describe('separate-lifecycle components (VSTO Runtime)', () => {
  it.each([
    ['Microsoft Visual Studio 2010 Tools for Office Runtime (x64)', undefined],
    ['Microsoft Visual Studio 2010 Tools for Office Runtime (x86)', undefined],
    ['Visual Studio 2010 Tools for Office Runtime', undefined],
    ['Microsoft Visual Studio 2010 Tools for Office Runtime Language Pack (x64) - DEU', undefined],
    ['Visual Studio Tools for Office Runtime', undefined],
    ['Microsoft Visual Studio', '2010 Tools for Office Runtime (x64)'],
    ['Microsoft Visual Studio 2010', 'Tools for Office Runtime (x64)'],
  ])('%s %s misses with separateLifecycle pointing to Microsoft Office', (product, version) => {
    const found = resolveText(product, version);
    expect(found).toEqual({
      outcome: 'product_not_found',
      closest: [],
      separateLifecycle: { follows: 'Microsoft Office' },
    });
  });

  it.each([
    ['Microsoft SQL Server 2012 Native Client', 'mssqlserver'],
    ['Microsoft SQL Server 2008 Setup Support Files', 'mssqlserver'],
    ['Microsoft SQL Server 2014 Management Objects', 'mssqlserver'],
    ['Office 2010 Primary Interop Assemblies', 'office'],
    ['Microsoft Visual Studio 2010 Shell (Isolated)', 'visual-studio'],
    ['Microsoft SQL Server 2016 LocalDB', 'mssqlserver'],
    ['Visual Studio 2019 Build Tools', 'visual-studio'],
    ['Visual Studio 2019 (x64)', 'visual-studio'],
    ['Visual Studio 2022 (64-bit)', 'visual-studio'],
  ])('keeps parts serviced with their release: %s', (text, product) => {
    const found = outline(text);
    expect(found.product).toBe(product);
    expect(found.outcome).not.toBe('product_not_found');
  });
});

describe('installed-program names, TrueNAS SCALE, and Oracle Java SE', () => {
  it.each([
    ['Mozilla Firefox (x64 en-US)', '115.0', 'firefox', '115'],
    ['Mozilla Firefox ESR (x64 en-US)', '115.0', 'firefox', '115'],
    ['Mozilla Firefox (x86 de)', '128.0', 'firefox', '128'],
    ['Mozilla Firefox (arm64 fr-FR)', '128.0', 'firefox', '128'],
    ['Microsoft .NET Runtime - 6.0.25 (x64)', undefined, 'dotnet', '6'],
    ['Microsoft .NET Runtime - 6.0.25 (x64 en-US)', undefined, 'dotnet', '6'],
    ['Microsoft .NET Core Runtime - 3.1.32 (x64)', undefined, 'dotnet', '3.1'],
    ['Microsoft .NET SDK 8.0.100 (x64)', undefined, 'dotnet', '8'],
    ['Microsoft .NET Core SDK 3.1.426 (x64)', undefined, 'dotnet', '3.1'],
    ['Microsoft .NET Host FX Resolver - 8.0.0 (x64)', undefined, 'dotnet', '8'],
    ['Microsoft .NET Host - 8.0.0 (x64)', undefined, 'dotnet', '8'],
    ['Microsoft ASP.NET Core Runtime - 8.0.0 (x64)', undefined, 'dotnet', '8'],
    ['Microsoft Windows Desktop Runtime - 6.0.36 (x64)', undefined, 'dotnet', '6'],
    ['Microsoft ASP.NET Core 6.0.36 - Shared Framework (x64)', undefined, 'dotnet', '6'],
    ['Eclipse Temurin JDK with Hotspot 11.0.21+9 (x64)', undefined, 'eclipse-temurin', '11'],
    ['Eclipse Temurin JRE with Hotspot 17.0.9+9 (x64)', undefined, 'eclipse-temurin', '17'],
    ['Eclipse Temurin JDK 17', undefined, 'eclipse-temurin', '17'],
    ['Eclipse Temurin JRE 17', undefined, 'eclipse-temurin', '17'],
    ['TrueNAS SCALE 24.10', undefined, 'truenas', '24.10'],
    ['TrueNAS-SCALE-23.10.1', undefined, 'truenas', '23.10'],
    ['Oracle Java SE 8', undefined, 'oracle-jdk', '8'],
    ['Oracle Java SE Development Kit 17', undefined, 'oracle-jdk', '17'],
    ['Oracle Java SE Development Kit 17 (x64 en-US)', undefined, 'oracle-jdk', '17'],
    ['Oracle Java SE Runtime Environment 8', undefined, 'oracle-jdk', '8'],
    ['Oracle Java Development Kit 17', undefined, 'oracle-jdk', '17'],
  ])('%s (%s) resolves to %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('emits no leftover notice on Eclipse Temurin with Hotspot', () => {
    const index = catalogIndex();
    for (const text of [
      'Eclipse Temurin JDK with Hotspot 11.0.21+9 (x64)',
      'Eclipse Temurin JDK with Hotspot 11.0.21 (x64)',
      'Eclipse Temurin JRE with Hotspot 17.0.9+9 (x64)',
    ]) {
      const found = resolveText(text);
      expect(found.outcome, text).toBe('matched');
      expect(findOthers(index, text, found), text).toEqual([]);
    }
  });

  it.each([
    'TrueNAS CORE 13.0',
    'Mozilla Thunderbird (x64 en-US)',
    'Microsoft SQL Server Management Studio - 18.12.1',
    'Microsoft .NET Standard Targeting Pack - 2.1.0 (x64)',
  ])('negative control %s stays a miss', (text) => {
    expect(outline(text).outcome).toBe('product_not_found');
  });

  it('keeps generic Java and Java SE ambiguous across vendors', () => {
    expect(outline('Java 8 Update 391').outcome).toBe('ambiguous_product');
    expect(outline('Java SE 8').outcome).toBe('ambiguous_product');
  });

  it('accepts arch+locale groups in isKnownText without admitting bare two-letter tokens', () => {
    const firefox = productNamed('firefox');
    expect(isKnownText('ESR (x64 en-US)', [firefox])).toBe(true);
    expect(isKnownText('ESR (x86 de)', [firefox])).toBe(true);
    expect(isKnownText('ESR (arm64 fr-FR)', [firefox])).toBe(true);
    expect(isKnownText('(de)', [firefox])).toBe(false);
    expect(isKnownText('de', [firefox])).toBe(false);
  });
});

describe('a list whose first product has no version', () => {
  it.each([
    ['nginx, Redis 6', 'nginx'],
    ['nginx and redis', 'nginx'],
    ['Redis\nnginx 1.18', 'redis'],
    ['Windows Server; SQL Server 2019', 'windows-server'],
  ])('is read as that product: %j', (text, product) => {
    expect(outline(text)).toMatchObject({ outcome: 'version_needed', product });
  });

  it('is read as a whole when the second names the same product', () => {
    expect(outline('esxi, VMware ESXi 7.0.3')).toMatchObject({ product: 'esxi', cycle: '7.0' });
  });

  it('takes a version sent on its own for it', () => {
    expect(outline('nginx, redis', '1.18')).toMatchObject({ product: 'nginx', cycle: '1.18' });
  });

  it.each(['nginx, zqxj 6', 'nginx zqxj, redis 6', 'zqxj, nginx 1.18'])(
    'is no list of products when one of the first two is unknown: %s',
    (text) => {
      expect(outline(text).outcome).toBe('product_not_found');
    },
  );
});

describe('a list that was read wrong as a whole', () => {
  it.each([
    ['MySQL 5.7, MySQL 8.0', 'mysql', '5.7'],
    ['nginx 1.24, nginx 1.18', 'nginx', '1.24'],
    ['Exchange 2016 CU23, Exchange 2019 CU12', 'msexchange', '2016'],
    ['MySQL 5.7, Redis 6, MySQL 8.0', 'mysql', '5.7'],
    ['Galaxy S21, Galaxy S21 Ultra', 'samsung-mobile', 'galaxy-s21-5g'],
    ['Galaxy S21, Galaxy A52', 'samsung-mobile', 'galaxy-s21-5g'],
    ['iPhone 12, iPhone 13', 'iphone', '12'],
    ['1. CentOS 7\n2. Apache 2.4', 'centos', '7'],
  ])('%j is read as its first entry', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['Galaxy S21, Ultra', 'galaxy-s21-ultra-5g'],
    ['Galaxy S21, FE', 'galaxy-s21-fe-5g'],
    ['iPhone 12, mini', '12-mini'],
    ['iPhone 12, mini, blue', '12-mini'],
    ['MySQL 5.7, upgraded to MySQL 8.0', '8.0'],
  ])('%s is one entry, which its last words belong to', (text, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each(['Office 2016, Mac', 'iPhone 12, mini, Ultra'])('%s stays a miss', (text) => {
    expect(outline(text).outcome).toBe('cycle_not_found');
  });

  it('takes the version from its own field when there is one', () => {
    expect(outline('MySQL 5.7, MySQL 8.0', '8.0.33')).toMatchObject({
      outcome: 'matched',
      cycle: '8.0',
    });
  });
});

describe('a name that ends in a number', () => {
  it.each(['BIND 9 Exporter 0.7', 'BIND 9 tools 9.18', 'ISC BIND 9 Exporter 9.18'])(
    'is not cut short to read that number as the version: %s',
    (text) => {
      expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: ['bind-9'] });
    },
  );

  it.each(['SQLite 3 installed', 'SQLite 3 database', 'SQLite 3 (Ubuntu)'])(
    'is the version when no other follows: %s',
    (text) => {
      expect(outline(text)).toMatchObject({ outcome: 'matched', product: 'sqlite', cycle: '3' });
    },
  );

  it.each(['BIND 9 9.18.24', 'ISC BIND 9 v9.18.24', 'BIND 9 (9.18.24)'])(
    'has its version behind it: %s',
    (text) => {
      expect(outline(text)).toMatchObject({ outcome: 'matched', product: 'bind-9', cycle: '9.18' });
    },
  );
});

describe('"SQL" and "Server" beside a year', () => {
  it.each([
    ['SQL 2019', undefined, 'mssqlserver', '15.0'],
    ['SQL 2022 Standard', undefined, 'mssqlserver', '16.0'],
    ['Microsoft SQL 2019', undefined, 'mssqlserver', '15.0'],
    ['SQL 2016 SP3', undefined, 'mssqlserver', '13.0-sp3'],
    ['SQL', '2019', 'mssqlserver', '15.0'],
    ['Server 2022 Datacenter', undefined, 'windows-server', '2022'],
    ['Server 2016', undefined, 'windows-server', '2016'],
    ['Server 2012 R2', undefined, 'windows-server', '2012-r2'],
    ['Microsoft Server 2019', undefined, 'windows-server', '2019'],
    ['Server Standard 2019', undefined, 'windows-server', '2019'],
    ['server', '2022', 'windows-server', '2022'],
    ['Server 2016 Standard', undefined, 'windows-server', '2016'],
    ['Server 2019 LTSC (1809)', undefined, 'windows-server', '2019'],
    ['Server', '2019 (Build 17763.5329)', 'windows-server', '2019'],
    ['SQL', '2019 (15.0.4316.3) CU17', 'mssqlserver', '15.0'],
    ['SQL 2019 Developer Edition (x64)', undefined, 'mssqlserver', '15.0'],
    ['SQL 2017 Web', undefined, 'mssqlserver', '14.0'],
    ['SQL 2019 Std', undefined, 'mssqlserver', '15.0'],
    ['Server 2019 Std', undefined, 'windows-server', '2019'],
    ['Server 2019 VM', undefined, 'windows-server', '2019'],
    ['SQL 2008R2SP3', undefined, 'mssqlserver', '10.50-sp3'],
    ['SQL', 'Server 2019 for billing', 'mssqlserver', '15.0'],
  ])('%s %s is %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['Server', 'Dell PowerEdge R740, purchased 2019', 'windows-server'],
    ['Server', 'nginx 2019', 'windows-server'],
    ['Server', 'Debian 2019', 'windows-server'],
    ['Server', '2019-01', 'windows-server'],
    ['server 2022-01-01', undefined, 'windows-server'],
    ['Server 2019 rack 4', undefined, 'windows-server'],
    ['Server 2012 Enterprise', undefined, 'windows-server'],
    ['Server for NFS 2019', undefined, 'windows-server'],
    ['SQL', 'Oracle 2019', 'mssqlserver'],
    ['SQL 2019 dump of MySQL', undefined, 'mssqlserver'],
    ['SQL', '2019 14.0.1000.169', 'mssqlserver'],
    ['SQL 2025 Web', undefined, 'mssqlserver'],
    ['SQL Workbench 2019', undefined, 'mssqlserver'],
  ])('and a word nothing explains is a miss that names it: %s %s', (text, version, closest) => {
    const found = outline(text, version);
    expect(found.outcome).toBe('product_not_found');
    expect(found.closest).toContain(closest);
  });

  it.each(['SQL Express 2014', 'SQL Server Express 2014', 'SQL Server 2014 Express'])(
    '%s is every service pack of SQL Server 2014',
    (text) => {
      const found = outline(text);
      expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: 'mssqlserver' });
      expect(found.cycles?.toSorted()).toEqual(['12.0', '12.0-sp1', '12.0-sp2', '12.0-sp3']);
    },
  );

  it.each([
    ['SQL', undefined],
    ['Server', undefined],
    ['SQL Server', 'server'],
    ['SQL 15', undefined],
    ['SQL 15.0', undefined],
    ['SQL', '15.0.4316.3'],
    ['SQL 2023', undefined],
    ['SQL Workbench 2019', undefined],
    ['SQL Server Management Studio 2019', undefined],
    ['Server 5', undefined],
    ['Server 2004', undefined],
    ['Server 2011', undefined],
    ['Server 23H2', undefined],
    ['Minecraft Server 2019', undefined],
    ['Server for NFS 2019', undefined],
  ])('%s %s is no match', (text, version) => {
    expect(outline(text, version)).not.toHaveProperty('cycle');
    if (text !== 'SQL Server') expect(outline(text, version).outcome).toBe('product_not_found');
  });
});

describe('names in command output and package names', () => {
  it.each([
    ['rustc 1.75.0 (82e1608df 2023-12-21)', undefined, 'rust', '1.75'],
    ['rustc 1.77.0-nightly (3f28fe133 2024-01-12)', undefined, 'rust', '1.77'],
    ['amzn2023', undefined, 'amazon-linux', '2023'],
    ['UBI 9', undefined, 'rhel', '9'],
    ['SQL2016SP3', undefined, 'mssqlserver', '13.0-sp3'],
    ['amzn2', undefined, 'amazon-linux', '2'],
    ['linux-image-5.15.0-91-generic', undefined, 'linux', '5.15'],
    ['linux-image-6.1.0-17-amd64', undefined, 'linux', '6.1'],
    ['linux-image-unsigned-6.5.0-14-generic', undefined, 'linux', '6.5'],
    ['linux-headers-5.15.0-91-generic', undefined, 'linux', '5.15'],
    ['vmlinuz-5.15.0-91-generic', undefined, 'linux', '5.15'],
  ])('%s is %s %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    'linux-firmware-20230919',
    'linux-tools-common',
    'pkg:deb/debian/postgresql-15-postgis-3@3.3',
  ])('%s is not the software itself', (text) => {
    expect(outline(text)).not.toHaveProperty('cycle');
  });
});

describe('Java', () => {
  const runtime = (line: string) => `openjdk version "17.0.9" 2023-10-17 ${line}`;

  it.each([
    ['OpenJDK Runtime Environment Temurin-17.0.9+9 (build 17.0.9+9)', 'eclipse-temurin'],
    ['OpenJDK Runtime Environment Corretto-17.0.9.8.1 (build 17.0.9+8-LTS)', 'amazon-corretto'],
    ['OpenJDK Runtime Environment Zulu17.46+19-CA (build 17.0.9+8-LTS)', 'azul-zulu'],
    [
      'OpenJDK Runtime Environment Microsoft-8526870 (build 17.0.9+8-LTS)',
      'microsoft-build-of-openjdk',
    ],
    ['OpenJDK Runtime Environment (Red_Hat-17.0.9.0.9-1)', 'redhat-build-of-openjdk'],
    ['Java(TM) SE Runtime Environment (build 17.0.9+11-LTS-201)', 'oracle-jdk'],
    ['Java(TM) SE Runtime Environment Oracle GraalVM 17.0.9+11.1', 'oracle-graalvm'],
  ])('%s names its vendor', (line, product) => {
    expect(outline('java', runtime(line))).toMatchObject({ product, cycle: '17' });
  });

  it.each([
    ['no vendor', 'OpenJDK Runtime Environment (build 17.0.9+9-post-Ubuntu-0ubuntu122.04)'],
    ['two vendors', 'Temurin-17.0.9+9 Corretto-17.0.9.8.1'],
    ["IBM's own build", 'Java(TM) SE Runtime Environment (build 8.0.8.0 - pxa6480sr8fp10)'],
  ])('stays open with %s', (_, line) => {
    expect(outline('java', runtime(line)).outcome).toBe('ambiguous_product');
  });

  it('lists the vendors that have the version, each with its own cycle', () => {
    const { candidates = {} } = outline('Java 8');
    expect(Object.keys(candidates)).toHaveLength(8);
    expect(new Set(Object.values(candidates).flat())).toEqual(new Set(['8']));
  });
});

describe('vendors and brands', () => {
  it('several products of a vendor with the version are candidates', () => {
    expect(outline('Proxmox 7').candidates).toEqual({
      'proxmox-mail-gateway': ['7'],
      'proxmox-ve': ['7'],
    });
  });

  it('a single one is only suggested', () => {
    expect(outline('Adobe 2021')).toEqual({
      outcome: 'product_not_found',
      closest: ['coldfusion'],
    });
  });

  it('none with the version leaves the products of a small vendor to pick from', () => {
    const { candidates, outcome } = outline('Proxmox 99');
    expect(outcome).toBe('ambiguous_product');
    expect(Object.keys(candidates ?? {}).toSorted()).toEqual([
      'proxmox-backup-server',
      'proxmox-datacenter-manager',
      'proxmox-mail-gateway',
      'proxmox-ve',
    ]);
    // Microsoft has too many for a choice between them to help.
    expect(outline('Microsoft 99')).toEqual({ outcome: 'product_not_found', closest: [] });
  });

  it('a model is found across brands, and the fewest unsaid words win', () => {
    expect(outline('Galaxy S7')).toMatchObject({ product: 'samsung-mobile', cycle: 'galaxy-s7' });
    expect(outline('Nexus 5X')).toMatchObject({
      product: 'google-nexus',
      cycle: '5x',
      by: 'model',
    });
  });

  it.each(['Ultra', 'Note 10', 'S21 Ultra'])('"%s" without a brand is a miss', (text) => {
    expect(outline(text).outcome).toBe('product_not_found');
  });

  it('a cloud platform ID that names many products suggests three', () => {
    const { closest = [] } = outline('anthropic.claude nginx redis debian ubuntu');
    expect(closest).toEqual(['claude', 'nginx', 'redis']);
  });

  it.each(['claude-3-5-sonnet@20240620', 'anthropic.claude-3-haiku-20240307-v1:0'])(
    '%s is a cloud platform ID, so Claude is only the closest',
    (id) => {
      expect(outline(id)).toEqual({ outcome: 'product_not_found', closest: ['claude'] });
    },
  );
});

describe('Apple hardware identifiers', () => {
  it.each<[string, string | undefined, string, string]>([
    ['iPhone11,2', undefined, 'iphone', 'iphone'],
    ['iPhone14,5', undefined, 'iphone', 'iphone'],
    ['iPhone10,6', undefined, 'iphone', 'iphone'],
    ['iphone11,2', undefined, 'iphone', 'iphone'],
    ['iPhone', 'iPhone11,2', 'iphone', 'iphone'],
    ['iPad11,3', undefined, 'ipad', 'ipad'],
    ['Watch6,1', undefined, 'apple-watch', 'watch'],
    ['macOS', 'Mac14,2', 'macos', 'mac'],
  ])(
    '%s (%s) returns cycle_not_found with hardwareId on %s',
    (product, version, expectedProduct, family) => {
      const found = resolveText(product, version);
      expect(found).toMatchObject({
        outcome: 'cycle_not_found',
        product: { name: expectedProduct },
        nearest: [],
        hardwareId: { family },
      });
    },
  );

  it.each<[string, string]>([
    ['Mac14,2', 'mac'],
    ['Mac13,1', 'mac'],
    ['Mac15,3', 'mac'],
    ['MAC14,2', 'mac'],
    ['MacBook10,1', 'mac'],
    ['MacBookAir10,1', 'mac'],
    ['MacBookPro18,1', 'mac'],
    ['MacPro7,1', 'mac'],
    ['Macmini9,1', 'mac'],
    ['iMac21,1', 'mac'],
    ['iMacPro1,1', 'mac'],
    ['iPod9,1', 'ipod'],
    ['AppleTV14,1', 'appletv'],
    ['AudioAccessory5,1', 'audioaccessory'],
    ['RealityDevice14,1', 'realitydevice'],
  ])('%s returns product_not_found with hardwareId (%s) and no closest', (text, family) => {
    const found = resolveText(text);
    expect(found).toMatchObject({
      outcome: 'product_not_found',
      closest: [],
      hardwareId: { family, token: text },
    });
  });
});

describe('CentOS Linux and CentOS Stream identity', () => {
  it('pins CentOS Linux negative controls and image source retention for Stream images', () => {
    for (const [text, cycle] of [
      ['centos:7', '7'],
      ['centos:centos7.9.2009', '7'],
      ['CentOS Linux release 8.5.2111', '8'],
      ['CentOS 7 AppStream', '7'],
      ['CentOS 8 AppStream nodejs:18 module stream', '8'],
      ['centos 8', '8'],
      ['centos8', '8'],
      ['CentOS-8', '8'],
      ['CentOS Linux 8', '8'],
      ['CentOS 7', '7'],
      ['centos7', '7'],
      ['CentOS 8 downstream', '8'],
      ['CentOS 8 upstream', '8'],
    ] as const) {
      expect(outline(text), text).toMatchObject({ outcome: 'matched', product: 'centos', cycle });
    }
    for (const [text, cycle, tag] of [
      ['centos-stream:9', '9', '9'],
      ['FROM quay.io/centos/centos:8-stream', '8', '8-stream'],
      ['centos:stream8', '8', 'stream8'],
      ['quay.io/centos/centos:stream10-minimal', '10', 'stream10-minimal'],
    ] as const) {
      expect(resolveText(text), text).toMatchObject({
        outcome: 'matched',
        product: { name: 'centos-stream' },
        cycle: { name: cycle },
        source: { kind: 'image', tag },
      });
    }
  });

  it.each<[string, string | undefined, string]>([
    ['centos8-stream', undefined, '8'],
    ['CentOS-8-Stream', undefined, '8'],
    ['CentOS 8 (Stream)', undefined, '8'],
    ['centos9-stream', undefined, '9'],
    ['centos10-stream', undefined, '10'],
    ['centos-stream8', undefined, '8'],
    ['centos-stream9', undefined, '9'],
    ['centos-stream10', undefined, '10'],
    ['centos-stream-9', undefined, '9'],
    ['centos_stream_8', undefined, '8'],
    ['centos_8_stream', undefined, '8'],
    ['centos8stream', undefined, '8'],
    ['CentOS Linux 8 Stream', undefined, '8'],
    ['CentOS Linux 8 (Stream)', undefined, '8'],
    ['CentOS 8 (Stream) x86_64', undefined, '8'],
    ['CentOS 8.5 Stream', undefined, '8'],
    ['CentOS 8 Stream.', undefined, '8'],
    ['CentOS 9 Stream.', undefined, '9'],
    ['CentOS 8 Stream!', undefined, '8'],
    ['CentOS 8 Stream?', undefined, '8'],
    ['(CentOS 8 Stream)', undefined, '8'],
    ['"CentOS 8 Stream"', undefined, '8'],
    ["'CentOS 8 Stream'", undefined, '8'],
    ['CentOS 8 (Stream).', undefined, '8'],
    ['centos8-stream.', undefined, '8'],
    ['centos', '8 (Stream)', '8'],
    ['centos', '9 (Stream)', '9'],
    ['centos', 'centos8-stream', '8'],
    ['centos', 'CentOS-8-Stream', '8'],
    ['centos', 'centos-stream-9', '9'],
  ])('resolves CentOS Stream spelling %s %j to centos-stream %s', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({
      outcome: 'matched',
      product: 'centos-stream',
      cycle,
    });
  });

  it.each<[string, string, string]>([
    ['centos:8_stream', '8', '8_stream'],
    ['centos:stream_9', '9', 'stream_9'],
    ['centos:centos8-stream', '8', 'centos8-stream'],
  ])(
    'resolves CentOS Stream image tag %s to centos-stream %s with image source',
    (image, cycle, tag) => {
      expect(resolveText(image)).toMatchObject({
        outcome: 'matched',
        product: { name: 'centos-stream' },
        cycle: { name: cycle },
        source: { kind: 'image', tag },
      });
    },
  );
});

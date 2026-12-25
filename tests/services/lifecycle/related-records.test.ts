/**
 * @fileoverview Tests for the other systems an input gives evidence of. A record needs evidence in the
 * text: a distribution named without any would turn an upstream build into a backported one.
 * @module tests/services/lifecycle/related-records.test
 */

import { describe, expect, it } from 'vitest';
import { outlineRelated, relatedTo } from '../../helpers/lifecycle.js';
import { resolveText } from '../../helpers/resolution.js';

/** Related records by name. */
function related(product: string, version?: string): string[] {
  return outlineRelated(relatedTo(product, version));
}

describe('a release tag in the package version', () => {
  it.each([
    ['nginx', '1.22.1-9+deb12u1', 'debian 12'],
    ['openssl', '1.1.1w-0+deb11u1', 'debian 11'],
    ['php', '8.2.7-1~deb12u1', 'debian 12'],
    ['postgresql', '14.10-0ubuntu0.22.04.1', 'ubuntu 22.04'],
    ['mariadb', '10.6.16-MariaDB-0ubuntu0.22.04.1', 'ubuntu 22.04'],
    ['docker', '24.0.5-0ubuntu1~22.04.1', 'ubuntu 22.04'],
    ['nginx', '1.24.0-1~22.04.3', 'ubuntu 22.04'],
    ['php', '8.3.6-1.fc40', 'fedora 40'],
    ['nginx', '1.22.1-1.amzn2.0.1', 'amazon-linux 2'],
    ['nginx', '1.24.0-1.amzn2023.0.2', 'amazon-linux 2023'],
    ['linux', '5.15.0-200.131.27.el8uek.x86_64', 'oracle-linux 8'],
    // A version without a dot is still the version, not the start of the name.
    ['redis', '7-1+deb12u1', 'debian 12'],
    ['postgresql', '16-1.fc40', 'fedora 40'],
  ])('names the distribution release: %s %s', (product, version, distribution) => {
    expect(related(product, version)).toEqual([`packaged_by ${distribution}`]);
  });

  it.each([
    ['nginx', '1.20.1-14.el9', 'rhel 9'],
    ['nginx', '1.20.1-14.el9_2.1', 'rhel 9'],
    ['openssl', '1.0.2k-26.el7_9', 'rhel 7'],
    ['openssl', '1.1.1k-12.el8_9.x86_64', 'rhel 8'],
    ['nginx', '1.20.1-1.module+el8.8.0+20359+9bf3a4d1', 'rhel 8'],
  ])('reads .el as RHEL and says who else uses it: %s %s', (product, version, distribution) => {
    const records = relatedTo(product, version);
    expect(outlineRelated(records)).toEqual([`packaged_by ${distribution}`]);
    for (const rebuild of [
      'CentOS,',
      'CentOS Stream',
      'AlmaLinux',
      'Rocky Linux',
      'Oracle Linux',
      'EPEL',
    ]) {
      expect(records[0]?.note).toContain(rebuild);
    }
  });

  it.each([
    ['nginx 1.20.1-14.el9 on Rocky Linux 9', 'rocky-linux 9'],
    ['nginx 1.20.1-14.el9 on AlmaLinux 9', 'almalinux 9'],
    ['openssl 1.0.2k-26.el7_9 on CentOS 7', 'centos 7'],
    ['openssl 1.1.1k-12.el8_9 on Oracle Linux 8', 'oracle-linux 8'],
  ])('takes the rebuild of RHEL the text names instead: %s', (text, distribution) => {
    const records = relatedTo(text);
    expect(outlineRelated(records)).toEqual([`packaged_by ${distribution}`]);
    expect(records[0]).not.toHaveProperty('note');
  });

  it.each([
    ['apache-http-server', '2.4.6-97.el7.centos.5', 'centos 7'],
    ['nginx', '1.20.1-14.el9.alma.1', 'almalinux 9'],
    ['nginx', '1.20.1-14.el9_2.1.alma.1', 'almalinux 9'],
    ['apache-http-server', '2.4.57-11.el9_4.rocky.0.1', 'rocky-linux 9'],
    ['redis', '6.2.7-1.module_el8.7.0+3354+fa9dc1ce.alma.1', 'almalinux 8'],
  ])('takes the rebuild of RHEL the tag names: %s %s', (product, version, distribution) => {
    const records = relatedTo(product, version);
    expect(outlineRelated(records)).toEqual([`packaged_by ${distribution}`]);
    expect(records[0]).not.toHaveProperty('note');
  });

  it('adds no note about RHEL rebuilds to another distribution', () => {
    expect(relatedTo('nginx', '1.22.1-9+deb12u1')[0]).not.toHaveProperty('note');
    expect(relatedTo('linux', '5.15.0-200.131.27.el8uek.x86_64')[0]).not.toHaveProperty('note');
  });

  it('is found in one field as well as in two', () => {
    expect(related('nginx 1.22.1-9+deb12u1')).toEqual(['packaged_by debian 12']);
    expect(related('nginx/1.22.1-9+deb12u1')).toEqual(['packaged_by debian 12']);
    expect(related('redis 7-1.el9')).toEqual(['packaged_by rhel 9']);
  });

  it('names the distribution alone when the tag gives a release the catalog lacks', () => {
    expect(related('nginx', '1.99.1-9+deb99u1')).toEqual(['packaged_by debian']);
  });

  it('keeps the release from an earlier tag when a distribution suffix also follows', () => {
    expect(
      related('BIND 9.18.28-1~deb12u2-Debian (Extended Support Version) <id:9761c56>'),
    ).toEqual(['packaged_by debian 12']);
    expect(related('BIND 9.18.30-0ubuntu0.24.04.1-Ubuntu (Extended Support Version)')).toEqual([
      'packaged_by ubuntu 24.04',
    ]);
  });
});

describe('evidence of a distribution without its release', () => {
  it.each([
    ['nginx', '1.18.0-6ubuntu14.4', 'ubuntu'],
    ['nginx', '1-2ubuntu3', 'ubuntu'],
    ['openssl', '3.0.2-0ubuntu1.15', 'ubuntu'],
    ['nginx/1.18.0 (Ubuntu)', undefined, 'ubuntu'],
    ['Apache/2.4.57 (Debian)', undefined, 'debian'],
    ['BIND 9.16.1-Ubuntu (Stable Release) <id:d497c32>', undefined, 'ubuntu'],
    ['BIND', '9.16.1-Ubuntu (Stable Release) <id:d497c32>', 'ubuntu'],
    ['BIND 9.18.24-Debian (Extended Support Version)', undefined, 'debian'],
    ['BIND', '9.18.24-Debian (Extended Support Version)', 'debian'],
    ['linux', '5.15.0-91-generic', 'ubuntu'],
    ['linux', '5.15.0-1051-aws', 'ubuntu'],
    ['linux', '6.1.0-17-amd64', 'debian'],
    ['linux', '6.1.0-17-cloud-amd64', 'debian'],
    ['linux', '6.5.11-7-pve', 'proxmox-ve'],
    ['linux-image-5.15.0-91-generic', undefined, 'ubuntu'],
    ['linux-image-6.1.0-17-amd64', undefined, 'debian'],
    ['pkg:apk/alpine/nginx@1.24.0-r6', undefined, 'alpine-linux'],
  ])('%s %s', (product, version, distribution) => {
    const records = relatedTo(product, version);
    expect(outlineRelated(records)).toEqual([`packaged_by ${distribution}`]);
    expect(records[0]).not.toHaveProperty('note');
  });

  it.each([
    ['BIND 9.16.23-RH (Extended Support Version) <id:fde3b1f>', undefined],
    ['BIND', '9.16.23-RH (Extended Support Version) <id:fde3b1f>'],
  ])('reads -RH as RHEL with the rebuild note: %s %s', (product, version) => {
    const records = relatedTo(product, version);
    expect(outlineRelated(records)).toEqual(['packaged_by rhel']);
    expect(records[0]?.note).toContain('Rocky Linux');
    expect(records[0]?.note).toContain('EPEL');
  });

  it('replaces -RH with a RHEL-family host without the rebuild note', () => {
    const records = relatedTo('BIND 9.16.23-RH on Rocky Linux 9');
    expect(outlineRelated(records)).toEqual(['packaged_by rocky-linux 9']);
    expect(records[0]).not.toHaveProperty('note');
  });

  it('takes the release from a host that is the same distribution', () => {
    expect(related('nginx 1.18.0-6ubuntu14.4 on Ubuntu 20.04')).toEqual([
      'packaged_by ubuntu 20.04',
    ]);
    expect(related('Linux 5.15.0-91-generic on Ubuntu 22.04')).toEqual([
      'packaged_by ubuntu 22.04',
    ]);
    expect(related('BIND 9.16.1-Ubuntu on Ubuntu 20.04')).toEqual(['packaged_by ubuntu 20.04']);
  });

  it('stands beside a host that is another system', () => {
    expect(related('nginx 1.18.0-6ubuntu14.4 on Debian 11')).toEqual([
      'packaged_by ubuntu',
      'installed_on debian 11',
    ]);
    expect(related('BIND 9.16.1-Ubuntu on Debian 11')).toEqual([
      'packaged_by ubuntu',
      'installed_on debian 11',
    ]);
  });

  it('prefers the release in a tag to that of the host', () => {
    expect(related('nginx 1.22.1-9+deb12u1 on Debian 11')).toEqual(['packaged_by debian 12']);
  });
});

describe('the distro qualifier of a package URL', () => {
  it.each([
    ['pkg:deb/debian/nginx@1.22.1-9?distro=debian-12', 'debian 12'],
    ['pkg:deb/debian/nginx@1.22.1-9?distro=bookworm', 'debian 12'],
    ['pkg:deb/ubuntu/nginx@1.18.0-6?distro=ubuntu-22.04', 'ubuntu 22.04'],
    ['pkg:deb/ubuntu/nginx@1.18.0-6ubuntu14.4?distro=jammy', 'ubuntu 22.04'],
    ['pkg:deb/ubuntu/nginx@1.18.0-6?arch=amd64&distro=jammy', 'ubuntu 22.04'],
    ['pkg:rpm/redhat/nginx@1.20.1-14?distro=rhel-9.2', 'rhel 9'],
    ['pkg:rpm/centos/nginx@1.20.1-14?distro=centos-7', 'centos 7'],
    ['pkg:rpm/amzn/nginx@1.22.1-1?distro=amzn-2', 'amazon-linux 2'],
    ['pkg:apk/alpine/nginx@1.24.0-r6?distro=alpine-3.18.4', 'alpine-linux 3.18'],
  ])('%s', (purl, distribution) => {
    expect(related(purl)).toEqual([`packaged_by ${distribution}`]);
  });

  it('wins over the tag in the version', () => {
    expect(related('pkg:rpm/centos/nginx@1.20.1-14.el7?distro=centos-7')).toEqual([
      'packaged_by centos 7',
    ]);
  });
});

describe('what is no evidence of a distribution', () => {
  it.each([
    ['a plain version', 'nginx', '1.24.0'],
    ["PostgreSQL's own package", 'PostgreSQL 13.14 (Debian 13.14-1.pgdg110+1)', undefined],
    ["PostgreSQL's own package", 'postgresql', '14.10-1.pgdg22.04+1'],
    ["Docker's own package", 'docker-ce', '24.0.7-1.el9'],
    ["Docker's own package", 'docker-ce-24.0.7-1.el9.x86_64', undefined],
    ["nginx's own package", 'nginx', '1.26.0-1.el9.ngx'],
    ["MongoDB's own package", 'mongodb', 'mongodb-org-server-7.0.4-1.el9'],
    ["a third party's package", 'php', '8.1.27-1.el9.remi'],
    ["a third party's package", 'nodejs', '20.10.0-1nodesource.el9'],
    [
      "PostgreSQL's own package",
      'pkg:deb/ubuntu/postgresql@14.10-1.pgdg110%2B1?distro=debian-11',
      undefined,
    ],
    [
      'the compiler in a banner',
      'PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit',
      undefined,
    ],
    [
      'the compiler in a banner',
      'PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Ubuntu 11.4.0-1ubuntu1~22.04) 11.4.0',
      undefined,
    ],
    [
      'the compiler in a banner',
      'Python 3.11.2 (main, Mar 13 2023, 12:18:29) [GCC 12.2.0]',
      undefined,
    ],
    ['a library named after the version', 'nginx', '1.24.0 built with OpenSSL 3.0.11-1~deb12u2'],
    ['-r5 without an apk purl', 'nginx', '1.24.0-r5'],
    ['-r5 without an apk purl', 'pkg:generic/nginx@1.24.0-r5', undefined],
    ['a kernel suffix on other software', 'nginx', '1.24.0-17-amd64'],
    ['a kernel suffix on other software', 'postgresql', '14.5.0-91-generic'],
    ['a kernel suffix on other software', 'nginx', '1.24.0-7-pve'],
    ['a kernel from kernel.org', 'linux', '6.6.166'],
    ['a parenthesized word that is no distribution', 'Apache/2.4.57 (Unix)', undefined],
    ['a parenthesized word that is no distribution', 'nginx/1.24.0 (Windows)', undefined],
    ['a hyphenated suffix inside a parenthesized comment', 'nginx', '1.24.0 (custom-rh)'],
    ['a Red Hat middleware build suffix', 'quarkus', '3.2.12.Final-redhat-00001'],
    ['a SUSE build suffix without a specific product', 'nginx', '1.24.0-suse'],
    ['the package of a system itself', 'debian', '11.8-1+deb11u1'],
    ['the package of a system itself', 'ubuntu', '22.04.3-0ubuntu0.22.04.1'],
    ['the package of a system itself', 'rhel', '9.4-RH'],
  ])('%s: %s %s', (_, product, version) => {
    expect(resolveText(product, version)).toHaveProperty('product');
    expect(related(product, version)).toEqual([]);
  });
});

describe('the system a text names', () => {
  it.each([
    ['OpenSSL 1.1.1k on RHEL 8.10', 'rhel 8'],
    ['nginx on Ubuntu 20.04', 'ubuntu 20.04'],
    ['nginx on Ubuntu', 'ubuntu'],
    ['nginx 1.24 on Windows Server 2019', 'windows-server 2019'],
    ['MacBook running Big Sur', 'macos 11'],
  ])('is where the software is installed: %s', (text, host) => {
    expect(related(text)).toEqual([`installed_on ${host}`]);
  });

  it('goes with a product the catalog lacks', () => {
    expect(resolveText('Frobnicator 3 on Debian 11').outcome).toBe('product_not_found');
    expect(related('Frobnicator 3 on Debian 11')).toEqual(['installed_on debian 11']);
  });

  it('goes with a text that names several products', () => {
    expect(resolveText('Java 17 on Debian 12').outcome).toBe('ambiguous_product');
    expect(related('Java 17 on Debian 12')).toEqual(['installed_on debian 12']);
  });
});

describe('a miss', () => {
  it('still says which distribution built the package', () => {
    expect(resolveText('linux', '4.18.0-513.el8.x86_64').outcome).toBe('cycle_not_found');
    expect(related('linux', '4.18.0-513.el8.x86_64')).toEqual(['packaged_by rhel 8']);
  });
});

describe('the system under an image', () => {
  it.each([
    ['node:alpine3.18', 'alpine-linux 3.18'],
    ['postgres:16-alpine3.19', 'alpine-linux 3.19'],
    ['python:3.12-slim-bookworm', 'debian 12'],
    ['postgres:14-bullseye', 'debian 11'],
    ['eclipse-temurin:17-jre-jammy', 'ubuntu 22.04'],
    ['eclipse-temurin:17-ubi9-minimal', 'rhel 9'],
    ['mysql:8.0-oraclelinux9', 'oracle-linux 9'],
    ['amazoncorretto:17-al2023', 'amazon-linux 2023'],
    ['acme.example.com/library/postgres:14-debian-11', 'debian 11'],
    ['mcr.microsoft.com/mssql/server:2019-CU18-ubuntu-20.04', 'ubuntu 20.04'],
    ['mcr.microsoft.com/dotnet/aspnet:8.0-windowsservercore-ltsc2022', 'windows-server-core 2022'],
    ['mcr.microsoft.com/dotnet/runtime:8.0-nanoserver-ltsc2022', 'windows-nano-server 2022'],
  ])('comes from the tag of %s', (image, system) => {
    expect(resolveText(image)).toMatchObject({ source: { kind: 'image' } });
    expect(related(image)).toEqual([`base_image ${system}`]);
  });

  it.each(['redis:7-alpine', 'node:lts-alpine', 'nginx:alpine'])(
    'has no release when the tag says only alpine: %s',
    (image) => {
      expect(related(image)).toEqual(['base_image alpine-linux']);
    },
  );

  it('is read from an image package URL', () => {
    expect(related('pkg:docker/library/postgres@14-bullseye')).toEqual(['base_image debian 11']);
  });

  it.each([
    ['a tag that names none', 'nginx:1.30'],
    ['no tag', 'nginx'],
    ['a number that is no system', 'postgres:14-22.04_beta'],
    ['a word that only begins like one', 'node:20-alpinist'],
    ['an image of a system', 'debian:bookworm'],
    ['an image of a system', 'ubuntu:jammy'],
    ['an image of a system', 'alpine:3.18'],
    ['an image of a system', 'registry.access.redhat.com/ubi9/ubi-minimal:9.4'],
    ['the runtime of a service', 'public.ecr.aws/lambda/python:3.9'],
  ])('is not made up for %s: %s', (_, image) => {
    expect(resolveText(image)).toHaveProperty('product');
    expect(related(image)).toEqual([]);
  });

  it('is not read from a text that is no image', () => {
    expect(related('nginx', '1.24.0-alpine3.18')).toEqual([]);
  });

  it('keeps image tags as base_image rather than packaged_by', () => {
    expect(related('postgres:14-ubuntu')).toEqual(['base_image ubuntu']);
    expect(related('postgres:14-debian-11')).toEqual(['base_image debian 11']);
    expect(related('node:20-alpine')).toEqual(['base_image alpine-linux']);
  });
});

describe('the newest system a device runs', () => {
  it.each([
    ['iPhone 12', 'ios 27'],
    ['iPhone 5s', 'ios 12'],
    ['iPad mini 5', 'ipados 26'],
    ['Apple Watch Series 12', 'watchos 27'],
    ['Apple Watch Series 3', 'watchos 8'],
  ])('is the last number of its list: %s', (device, system) => {
    expect(related(device)).toEqual([`runs_os ${system}`]);
  });

  it.each([
    ['ipad', '4', 'ios 10'],
    ['ipad', '3', 'ios 9'],
  ])('is an iOS release for an iPad from before iPadOS: %s %s', (product, version, system) => {
    expect(related(product, version)).toEqual([`runs_os ${system}`]);
  });

  it('is absent while the device is not settled', () => {
    expect(resolveText('iPhone SE').outcome).toBe('ambiguous_cycle');
    expect(related('iPhone SE')).toEqual([]);
  });

  it('is absent for a device whose systems the source does not list', () => {
    expect(resolveText('Pixel 6 Pro').outcome).toBe('matched');
    expect(related('Pixel 6 Pro')).toEqual([]);
  });
});

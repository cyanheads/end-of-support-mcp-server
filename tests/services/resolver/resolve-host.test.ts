/**
 * @fileoverview Tests for the system a text says the software runs on, which must never lend its
 * version to the software.
 * @module tests/services/resolver/resolve-host.test
 */

import { describe, expect, it } from 'vitest';
import { outline } from '../../helpers/resolution.js';

describe('a system named in the text', () => {
  it.each([
    ['OpenSSL 1.1.1k on RHEL 8.10', '1.1.1', 'rhel 8'],
    ['PHP 8.1 under Debian 11', '8.1', 'debian 11'],
    ['nginx 1.24 on Windows Server 2019', '1.24', 'windows-server 2019'],
    ['Python 3.9 on Windows 10', '3.9', 'windows'],
    ['MySQL 8.0 on Windows', '8.0', 'windows'],
    ['Apache 2.4.6 CentOS 7', '2.4', 'centos 7'],
  ])('%s', (text, cycle, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle, host });
  });

  it.each([
    ['nginx on Ubuntu 20.04', 'ubuntu 20.04'],
    ['nginx on Ubuntu', 'ubuntu'],
    ['nginx running on the Ubuntu 20.04', 'ubuntu 20.04'],
    ['nginx installed on Debian 11', 'debian 11'],
    ['nginx from Debian 11', 'debian 11'],
    ['nginx in Alpine 3.18', 'alpine-linux 3.18'],
  ])('%s needs the version of nginx', (text, host) => {
    expect(outline(text)).toEqual({ outcome: 'version_needed', product: 'nginx', host });
  });

  it.each([
    ['nginx on Debian bookworm', 'debian 12'],
    ['nginx on Ubuntu Jammy Jellyfish', 'ubuntu 22.04'],
    ['nginx on macOS Sonoma 14.8', 'macos 14'],
    ['nginx on macOS High Sierra', 'macos 10.13'],
  ])('is found by its codename: %s', (text, host) => {
    expect(outline(text)).toEqual({ outcome: 'version_needed', product: 'nginx', host });
  });

  it.each([
    ['nginx 1.24 on Windows 11 Pro 24H2', 'windows 11-24h2-w'],
    ['nginx 1.24 on Windows 10 Home version 22H2', 'windows 10-22h2'],
    ['nginx 1.24 on Windows 11 Enterprise 23H2 (build 22631)', 'windows 11-23h2-e'],
    ['nginx 1.24 on Windows 11 Pro', 'windows'],
    ['nginx 1.24 on Windows 11 with 24 cores', 'windows'],
  ])('reads every part of a Windows release: %s', (text, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle: '1.24', host });
  });

  it.each([
    ['ThinkPad T480 running Windows 10 Home 22H2', 'windows 10-22h2'],
    ['MacBook Air 2018 on macOS Sonoma', 'macos 14'],
    ['Dell Latitude 7420 Windows 11 Pro 24H2', 'windows 11-24h2-w'],
  ])('is found beside a computer the catalog lacks: %s', (text, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'product_not_found', host });
  });

  it.each([
    ['MacBook running Big Sur', 'macos 11'],
    ['MacBook running Sonoma', 'macos 14'],
    ['iMac on High Sierra', 'macos 10.13'],
    ['MacBook Pro 2019 on Catalina', 'macos 10.15'],
    ['Mac mini running Sequoia 15.2', 'macos 15'],
    ['MacBook Air M1 Ventura', 'macos 13'],
    ['Mac mini Sequoia', 'macos 15'],
    ['Mac Studio Ventura', 'macos 13'],
    ['MacBook Pro High Sierra', 'macos 10.13'],
    ['MacBook running Sonoma14.8', 'macos 14'],
    ['MacBook Big-Sur', 'macos 11'],
  ])('is a macOS release after a Mac: %s', (text, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'product_not_found', host });
  });

  it.each([
    ['macOS', 'MacBook running Sonoma', '14'],
    ['macOS', 'Mac mini Sequoia', '15'],
    ['macOS', 'MacBook Pro 13 running Sonoma', '14'],
    ['macOS', 'iMac on High Sierra', '10.13'],
    ['iOS', 'iPhone 12 running iOS 17', '17'],
    ['Android', 'Pixel 6 running Android 14', '14'],
    ['Windows', 'ThinkPad T480 running Windows 10 Home 22H2', '10-22h2'],
  ])('is the answer when it is the product asked for: %s | %s', (text, version, cycle) => {
    const found = outline(text, version);
    expect(found).toMatchObject({ outcome: 'matched', cycle });
    expect(found).not.toHaveProperty('host');
  });

  it('is the machine beneath when the text gives a release in front of it', () => {
    expect(outline('ubuntu', '22.04 on Ubuntu 20.04')).toMatchObject({
      cycle: '22.04',
      host: 'ubuntu 20.04',
    });
    expect(outline('debian', 'Debian 10 on Debian 11')).toMatchObject({
      cycle: '10',
      host: 'debian 11',
    });
  });

  it('and a release beside the product that contradicts it leaves both open', () => {
    const { cycles, outcome } = outline('macOS 13', 'MacBook running Sonoma');
    expect(outcome).toBe('ambiguous_cycle');
    expect(cycles?.toSorted()).toEqual(['13', '14']);
  });

  it.each([
    ['nginx 1.24 on Windows 2019', 'windows-server 2019'],
    ['Exchange 2019 on Server 2022', 'windows-server 2022'],
    ['SQL 2019 on Win2k19', 'windows-server 2019'],
    ['nginx 1.24 on Windows 2012 R2', 'windows-server 2012-r2'],
    ['nginx 1.24 on Windows 2019 with 24 cores', 'windows-server 2019'],
    ['nginx 1.24 on Windows 2019, behind a proxy', 'windows-server 2019'],
  ])('may be a year of Windows Server: %s', (text, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', host });
  });

  it.each(['nginx 1.24 on Windows 2019 laptop', 'nginx 1.24 on Server 2019-01'])(
    'is not Windows Server when the year belongs to something else: %s',
    (text) => {
      expect(outline(text)).not.toHaveProperty('host');
    },
  );

  it('is read from the version field too', () => {
    expect(outline('openssl', '1.1.1k on RHEL 8.10')).toMatchObject({
      cycle: '1.1.1',
      host: 'rhel 8',
      installed: '1.1.1k',
    });
    expect(outline('nginx', 'on Ubuntu 20.04')).toMatchObject({
      outcome: 'version_needed',
      host: 'ubuntu 20.04',
    });
  });

  it.each([
    ['iPhone 12 running iOS 18', undefined, 'iphone', '12', 'ios 18'],
    ['iPhone 12 iOS 18', undefined, 'iphone', '12', 'ios 18'],
    ['iPhone 12', 'running iOS 18', 'iphone', '12', 'ios 18'],
    ['iPhone 12', 'iOS 18', 'iphone', '12', 'ios 18'],
    ['iPhone 15 Pro iOS 18.1', undefined, 'iphone', '15-pro', 'ios 18'],
    ['Galaxy S21 Android 14', undefined, 'samsung-mobile', 'galaxy-s21-5g', 'android 14'],
    ['Galaxy S21', 'Android 14', 'samsung-mobile', 'galaxy-s21-5g', 'android 14'],
    ['Pixel 6 Pro Android 14', undefined, 'pixel', '6pro', 'android 14'],
    ['Surface Pro 7 Windows 11', undefined, 'surface', 'pro-7', 'windows'],
  ])(
    'is what a device runs, with a connector or without: %s | %s',
    (text, version, product, cycle, host) => {
      expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle, host });
    },
  );

  it('identifies the installed system without borrowing its release for a device model', () => {
    expect(outline('iphone', 'iOS 17')).toEqual({
      outcome: 'version_needed',
      product: 'iphone',
      host: 'ios 17',
    });
  });

  it('goes with a miss as well', () => {
    expect(outline('Frobnicator 3 on Debian 11')).toMatchObject({
      outcome: 'product_not_found',
      host: 'debian 11',
    });
  });
});

describe('no system is reported', () => {
  it.each([
    ['for a package build', 'PostgreSQL 13.14 (Debian 13.14-1.pgdg110+1)', '13'],
    [
      'for a compiler',
      'PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14)',
      '14',
    ],
    ['after "for"', 'nginx 1.24 for Ubuntu 20.04', '1.24'],
    ['for something that is not a system', 'Redis 7.2 on Kubernetes 1.28', '7.2'],
    ['after another system', 'Debian 11 Linux 5.10', '11'],
  ])('%s', (_, text, cycle) => {
    const found = outline(text);
    expect(found).toMatchObject({ outcome: 'matched', cycle });
    expect(found).not.toHaveProperty('host');
  });

  it('for the bare version of a system beside a device, which names none', () => {
    const found = outline('iPhone 12', '18.1');
    expect(found).toMatchObject({ outcome: 'matched', cycle: '12' });
    expect(found).not.toHaveProperty('host');
  });

  it('for a device with an unrecognized system release', () => {
    expect(outline('iphone', 'iOS 999')).toEqual({
      outcome: 'cycle_not_found',
      product: 'iphone',
      nearest: [],
      elsewhere: 'ios',
    });
  });

  it('for software without a version in front of the system', () => {
    expect(outline('nginx Debian 11')).not.toHaveProperty('host');
  });

  it.each(['nginx on Debian packages', 'nginx on Windows containers'])(
    'when a word that is no codename follows its name: %s',
    (text) => {
      expect(outline(text)).not.toHaveProperty('host');
    },
  );

  it.each([
    'nginx on Sierra',
    'ThinkPad on Sonoma',
    'MacBook on loan',
    'MacBook running hot',
    'nginx 1.24 on server 5',
  ])('for a codename that is not said of a Mac, or no codename: %s', (text) => {
    expect(outline(text)).not.toHaveProperty('host');
  });

  it('when its version is not one of its releases', () => {
    expect(outline('nginx on Ubuntu 99.04')).toEqual({
      outcome: 'product_not_found',
      closest: ['nginx', 'ubuntu'],
    });
  });

  it('pins CentOS Linux host controls', () => {
    expect(outline('PostgreSQL 13 on CentOS 8')).toMatchObject({
      outcome: 'matched',
      product: 'postgresql',
      cycle: '13',
      host: 'centos 8',
    });
    expect(outline('PostgreSQL 13 on CentOS 7')).toMatchObject({
      outcome: 'matched',
      product: 'postgresql',
      cycle: '13',
      host: 'centos 7',
    });
  });

  it.each([
    ['PostgreSQL 13 on centos8-stream', 'postgresql', '13', 'centos-stream 8'],
    ['PostgreSQL 13 on CentOS-8-Stream', 'postgresql', '13', 'centos-stream 8'],
    ['PostgreSQL 13 on CentOS 8 (Stream)', 'postgresql', '13', 'centos-stream 8'],
    ['PostgreSQL 13 on centos-stream-9', 'postgresql', '13', 'centos-stream 9'],
    ['PostgreSQL 13 on centos_stream_8', 'postgresql', '13', 'centos-stream 8'],
    ['Apache 2.4.6 centos8-stream', 'apache-http-server', '2.4', 'centos-stream 8'],
    ['PostgreSQL 14 on CentOS 8 Stream.', 'postgresql', '14', 'centos-stream 8'],
    ['PostgreSQL 14 on CentOS 9 Stream!', 'postgresql', '14', 'centos-stream 9'],
    ['Apache 2.4.6 CentOS-8-Stream', 'apache-http-server', '2.4', 'centos-stream 8'],
  ])('reads CentOS Stream host in %s', (text, product, cycle, host) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle, host });
  });
});

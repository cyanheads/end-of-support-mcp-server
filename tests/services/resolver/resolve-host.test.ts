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
    ['after a device', 'iPhone 12 iOS 17', '12'],
    ['after another system', 'Debian 11 Linux 5.10', '11'],
  ])('%s', (_, text, cycle) => {
    const found = outline(text);
    expect(found).toMatchObject({ outcome: 'matched', cycle });
    expect(found).not.toHaveProperty('host');
  });

  it.each([
    ['Galaxy S21 Android 14', 'samsung-mobile', 'galaxy-s21-5g'],
    ['Pixel 6 Pro Android 14', 'pixel', '6pro'],
    ['iPhone 15 Pro iOS 18.1', 'iphone', '15-pro'],
  ])('for the device in %s, whose name does not end in a version', (text, product, cycle) => {
    const found = outline(text);
    expect(found).toMatchObject({ outcome: 'matched', product, cycle });
    expect(found).not.toHaveProperty('host');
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

  it('when its version is not one of its releases', () => {
    expect(outline('nginx on Ubuntu 99.04')).toEqual({
      outcome: 'product_not_found',
      closest: ['nginx', 'ubuntu'],
    });
  });
});

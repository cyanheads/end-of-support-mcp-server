/**
 * @fileoverview Tests for lines of `/etc/os-release`, which name a distribution inside a key and quotes.
 * @module tests/services/resolver/os-release.test
 */

import { describe, expect, it } from 'vitest';
import { outline } from '../../helpers/resolution.js';

/** The `PRETTY_NAME` each distribution ships, with the release it means. */
const PRETTY_NAMES: [prettyName: string, product: string, cycle: string][] = [
  ['AlmaLinux 9.3 (Shamrock Pampas Cat)', 'almalinux', '9'],
  ['Alpine Linux v3.18', 'alpine-linux', '3.18'],
  ['Amazon Linux 2', 'amazon-linux', '2'],
  ['Amazon Linux 2023.3.20240108', 'amazon-linux', '2023'],
  ['Amazon Linux AMI 2018.03', 'amazon-linux', '2018.03'],
  ['CentOS Linux 7 (Core)', 'centos', '7'],
  ['CentOS Stream 9', 'centos-stream', '9'],
  ['Debian GNU/Linux 10 (buster)', 'debian', '10'],
  ['Debian GNU/Linux 12 (bookworm)', 'debian', '12'],
  ['Devuan GNU/Linux 4 (chimaera)', 'devuan', '4'],
  ['EuroLinux 9.3 (Bratislava)', 'eurolinux', '9'],
  ['Fedora Linux 40 (Workstation Edition)', 'fedora', '40'],
  ['Fedora Linux 40 (Server Edition)', 'fedora', '40'],
  ['FreeBSD 13.2-RELEASE', 'freebsd', '13.2'],
  ['Linux Mint 21.2', 'linuxmint', '21.2'],
  ['Mageia 9', 'mageia', '9'],
  ['NixOS 23.11 (Tapir)', 'nixos', '23.11'],
  ['openSUSE Leap 15.5', 'opensuse', '15.5'],
  ['OpenWrt 23.05.3', 'openwrt', '23.05'],
  ['Oracle Linux Server 8.9', 'oracle-linux', '8'],
  ['Pop!_OS 22.04 LTS', 'pop-os', '22.04'],
  ['postmarketOS v23.12', 'postmarketos', '23.12'],
  ['Red Hat Enterprise Linux 8.10 (Ootpa)', 'rhel', '8'],
  ['Red Hat Enterprise Linux Server 7.9 (Maipo)', 'rhel', '7'],
  ['Rocky Linux 9.3 (Blue Onyx)', 'rocky-linux', '9'],
  ['Slackware 15.0 x86_64', 'slackware', '15.0'],
  ['SUSE Linux Enterprise Server 15 SP4', 'sles', '15.4'],
  ['SUSE Linux Micro 6.0', 'suse-linux-micro', '6.0'],
  ['Ubuntu 22.04.4 LTS', 'ubuntu', '22.04'],
];

describe('the PRETTY_NAME of a distribution', () => {
  it.each(PRETTY_NAMES)('%s is %s %s', (prettyName, product, cycle) => {
    const line = `PRETTY_NAME="${prettyName}"`;
    expect(outline(line)).toMatchObject({ outcome: 'matched', product, cycle });
    expect(outline(product, line)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each(PRETTY_NAMES)('%s sent for the kernel is a miss that names %s', (prettyName, product) => {
    expect(outline('linux', `PRETTY_NAME="${prettyName}"`)).toEqual({
      outcome: 'cycle_not_found',
      product: 'linux',
      nearest: [],
      elsewhere: product,
    });
  });

  it('of a distribution the catalog lacks is a miss', () => {
    for (const name of ['Raspbian GNU/Linux 11 (bullseye)', 'Kali GNU/Linux 2023.4']) {
      expect(outline(`PRETTY_NAME="${name}"`), name).not.toHaveProperty('cycle');
      expect(outline('linux', `PRETTY_NAME="${name}"`), name).not.toHaveProperty('cycle');
    }
  });
});

describe('other forms of the file', () => {
  const debian = { outcome: 'matched', product: 'debian', cycle: '10' };

  it.each([
    [
      'the whole file',
      'PRETTY_NAME="Debian GNU/Linux 10 (buster)"\nNAME="Debian GNU/Linux"\nVERSION_ID="10"\nVERSION="10 (buster)"\nVERSION_CODENAME=buster\nID=debian\nHOME_URL="https://www.debian.org/"',
    ],
    [
      'the keys in another order',
      'NAME="Debian GNU/Linux"\nVERSION_ID="10"\nPRETTY_NAME="Debian GNU/Linux 10 (buster)"\nID=debian',
    ],
    ['only the name and version', 'NAME="Debian GNU/Linux"\nVERSION="10 (buster)"'],
    ['only the name and version ID', "NAME='Debian GNU/Linux'\nVERSION_ID='10'"],
    ['only the IDs', 'ID=debian\nVERSION_ID="10"'],
    [
      'lsb-release',
      'DISTRIB_ID=Debian\nDISTRIB_RELEASE=10\nDISTRIB_DESCRIPTION="Debian GNU/Linux 10"',
    ],
  ])('%s', (_, text) => {
    expect(outline(text)).toMatchObject(debian);
    expect(outline('debian', text)).toMatchObject(debian);
  });

  it('takes the version from another key when the name has none', () => {
    const photon =
      'NAME="VMware Photon OS"\nVERSION="4.0"\nID=photon\nVERSION_ID=4.0\nPRETTY_NAME="VMware Photon OS/Linux"';
    expect(outline(photon)).toMatchObject({ outcome: 'matched', product: 'photon', cycle: '4.0' });
    const cos =
      'NAME="Container-Optimized OS"\nID=cos\nPRETTY_NAME="Container-Optimized OS from Google"\nVERSION_ID=109';
    expect(outline(cos)).toMatchObject({ outcome: 'matched', product: 'cos', cycle: 'cos-109' });
  });

  it('without its quotes is read up to the next key', () => {
    expect(outline('PRETTY_NAME=Debian GNU/Linux 10 (buster) ID=debian')).toMatchObject(debian);
  });

  it('sent for other software names the distribution, not the kernel', () => {
    expect(outline('nginx', 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"')).toMatchObject({
      outcome: 'cycle_not_found',
      elsewhere: 'debian',
    });
  });

  it('a single key is read as the version', () => {
    expect(outline('debian', 'VERSION="10 (buster)"')).toMatchObject(debian);
    expect(outline('ubuntu', 'VERSION_ID="22.04"')).toMatchObject({ cycle: '22.04' });
    expect(outline('rocky-linux', 'VERSION_ID=9')).toMatchObject({ cycle: '9' });
    expect(outline('ubuntu', 'VERSION_CODENAME=jammy')).toMatchObject({ cycle: '22.04' });
  });

  it('with the product versions of a vendor is still the file', () => {
    const rocky =
      'NAME="Rocky Linux"\nVERSION="9.3 (Blue Onyx)"\nID="rocky"\nROCKY_SUPPORT_PRODUCT_VERSION="9.3"\nREDHAT_SUPPORT_PRODUCT_VERSION="9.3"';
    expect(outline(rocky)).toMatchObject({
      outcome: 'matched',
      product: 'rocky-linux',
      cycle: '9',
    });
  });
});

describe('the variables of a process', () => {
  it.each([
    ['node', 'ID=5 NODE_VERSION=18.19.0', 'nodejs', '18'],
    ['node', 'ID=5 VERSION=3 NODE_VERSION=18.19.0', 'nodejs', '18'],
    ['node', 'NAME=api VERSION=20 NODE_VERSION=18.19.0', 'nodejs', '18'],
    ['python', 'NAME=venv PYTHON_VERSION=3.9.18', 'python', '3.9'],
    ['nginx', 'PATH=/usr/bin NGINX_VERSION=1.24.0 VERSION=9', 'nginx', '1.24'],
    ['nginx', 'VERSION=9\nNGINX_VERSION=1.24.0', 'nginx', '1.24'],
    ['node', 'VERSION="9"\nNODE_VERSION=18.19.0', 'nodejs', '18'],
    ['python', 'VERSION=9\nPYTHON_VERSION=3.9.18', 'python', '3.9'],
  ])('are not a distribution: %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });
});

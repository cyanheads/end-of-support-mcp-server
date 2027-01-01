/**
 * @fileoverview Product names, device OS details and labeled images across lifecycle tools.
 * @module tests/tools/resolver-inputs.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { outline } from '../helpers/resolution.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;
beforeAll(async () => {
  service = await loadSnapshotService();
});
afterAll(() => service.stop());

it.each([
  ['CentOS 8 AppStream nodejs:18 module stream', 'centos', '8'],
  ['CentOS 7 AppStream', 'centos', '7'],
  ['centos:centos7.9.2009', 'centos', '7'],
  ['CentOS Linux release 8.5.2111', 'centos', '8'],
  ['Server: 2012 R2', 'windows-server', '2012-r2'],
  ['Server: 2022', 'windows-server', '2022'],
  ['.NET 2.0', 'dotnet', '2.0'],
  ['Ansible 2.10', 'ansible', '2.10'],
  ['Varnish 6.0', 'varnish', '6.0'],
  ['SonarQube 10.7', 'sonarqube-community', '10'],
])('preserves %s', (text, product, cycle) => {
  expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
});

it.each([
  ['.NET Core 4.8', 'dotnet'],
  ['pwsh 5.1', 'powershell'],
  ['CentOS Linux 9', 'centos'],
  ['ActiveMQ Classic 2.31', 'apache-activemq'],
  ['SonarQube Community 2025.1', 'sonarqube-community'],
  ['Liquibase Community 6.0', 'liquibase'],
  ['Angular 2', 'angular'],
  ['centos:9', 'centos'],
  ['pkg:pypi/ansible@2.16', 'ansible'],
  ['cpe:2.3:a:microsoft:powershell:5.1:*:*:*:*:*:*:*', 'powershell'],
])('keeps %s bound to the original product', (text, product) => {
  expect(outline(text)).toMatchObject({ outcome: 'cycle_not_found', product });
});

it.each([
  'FROM scratch',
  'FROM build',
  `FROM \${BASE_IMAGE}`,
  'FROM internal/node:18',
  'image: private/nginx:1.24',
  'opensuse/tumbleweed',
  'private/controller:v0.16.2',
  'confluentinc/cp-kafka:7.5.0',
  'ghcr.io/fluxcd/source-controller:v1.2.0',
  '.NET Standard 2.0',
])('leaves %s unmatched', (text) => {
  expect(outline(text).outcome).toBe('product_not_found');
});

it.each([
  ['Raspberry Pi 4', 'Debian 12 aarch64', 'debian', '12'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 x64', 'windows', '11-23h2-w'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 (KB5034765)', 'windows', '11-23h2-w'],
  ['Pixel 6', 'Android 13 (TQ3A.230805.001)', 'android', '13'],
  ['Pixel 7', 'Android 14 arm64-v8a', 'android', '14'],
  ['Pixel 7', 'Android 14 armeabi-v7a', 'android', '14'],
  ['Pixel 7', 'Android 14 x86', 'android', '14'],
  ['Pixel 7', 'Android 14 x86_64', 'android', '14'],
  ['Pixel 6', 'Android 13, Build number: TQ3A.230805.001', 'android', '13'],
  ['Galaxy S21', 'Android 13, Samsung One UI 5.1', 'android', '13'],
])('recognizes OS details for %s %s', async (product, version, os, name) => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product, version }, { product: `${product} ${version}` }],
  });
  for (const row of data.results)
    expect(row.related).toContainEqual(
      expect.objectContaining({
        relation: 'installed_on',
        product: os,
        cycle: expect.objectContaining({ name }),
      }),
    );
  expect(data.notice).toBeUndefined();
  expect(text).toContain(`installed_on: \`${os}\``);
});

it.each([
  ['iPhone 12', 'iOS 14 (now 17.5)', 'iphone'],
  ['Pixel 6', 'Android 13 (TQ3A.230805.001) now 14', 'pixel'],
  ['Pixel 7', 'Android 14 arm64-v8a now 15', 'pixel'],
  ['Surface Pro 9', 'Windows 11 Pro 23H2 x64 24H2', 'surface'],
  ['Raspberry Pi 4', 'Ubuntu 20.04 now 22.04', 'raspberry-pi'],
])('reports withheld OS on %s %s', async (device, system, product) => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: `${device} running ${system}` }],
  });
  expect(data.results[0]?.product).toBe(product);
  expect(text).not.toContain('installed_on:');
  if (product === 'iphone') expect(text).toContain('runs_os: `ios`');
  expect(data.notice).toContain(system);
  expect(text).toContain('not checked');
});

it.each([
  ['.NET', '4.8', 'dotnetfx', '4.8'],
  ['.NET', '3.5', 'dotnetfx', '3.5-sp1'],
  ['PowerShell', '5.1', 'windows-powershell', '5.1'],
  ['Angular', '1.8', 'angularjs', '1.8'],
  ['CentOS', '9', 'centos-stream', '9'],
  ['Ansible', '2.16', 'ansible-core', '2.16'],
  ['SonarQube', '2025.1', 'sonarqube-server', '2025.1'],
  ['Varnish', '7.5', 'vinyl-cache', '7.5'],
  ['ActiveMQ', '2.31', 'apache-artemis', '2.31'],
  ['Liquibase', '6.0', 'liquibase-secure', '6.0'],
  ['ros', 'jazzy', 'ros-2', 'jazzy'],
])('checks the release line for %s %s', (name, version, product, cycle) => {
  for (const found of [outline(name, version), outline(`${name} ${version}`)])
    expect(found).toMatchObject({ outcome: 'matched', product, cycle });
});

it('checks only one supplied release on a shared name', () => {
  expect(outline('PowerShell 5')).toMatchObject({
    outcome: 'ambiguous_cycle',
    product: 'windows-powershell',
    cycles: ['5.1', '5.0'],
  });
  expect(outline('PowerShell', 'PSVersion 5.1.19041.1')).toMatchObject({
    product: 'windows-powershell',
    cycle: '5.1',
  });
  expect(outline('PowerShell 5.1', '7.1').product).toBe('powershell');
  expect(outline('.NET >= 4.8').product).toBe('dotnet');
  expect(outline('PowerShell', 'Core 5.1').product).not.toBe('windows-powershell');
});

it.each([
  ['centos:stream8', 'centos-stream', '8'],
  ['CentOS 8 Stream', 'centos-stream', '8'],
  ['centos:8-stream', 'centos-stream', '8'],
  ['centos:stream10-minimal', 'centos-stream', '10'],
  ['quay.io/centos/centos:stream9', 'centos-stream', '9'],
  ['pkg:docker/centos@stream8', 'centos-stream', '8'],
  ['pkg:oci/centos?tag=stream9', 'centos-stream', '9'],
  ['FROM --platform=linux/amd64 node:18-alpine AS stage2', 'nodejs', '18'],
  ['- image: postgres:13', 'postgresql', '13'],
  ['"image": "nginx:1.24"', 'nginx', '1.24'],
  ['Server: Apache/2.4.41 (Ubuntu)', 'apache-http-server', '2.4'],
  ['X-Powered-By: PHP/7.4.3', 'php', '7.4'],
  ['opensuse/leap:15.4', 'opensuse', '15.4'],
  ['mysql/mysql-server:8.0', 'mysql', '8.0'],
  ['mcr.microsoft.com/openjdk/jdk:17-ubuntu', 'microsoft-build-of-openjdk', '17'],
  ['mcr.microsoft.com/openjdk/jdk:8-azurelinux', 'eclipse-temurin', '8'],
  ...['controller', 'webhook', 'cainjector', 'acmesolver'].map(
    (part) => [`quay.io/jetstack/cert-manager-${part}:v1.12.0`, 'cert-manager', '1.12'] as const,
  ),
  ['quay.io/metallb/controller:v0.16.2', 'metallb', '0.16'],
  ['quay.io/metallb/speaker:v0.16.2', 'metallb', '0.16'],
  ['longhornio/longhorn-manager:v1.13.1', 'longhorn', '1.13'],
  ['longhornio/longhorn-engine:v1.13.1', 'longhorn', '1.13'],
  ['sonatype/nexus3:3.99.3', 'nexus', '3.99'],
  ['dependencytrack/apiserver:5.2.3', 'dependency-track', '5.2'],
  ['dependencytrack/frontend:5.2.3', 'dependency-track', '5.2'],
  ['pkg:docker/mysql/mysql-server@8.0', 'mysql', '8.0'],
  ['pkg:oci/controller?repository_url=quay.io/metallb&tag=v0.16.2', 'metallb', '0.16'],
  ['FROM quay.io/centos/centos:stream9 AS base', 'centos-stream', '9'],
] as const)('selects the product for %s', (text, product, cycle) => {
  expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
});

it('reads Stream in a separate version or host', () => {
  for (const version of [
    'CentOS Stream release 9',
    'NAME="CentOS Stream"\nVERSION="9"\nID="centos"',
    '9 Stream',
  ]) {
    expect(outline('CentOS', version)).toMatchObject({ product: 'centos-stream', cycle: '9' });
  }
  expect(outline('PostgreSQL 13 on CentOS 8 Stream')).toMatchObject({
    product: 'postgresql',
    cycle: '13',
    host: 'centos-stream 8',
  });
  expect(outline('centos:stream')).toMatchObject({
    product: 'centos-stream',
    outcome: 'version_needed',
  });
});

it('retains the image and package context through a label', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      { product: 'FROM node:18-alpine AS build' },
      { product: 'Server: Apache/2.4.41 (Ubuntu)' },
      { product: 'image: mcr.microsoft.com/openjdk/jdk:17-ubuntu' },
    ],
  });
  expect(data.results.map((r) => r.related?.[0]?.product)).toEqual([
    'alpine-linux',
    'ubuntu',
    'ubuntu',
  ]);
  expect(text).toContain('base_image: `alpine-linux`');
  expect(text).toContain('packaged_by: `ubuntu`');
  expect(outline('FROM node@sha256:ab12').outcome).toBe('version_needed');
  expect(outline('openjdk:17').outcome).toBe('ambiguous_product');
});

it('keeps independent component patches out of product comparisons', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      'dependencytrack/frontend:4.8.1',
      'pkg:docker/dependencytrack/frontend@4.8.1',
      'pkg:oci/frontend?repository_url=dependencytrack&tag=4.8.1',
      'dependencytrack/apiserver:4.8.1',
    ].map((product) => ({ product })),
  });
  expect(data.results.map((r) => r.behind_latest)).toEqual([
    'unknown',
    'unknown',
    'unknown',
    'yes',
  ]);
  expect(text).toContain('**Behind latest:** unknown');
  expect(outline('dependencytrack/frontend:1.2.0').outcome).toBe('product_not_found');
});

it.each([
  ['.NET 4.8', 'dotnetfx', '4.8'],
  ['centos:stream8', 'centos-stream', '8'],
  ['FROM opensuse/leap:15.4 AS base', 'opensuse', '15.4'],
])('agrees when browsing or scoping %s', async (product, id, cycle) => {
  const get = await callTool(getProductTool, { product });
  const list = await callTool(listExpiringTool, { products: [product, 'Debian 12'] });
  expect(get.data.product?.name).toBe(id);
  expect(get.data.cycles?.map((c) => c.name)).toContain(cycle);
  expect(list.data.scope?.[0]).toMatchObject({ products: [id], cycles: [cycle] });
  for (const reply of [get, list]) expect(reply.text).toContain(id);
});

it.each([
  ['CentOS 8', 'Stream', '8'],
  ['CentOS 9', 'CentOS Stream release 9', '9'],
  ['CentOS', 'stream-10-minimal', '10'],
])('reads the Stream qualifier across fields for %s %s', (name, version, cycle) => {
  expect(outline(name, version)).toMatchObject({ product: 'centos-stream', cycle });
});

it('keeps the host identified by release output', () => {
  expect(outline('PostgreSQL 13 on CentOS Stream release 9')).toMatchObject({
    cycle: '13',
    host: 'centos-stream 9',
  });
});

it('a repeated frontend version does not supply the API server patch', async () => {
  const { data } = await callTool(checkVersionsTool, {
    items: [{ product: 'dependencytrack/frontend:4.8.1', version: '4.8.1' }],
  });
  expect(data.results[0]).toMatchObject({
    outcome: 'matched',
    behind_latest: 'unknown',
    cycle: { name: '4.8' },
  });
});

it('does not treat a numeric image path as a server banner', () => {
  expect(outline('image: nginx/1.22.1').outcome).toBe('product_not_found');
});

it.each([', ', ' and ', '; ', '\n', ' | '])(
  'reports the withheld OS and the next item once across %j',
  async (separator) => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product: `iPhone 12 iOS 14 (now 17.5)${separator}Redis 7` }],
    });
    expect(data.results[0]).toMatchObject({ product: 'iphone', cycle: { name: '12' } });
    expect(data.results[0]?.related?.some((row) => row.relation === 'installed_on')).not.toBe(true);
    expect(data.notice).toContain('iOS 14 (now 17.5)');
    expect(data.notice?.match(/Redis 7/g)).toHaveLength(1);
    expect(text.match(/Redis 7/g)).toHaveLength(2);
  },
);

it('preserves both OS alternatives before the next inventory item', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'iPhone 12 iOS 14, 17.5, Redis 7' }],
  });
  expect(data.results[0]).toMatchObject({ product: 'iphone', cycle: { name: '12' } });
  expect(data.notice).toContain('iOS 14, 17.5');
  expect(data.notice?.match(/Redis 7/g)).toHaveLength(1);
  expect(text).not.toContain('installed_on:');
});

it('uses the running PowerShell version and leaves unrelated inventory visible', async () => {
  const version =
    'PS C:\\Windows\\System32> $PSVersionTable\n\nName                           Value\n----                           -----\nPSVersion                      5.1.19041.1\nPSEdition                      Desktop\nPSCompatibleVersions           {1.0, 2.0, 3.0, 4.0...}\nBuildVersion                   10.0.19041.1\nCLRVersion                     4.0.30319.42000\nWSManStackVersion              3.0\nPSRemotingProtocolVersion      2.3\nSerializationVersion           1.1.0.1';
  const { data, text } = await callTool(checkVersionsTool, {
    items: [{ product: 'PowerShell', version: `${version}\nRedis 7` }],
  });
  expect(data.results[0]).toMatchObject({ product: 'windows-powershell', cycle: { name: '5.1' } });
  expect(text).toContain('windows-powershell');
  expect(data.notice).toContain('Redis 7');
  expect(data.notice).not.toContain('CLRVersion');
  expect(outline('PowerShell', `${version}\nPSVersion 7.2`).product).not.toBe('windows-powershell');
});

it.each([
  ['.NET4.8', 'dotnetfx', '4.8'],
  ['PowerShell-5.1', 'windows-powershell', '5.1'],
  ['Ansible/2.16', 'ansible-core', '2.16'],
  ['CentOS9', 'centos-stream', '9'],
  ['Server: PowerShell/5.1', 'windows-powershell', '5.1'],
  ['X-Powered-By: Angular/1.8', 'angularjs', '1.8'],
  ['PowerShell: 5.1', 'windows-powershell', '5.1'],
  ['PowerShell version 5.1', 'windows-powershell', '5.1'],
  ['ros-jazzy', 'ros-2', 'jazzy'],
])('reads a shared name in %s', (name, product, cycle) => {
  expect(outline(name)).toMatchObject({ product, cycle });
});

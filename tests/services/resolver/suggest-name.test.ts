/**
 * @fileoverview Tests for the suggestion a miss carries when a name is misspelled or only a codename
 * was sent. It never turns into a match, and names the catalog lacks suggest nothing.
 * @module tests/services/resolver/suggest-name.test
 */

import { describe, expect, it } from 'vitest';
import { suggestName } from '@/services/resolver/suggest-name.js';
import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { catalogIndex, namesOf } from '../../helpers/catalog.js';
import { outline } from '../../helpers/resolution.js';

describe('a miss', () => {
  it.each([
    ['Widnows 10', 'windows'],
    ['Postgress 12', 'postgresql'],
    ['Postgress database 12', 'postgresql'],
    ['Kuberntes 1.27', 'kubernetes'],
    ['Ubunto 20.04', 'ubuntu'],
    ['SQL Sever 2019', 'mssqlserver'],
    ['SQL-Sever-2019', 'mssqlserver'],
    ['Mircosoft Windows 11', 'windows'],
    ['postgress:12', 'postgresql'],
    // A server's banner, with its version behind the slash.
    ['ngnix/1.22.1', 'nginx'],
    ['jammy', 'ubuntu'],
    ['Big Sur', 'macos'],
    ['bookworm', 'debian'],
  ])('suggests the one product %s is near to', (text, product) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [product] });
  });

  it.each([
    ...['Zoom', 'Xiaomi Redmi 9', 'lodash 4', 'Slack 4.3', 'Trello', 'Notion 3'],
    ...['Dropbox', 'Teams', 'Skype 8', 'Photoshop 2021', 'QuickBooks 2021', 'Tableau 2021.4'],
    ...['Opera', 'Safari 15', 'OpenSSH 8.2', 'Webex', 'Winzip', '7-Zip 21', 'Putty', 'Figma'],
    ...['Vim 8', 'Emacs 28', 'TypeScript 5', 'Flask 2', 'Pandas 1.5', 'Manjaro', 'Swift 5'],
    ...['Unreal Engine 4', 'Synology DSM 6', 'Chromebook', 'Dell Latitude 5400', 'asdf', 'test'],
  ])('suggests nothing for %s, which the catalog lacks', (text) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [] });
  });

  // Each is a product of its own with its own versions, whoever publishes it.
  it.each([
    ...['grafana/tempo:2.3.1', 'grafana/agent:v0.39', 'redis/redis-stack:7.2.0-v6'],
    ...['nginx/nginx-prometheus-exporter:0.11', 'rancher/k3s:v1.28.3-k3s1'],
    ...['jenkins/inbound-agent:3107', 'nvidia/cuda:11.8', 'openai/gpt-4o'],
    ...['docker.io/grafana/tempo:2.3.1', 'grafana/tempo'],
    ...['grafanna/tempo:2.3.1', 'postgress/exporter:0.15', 'postgress-exporter:0.15'],
  ])('suggests nothing for %s, whose first part is only a namespace', (text) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [] });
  });
});

/** Counts what a suggestion asks of the index: one for each lookup, and one for each entry walked. */
function countSteps(text: string): { closest: string[]; steps: number } {
  let steps = 0;
  const counted = <T extends object>(collection: T, size: number): T =>
    new Proxy(collection, {
      get(target, property) {
        const member = Reflect.get(target, property);
        if (typeof member !== 'function') return member;
        steps += property === 'get' || property === 'has' ? 1 : size;
        return member.bind(target);
      },
    });
  const index = Object.fromEntries(
    Object.entries(catalogIndex()).map(([field, value]) => {
      if (value instanceof Map || value instanceof Set) return [field, counted(value, value.size)];
      return [field, Array.isArray(value) ? counted(value, value.length) : value];
    }),
  ) as unknown as SnapshotIndex;
  return { closest: namesOf(suggestName(index, text)), steps };
}

describe('the work for a suggestion', () => {
  it.each([
    ['Postgress database 12', ['postgresql']],
    ['zqxjvkwpfg 3', []],
    ['jammy', ['ubuntu']],
    ['zqxj vkw pfgh bdnm rtls cvbn mklp qwrt psdf ghjk lzxc vbnm', []],
    ['z'.repeat(300), []],
  ])('is in proportion to the name in the text, not to the catalog: %s', (text, closest) => {
    const found = countSteps(text);
    expect(found.closest).toEqual(closest);
    // The longest name has 57 letters, and the catalog 910 names.
    expect(found.steps).toBeLessThan(150);
  });
});

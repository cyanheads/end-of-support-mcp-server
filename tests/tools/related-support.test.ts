/**
 * @fileoverview Support for the software in an image or package and its related systems.
 * @module tests/tools/related-support.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { catalogBody } from '../helpers/catalog.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;
beforeAll(async () => {
  // The fixture has no OS with an undated extension. Give two old releases opposite flags.
  const catalog = structuredClone(catalogBody());
  const debian = catalog.result.find(({ name }) => name === 'debian');
  for (const release of debian?.releases ?? []) {
    if (release.name !== '9' && release.name !== '10') continue;
    release.eoesFrom = null;
    release.isEoes = release.name === '9';
  }
  service = await loadSnapshotService(JSON.stringify(catalog));
});
afterAll(() => service.stop());

function check(...products: string[]) {
  return callTool(checkVersionsTool, { items: products.map((product) => ({ product })) });
}

it('keeps the runtime cycle and Alpine base of a preview image', async () => {
  const { data, text } = await check('mcr.microsoft.com/dotnet/aspnet:11.0.0-preview.6-alpine3.24');
  expect(data.results[0]).toMatchObject({
    cycle: { name: '11' },
    behind_latest: 'unknown',
    related: [{ relation: 'base_image', cycle: { name: '3.24' } }],
  });
  expect(text).toContain('**Behind latest:** unknown');
});

it('reports the extension of the system without implying enrollment', async () => {
  const { data, text } = await check(
    'python:3.9.25-rc.1-slim-bullseye',
    'pkg:deb/debian/postgresql-13@13.23-0%2Bdeb11u1?distro=debian-11',
    'nginx 1.18.0 on Ubuntu 20.04',
    'linux 4.18.0-513.el8',
    'nginx on Debian 7',
  );
  const systems = data.results.map((row) => row.related?.[0]);
  const debian = {
    phase: 'extended',
    label: 'ELTS',
    state: 'in_effect',
    until: '2031-06-30',
    date_status: 'published',
    days_left: 1651,
  };
  expect(systems).toMatchObject([
    { relation: 'base_image', extended: debian },
    { relation: 'packaged_by', extended: debian },
    {
      relation: 'installed_on',
      extended: { label: 'Expanded Security Maintenance', until: '2030-04-23' },
    },
    {
      extended: { state: 'upcoming', until: '2033-05-31' },
      note: expect.stringContaining('AlmaLinux'),
    },
    { extended: { state: 'over', until: '2020-06-30' } },
  ]);
  expect(data.results[0]?.behind_latest).toBe('unknown');
  for (const system of systems) expect(system?.note).toContain('bought or enrolled in');
  expect(text).toContain('extended (ELTS): in_effect, until 2031-06-30');
  expect(text).toContain('bought or enrolled in');
});

it('includes eligibility on a miss and shares the Windows note across rows', async () => {
  const { data, text } = await check(
    'Zoom on Windows 10 Home 22H2',
    'Windows 10 Home 22H2',
    'nginx on Windows 10 Home 22H2',
  );
  expect(data.results[0]).toMatchObject({
    outcome: 'product_not_found',
    related: [{ extended: { until: '2028-10-10' } }],
  });
  expect(data.results[0]?.related?.[0]).not.toHaveProperty('note');
  for (const row of data.results) expect(row.note_ids).toEqual(['product:windows']);
  expect(data.notes.map((n) => n.id)).toEqual(['product:windows']);
  expect(text).toContain('for organizations');
});

it('omits unavailable extensions', async () => {
  const { data } = await check(
    'node:22-alpine',
    'node:20.20.2-alpine3.19',
    'nginx 1.18.0 on Ubuntu 21.10',
  );
  for (const row of data.results) {
    expect(row.related).toHaveLength(1);
    expect(row.related?.[0]).not.toHaveProperty('extended');
    expect(row.related?.[0]).not.toHaveProperty('note');
  }
});

it('distinguishes undated extensions that ended from ones still in effect', async () => {
  const { data, text } = await check('nginx on Debian 9', 'nginx on Debian 10');
  expect(data.results.map((row) => row.related?.[0]?.extended)).toMatchObject([
    { state: 'over', date_status: 'ended_date_unknown', until: null, days_left: null },
    { state: 'in_effect', date_status: 'not_published', until: null, days_left: null },
  ]);
  expect(text).toContain('no date (ended_date_unknown)');
  expect(text).toContain('no date (not_published)');
});

it('distinguishes a host from a packager and an unversioned image base', async () => {
  const { data } = await check(
    'nginx 1.18.0 on Ubuntu 20.04',
    'node:22-alpine',
    'postgres:14-ubuntu',
  );
  expect(data.results[0]).toMatchObject({
    behind_latest: 'unknown',
    note_ids: ['host_distribution'],
    related: [{ relation: 'installed_on', cycle: { name: '20.04' } }],
  });
  for (const row of data.results.slice(1)) {
    expect(row.related).toMatchObject([{ relation: 'base_image' }]);
    expect(row.related?.[0]).not.toHaveProperty('cycle');
  }
});

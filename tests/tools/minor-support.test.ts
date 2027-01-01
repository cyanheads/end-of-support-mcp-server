/**
 * @fileoverview Distinguish major lifecycle dates from pinned Linux minor coverage.
 * @module tests/tools/minor-support.test
 */

import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;
beforeAll(async () => {
  service = await loadSnapshotService();
});
afterAll(() => service.stop());

it('keeps the major cycle, host relationship and extension eligibility separate', async () => {
  const { data } = await callTool(checkVersionsTool, {
    items: ['Rocky Linux 9.2', 'OpenSSL 1.1.1k on RHEL 8.10', 'CentOS Stream 9', 'SLES 15 SP5'],
  });
  expect(data.results[0]).toMatchObject({
    status: 'supported',
    cycle: { name: '9' },
    behind_latest: 'yes',
  });
  expect(data.results[1]?.related).toMatchObject([
    {
      relation: 'installed_on',
      product: 'rhel',
      note: expect.stringContaining('bought or enrolled'),
    },
  ]);
  expect(data.results[2]?.note_ids).toBeUndefined();
  expect(data.results[3]?.note_ids).toEqual(['extended_support']);
});

it('links minor support once per system, even on a miss and without an extended phase', async () => {
  const { data, text } = await callTool(checkVersionsTool, {
    items: [
      'Rocky Linux 9.2',
      'AlmaLinux 9.2',
      'Oracle Linux 8.5',
      'rockylinux:9.2-minimal',
      'RHEL 9.4',
      'Zoom on Rocky Linux 9.2',
      'postgres:16-almalinux9.2',
      'OpenSSL 1.1.1k on RHEL 8.10',
      'BIND 9.16.23-RH on Rocky Linux 9',
    ],
  });
  expect(data.results.map((row) => row.note_ids)).toEqual([
    ['product:rocky-linux'],
    ['product:almalinux'],
    ['product:oracle-linux'],
    ['product:rocky-linux'],
    ['product:rhel'],
    ['product:rocky-linux'],
    ['product:almalinux'],
    ['host_distribution', 'product:rhel'],
    ['distribution_build'],
  ]);
  expect(data.results[5]?.outcome).toBe('product_not_found');
  expect(data.results[6]?.related?.[0]).not.toHaveProperty('extended');
  const products = data.notes.filter((note) => note.id.startsWith('product:'));
  expect(products).toHaveLength(4);
  for (const note of products) {
    expect(note.text).toContain('major');
    expect(text).toContain(note.id);
    expect(text).toContain(note.text);
  }
  expect(text).toContain('https://access.redhat.com/support/policy/updates/errata');
});

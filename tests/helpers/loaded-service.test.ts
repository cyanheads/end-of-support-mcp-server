/**
 * @fileoverview Checks the helper other suites load the catalog with.
 * @module tests/helpers/loaded-service.test
 */

import { afterAll, expect, it } from 'vitest';
import { getSnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from './loaded-service.js';

afterAll(() => getSnapshotService().stop());

it('puts the whole catalog behind the shared service and gives fetch back', async () => {
  const realFetch = globalThis.fetch;
  const service = await loadSnapshotService();
  expect(getSnapshotService()).toBe(service);
  expect(service.checkedOn()).toBe('2026-12-22');
  expect(service.getStatus()).toMatchObject({ productCount: 490, skippedProducts: [] });
  expect(globalThis.fetch).toBe(realFetch);
});

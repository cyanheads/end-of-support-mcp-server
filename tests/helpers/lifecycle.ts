/**
 * @fileoverview Shorthands for tests of the date and status layer: cycles of the frozen catalog by
 * name, answers flattened to names, and a copy of the catalog with some release columns changed.
 * @module tests/helpers/lifecycle
 */

import { findRelated, type RelatedRecord } from '@/services/lifecycle/related-records.js';
import {
  type CycleSupport,
  type Phase,
  type PhaseSupport,
  readSupport,
} from '@/services/lifecycle/support-status.js';
import type { Resolution } from '@/services/resolver/resolver-types.js';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { parseCatalog, type UpstreamRelease } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, catalogIndex, productNamed, TODAY } from './catalog.js';
import { resolveText } from './resolution.js';

/** A cycle of a product. Throws on a name the product does not have. */
export function cycleOf(product: Product, name: string): Cycle {
  const cycle = product.cycles.find((candidate) => candidate.name === name);
  if (!cycle) throw new Error(`${product.name} has no cycle named ${name}.`);
  return cycle;
}

/** The names of products or cycles, in order. */
export function namesOf(items: Iterable<{ readonly name: string }>): string[] {
  return [...items].map(({ name }) => name);
}

/** The support of a cycle of the fixture on a day. */
export function supportOf(product: string, cycle: string, checkedOn = TODAY): CycleSupport {
  const found = productNamed(product);
  return readSupport(found, cycleOf(found, cycle), checkedOn);
}

/** One phase of a cycle's support. Throws when the product does not have the phase. */
export function phaseOf({ phases }: CycleSupport, wanted: Phase): PhaseSupport {
  const found = phases.find(({ phase }) => phase === wanted);
  if (!found) throw new Error(`There is no ${wanted} phase.`);
  return found;
}

/**
 * A product as the server would index it if upstream sent other values for one of its releases. The
 * rest of the catalog is left out.
 */
export function productWithRelease(
  product: string,
  release: string,
  changes: Partial<UpstreamRelease>,
): Product {
  const body = catalogBody();
  const source = body.result.find(({ name }) => name === product);
  if (!source?.releases.some(({ name }) => name === release)) {
    throw new Error(`The fixture has no ${product} ${release}.`);
  }
  const releases = source.releases.map((own) =>
    own.name === release ? { ...own, ...changes } : own,
  );
  const index = buildSnapshotIndex(
    parseCatalog({ ...body, total: 1, result: [{ ...source, releases }] }),
  );
  const [changed] = index.products;
  if (!changed) throw new Error(`The changed ${product} was rejected.`);
  return changed;
}

/** Resolves a text that has to mean one cycle. */
export function matchText(
  product: string,
  version?: string,
): Extract<Resolution, { outcome: 'matched' }> {
  const found = resolveText(product, version);
  if (found.outcome !== 'matched') {
    throw new Error(`"${product}" "${version ?? ''}" gives ${found.outcome} instead of a cycle.`);
  }
  return found;
}

/** The related records of an input, found the way the version check finds them. */
export function relatedTo(product: string, version?: string): RelatedRecord[] {
  const input = version === undefined ? product : `${product} ${version}`;
  return findRelated(catalogIndex(), resolveText(product, version), input);
}

/** Related records by name: `packaged_by debian 12`, or `packaged_by debian` without a release. */
export function outlineRelated(records: readonly RelatedRecord[]): string[] {
  return records.map(({ cycle, product, relation }) =>
    [relation, product.name, cycle?.name].filter(Boolean).join(' '),
  );
}

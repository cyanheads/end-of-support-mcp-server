/**
 * @fileoverview Resolves text against the frozen catalog and flattens the result to names, so a test
 * can state the whole answer as a literal.
 * @module tests/helpers/resolution
 */

import { resolve } from '@/services/resolver/resolve.js';
import type { CycleHit, Resolution } from '@/services/resolver/resolver-types.js';
import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';
import { catalogIndex } from './catalog.js';

/** A resolution with every product and cycle replaced by its name. Absent parts are left out. */
export interface Outline {
  alternatives?: string[];
  by?: string;
  /** Each candidate product with the cycles its version text means there. */
  candidates?: Record<string, string[]>;
  closest?: string[];
  cycle?: string;
  cycles?: string[];
  elsewhere?: string;
  /** `ubuntu 20.04`, or only `ubuntu` when no single release fits. */
  host?: string;
  /** Numeric components and suffix, `1.1.1k`. */
  installed?: string;
  nearest?: string[];
  outcome: Resolution['outcome'];
  product?: string;
}

/** Resolves against the fixture and returns the full result. */
export function resolveText(product: string, version?: string): Resolution {
  return resolve(catalogIndex(), product, version);
}

/** Resolves against the fixture and returns the result by name. */
export function outline(product: string, version?: string): Outline {
  const found = resolveText(product, version);
  const { host } = found;
  return {
    outcome: found.outcome,
    ...('product' in found && { product: found.product.name }),
    ...(host && { host: [host.product.name, host.cycle?.name].filter(Boolean).join(' ') }),
    ...details(found),
  };
}

function details(found: Resolution): Partial<Outline> {
  switch (found.outcome) {
    case 'matched':
      return {
        cycle: found.cycle.name,
        by: found.by,
        alternatives: names(found.alternatives),
        ...(found.installed && {
          installed: found.installed.numbers.join('.') + found.installed.suffix,
        }),
      };
    case 'ambiguous_cycle':
      return { cycles: names(found.cycles) };
    case 'version_needed':
      return {};
    case 'cycle_not_found':
      return {
        nearest: names(found.nearest),
        ...(found.elsewhere && { elsewhere: found.elsewhere.name }),
      };
    case 'ambiguous_product':
      return {
        candidates: Object.fromEntries(
          found.candidates.map(({ hit, product }) => [product.name, cyclesOf(hit)]),
        ),
      };
    case 'product_not_found':
      return { closest: names(found.closest) };
    default:
      return found satisfies never;
  }
}

function cyclesOf(hit: CycleHit): string[] {
  if (hit.kind === 'matched') return [hit.cycle.name];
  return hit.kind === 'ambiguous' ? names(hit.cycles) : [];
}

function names(items: readonly (Cycle | Product)[]): string[] {
  return items.map(({ name }) => name);
}

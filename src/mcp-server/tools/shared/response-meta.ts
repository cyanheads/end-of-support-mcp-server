/**
 * @fileoverview The context every response carries: the date statuses were computed for, how fresh the
 * catalog is, the credit its license asks for, and notices to the caller.
 * @module mcp-server/tools/shared/response-meta
 */

import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { getSnapshotService, type SnapshotStatus } from '@/services/snapshot/snapshot-service.js';
import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { renderGuidance } from './maker-pages.js';

const ATTRIBUTION = 'Data: endoflife.date contributors (MIT), https://endoflife.date';

/** Enrichment fields shared by every tool. */
export const metaFields = {
  notice: z
    .string()
    .optional()
    .describe(
      'Why the response is empty or leaves something out, unused input, a lowered limit, or stale or incomplete catalog data.',
    ),
  checked_on: z.string().describe('UTC date the statuses were computed for, YYYY-MM-DD.'),
  data_generated_at: z
    .string()
    .describe('When endoflife.date built this copy of its catalog, ISO 8601.'),
  attribution: z.string().describe('Credit to keep with the data.'),
};

/** How the shared fields read in `content[]`. */
export const metaTrailer = {
  notice: { render: (notice: string | undefined) => quoteLines(notice ?? '') },
  checked_on: { label: 'Checked on' },
  data_generated_at: { label: 'Catalog built' },
  attribution: {
    render: (attribution: string) => `**Attribution:** ${escapeMarkdownInline(attribution)}`,
  },
};

/** The values of the shared fields. */
export interface ResponseMeta<BuiltAt extends string | null> {
  readonly attribution: string;
  readonly checked_on: string;
  readonly data_generated_at: BuiltAt;
  readonly notice?: string;
}

/** How fresh the copy in memory is. */
export interface Freshness<BuiltAt extends string | null> {
  readonly generatedAt: BuiltAt;
  readonly lastCheckedAt: string | null;
  readonly refreshFailed: boolean;
  readonly skippedProducts: SnapshotStatus['skippedProducts'];
}

/** The catalog as one call sees it. */
export interface Catalog {
  readonly checkedOn: string;
  /** Builds the shared fields. Call it once, with every notice of the response. */
  describe(notices: readonly string[]): ResponseMeta<string>;
  readonly index: SnapshotIndex;
}

/** Reads the catalog and the date once for a call. Throws `snapshot_unavailable` when none loaded. */
export async function readCatalog(signal: AbortSignal): Promise<Catalog> {
  const service = getSnapshotService();
  const { index, ...state } = await service.getSnapshot(signal);
  const checkedOn = service.checkedOn();
  const freshness = { generatedAt: index.generatedAt, ...state };
  return { index, checkedOn, describe: (notices) => buildMeta(freshness, checkedOn, notices) };
}

/** The copy can be both incomplete and stale. A failed replacement never supplies its omissions. */
export function buildMeta<BuiltAt extends string | null>(
  { generatedAt, lastCheckedAt, refreshFailed, skippedProducts }: Freshness<BuiltAt>,
  checkedOn: string,
  notices: readonly string[],
): ResponseMeta<BuiltAt> {
  const all = [...notices];
  if (skippedProducts.length > 0) {
    const names = skippedProducts.map(({ name }) => name).join(', ');
    all.push(
      `Partial catalog. Skipped ${names}. See lifecycle_list_reference with topic data for details.`,
    );
  }
  if (refreshFailed && lastCheckedAt && generatedAt) {
    all.push(
      `The catalog could not be refreshed since ${lastCheckedAt}. Dates are from the copy built ${generatedAt}.`,
    );
  }
  return {
    ...(all.length > 0 && { notice: all.join('\n') }),
    checked_on: checkedOn,
    data_generated_at: generatedAt,
    attribution: ATTRIBUTION,
  };
}

/** Quotes each line as a paragraph of its own. Notices can hold the caller's text, so it is escaped. */
function quoteLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => `> ${renderGuidance(line)}`)
    .join('\n>\n');
}

/**
 * @fileoverview Paging shared by the list tools: the `limit` and `offset` inputs, the most rows one
 * call returns, and what the caller is told when a value is out of range.
 * @module mcp-server/tools/shared/list-page
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';

const DEFAULT_LIMIT = 25;

const clampCounter = createCounter(
  'lifecycle.limit.clamped',
  'Calls whose limit was lowered to the most the tool returns',
  '{calls}',
);

/**
 * The `limit` input. It advertises no maximum, because a larger value is served at the cap. An integer
 * schema would advertise one, and would reject values such as `1e20`.
 */
export function limitInput(rows: string, cap: number) {
  return z
    .number()
    .min(1)
    .multipleOf(1)
    .default(DEFAULT_LIMIT)
    .describe(
      `${rows} per call. Default ${DEFAULT_LIMIT}; a larger value returns at most ${cap} and says so.`,
    );
}

/** The `offset` input. */
export function offsetInput(rows: string) {
  return z
    .number()
    .min(0)
    .multipleOf(1)
    .default(0)
    .describe(`${rows} to skip. Pass next_offset from the previous call.`);
}

/** The `next_offset` output. */
export const nextOffsetOutput = z
  .number()
  .optional()
  .describe('Pass as offset for the next page. Absent on the last page.');

/** What a page is cut from and how. */
export interface PageRequest {
  readonly cap: number;
  readonly limit: number;
  readonly offset: number;
  /** Plural name of the rows, for messages. */
  readonly rows: string;
  readonly tool: string;
}

/** One page of a list. */
export interface Page<T> {
  /** Spread into the output: empty on the last page. */
  readonly continuation: { readonly next_offset?: number };
  readonly items: T[];
  readonly notices: string[];
}

/**
 * Cuts one page. A limit above the cap is lowered with a notice, or throws `ValidationError` when the
 * server is configured to reject it.
 */
export function cutPage<T>(
  ctx: Pick<Context, 'log'>,
  all: readonly T[],
  { cap, limit: requested, offset, rows, tool }: PageRequest,
): Page<T> {
  const isClamped = requested > cap;
  if (isClamped && !getServerConfig().clampLimits) {
    throw validationError(`limit can be at most ${cap}.`, { field: 'limit', maximum: cap });
  }
  const limit = Math.min(requested, cap);
  const end = offset + limit;
  const hasMore = end < all.length;
  const notices: string[] = [];
  if (isClamped) {
    ctx.log.notice('Limit lowered to the cap', { tool, requested, cap });
    clampCounter.add(1, { tool });
    notices.push(
      `limit ${requested} is above the most this tool returns in one call, so ${cap} was used.${hasMore ? ' Continue with next_offset.' : ''}`,
    );
  }
  // An empty list needs no advice on paging: whatever emptied it has a notice of its own.
  if (all.length > 0 && offset >= all.length) {
    notices.push(
      `offset ${offset} is past the last of ${all.length} ${rows}. Start again at offset 0.`,
    );
  }
  return {
    items: all.slice(offset, end),
    continuation: hasMore ? { next_offset: end } : {},
    notices,
  };
}

/**
 * @fileoverview Optional text inputs. A blank from a form client means the field was left out.
 * @module mcp-server/tools/shared/optional-text
 */

import { z } from '@cyanheads/mcp-ts-core';

/** Makes a string field optional, reading a blank or whitespace-only value as absent. */
export function optionalText<T extends z.ZodType>(schema: T) {
  return z.preprocess(blankToUndefined, schema.optional());
}

/** Drops the blank members of a list. */
export function withoutBlanks(values: readonly string[] | undefined): string[] {
  return (values ?? []).filter((value) => value.trim() !== '');
}

function blankToUndefined(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? undefined : value;
}

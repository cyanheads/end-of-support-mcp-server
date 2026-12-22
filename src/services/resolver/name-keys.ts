/**
 * @fileoverview Joins the words at one place of a text to the keys names are looked up by, and stops
 * where no name goes on that way. Most words begin no name, and cost one look at the index.
 * @module services/resolver/name-keys
 */

import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';

/**
 * The keys of one word, of two, and so on, up to `most` words from a position, for as long as they
 * begin the name of a product or service. `keyAt` gives the compact word at a position, and undefined
 * behind the last one.
 */
export function nameKeysAt(
  { nameStarts }: SnapshotIndex,
  keyAt: (at: number) => string | undefined,
  start: number,
  most: number,
): string[] {
  const keys: string[] = [];
  let key = '';
  for (let at = start; at < start + most; at++) {
    const next = keyAt(at);
    if (next === undefined) break;
    key += next;
    if (!nameStarts.has(key)) break;
    keys.push(key);
  }
  return keys;
}

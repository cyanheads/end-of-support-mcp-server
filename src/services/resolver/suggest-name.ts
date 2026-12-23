/**
 * @fileoverview Suggests the product a text that matched nothing may have meant: a name one typing
 * error away, or the product of a codename sent on its own. A suggestion is only ever part of a miss.
 * @module services/resolver/suggest-name
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import {
  codenameWords,
  compact,
  fold,
  looksLikeVersion,
  withEachLetterLeftOut,
  words,
} from './normalize.js';

/** Shorter names are one letter away from too many words: `Zoom`, `Bun`. */
const MIN_NAME_LENGTH = 5;

/** Products the source lacks that are spelled like one it has: OpenSSH is no slip for OpenSSL. */
const NAMES_OF_OTHERS: ReadonlySet<string> = new Set(['openssh']);

/** The one product whose name is nearest, or nothing when several are as near. */
export function suggestName(index: SnapshotIndex, text: string): readonly Product[] {
  const spoken = words(text);
  const version = spoken.findIndex(looksLikeVersion);
  const named = version < 0 ? spoken : spoken.slice(0, version);
  // `Postgress database 12`: what follows the first word may only describe it. The front of a path or
  // of a hyphenated name does not stand alone: `grafana/tempo` is no Grafana.
  const [first = ''] = text.split(' ', 1);
  for (const typed of new Set([named.join(''), compact(first)])) {
    const near = findMisspelled(index, typed);
    if (near.length === 1) return near;
  }
  const owners = index.codenameOwners.get(codenameWords(fold(text)).join(' ')) ?? [];
  return owners.length === 1 ? owners : [];
}

/**
 * The products with a name one typing error away. A name spelled right is no typing error: the rules
 * for names have seen it already and turned it down for the words around it.
 */
function findMisspelled(index: SnapshotIndex, typed: string): readonly Product[] {
  if (typed.length < MIN_NAME_LENGTH || typed.length > index.longestName) return [];
  if (NAMES_OF_OTHERS.has(typed) || index.names.has(typed)) return [];
  const names = withEachLetterLeftOut(typed)
    .flatMap((spelling) => index.misspellings.get(spelling) ?? [])
    .filter((name) => name.length >= MIN_NAME_LENGTH && isOneErrorAway(typed, name));
  return [...new Set(names.flatMap((name) => index.names.get(name) ?? []))];
}

/** Whether one letter more, less, or different, or two swapped, turns one word into the other. */
function isOneErrorAway(typed: string, name: string): boolean {
  const difference = typed.length - name.length;
  if (Math.abs(difference) > 1) return false;
  let start = 0;
  while (start < name.length && typed[start] === name[start]) start++;
  if (difference > 0) return typed.slice(start + 1) === name.slice(start);
  if (difference < 0) return typed.slice(start) === name.slice(start + 1);
  const isSwapped = typed[start] === name[start + 1] && typed[start + 1] === name[start];
  return (
    typed.slice(start + 1) === name.slice(start + 1) ||
    (isSwapped && typed.slice(start + 2) === name.slice(start + 2))
  );
}

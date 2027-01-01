/**
 * @fileoverview Tells whether a text says nothing beyond the products it is read for: a version, a
 * detail of the install, or a word the products and their releases are named with.
 * @module services/resolver/known-words
 */

import type { Product } from '@/services/snapshot/snapshot-types.js';
import { LINK_WORDS } from './locate-services.js';
import { fold, looksLikeVersion, words } from './normalize.js';
import {
  ARCH_LOCALE_GROUP,
  EDITION_WORDS,
  FLOATING_WORDS,
  JAVA_WORDS,
  QUALIFIERS,
} from './resolver-tables.js';

/** Android build IDs (including pre-Oreo IDs) and Windows KB references as whole details. */
const UPDATE_ID =
  /^(?:(?:build(?: id| number)?:? )?[a-z][a-z\d]{3}\.\d{6}\.\d{3}(?:\.[a-z]\d)?|build(?: id| number)?:? [a-z][a-z\d][a-z]\d{2}[a-z]?|(?:update:? )?kb[ #-]?\d+)$/i;

const ARCHITECTURE =
  /^(?:x64|x86(?:_64)?|amd64|aarch64|arm64(?:-v8a)?|armeabi(?:-v7a)?|armv[678]l?|i[3-6]86|ppc64le|s390x|riscv64)$/i;

/** Whole build and API details can qualify a device OS without starting another inventory entry. */
export function isSystemDetail(text: string): boolean {
  return (
    UPDATE_ID.test(text) ||
    ARCHITECTURE.test(text) ||
    /^samsung one ui(?: core)? \d+(?:\.\d+)*$/i.test(text) ||
    /^(?:android )?(?:api|sdk)(?: level| version)?:? ?\d+$/i.test(text)
  );
}

/** Whether every word is a version, a detail of the install, or a word the products are named with. */
export function isKnownText(
  text: string,
  products: readonly Product[],
  alsoKnown: ReadonlySet<string> = new Set(),
): boolean {
  const isKnown = (word: string) =>
    looksLikeVersion(word) ||
    alsoKnown.has(word) ||
    LINK_WORDS.has(word) ||
    QUALIFIERS.has(word) ||
    FLOATING_WORDS.has(word) ||
    JAVA_WORDS.has(word) ||
    products.some(
      ({ name, terms }) =>
        terms.nameWords.has(word) ||
        terms.vocabulary.has(word) ||
        EDITION_WORDS.get(name)?.has(word) === true,
    );
  return fold(text)
    .replace(ARCH_LOCALE_GROUP, ' ')
    .split(/[\s(),;:="'[\]@/]+/)
    .every((token) => isKnown(token) || words(token).every(isKnown));
}

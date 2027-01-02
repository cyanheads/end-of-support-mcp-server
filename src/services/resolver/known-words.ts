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

const BUILD_PREFIX = String.raw`build(?:(?: id| number)?:? |\/)`;
const SAMSUNG_PDA_ID = String.raw`[a-z]\d{3}[a-z\d]{0,2}[a-z]{2}[us][a-z\d]{4,5}`;
const AOSP_OREO_BUILD = String.raw`[a-z][a-z\d]{3}\.\d{6}\.\d{3}(?:\.[a-z]\d)?(?:\.${SAMSUNG_PDA_ID})?`;
const AOSP_PRE_OREO_BUILD = String.raw`[a-z][a-z\d][a-z]\d{2}[a-z]?`;

/** Android build IDs (Oreo+, pre-Oreo, `Build/<id>`, Samsung PDA) and Windows KB references as whole details. */
const UPDATE_ID = new RegExp(
  `^(?:(?:${BUILD_PREFIX})?(?:${AOSP_OREO_BUILD}|${SAMSUNG_PDA_ID})|${BUILD_PREFIX}${AOSP_PRE_OREO_BUILD}|(?:update:? )?kb[ #-]?\\d+)$`,
  'i',
);

/** Recognizes inline `Build/<id>` tokens so `confirmsDeviceSystem` can distinguish them from `/` ranges. */
export const BUILD_SLASH_DETAIL = new RegExp(
  `\\bbuild\\/(?:${AOSP_OREO_BUILD}|${SAMSUNG_PDA_ID}|${AOSP_PRE_OREO_BUILD})(?![\\w.])`,
  'gi',
);

const ARCHITECTURE =
  /^(?:x64|x86(?:_64)?|amd64|aarch64|arm64(?:e|-v8a)?|armeabi(?:-v7a)?|armv[678]l?|i[3-6]86|ppc64le|s390x|riscv64|(?:32|64)[- ]?bit)$/i;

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

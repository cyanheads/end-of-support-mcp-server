/**
 * @fileoverview Rewrites the spellings that every later rule would misread. Both fields of the caller
 * go through it once, before anything else looks at them.
 * @module services/resolver/tidy-text
 */

import { joinText } from './normalize.js';
import { readOsRelease } from './os-release.js';

/** An archive name of Kafka begins with the version of Scala: `kafka_2.13-3.6.0`. */
const KAFKA_ARCHIVE = /\bkafka_2\.\d+(?:\.\d+)?-(?=\d)/i;

/** `kubectl version` prints the client in front of the cluster it was asked about. */
const CLIENT_VERSION = /\bclient ?version"?: .*?(?=\bserver ?version"?: )/i;

/**
 * `2k8`, `w2k8`, `win2k12r2`, `SQL 2k19`: a year from 2000 on. A name has to be joined to it or nothing at
 * all, since the letters of a hash can read the same.
 */
const SHORT_YEAR =
  /(?<![\w.-])(?:(?<name>w|win(?:dows)?|server|(?:ms)?sql|office|exchange)-?)?2k(?<year>\d{0,2})(?=r\d|sp\d|[^\w-]|$)/gi;

/**
 * Longest text the rules read, once folded: the longest version text a tool takes, in Korean, whose
 * syllables fold to three letters each. A few characters fold to many more, as `U+FDFA` does to 18.
 */
const MAX_FOLDED_LENGTH = 3000;

/** Collapses whitespace and spells out what is written in a form of its own. */
export function tidy(text: string): string {
  return cutFolded(spellOut(text));
}

function spellOut(text: string): string {
  return readOsRelease(text.replace(/\s+/g, ' ').trim())
    .replace(KAFKA_ARCHIVE, 'kafka ')
    .replace(CLIENT_VERSION, '')
    .replace(SHORT_YEAR, (_, name: string | undefined, year: string) =>
      joinText(name?.replace(/^w$/i, 'windows'), `20${year.padStart(2, '0')}`),
    );
}

/** Cuts a text where its folded form gets longer than the rules read. */
function cutFolded(text: string): string {
  if (text.normalize('NFKD').length <= MAX_FOLDED_LENGTH) return text;
  let end = 0;
  let foldedLength = 0;
  for (const char of text) {
    foldedLength += char.normalize('NFKD').length;
    if (foldedLength > MAX_FOLDED_LENGTH) break;
    end += char.length;
  }
  return text.slice(0, end).trim();
}

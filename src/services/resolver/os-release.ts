/**
 * @fileoverview Reads lines of `/etc/os-release` and `/etc/lsb-release`, which name a distribution
 * inside keys and quotes.
 * @module services/resolver/os-release
 */

import { joinText } from './normalize.js';

const PAIR =
  /(?<!\S)(?<key>[A-Z][A-Z\d_]*)=(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>.*?(?= [A-Z][A-Z\d_]*=|$)))/g;

/** Keys that hold the name with the release, then those that give the one and the other. */
const FULL_NAME_KEYS = ['PRETTY_NAME', 'DISTRIB_DESCRIPTION'];
const NAME_KEYS = ['NAME', 'DISTRIB_ID', 'ID', ...FULL_NAME_KEYS];
const VERSION_KEYS = ['VERSION', 'VERSION_ID', 'DISTRIB_RELEASE', 'VERSION_CODENAME'];

/** `NODE_VERSION` is a program's. Vendors add `REDHAT_SUPPORT_PRODUCT_VERSION` to the file. */
const PROGRAM_VERSION_KEY = /^(?!.*_PRO(?:DUC|JEC)T_)[A-Z][A-Z\d_]*_VERSION$/;

/**
 * Turns `PRETTY_NAME="Debian GNU/Linux 10 (buster)"`, or the whole file, into the name and release it
 * gives. Any other text comes back as it is, the variables of a process among them, since `NAME`,
 * `ID`, and `VERSION` are common there. Expects single spaces.
 */
export function readOsRelease(text: string): string {
  if (!/^[A-Z][A-Z\d_]*=/.test(text)) return text;
  const values = new Map(
    [...text.matchAll(PAIR)].map(({ groups }) => [
      groups?.key ?? '',
      groups?.double ?? groups?.single ?? groups?.bare,
    ]),
  );
  const first = (keys: readonly string[]) => keys.map((key) => values.get(key)).find(Boolean);
  const name = first(NAME_KEYS);
  const version = first(VERSION_KEYS);
  if (!isDistribution([...values.keys()], name, version)) return text;

  const fullName = first(FULL_NAME_KEYS);
  // Some leave the release out: `VMware Photon OS/Linux`.
  return fullName && /\d/.test(fullName) ? fullName : joinText(name, version) || text;
}

/** Whether a text is the file or some lines of it. */
export function isOsRelease(text: string): boolean {
  const spaced = text.replace(/\s+/g, ' ').trim();
  return readOsRelease(spaced) !== spaced;
}

/**
 * Whether the keys are those of the file: one that only it has, a name together with a version, or a
 * version and nothing else, which is a line sent for a distribution that the caller names.
 */
function isDistribution(
  keys: readonly string[],
  name: string | undefined,
  version: string | undefined,
): boolean {
  if (keys.some((key) => key === 'PRETTY_NAME' || key.startsWith('DISTRIB_'))) return true;
  if (keys.every((key) => VERSION_KEYS.includes(key))) return true;
  const isNamed = name !== undefined && /\p{L}/u.test(name) && version !== undefined;
  return isNamed && !keys.some((key) => PROGRAM_VERSION_KEY.test(key));
}

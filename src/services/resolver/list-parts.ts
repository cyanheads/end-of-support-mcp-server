/**
 * @fileoverview Takes a text apart at the signs and line breaks that stand between the entries of a
 * list. What a part is about is not judged here.
 * @module services/resolver/list-parts
 */

import { pythonMarker } from './python-marker.js';
import type { AppleHardwareFamily, HardwareIdentifier } from './resolver-types.js';

/** One part of a text, as written. */
export interface ListPart {
  /** The word or sign between this part and the one in front, when it can also stand inside a name. */
  readonly link?: string;
  readonly text: string;
}

/** Apple hardware identifier prefixes mapped to their guidance family. */
const APPLE_HARDWARE_PREFIXES: ReadonlyMap<string, AppleHardwareFamily> = new Map([
  ['appletv', 'appletv'],
  ['audioaccessory', 'audioaccessory'],
  ['imac', 'mac'],
  ['imacpro', 'mac'],
  ['ipad', 'ipad'],
  ['iphone', 'iphone'],
  ['ipod', 'ipod'],
  ['mac', 'mac'],
  ['macbook', 'mac'],
  ['macbookair', 'mac'],
  ['macbookpro', 'mac'],
  ['macmini', 'mac'],
  ['macpro', 'mac'],
  ['realitydevice', 'realitydevice'],
  ['watch', 'watch'],
]);

/** Longer prefixes come first so `MacBookPro` matches before `MacBook` and `Mac`. */
const APPLE_HARDWARE_PATTERN = String.raw`(?<prefix>${[...APPLE_HARDWARE_PREFIXES.keys()].toSorted((a, b) => b.length - a.length).join('|')})\d+,\d+(?!\w|\.\d|,\d)`;

const APPLE_HARDWARE_ID_GLOBAL = new RegExp(`(?<!\\w)${APPLE_HARDWARE_PATTERN}`, 'gi');
const LEADING_APPLE_HARDWARE_LABEL =
  /^(?:apple|model(?: identifier)?|hardware(?: model)?|hw\.model)(?::[ \t]*|[ \t]+)/i;
const LEADING_APPLE_HARDWARE_ID = new RegExp(`^(?<token>${APPLE_HARDWARE_PATTERN})`, 'i');

const EMPTY_SET: ReadonlySet<number> = new Set();

/** A distribution's extras select dependencies, not another release of the distribution. */
const REQUIREMENT =
  /^([\w.-]+)(?::[\w-]+)?(?:[ \t]*\[[\w., \t-]*\])?[ \t]*(\([ \t]*)?(?=(<<|>>|[<>~]=?|~>|!=|[≥≤≠^]|={1,3})[ \t]*["']?v?\d)/i;

/** Environment markers qualify a requirement. They never identify a second installed product. */
const ENVIRONMENT_MARKER =
  /;[ \t(]*(?:python_(?:full_)?version|os_name|sys_platform|platform_(?:release|system|version|machine|python_implementation)|implementation_(?:name|version)|extras?|dependency_groups|["'][^"'\r\n]*["'])[ \t]*(?:[<>=!~]|(?:not )?in\b)[^,;\r\n]*/gi;

function withoutMarkers(text: string): string {
  if (!text.includes(';') || !REQUIREMENT.test(text)) return text;
  return text.replace(ENVIRONMENT_MARKER, '');
}

/**
 * A second requirement or inventory item must not turn the first one's bound into a patch.
 * Read it before folding line breaks. The notice still gets the original list.
 */
export function firstRequirement(input: string): string {
  // NFKD followed by mark removal turns ≠ into =. Keep the original for notices.
  const text = (input.includes('≠') ? input.replaceAll('≠', '!=') : input).trim();
  if (/^required_version\s*=/i.test(text))
    return `terraform${text.slice('required_version'.length)}`;
  const prefix = REQUIREMENT.exec(text);
  if (!prefix && !/python_(?:full_)?version\b/i.test(text)) return text;
  // A single = can start a block of environment assignments. Debian wraps it in parentheses.
  if (prefix && !prefix[2] && prefix[3] === '=') return text;
  const [first, next] = splitList(text);
  if (!first || (!prefix && !first.text.startsWith('python'))) return text;
  if (next && !/^[a-z@]/i.test(next.text)) return withoutMarkers(text);
  return first.text;
}

/**
 * Reads an Apple hardware identifier (`iPhone11,2`, `Mac14,2`) at the start of `text`, with an
 * optional `Apple` or CLI label (`Model Identifier: Mac14,2`, `hw.model: Mac14,2`).
 */
export function findLeadingAppleHardwareId(text: string): HardwareIdentifier | undefined {
  if (!text.includes(',')) return;
  const stripped = text.trimStart().replace(LEADING_APPLE_HARDWARE_LABEL, '');
  const match = LEADING_APPLE_HARDWARE_ID.exec(stripped);
  const prefix = match?.groups?.prefix?.toLowerCase();
  const token = match?.groups?.token;
  const family = prefix ? APPLE_HARDWARE_PREFIXES.get(prefix) : undefined;
  return family && token ? { family, token } : undefined;
}

/**
 * What stands between entries: a line break, a comma, or a semicolon that no range goes on behind
 * (`>=3.2,<5`), and a word or sign with spaces around it. A bare slash is part of a banner,
 * `nginx/1.18.0`, unless a version stands in front of it and a name with its own behind it:
 * `PHP 7.4/MySQL 5.7`. Expects single spaces.
 */
const SEPARATOR =
  /\n| ?[,;] ?(?![ <>=~^!≥≤≠])| (?<link>and|with|[&+/|]) |(?<=\d)\/(?=[a-z][\w.+-]*(?: [a-z][\w.+-]*){0,3} v?\d)/gi;

/** Where a command goes on with legal text. Nothing behind it is about a version. */
const LEGAL_TEXT = /©|\(c\) ?(?:(?:19|20)\d\d|microsoft)|\bcopyright\b|\ball rights reserved\b/i;

/** The bullet or number of a list entry, or the word before the last one: `- nginx`, `2. redis`, `, and etcd`. */
const MARKER = /^(?:[-*•–]|\d{1,2}[.)]|\[[ x]\]|and|or) /i;

/** A JSON object, with its name in front or without: `"dependencies": { "react": "^17.0.2" }`. */
const OBJECT = /^(?:"[^"\n]*": ?)?\{([\s\S]*)\}[,;]?$/;

const BRACKETS: ReadonlyMap<string, string> = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);

/**
 * The parts of a text, the empty ones left out. Separators inside brackets count for nothing, since
 * brackets hold details of what is in front of them, and commas inside Apple hardware identifiers
 * (`Mac14,2`, `iPhone11,2`) stay joined.
 */
export function splitList(text: string): ListPart[] {
  const [listed = ''] = withoutMarkers(text).split(LEGAL_TEXT, 1);
  const lines = listed
    .replace(/[^\S\n\r]+/g, ' ')
    .replace(/ ?[\n\r][\n\r ]*/g, '\n')
    .trim();
  // The entries of an object are no details of what is in front of it.
  let spaced = (OBJECT.exec(lines)?.[1] ?? lines).trim();
  const requirement = REQUIREMENT.exec(spaced);
  if (requirement?.[2] || requirement?.[1]?.toLowerCase() === 'python3') {
    spaced = spaced.replace(/\bor\b/gi, '|').replace(/ *\| */g, ' | ');
  }
  const isInside = markBrackets(spaced);
  const hardwareCommas = markHardwareCommas(spaced);
  const parts: ListPart[] = [];
  let start = 0;
  const marker = pythonMarker(spaced);
  if (marker) {
    parts.push({ text: marker.text });
    if (marker.end === spaced.length) return parts;
    start = marker.end;
  }
  let link: string | undefined;
  const add = (end: number) => {
    const part = spaced
      .slice(start, end)
      .replace(MARKER, '')
      .replace(/^"([^"]*)"$/, '$1')
      .trim();
    if (part !== '') parts.push({ text: part, ...(link && { link }) });
  };
  for (const separator of spaced.matchAll(SEPARATOR)) {
    if (separator.index < start) continue;
    if (isInside[separator.index] || hardwareCommas.has(separator.index)) continue;
    add(separator.index);
    start = separator.index + separator[0].length;
    link = separator.groups?.link;
  }
  add(spaced.length);
  return groupRequirements(parts, requirement);
}

/** Keep consecutive comparisons on one package together, leaving independent pins alone. */
function groupRequirements(parts: ListPart[], prefix: RegExpExecArray | null): ListPart[] {
  const name = prefix?.[1]?.toLowerCase();
  if (!prefix || !name || (!prefix[2] && prefix[3] === '=')) return parts;
  if (prefix[3]?.startsWith('==')) {
    const head = parts[0];
    if (head && prefix[0].includes('[')) {
      parts[0] = { text: `${name}${head.text.slice(prefix[0].length)}` };
    }
    return parts;
  }
  const subject = name === 'python3' ? 'python' : name;
  const bounds: string[] = [];
  let count = 0;
  for (const part of parts) {
    const rule = REQUIREMENT.exec(part.text);
    if (rule?.[1]?.toLowerCase() !== name) {
      if (part.link === 'and' && /^[<>=!~]/.test(part.text)) {
        bounds.push(',', part.text);
        count++;
        continue;
      }
      if (part.link === '|' && prefix[2]) return [{ text: subject }, ...parts.slice(count)];
      break;
    }
    let value = part.text.slice(rule[0].length);
    if (rule[2]) {
      const close = value.indexOf(')');
      if (close < 0) return [{ text: subject }, ...parts.slice(count + 1)];
      value = value
        .slice(0, close)
        .trim()
        .replace(/^(<|>)\1/, '$1')
        .replace(/-\d[\w.+~]*$/, '');
    }
    if (count) bounds.push(part.link === '|' ? ' or ' : ',');
    bounds.push(value);
    count++;
  }
  if (count && (count > 1 || name === 'python3' || prefix[2] || prefix[0].includes('[')))
    return [{ text: `${subject}${bounds.join('')}` }, ...parts.slice(count)];
  return parts;
}

/** Offsets of the internal comma in every Apple hardware identifier (`Mac14,2`) in `text`. */
function markHardwareCommas(text: string): ReadonlySet<number> {
  if (!text.includes(',')) return EMPTY_SET;
  const commas = new Set<number>();
  for (const match of text.matchAll(APPLE_HARDWARE_ID_GLOBAL)) {
    commas.add(match.index + match[0].indexOf(','));
  }
  return commas;
}

/** Whether each character stands inside a pair of brackets. One without a partner is no bracket. */
function markBrackets(text: string): boolean[] {
  const open = new Map([...BRACKETS.values()].map((sign): [string, number[]] => [sign, []]));
  const steps = new Array<number>(text.length + 1).fill(0);
  for (let at = 0; at < text.length; at++) {
    const char = text[at] ?? '';
    open.get(char)?.push(at);
    const start = open.get(BRACKETS.get(char) ?? '')?.pop();
    if (start === undefined) continue;
    steps[start] = (steps[start] ?? 0) + 1;
    steps[at] = (steps[at] ?? 0) - 1;
  }
  let depth = 0;
  return steps.map((step) => {
    depth += step;
    return depth > 0;
  });
}

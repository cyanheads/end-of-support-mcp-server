/**
 * @fileoverview Takes a text apart at the signs and line breaks that stand between the entries of a
 * list. What a part is about is not judged here.
 * @module services/resolver/list-parts
 */

import { pythonMarker } from './python-marker.js';
import type { AppleHardwareFamily, HardwareIdentifier } from './resolver-types.js';

/** One part of a text, as written. */
export interface ListPart {
  /** A distinct Debian alternative is unchecked even when its name resembles filler. */
  readonly debianAlternative?: true;
  /** The word or sign between this part and the one in front, when it can also stand inside a name. */
  readonly link?: string;
  /** Whether a line break preceded this part. */
  readonly newline?: boolean;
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

/** Debian binaries versioned with the upstream release. golang-any can depend on gccgo instead. */
const DEBIAN_PRODUCTS: ReadonlyMap<string, string> = new Map([
  ['python3', 'python'],
  ['golang-go', 'go'],
  ['mariadb-server', 'mariadb'],
  ['mariadb-client', 'mariadb'],
  ['redis-server', 'redis'],
]);
const DEPENDENCY_FIELD =
  /^(?:(?:Pre-)?Depends|Recommends|Suggests|Build-Depends(?:-Arch|-Indep)?):\s*/i;

/** Prose requirement wrappers stripped only when a range or bound follows them. */
const PROSE_REQUIREMENT =
  /^(?:this (?:package|app(?:lication)?|library|module|plugin|project|tool) (?:requires?|needs?|supports?|works with|is compatible with)|supports?|needs?|compatible with|works with|tested with|must be)[ \t]+(?=\S)/i;

/** Zero-quantifier bound markers confirming a prose wrapper introduces a requirement, not a codename. */
const PROSE_BOUND =
  /(?:[<>=~^!≥≤≠]|\d\+(?![\w.])|\b(?:or|and) (?:above|better|greater|higher|later|more|newer|up|below|earlier|fewer|less|lower|older)\b|\b(?:between|through|at least|at most|up to|prior to|minimum|min|maximum|max)\b|\b(?:greater|higher|later|more|newer|earlier|less|lower|older) than\b|\b(?:from|since|above|before|below|under)[ \t]+v?\d|\d (?:to|-) v?\d)/i;

/** Strips trailing version digits and separators from a package name (`postgresql-13`, `python3.10`). */
export function withoutPackageVersion(name: string): string {
  let end = name.length;
  while (end > 0 && /[\d.-]/.test(name[end - 1] ?? '')) end--;
  return name.slice(0, end);
}

/** Maps Debian binary package names (including versioned stems like `mariadb-client-10.6`) to their catalog slug. */
export function resolveDebianAlias(name: string): string {
  return DEBIAN_PRODUCTS.get(name) ?? DEBIAN_PRODUCTS.get(withoutPackageVersion(name)) ?? name;
}

/** A madison repository row names an available build. Digits alone can also start a package name. */
export function availablePackage(text: string): { name: string; version: string } | undefined {
  if (!text.includes('|')) return;
  const fields = text.split('|', 4);
  if (fields.length !== 3) return;
  const [pkg, build, repository] = fields.map((field) => field.trim());
  if (
    !pkg ||
    !build ||
    !repository ||
    !/^[\w.+-]+(?::[\w-]+)?$/.test(pkg) ||
    !/^(?:[a-z][\w+.-]*:|\/)\S* .+\b(?:Packages|Sources)$/i.test(repository)
  )
    return;
  const name = pkg.split(':', 1)[0]?.toLowerCase();
  const version = /^(?:\d+:)?(\d+(?:\.\d+)*)(?:[+~-][\w.+~-]*)?$/.exec(build)?.[1];
  return name && version ? { name: resolveDebianAlias(name), version } : undefined;
}

/** No first bound means no range, even when a later alternative has one. */
function openDependency(value: string, field: boolean): string | undefined {
  if (availablePackage(value)) return;
  const head = /^([\w.-]+)(?::[\w-]+)?[ \t]*(?=[|,]|$)/.exec(value);
  if (!head?.[1]) return;
  const name = head[1].toLowerCase();
  const product = DEBIAN_PRODUCTS.get(name);
  return field || (value[head[0].length] === '|' && (product || /\(\s*[<>=]/.test(value)))
    ? (product ?? name)
    : undefined;
}

/** Environment markers qualify a requirement. They never identify a second installed product. */
const ENVIRONMENT_MARKER =
  /;[ \t(]*(?:python_(?:full_)?version|os_name|sys_platform|platform_(?:release|system|version|machine|python_implementation)|implementation_(?:name|version)|extras?|dependency_groups|["'][^"'\r\n]*["'])[ \t]*(?:[<>=!~]|(?:not )?in\b)[^,;\r\n]*/gi;

function withoutMarkers(text: string): string {
  if (!text.includes(';') || !REQUIREMENT.test(text)) return text;
  return text.replace(ENVIRONMENT_MARKER, '');
}

/**
 * Strips `#`, `//`, and block comments from an HCL `required_version` assignment or
 * `terraform`/`packer` block while line breaks are still intact. Leaves every other input untouched.
 */
function stripHclComments(input: string): string {
  if (!input.includes('#') && !input.includes('//') && !input.includes('/*')) return input;
  const trimmed = input.trimStart();
  let start = 0;
  while (start < trimmed.length) {
    while (start < trimmed.length && /\s/.test(trimmed[start] ?? '')) start++;
    if (trimmed[start] === '#' || (trimmed[start] === '/' && trimmed[start + 1] === '/')) {
      const nl = trimmed.indexOf('\n', start);
      if (nl < 0) return input;
      start = nl + 1;
      continue;
    }
    if (trimmed[start] === '/' && trimmed[start + 1] === '*') {
      const end = trimmed.indexOf('*/', start + 2);
      if (end < 0) return input;
      start = end + 2;
      continue;
    }
    break;
  }
  const rest = trimmed.slice(start);
  if (!/^(?:(?:terraform|packer)\s*\{|required_version\s*=)/i.test(rest)) return input;
  const out: string[] = [];
  let chunk = 0;
  for (let i = 0; i < rest.length; ) {
    const ch = rest[i] ?? '';
    if (ch === '"' || ch === "'") {
      i++;
      while (i < rest.length && rest[i] !== ch) {
        i += rest[i] === '\\' && i + 1 < rest.length ? 2 : 1;
      }
      if (i < rest.length) i++;
      continue;
    }
    if (ch === '#' || (ch === '/' && rest[i + 1] === '/')) {
      out.push(rest.slice(chunk, i));
      const nl = rest.indexOf('\n', i);
      if (nl < 0) return out.join('');
      chunk = nl;
      i = nl + 1;
      continue;
    }
    if (ch === '/' && rest[i + 1] === '*') {
      out.push(rest.slice(chunk, i), ' ');
      const end = rest.indexOf('*/', i + 2);
      if (end < 0) return out.join('');
      i = end + 2;
      chunk = i;
      continue;
    }
    i++;
  }
  out.push(rest.slice(chunk));
  return out.join('');
}

/**
 * Slices a multi-line Gemfile, bare `required_version =`, or enclosing HCL `terraform`/`packer`
 * block to its first entry before whitespace folding merges trailing lines into it.
 */
function firstStandaloneBlock(text: string): string | undefined {
  if (/^(?:gem\s+["'][\w.-]+["']\s*,|required_version\s*=)/i.test(text)) {
    const nl = text.search(/[\r\n]/);
    return nl < 0 ? text : text.slice(0, nl).trimEnd();
  }
  const open = /^(?:terraform|packer)\s*\{/i.exec(text);
  if (!open) return;
  let depth = 1;
  for (let i = open[0].length; i < text.length; ) {
    const ch = text[i] ?? '';
    if (ch === '"' || ch === "'") {
      i++;
      while (i < text.length && text[i] !== ch) {
        i += text[i] === '\\' && i + 1 < text.length ? 2 : 1;
      }
      if (i < text.length) i++;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return text.slice(0, i + 1);
    i++;
  }
  return;
}

/**
 * A second requirement or inventory item must not turn the first one's bound into a patch.
 * Read it before folding line breaks. The notice still gets the original list.
 */
export function firstRequirement(input: string): string {
  // NFKD followed by mark removal turns ≠ into =. Keep the original for notices.
  const raw = stripHclComments(input.includes('≠') ? input.replaceAll('≠', '!=') : input).trim();
  const field = raw.replace(DEPENDENCY_FIELD, '');
  const unwrapped = field.replace(/^requires? +(?=\S)/i, '');
  const prose = PROSE_REQUIREMENT.exec(unwrapped);
  const body =
    prose && PROSE_BOUND.test(unwrapped.slice(prose[0].length))
      ? unwrapped.slice(prose[0].length)
      : unwrapped;
  const text = body.replace(/^python3 +(?=[<>=≥≤≠]|\d)/i, 'python ');
  const open = openDependency(text, raw !== field);
  if (open) return open;
  const block = firstStandaloneBlock(text);
  if (block !== undefined) return block;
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
  if (availablePackage(text)) return [{ text }];
  const [listed = ''] = withoutMarkers(stripHclComments(text)).split(LEGAL_TEXT, 1);
  const lines = listed
    .replace(/[^\S\n\r]+/g, ' ')
    .replace(/ ?[\n\r][\n\r ]*/g, '\n')
    .trim();
  // The entries of an object are no details of what is in front of it.
  const raw = (OBJECT.exec(lines)?.[1] ?? lines).trim();
  let spaced = raw.replace(DEPENDENCY_FIELD, '');
  const requirement = REQUIREMENT.exec(spaced);
  const unbounded = openDependency(spaced, raw !== spaced);
  const debian = requirement?.[2] || unbounded;
  if (debian || requirement?.[1]?.toLowerCase() === 'python3') {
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
  let newline = false;
  const add = (end: number) => {
    const part = spaced
      .slice(start, end)
      .replace(MARKER, '')
      .replace(/^"([^"]*)"$/, '$1')
      .trim();
    if (part !== '') {
      parts.push({
        text: part,
        ...(link && { link }),
        ...(debian && link === '|' && { debianAlternative: true }),
        ...(newline && { newline }),
      });
      newline = false;
    }
  };
  for (const separator of spaced.matchAll(SEPARATOR)) {
    if (separator.index < start) continue;
    if (isInside[separator.index] || hardwareCommas.has(separator.index)) continue;
    add(separator.index);
    start = separator.index + separator[0].length;
    link = separator.groups?.link;
    if (separator[0] === '\n') newline = true;
  }
  add(spaced.length);
  if (unbounded && parts[0]) parts[0] = { text: unbounded };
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
  const subject = prefix[2] || name === 'python3' ? (DEBIAN_PRODUCTS.get(name) ?? name) : name;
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
      value = normalizeDebianBound(value.slice(0, close).trim());
    }
    if (count) bounds.push(part.link === '|' ? ' or ' : ',');
    bounds.push(value);
    count++;
  }
  if (count && (count > 1 || name === 'python3' || prefix[2] || prefix[0].includes('[')))
    return [{ text: `${subject}${bounds.join('')}` }, ...parts.slice(count)];
  return parts;
}

/** Normalizes a parenthesized Debian bound (`<<`, `>>`, epoch `2:`, `-<rev>`, `~<pre>`, `+<meta>`). */
function normalizeDebianBound(bound: string): string {
  const parsed = /^(?<op><<|>>|[<>]=?|=)\s*(?:\d+:)?(?<ver>[^\s]+)$/.exec(bound)?.groups;
  if (!parsed?.op || !parsed.ver) return bound;
  let op = parsed.op === '<<' ? '<' : parsed.op === '>>' ? '>' : parsed.op;
  let ver = parsed.ver;
  const dash = ver.lastIndexOf('-');
  if (dash > 0 && /^\d[\w.+~]*$/.test(ver.slice(dash + 1))) ver = ver.slice(0, dash);
  const tilde = ver.indexOf('~');
  if (tilde >= 0) {
    ver = ver.slice(0, tilde);
    // In Debian version order, `X~...` sorts strictly before `X`.
    if (op === '>') op = '>=';
    else if (op === '<=') op = '<';
  }
  const plus = ver.indexOf('+');
  if (plus >= 0) ver = ver.slice(0, plus);
  return `${op} ${ver}`;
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

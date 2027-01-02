/**
 * @fileoverview Reads a version text that names a range or a list: `>=3.8,<3.12`, `^7.4 || ^8.0`,
 * `20.04 or 22.04`. Neither is an installed version, so it stands for every release it allows. The
 * whole text has to be one, because pasted output and package builds hold many numbers as well.
 * @module services/resolver/version-range
 */

import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { isSameRelease, newestPatch } from './build-number.js';
import { cyclesOf } from './cycle-hit.js';
import { nearestCycles, placeCycles, sharesScale } from './cycle-numbers.js';
import { isPurl, parsePurl } from './identifiers.js';
import {
  availablePackage,
  findLeadingAppleHardwareId,
  resolveDebianAlias,
  withoutPackageVersion,
} from './list-parts.js';
import { mavenVersion } from './maven-version.js';
import { compact, compareNumbers, fold, numericParts, startsWithNumbers } from './normalize.js';
import {
  JAVA_GROUP_NAMES,
  JAVA_TAG,
  PURL_PACKAGES,
  QUALIFIERS,
  SYSTEM_PURL_TYPES,
} from './resolver-tables.js';
import type { CycleHit } from './resolver-types.js';
import { readVersionTokens } from './version-token.js';

type Operator = '!=' | '<' | '<=' | '=' | '>' | '>=' | '^' | '~';

/** One version of the text, with the sign in front of it when there is one. */
interface Bound {
  readonly isWildcard: boolean;
  readonly operator: Operator | undefined;
  readonly text: string;
}

/** Bounds that hold together. One without a sign is an entry of a list, and stands alone. */
type Alternative = readonly Bound[];

/** What a range or list allows. */
interface Range {
  readonly alternatives: readonly Alternative[];
  /** Whether nothing but commas, semicolons, and slashes joins it, as they join two forms of one release. */
  readonly isLoose: boolean;
}

/** Most forms that one release is written in: `2019, 16.11, 16.11.3`. */
const MAX_FORMS = 3;

const VERSION = String.raw`v?\d+(?:\.\d+)*(?:\.[x*])?(?:[a-z]\w*)?(?: (?:r2|sp\d))?`;
const SIGN = '<<|>>|>=|=>|<=|=<|~=|~>|!=|={1,3}|[<>^~]';

/** A part of a range or list: what joins it to the one in front, its sign, and its version. */
const PART = new RegExp(
  `(?<joint>(?:\\s*(?:[|&,;/]|(?<!\\w)(?:or|and)(?!\\w)))*)\\s*(?:(?<sign>${SIGN})\\s*(?:\\d+:)?(?<version>${VERSION})(?<pre>-[\\da-z][\\w.-]*|~[\\w.~-]*)?(?:\\+[\\w.+~-]*)?|(?<bare>${VERSION}))(?=$|[\\s,;|&/<>=~^!])`,
  'gy',
);

/** The signs that words stand for, by the name of the group that holds the version. */
const SPOKEN_SIGNS: ReadonlyMap<string, string> = new Map([
  ['above', '>'],
  ['below', '<'],
  ['from', '>='],
  ['to', '<='],
]);

/**
 * Words that say what a sign does. The longer forms come first. A version in front of the words is
 * read back from them, as `before`: a pattern that began with it would start again at every digit of a
 * long number.
 */
const SPOKEN: readonly RegExp[] = [
  `(?= )(?<=(?<before>(?:between |from )?(?<from>${VERSION})))(?: to | through )(?<to>${VERSION})$`,
  `between (?<from>${VERSION}) and (?<to>${VERSION})$`,
  `(?=[ +])(?<=(?<before>(?<from>${VERSION})))(?:\\+| (?:or|and) (?:above|better|greater|higher|later|more|newer|up))(?![\\w.])`,
  `(?= )(?<=(?<before>(?<to>${VERSION}))) (?:or|and) (?:below|earlier|fewer|less|lower|older)(?!\\w)`,
  `(?= )(?<=(?<before>(?<from>${VERSION}))) (?:minimum|min)(?!\\w)`,
  `(?= )(?<=(?<before>(?<to>${VERSION}))) maximum(?!\\w)`,
  `(?<!\\w)(?:at least|greater than or equal to|(?:minimum|min)(?: ?:)?)(?: |(?<=:))(?<from>${VERSION})`,
  `(?<!\\w)(?:at most|up to|less than or equal to|(?:maximum|max)(?: ?:)?)(?: |(?<=:))(?<to>${VERSION})`,
  `(?<!\\w)(?:greater|higher|later|more|newer) than (?<above>${VERSION})`,
  `(?<!\\w)(?:(?:earlier|less|lower|older) than|prior to) (?<below>${VERSION})`,
  `(?:^|(?<=[,;&] | and | or ))(?:from|since) (?<from>${VERSION})`,
  `(?:^|(?<=[,;&] | and | or ))above (?<above>${VERSION})`,
  `(?:^|(?<=[,;&] | and | or ))(?:before|below|under) (?<below>${VERSION})`,
].map((pattern) => new RegExp(pattern));

/** Where a range can begin behind a product's name. */
const BEGINNING =
  /[<>=~^!≥≤≠]|(?<![\w.])v?\d|(?<!\w)(?:(?:above|at (?:least|most)|before|below|between|from|(?:earlier|greater|higher|later|less|lower|more|newer|older) than(?: or equal to)?|prior to|since|under|up to) |(?:minimum|min|maximum|max)(?:(?:[-_ ](?:version|release|ver))? ?: ?| ))v?\d/i;

/** An entry of a manifest file: `"node": ">=18"`, `Django = ">=3.2"`, `node: '>=14'`. */
const MANIFEST_ENTRY =
  /^(?:"(?<dqName>[^"]+)"|'(?<sqName>[^']+)'|(?<bareName>[^\s"'=:,#]+))\s*[:=]\s*(?:"(?<dqRange>[^"]+)"|'(?<sqRange>[^']+)')\s*,?(?:\s*#.*)?$/;

/** Tag identifying managed Kubernetes cluster products that accept Kubernetes component keys. */
const MANAGED_KUBERNETES_TAG = 'managed-kubernetes';

/** Manifest key subjects shared by Kubernetes and managed Kubernetes distributions. */
const KUBERNETES_KEY_SUBJECTS: ReadonlySet<string> = new Set(['kube', 'kubelet', 'kube proxy']);

/** HCL block names mapped to the products whose `required_version` lives inside that block. */
const HCL_BLOCKS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['packer', new Set(['hashicorp-packer'])],
  ['terraform', new Set(['opentofu', 'terraform'])],
]);

/** Products that declare their own version constraint with HCL `required_version`. */
const HCL_REQUIRED_VERSION_PRODUCTS: ReadonlySet<string> = new Set(
  [...HCL_BLOCKS.values()].flatMap((products) => [...products]),
);

/** Affix words around a product's name in manifest requirement keys (`requires-python`, `rust-version`). */
const MANIFEST_AFFIXES: ReadonlySet<string> = new Set([
  'constraint',
  'engine',
  'engines',
  'max',
  'maximum',
  'min',
  'minimum',
  'range',
  'release',
  'require',
  'required',
  'requires',
  'spec',
  'target',
  'ver',
  'version',
]);

const LOWER_BOUND_KEYS: ReadonlySet<string> = new Set(['min', 'minimum']);
const UPPER_BOUND_KEYS: ReadonlySet<string> = new Set(['max', 'maximum']);

/** Generic requirement keys that name no product of their own, allowed only on a lone top-level line. */
const GENERIC_VERSION_KEYS: ReadonlySet<string> = new Set([
  'constraint',
  'range',
  'release',
  'required',
  'requires',
  'ver',
  'version',
]);

/** Generic lone version-attribute nouns accepted in exact version labels outside dependency blocks. */
const LONE_VERSION_LABELS: ReadonlySet<string> = new Set([
  'number',
  'release',
  'semver',
  'tag',
  'ver',
  'version',
]);

/** Suffix words that turn a qualifier or product name into a version key (`engine_version`, `appVersion`). */
const VERSION_LABEL_SUFFIXES: ReadonlySet<string> = new Set(['release', 'tag', 'ver', 'version']);

/** Generic software/runtime/deployment qualifiers allowed before a version suffix. */
const VERSION_LABEL_QUALIFIERS: ReadonlySet<string> = new Set([
  'actual',
  'app',
  'application',
  'binary',
  'cluster',
  'component',
  'core',
  'current',
  'database',
  'db',
  'deployed',
  'detected',
  'display',
  'distro',
  'distribution',
  'engine',
  'firmware',
  'full',
  'fw',
  'git',
  'host',
  'installed',
  'instance',
  'os',
  'platform',
  'product',
  'program',
  'release',
  'running',
  'runtime',
  'server',
  'service',
  'software',
  'sw',
  'system',
  'target',
]);

/** Package manifest object keys whose children are dependency declarations, never generic labels. */
const DEPENDENCY_SECTIONS: ReadonlySet<string> = new Set([
  'bundledependencies',
  'bundleddependencies',
  'dependencies',
  'devdependencies',
  'optionaldependencies',
  'peerdependencies',
]);

/** Top-level metadata keys whose value must identify the checked product when paired with a generic version label. */
const STRICT_IDENTITY_KEYS: ReadonlySet<string> = new Set([
  'engine',
  'package',
  'product',
  'product_name',
  'productname',
]);

/** Purl types that do not identify registry packages for manifest keys. */
const NON_PACKAGE_PURL_TYPES: ReadonlySet<string> = new Set(['docker', 'github', 'oci', 'swid']);

/** Deepest brace or bracket nesting read in a manifest or lockfile block. */
const MAX_MANIFEST_DEPTH = 10;

const productPackageCache = new WeakMap<Product, ReadonlySet<string>>();

/** `12-15` or `3.8 - 3.11`. The words behind a number belong to its release: `2012 R2 - 2019`. */
const DASHED =
  /^v?(?<from>(?<low>\d+(?:\.\d+)*)(?: (?:r2|sp\d))?)(?<dash> - |-)v?(?<to>(?<high>\d+(?:\.\d+)*)(?: (?:r2|sp\d))?)$/;

/** Longest number that a hyphen without spaces joins to another. A longer one goes on with its build. */
const MAX_JOINED_COMPONENTS = 2;

/**
 * The text in front of a range or list that ends it, and the range: `django` and `>=3.2,<5`. A number
 * before `nameEnd` belongs to the name, as in `BIND 9, 9.18`.
 */
export function splitRange(
  text: string,
  nameEnd: number,
): { name: string; range: string } | undefined {
  if (findLeadingAppleHardwareId(text)) return;
  const isRangeText = (value: string) => {
    const own = plain(value);
    return Boolean(readAlternatives(own) || (own.includes(' - ') && readDashed(own)));
  };
  const hcl = readHclRequiredVersion(text);
  if (hcl?.block && hcl.value) {
    return isRangeText(hcl.value) ? { name: hcl.block, range: text } : undefined;
  }
  const entry = MANIFEST_ENTRY.exec(text)?.groups;
  const manifestName = entry?.dqName ?? entry?.sqName ?? entry?.bareName;
  const manifestRange = entry?.dqRange ?? entry?.sqRange;
  if (manifestName && manifestRange) {
    return isRangeText(manifestRange) || COMPARISON_START.test(manifestRange)
      ? { name: manifestName, range: manifestRange }
      : undefined;
  }
  const joined = nameEnd === 0 ? /^[a-z.]{2,}(?=\d)/i.exec(text)?.[0].length : undefined;
  const behind = text.slice(nameEnd).search(BEGINNING);
  const start = joined ?? (behind < 0 ? behind : nameEnd + behind);
  if (start <= 0) return;
  const [name, range] = [text.slice(0, start).trim(), text.slice(start)];
  const own = plain(range);
  // A hyphen without spaces can belong to the name: `claude-opus-5-6`.
  const listed = readAlternatives(own);
  const isRange = listed ? !goesDeeper(listed) : own.includes(' - ') && readDashed(own);
  // Keep the operator even on a malformed requirement. Phrase tokenization drops punctuation.
  return name !== '' && (isRange || (!/["'=:]/.test(name) && COMPARISON_START.test(range)))
    ? { name, range }
    : undefined;
}

/**
 * Whether a longer number that is no form of the first follows it. It may count something else, as npm
 * does in `Node 18, 9.8` and the kernel in `Debian 11, 5.10.0`, so the first is read alone and the rest
 * is left over.
 */
function goesDeeper({ alternatives, isLoose }: Range): boolean {
  const [first = [], ...others] = alternatives.map(([bound]) =>
    numericParts(bound?.text.replace(/^v/, '') ?? ''),
  );
  return isLoose && others.some((other) => other.length > first.length && !covers(first, other));
}

/**
 * Whether a Debian package name belongs to `product` via `deb` package lookup and `DEBIAN_PRODUCTS`.
 * Uses `pkg:deb/debian/<pkg>` index lookup only (never free-text product search) so subpackages stay rejected.
 */
export function ownsDebPackage(product: Product, pkg: string, index?: SnapshotIndex): boolean {
  const lower = pkg.toLowerCase();
  const aliased = resolveDebianAlias(lower);
  if (index) {
    if (aliased !== lower) return index.byName.get(aliased) === product;
    const listed = index.purl.get(`pkg:deb/debian/${aliased}`);
    if (listed) return listed.length === 1 && listed[0] === product;
    for (const spelling of new Set([aliased, withoutPackageVersion(aliased)])) {
      const named = index.names.get(compact(spelling)) ?? index.packages.get(spelling);
      if (named?.length === 1) return named[0] === product;
    }
    return false;
  }
  return product.terms.names.includes(compact(aliased)) || productPackages(product).has(aliased);
}

/**
 * The cycles a range or list allows. Undefined when the text is neither, or names something that is no
 * release of the product. `read` finds the cycle of a single version, for the entries of a list.
 */
export function findInRange(
  product: Product,
  text: string,
  read: (version: string) => CycleHit,
  raw = text,
  index?: SnapshotIndex,
): CycleHit | undefined {
  if (findLeadingAppleHardwareId(raw) || (raw !== text && findLeadingAppleHardwareId(text))) return;
  const available = availablePackage(raw);
  if (available) {
    if (!ownsDebPackage(product, available.name, index)) return UNREADABLE;
    const hit = read(available.version);
    return hit.kind === 'matched' ? { ...hit, isRange: true } : hit;
  }
  const manifest = readManifestRange(product, raw, index);
  if (manifest === null) return UNREADABLE;
  if (manifest && (EXACT_RETURN_VERSION.test(manifest) || EXACT_EPOCH_VERSION.test(manifest))) {
    const hit = read(manifest);
    return hit.kind === 'matched' ? { ...hit, exactText: manifest } : hit;
  }
  const source = manifest ?? text;
  const own = plain(source, product.terms.nameWords);
  const range = readAlternatives(own) ?? readDashedRange(product, own);
  if (!range || product.cycles.some(({ name }) => name === text)) {
    return !range &&
      (isUnparsedComparison(source, raw) || (!product.hasModels && isUnparsedComparison(own, raw)))
      ? UNREADABLE
      : undefined;
  }

  const allowed = new Set<Cycle>();
  const entries = new Map<string, Entry>();
  let nearest: readonly Cycle[] = [];
  for (const bounds of range.alternatives) {
    const [first] = bounds;
    if (!first) return;
    if (first.operator === undefined) {
      if (entries.has(first.text)) continue;
      const entry = { cycles: cyclesOf(read(first.text)), numbers: readNumbers(product, first) };
      const { cycles } = entry;
      if (cycles.length === 0 || (range.isLoose && entries.size > 0 && isPastNewest(entry))) return;
      entries.set(first.text, entry);
      for (const cycle of cycles) allowed.add(cycle);
      continue;
    }
    // A model is no number, and neither is a runtime of AWS Lambda.
    const numbers = readNumbers(product, first);
    const placed = product.hasModels ? [] : placeCycles(product.cycles, numbers);
    if (placed.length === 0) return COMPARISON.test(source) ? UNREADABLE : undefined;
    nearest = nearestCycles(placed, numbers);
    const limits = bounds.map((bound) => ({ ...bound, numbers: readNumbers(product, bound) }));
    for (const { cycle, numbers: release } of placed) {
      if (limits.every((limit) => allows(limit, release))) allowed.add(cycle);
    }
  }
  if (range.isLoose && areOneRelease([...entries.values()])) return;
  const cycles = product.cycles.filter((cycle) => allowed.has(cycle));
  const [only, ...others] = cycles;
  if (!only) return { kind: 'none', nearest };
  return others.length === 0
    ? { kind: 'matched', cycle: only, by: 'version', alternatives: [], isRange: true }
    : { kind: 'ambiguous', cycles, isRange: true };
}

/** An entry of a list. */
interface Entry {
  readonly cycles: readonly Cycle[];
  readonly numbers: readonly number[];
}

/**
 * Whether a number is past the newest build of the release it reads as. Then it counts something else:
 * the kernel in `RHEL 8.6, 4.18`, since RHEL 4 ends with 4.9.
 */
function isPastNewest({ cycles, numbers }: Entry): boolean {
  return cycles.every((cycle) => {
    const { numbers: own } = cycle.keys;
    const newest = newestPatch(cycle);
    const isUnder = own && startsWithNumbers(numbers, own) && startsWithNumbers(newest, own);
    return isUnder && compareNumbers(numbers, newest) > 0;
  });
}

/**
 * Whether the entries are one release in several forms: `8, 8.1.30`, `10, 19045`, `10, 22H2`,
 * `2019, 15.0.4316.3`. Two patches of one release are not: `3.8.1, 3.8.10`.
 */
function areOneRelease(entries: readonly Entry[]): boolean {
  if (entries.length < 2 || entries.length > MAX_FORMS) return false;
  if (!entries.every((a, at) => entries.slice(at + 1).every((b) => areForms(a, b)))) return false;
  if (entries.length === 2) return true;
  // With three entries, orthogonal facets (`10`, `22H2`, `19045`) must still meet on one cycle.
  const hasPartialOverlap = entries.some((a, at) =>
    entries.slice(at + 1).some((b) => isPartialOverlap(a, b)),
  );
  return (
    !hasPartialOverlap ||
    (entries[0]?.cycles.some((cycle) => entries.every((entry) => entry.cycles.includes(cycle))) ??
      false)
  );
}

function areForms(a: Entry, b: Entry): boolean {
  if (covers(a.numbers, b.numbers)) return true;
  if (a.cycles.some((cycle) => b.cycles.some((other) => isSameRelease(cycle, other)))) return true;
  const shared = a.cycles.filter((cycle) => b.cycles.includes(cycle)).length;
  if (shared === 0) return false;
  const isSameSet = shared === a.cycles.length && shared === b.cycles.length;
  return !isSameSet || !sharesScale(a.numbers, b.numbers);
}

function isPartialOverlap(a: Entry, b: Entry): boolean {
  const shared = a.cycles.filter((cycle) => b.cycles.includes(cycle)).length;
  return shared > 0 && shared < Math.min(a.cycles.length, b.cycles.length);
}

/** Assignment or the start of a comparison immediately after a requirement name. */
const REQUIREMENT_SEPARATOR = /[:=<>~^!≥≤≠]/;

const UNREADABLE = { kind: 'none', nearest: [], unreadableRequirement: true } as const;
const EXACT_VERSION = /^v?\d+(?:\.\d+)*$/i;
/** Exact version with an optional letter, prerelease, or build suffix (`1.1.1k`, `5.0.0-beta.1`, `17.0.9+9`). */
const EXACT_VERSION_WITH_SUFFIX =
  /^v?\d+(?:\.\d+)*(?:[a-z][a-z\d.]*)?(?:-[\da-z][\w.-]*)?(?:\+[\w.+-]+)?$/i;
/** Exact version safe to return directly as installed (excludes numeric ranges like `12-15` or Debian `~` builds). */
const EXACT_RETURN_VERSION =
  /^v?\d+(?:\.\d+)*(?:[a-z][a-z\d.]*)?(?:-[a-z][\w.-]*)?(?:\+[\w.+-]+)?$/i;
/** Debian/RPM epoch version (`1:1.24.0-1`, `1:10.11.6-0+deb12u1`), never a dashed range. */
const EXACT_EPOCH_VERSION = /^\d+:\d+(?:\.\d+)*(?:[a-z][a-z\d.]*)?(?:[-+~][\w.+~-]*)?$/i;
const BOUND_IN_TEXT = /(?:=[<>]|!=|[<>]=?|[<>]{2}|~[=>]?|[≥≤≠^])\s*["']?v?\d/i;
const COMPARISON = new RegExp(`^${BOUND_IN_TEXT.source}`, BOUND_IN_TEXT.flags);
const COMPARISON_START = /^(?:=[<>]|!\s*=|[<>~^≥≤≠])/;
/** Version commands at a REPL, SQL client, or shell prompt. A sign alone is insufficient. */
const PROMPT = /^(?:>>> |(?:mysql|mariadb)?>(?: select | \S+ (?:-v|--version)\b)|~ [>%$#] )/i;
const DEBIAN_COMPARISON = /^[\w.-]+(?::[\w-]+)?\s*\(\s*(?:!=|[<>~≥≤≠^])/;
const HCL_REQUIRED_VERSION_ASSIGN = /required_version\s*=\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)')/iy;
const HCL_REQUIRED_VERSION_LINE = new RegExp(
  `^${HCL_REQUIRED_VERSION_ASSIGN.source}(?:\\s*(?:#|//).*)?$`,
  'i',
);

function isUnparsedComparison(own: string, raw: string): boolean {
  if (PROMPT.test(raw) || raw.startsWith('~/')) return false;
  if (DEBIAN_COMPARISON.test(raw.trim()) || COMPARISON_START.test(own)) return true;
  const at = own.search(BOUND_IN_TEXT);
  if (at < 0) return false;
  // An earlier installed number can be followed by a build constraint or Debian suffix.
  return !/\d/.test(own.slice(0, at));
}

/** Reads an HCL `required_version` assignment or enclosing `terraform`/`packer` block. */
function readHclRequiredVersion(
  text: string,
): { readonly block?: string; readonly value: string } | undefined {
  const trimmed = text.trim();
  const bare = HCL_REQUIRED_VERSION_LINE.exec(trimmed);
  if (bare) return { value: (bare[1] ?? bare[2] ?? '').trim() };
  const head = /^(terraform|packer)\s*\{/i.exec(trimmed);
  if (!head?.[1]) return;
  const block = head[1].toLowerCase();
  let i = head[0].length;
  let depth = 1;
  let value = '';
  const len = trimmed.length;
  const skipQuoted = () => {
    const quote = trimmed[i++];
    while (i < len && trimmed[i] !== quote) i += trimmed[i] === '\\' && i + 1 < len ? 2 : 1;
    if (i < len) i++;
  };
  while (i < len && depth > 0) {
    const ch = trimmed[i] ?? '';
    if (ch === '#' || (ch === '/' && trimmed[i + 1] === '/')) {
      while (i < len && trimmed[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      skipQuoted();
      continue;
    }
    if (ch === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === '}') {
      depth--;
      i++;
      continue;
    }
    if (depth === 1 && (ch === 'r' || ch === 'R') && !/\w/.test(trimmed[i - 1] ?? '')) {
      HCL_REQUIRED_VERSION_ASSIGN.lastIndex = i;
      const assign = HCL_REQUIRED_VERSION_ASSIGN.exec(trimmed);
      if (assign) {
        value = (assign[1] ?? assign[2] ?? '').trim();
        i = HCL_REQUIRED_VERSION_ASSIGN.lastIndex;
        continue;
      }
    }
    i++;
  }
  if (depth !== 0) return;
  const trailing = trimmed
    .slice(i)
    .replace(/(?:#|\/\/)[^\n]*/g, '')
    .trim();
  return trailing === '' ? { block, value } : undefined;
}

function hasGemPackage(product: Product, gemName: string): boolean {
  const pkg = `pkg:gem/${gemName.toLowerCase()}`;
  return (
    product.identifiers.some(({ id, type }) => type === 'purl' && id.toLowerCase() === pkg) ||
    (PURL_PACKAGES.get(product.name)?.some((id) => id.toLowerCase() === pkg) ?? false)
  );
}

interface ManifestEntry {
  /** Whether any enclosing object is a package dependency section (`dependencies`, `devDependencies`, ...). */
  readonly inDependencyBlock: boolean;
  readonly key: string;
  /** Immediate enclosing object's npm package name when its key contains `node_modules/`. */
  readonly packageName: string | undefined;
  /** Immediate enclosing object's raw key name, or undefined at top level or directly inside anonymous `{}`. */
  readonly parentKey: string | undefined;
  readonly quotedKey: boolean;
  readonly quotedValue: boolean;
  readonly value: string;
}

interface ParsedManifest {
  readonly braced: boolean;
  readonly entries: readonly ManifestEntry[];
  /** True when the input carries a `""` object key or top-level `lockfileVersion` key. */
  readonly isNpmLockfile: boolean;
  readonly sawLockPackage: boolean;
}

/** Mandrel 23.1 targets JDK 21, so its cycles do not use JDK release numbers. */
function isJdkDistribution(product: Product): boolean {
  return product.tags.includes(JAVA_TAG) && product.name !== 'mandrel';
}

function isKubernetesDistribution(product: Product): boolean {
  return product.name === 'kubernetes' || product.tags.includes(MANAGED_KUBERNETES_TAG);
}

function readMetadataFields(product: Product, text: string): string | null | undefined {
  const fields = new Map<string, string>();
  for (const entry of text.split(/ (?=[a-z][\w-]*:(?: |$))/i)) {
    const field = /^(requires-python|version|name): *(.*)$/i.exec(entry);
    if (!field?.[1]) continue;
    const key = field[1].toLowerCase();
    if (fields.has(key)) return null;
    fields.set(key, field[2] ?? '');
  }
  const hasMetadataVersion = /(?:^| )Metadata-Version:/i.test(text);
  const release = fields.get('version');
  const requires = fields.get('requires-python');
  const name = fields.get('name');
  if (product.name === 'python' && requires) return requires;
  if (
    name &&
    (hasMetadataVersion || fields.has('version')) &&
    !product.terms.pypiPackages.includes(name.toLowerCase().replace(/[-_.]+/g, '-')) &&
    (hasMetadataVersion || !product.terms.names.includes(compact(name)))
  ) {
    return null;
  }
  if (hasMetadataVersion && !release) return null;
  if (!release || (!requires && !name)) return;
  return release;
}

function readNpmLockVersion(product: Product, parsed: ParsedManifest | undefined): string | null {
  if (!parsed) return null;
  const versions = new Set<string>();
  for (const { key, packageName, value } of parsed.entries) {
    if (!packageName || !product.terms.npmPackages.includes(packageName)) continue;
    if (key === 'name' && value !== packageName) return null;
    if (key === 'version') versions.add(value);
  }
  const [version] = versions;
  return versions.size === 1 && version && EXACT_VERSION.test(version) ? version : null;
}

function readGenericVersionLabel(
  product: Product,
  entries: readonly ManifestEntry[],
  index: SnapshotIndex | undefined,
): string | null | undefined {
  const versionLabels = entries.filter((entry) => {
    if (entry.inDependencyBlock || entry.value === '' || !isGenericVersionLabel(entry.key)) {
      return false;
    }
    // In a multi-key object, bare `number` is only a version label inside a `version` wrapper.
    if (
      entries.length > 1 &&
      entry.key.trim().toLowerCase() === 'number' &&
      entry.parentKey?.trim().toLowerCase() !== 'version'
    ) {
      return false;
    }
    if (
      entry.parentKey !== undefined &&
      !isGenericVersionLabel(entry.parentKey) &&
      !matchesProductKey(product, entry.parentKey)
    ) {
      return false;
    }
    return EXACT_VERSION_WITH_SUFFIX.test(entry.value);
  });
  if (versionLabels.length === 0) return;
  const values = new Set(versionLabels.map(({ value }) => value));
  if (values.size !== 1) return null;
  if (hasConflictingIdentity(product, entries, versionLabels, index)) return null;
  return versionLabels[0]?.value;
}

/**
 * Extracts the requirement value from a manifest line or block in `version`, only when its key
 * names `product` (or is a recognized generic version label). A key naming another product is never cut.
 */
function readManifestRange(
  product: Product,
  text: string,
  index?: SnapshotIndex,
): string | null | undefined {
  if (/<(?:version|dependency|groupId|artifactId)\b/i.test(text))
    return mavenVersion(text, productPackages(product));
  if (/(?:^| )(?:Requires-Python|Name):/i.test(text)) {
    const metadata = readMetadataFields(product, text);
    if (metadata !== undefined) return metadata;
  }
  const hcl = readHclRequiredVersion(text);
  if (hcl) {
    const allowed = hcl.block ? HCL_BLOCKS.get(hcl.block) : HCL_REQUIRED_VERSION_PRODUCTS;
    return allowed?.has(product.name) && hcl.value !== '' ? hcl.value : null;
  }
  const gem =
    /^(?:gem\s+|(?:\w+\.)?add_(?:runtime_|development_)?dependency(?:\s*\(\s*|\s+))["']([\w.-]+)["']\s*,\s*(.+)$/i.exec(
      text,
    );
  if (gem?.[1] && gem[2]) {
    // A foreign gem is a definite miss, even when its server shares the name.
    if (!hasGemPackage(product, gem[1])) return null;
    const [bounds] = gem[2].split(/,\s*(?:[\w-]+:|:\w+\s*=>)|#/, 1);
    return bounds?.replaceAll(/["']/g, '').trim().replace(/\)$/, '').trim();
  }
  if (!REQUIREMENT_SEPARATOR.test(text)) return;
  const parsed = parseManifestEntries(text);
  if (text.includes('node_modules/') || parsed?.isNpmLockfile) {
    return readNpmLockVersion(product, parsed);
  }
  if (!parsed) return;
  const { braced, entries } = parsed;
  let own = entries.filter(({ key }) => matchesProductKey(product, key));
  if (!own.length && isJdkDistribution(product)) {
    own = entries.filter(({ key }) => JAVA_GROUP_NAMES.includes(manifestSubject(key)));
  }
  if (own.length > 0) {
    const values = new Set(
      own.map(({ key, value }) => {
        // A quoted comparison operand (python_version >= "3.8") retains the operator.
        const clean = value.replaceAll(/["']/g, '');
        const bound = boundKeyOperator(product, key);
        return bound && EXACT_VERSION_WITH_SUFFIX.test(clean) ? `${bound} ${clean}` : clean;
      }),
    );
    const [value] = values;
    return values.size === 1 && value ? value : null;
  }
  const [only, ...rest] = entries;
  if (only && rest.length === 0 && !only.inDependencyBlock && only.parentKey === undefined) {
    if (GENERIC_VERSION_KEYS.has(only.key.trim().toLowerCase())) {
      return only.value !== '' ? only.value : null;
    }
    const bound = boundKeyOperator(product, only.key);
    if (bound) {
      if (only.value === '') return null;
      return COMPARISON_START.test(only.value) ? only.value : `${bound} ${only.value}`;
    }
  }
  const labelValue = readGenericVersionLabel(product, entries, index);
  if (labelValue !== undefined) return labelValue;
  // Preserve client-only `kubectl version -o json` (`{"clientVersion":{"gitVersion":"..."}}`) for Kubernetes distributions.
  if (
    isKubernetesDistribution(product) &&
    entries.length === 1 &&
    only?.parentKey?.toLowerCase() === 'clientversion' &&
    only.key.toLowerCase() === 'gitversion'
  ) {
    return;
  }
  // An explicit package entry or foreign-subject version key owns its exact value. Incidental banner labels do not.
  return entries.some(
    ({ inDependencyBlock, key, quotedKey, quotedValue, value }) =>
      !/^v?\d/i.test(key) &&
      (COMPARISON_START.test(value) ||
        (EXACT_VERSION_WITH_SUFFIX.test(value) &&
          (braced ||
            quotedKey ||
            quotedValue ||
            inDependencyBlock ||
            hasVersionKeySuffix(key) ||
            JAVA_GROUP_NAMES.includes(manifestSubject(key))))),
  )
    ? null
    : undefined;
}

/** Preserve each unrelated lockfile record as a whole, including its path and version. */
export function uncheckedLockEntries(text: string, product: Product): string[] | undefined {
  if (
    !text.includes('node_modules/') &&
    !text.includes('""') &&
    !text.includes("''") &&
    !/lockfileversion/i.test(text)
  ) {
    return;
  }
  const rows: string[] = [];
  const parsed = parseManifestEntries(text, (name, row) => {
    if (!product.terms.npmPackages.includes(name)) rows.push(row);
  });
  return parsed && (parsed.sawLockPackage || parsed.isNpmLockfile) ? rows : undefined;
}

interface ManifestParent {
  readonly inDependencyBlock: boolean;
  readonly key: string | undefined;
  readonly packageName: string;
  readonly start: number;
}

/** Single-pass parser for JSON, TOML, YAML, and setup.py requirement lines or blocks. */
function parseManifestEntries(
  text: string,
  onPackage?: (name: string, row: string) => void,
): ParsedManifest | undefined {
  const trimmed = text.trim();
  const len = trimmed.length;
  const entries: ManifestEntry[] = [];
  const parents: ManifestParent[] = [];
  let isNpmLockfile = false;
  let sawLockPackage = false;
  let i = 0;
  const skipSpace = () => {
    while (i < len) {
      if (/\s/.test(trimmed[i] ?? '')) {
        i++;
      } else if (trimmed[i] === '#') {
        while (i < len && trimmed[i] !== '\n') i++;
      } else {
        break;
      }
    }
  };
  const readQuoted = (): string | undefined => {
    const quote = trimmed[i];
    if (quote !== '"' && quote !== "'") return;
    i++;
    const start = i;
    while (i < len && trimmed[i] !== quote) {
      i += trimmed[i] === '\\' && i + 1 < len ? 2 : 1;
    }
    if (i >= len) return;
    const value = trimmed.slice(start, i);
    i++;
    return value;
  };
  const skipArray = (): boolean => {
    if (parents.length >= MAX_MANIFEST_DEPTH) return false;
    const stack: ('[' | '{')[] = ['['];
    i++;
    while (i < len && stack.length > 0) {
      const ch = trimmed[i];
      if (ch === '"' || ch === "'") {
        if (readQuoted() === undefined) return false;
        continue;
      }
      if (ch === '#') {
        while (i < len && trimmed[i] !== '\n') i++;
        continue;
      }
      if (ch === '[' || ch === '{') {
        if (parents.length + stack.length >= MAX_MANIFEST_DEPTH) return false;
        stack.push(ch);
        i++;
        continue;
      }
      if (ch === ']' || ch === '}') {
        const open = stack.pop();
        if ((ch === ']' && open !== '[') || (ch === '}' && open !== '{')) return false;
        i++;
        continue;
      }
      i++;
    }
    if (stack.length > 0) return false;
    skipSpace();
    if (trimmed[i] === ',' || trimmed[i] === ';') i++;
    return true;
  };

  skipSpace();
  while (i < len && trimmed[i] === '{') {
    if (parents.length >= MAX_MANIFEST_DEPTH) return;
    parents.push({ inDependencyBlock: false, key: undefined, packageName: '', start: i });
    i++;
    skipSpace();
  }
  const braced = parents.length > 0;
  while (i < len) {
    skipSpace();
    if (i >= len) break;
    if (trimmed[i] === '}') {
      const parent = parents.pop();
      if (!parent) return;
      i++;
      if (parent.packageName) {
        sawLockPackage = true;
        onPackage?.(parent.packageName, trimmed.slice(parent.start, i));
      }
      skipSpace();
      if (trimmed[i] === ',' || trimmed[i] === ';') i++;
      continue;
    }
    const keyStart = i;
    let key: string | undefined;
    let quotedKey = false;
    if (trimmed[i] === '"' || trimmed[i] === "'") {
      quotedKey = true;
      key = readQuoted();
    } else {
      const start = i;
      while (i < len && !/[\s:=<>~^!≥≤≠,{}"';#[\]]/.test(trimmed[i] ?? '')) i++;
      if (i > start) key = trimmed.slice(start, i);
    }
    if (key === undefined) return;
    skipSpace();
    const sep = trimmed[i];
    if (!sep || !REQUIREMENT_SEPARATOR.test(sep)) return;
    // An assignment introduces the value. A comparison belongs to it, including both signs in >=.
    if (sep === ':' || sep === '=') {
      i++;
      skipSpace();
    }
    if (i >= len) return;

    if (trimmed[i] === '{') {
      if (parents.length >= MAX_MANIFEST_DEPTH) return;
      if (key === '') isNpmLockfile = true;
      const top = parents.at(-1);
      parents.push({
        inDependencyBlock:
          (top?.inDependencyBlock ?? false) || DEPENDENCY_SECTIONS.has(key.trim().toLowerCase()),
        key,
        packageName:
          key
            .split(/(?:^|\/)node_modules\//)
            .slice(1)
            .at(-1) ?? '',
        start: keyStart,
      });
      i++;
      continue;
    }
    if (trimmed[i] === '[' && (sep === ':' || sep === '=')) {
      if (!skipArray()) return;
      continue;
    }

    let value: string;
    let quotedValue = false;
    if (trimmed[i] === '"' || trimmed[i] === "'") {
      quotedValue = true;
      const quoted = readQuoted();
      if (quoted === undefined) return;
      value = quoted;
      skipSpace();
      if (trimmed[i] === ',' || trimmed[i] === ';') i++;
    } else if (parents.length === 0) {
      const start = i;
      while (i < len && trimmed[i] !== '\n' && trimmed[i] !== '\r' && trimmed[i] !== '#') i++;
      const rest = trimmed.slice(start, i).trimEnd();
      value = rest.endsWith(',') || rest.endsWith(';') ? rest.slice(0, -1).trimEnd() : rest;
    } else {
      const start = i;
      while (
        i < len &&
        trimmed[i] !== ',' &&
        trimmed[i] !== ';' &&
        trimmed[i] !== '}' &&
        trimmed[i] !== '#' &&
        trimmed[i] !== '\n' &&
        trimmed[i] !== '\r'
      ) {
        i++;
      }
      value = trimmed.slice(start, i).trim();
      if (trimmed[i] === ',' || trimmed[i] === ';') i++;
    }
    if (!quotedValue && value === '') return;
    const top = parents.at(-1);
    const atTopLevel =
      parents.length === 0 || (parents.length === 1 && parents[0]?.key === undefined);
    if (atTopLevel && key.trim().toLowerCase() === 'lockfileversion') {
      isNpmLockfile = true;
    }
    entries.push({
      inDependencyBlock: top?.inDependencyBlock ?? false,
      key,
      packageName: top?.packageName || undefined,
      parentKey: top?.key,
      quotedKey,
      quotedValue,
      value,
    });
  }
  return parents.length === 0 && (entries.length > 0 || sawLockPackage || isNpmLockfile)
    ? { braced, entries, isNpmLockfile, sawLockPackage }
    : undefined;
}

function splitKeyWords(key: string): string[] {
  return key
    .trim()
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[-_.\s]+/)
    .filter(Boolean);
}

function hasVersionKeySuffix(key: string): boolean {
  if (key.includes('/') || key.startsWith('@')) return false;
  const parts = splitKeyWords(key);
  return parts.length >= 2 && VERSION_LABEL_SUFFIXES.has(parts.at(-1) ?? '');
}

function isGenericVersionLabel(key: string): boolean {
  if (key.includes('/') || key.startsWith('@')) return false;
  const parts = splitKeyWords(key);
  if (parts.length === 0) return false;
  if (parts.length === 1) return LONE_VERSION_LABELS.has(parts[0] ?? '');
  if (!VERSION_LABEL_SUFFIXES.has(parts.at(-1) ?? '')) return false;
  const qualifiers = parts.slice(0, -1);
  // Ansible facts like `ansible_distribution_version` describe the host OS, whereas `ansibleVersion` is Ansible itself.
  const checked =
    qualifiers[0] === 'ansible' && qualifiers.length >= 2 ? qualifiers.slice(1) : qualifiers;
  return checked.every((word) => VERSION_LABEL_QUALIFIERS.has(word));
}

function matchesProductValue(product: Product, rawValue: string): boolean {
  const trimmed = rawValue.trim();
  if (trimmed === '') return false;
  if (product.terms.names.includes(compact(trimmed))) return true;
  const lower = trimmed.toLowerCase();
  if (
    product.terms.npmPackages.includes(lower) ||
    product.terms.pypiPackages.includes(lower.replace(/[-_.]+/g, '-')) ||
    productPackages(product).has(lower)
  ) {
    return true;
  }
  if (isJdkDistribution(product) && JAVA_GROUP_NAMES.includes(lower)) {
    return true;
  }
  const valueWords = splitKeyWords(trimmed);
  return valueWords.length > 0 && valueWords.every((word) => product.terms.nameWords.has(word));
}

function hasConflictingIdentity(
  product: Product,
  entries: readonly ManifestEntry[],
  versionLabels: readonly ManifestEntry[],
  index?: SnapshotIndex,
): boolean {
  const isFlatVersion = versionLabels.some(
    ({ key, parentKey }) => parentKey === undefined && key.trim().toLowerCase() === 'version',
  );
  for (const entry of entries) {
    if (entry.inDependencyBlock || entry.parentKey !== undefined) continue;
    const lowerKey = entry.key.trim().toLowerCase();
    if (STRICT_IDENTITY_KEYS.has(lowerKey)) {
      if (!matchesProductValue(product, entry.value)) return true;
      continue;
    }
    if (lowerKey === 'name') {
      if (matchesProductValue(product, entry.value)) continue;
      if (isFlatVersion) return true;
      const named =
        index?.names.get(compact(entry.value)) ??
        index?.packages.get(entry.value.trim().toLowerCase());
      if (named && named.length > 0 && !named.includes(product)) return true;
    }
  }
  return false;
}

function productPackages(product: Product): ReadonlySet<string> {
  const cached = productPackageCache.get(product);
  if (cached) return cached;
  const packages = new Set<string>();
  const add = (id: string) => {
    if (!isPurl(id)) return;
    const { name, path, type } = parsePurl(id);
    if (NON_PACKAGE_PURL_TYPES.has(type)) return;
    packages.add(path);
    if (SYSTEM_PURL_TYPES.has(type) && name) packages.add(name);
    if (type === 'maven' && path.includes('/')) packages.add(path.replaceAll('/', ':'));
  };
  for (const { id, type } of product.identifiers) if (type === 'purl') add(id);
  for (const id of PURL_PACKAGES.get(product.name) ?? []) add(id);
  productPackageCache.set(product, packages);
  return packages;
}

function matchesProductKey(product: Product, key: string): boolean {
  const normalized = key.trim().toLowerCase();
  if (normalized === '') return false;
  const packages = productPackages(product);
  if (packages.has(normalized) || packages.has(normalized.replace(/[_.-]+/g, '-'))) return true;
  if (normalized.includes('/') || normalized.startsWith('@')) return false;
  if (product.terms.names.includes(compact(normalized))) return true;
  const joined = manifestSubject(key);
  return (
    joined !== '' &&
    (product.terms.names.includes(compact(joined)) ||
      (isKubernetesDistribution(product) && KUBERNETES_KEY_SUBJECTS.has(joined)))
  );
}

function manifestSubject(key: string): string {
  return splitKeyWords(key)
    .filter((part) => !MANIFEST_AFFIXES.has(part))
    .join(' ');
}

/** Returns `>=` / `<=` when a manifest key names a lower or upper bound generically or for `product`. */
function boundKeyOperator(product: Product, key: string): '>=' | '<=' | undefined {
  if (key.includes('/') || key.startsWith('@')) return;
  const parts = splitKeyWords(key);
  const hasLower = parts.some((part) => LOWER_BOUND_KEYS.has(part));
  const hasUpper = parts.some((part) => UPPER_BOUND_KEYS.has(part));
  if (hasLower === hasUpper) return;
  const rest = parts.filter((part) => !MANIFEST_AFFIXES.has(part)).join(' ');
  const isOwn =
    rest === '' ||
    product.terms.names.includes(compact(rest)) ||
    (isKubernetesDistribution(product) && KUBERNETES_KEY_SUBJECTS.has(rest)) ||
    (isJdkDistribution(product) && JAVA_GROUP_NAMES.includes(rest));
  return isOwn ? (hasLower ? '>=' : '<=') : undefined;
}

/** Folds the text, writes its words as signs, and drops the product's own name and its qualifiers. */
function plain(text: string, ownWords: ReadonlySet<string> = new Set()): string {
  const signed = fold(text.replaceAll('≠', '!='))
    .replaceAll('≥', '>=')
    .replaceAll('≤', '<=')
    .replace(/ ?[–—] ?/g, ' - ')
    // The target frameworks of a .NET project file: `net6.0;net8.0`.
    .replace(/(?<![\w.])net(?:coreapp)?(?=\d)/g, '')
    .replace(/(?<!\w)(min(?:imum)?|max(?:imum)?)[-_](?:version|release|ver)(?!\w)/g, '$1')
    .replace(/(?<![\w.])\.?[a-z]{2,}(?:\.[a-z]+)*(?![\w.])/g, (word) =>
      ownWords.has(word) || QUALIFIERS.has(word) ? '' : word,
    )
    .replace(/\s+/g, ' ')
    .trim();
  const spoken = SPOKEN.reduce(writeSigns, signed);
  return COMPARISON.test(spoken)
    ? spoken.replace(/ (?:required|needed|supported|only)$/, '')
    : spoken;
}

/** Writes the first place where the words of a pattern stand with signs: `3.8 or later` as `>=3.8`. */
function writeSigns(text: string, words: RegExp): string {
  const found = words.exec(text);
  if (!found) return text;
  const { before = '', ...versions } = found.groups ?? {};
  const signs = Object.entries(versions).map(([name, one]) => `${SPOKEN_SIGNS.get(name)}${one}`);
  const start = found.index - before.length;
  return text.slice(0, start) + signs.join(' ') + text.slice(found.index + found[0].length);
}

/** Takes the text apart. Undefined unless all of it is versions, signs, and what joins them. */
function readAlternatives(text: string): Range | undefined {
  const alternatives: Bound[][] = [];
  let end = 0;
  let isLoose = true;
  for (const part of text.matchAll(PART)) {
    const { bare, joint = '', pre, sign, version = '' } = part.groups ?? {};
    end = part.index + part[0].length;
    if (alternatives.length > 0) isLoose &&= /^\s*[,;/]\s*$/.test(joint);
    const last = alternatives.at(-1);
    const bound = toBound(sign, bare ?? version, Boolean(pre));
    const isBeside = last?.[0]?.operator !== undefined && bound.operator !== undefined;
    if (last && joint === '' && !isBeside) return;
    if (!last && joint !== '') return;
    if (last && isBeside && !/\||or/.test(joint)) last.push(bound);
    else alternatives.push([bound]);
  }
  if (end < text.length) return;
  const [only, ...others] = alternatives;
  // One version, with nothing or an equals sign in front, is an exact one.
  const isExact = others.length === 0 && only?.length === 1 && (only[0]?.operator ?? '=') === '=';
  if (!only || isExact) return;
  return { alternatives, isLoose: isLoose && alternatives.every(([bound]) => !bound?.operator) };
}

/** The ends of a dashed range, as written and as numbers. */
interface Dashed {
  readonly from: string;
  readonly high: readonly number[];
  readonly low: readonly number[];
  readonly to: string;
}

/**
 * Reads a dash between two numbers as a range from the lower to the higher. A dash also stands inside
 * the name of one release: in `2022 - 17.14` the second number counts differently, in `8 - 8.10` it is
 * a finer form of the first, and in `15.5-0` it is a build.
 */
function readDashed(text: string): Dashed | undefined {
  const {
    dash,
    from = '',
    high: last = '',
    low: first = '',
    to = '',
  } = DASHED.exec(text)?.groups ?? {};
  if (dash === undefined) return;
  const [low, high] = [numericParts(first), numericParts(last)];
  const isRising = sharesScale(low, high) && compareNumbers(low, high) < 0 && !covers(low, high);
  const isAlike = low.length === high.length && low.length <= MAX_JOINED_COMPONENTS;
  return isRising && (dash !== '-' || isAlike) ? { from, high, low, to } : undefined;
}

/** A dashed range, when both ends are releases of the product. `10-1809` is one release of Windows. */
function readDashedRange(product: Product, text: string): Range | undefined {
  const dashed = readDashed(text);
  if (!dashed) return;
  const isRelease = (numbers: readonly number[]) =>
    placeCycles(product.cycles, numbers).some(({ numbers: own }) => covers(own, numbers));
  return isRelease(dashed.low) && isRelease(dashed.high)
    ? {
        alternatives: [[toBound('>=', dashed.from), toBound('<=', dashed.to)]],
        isLoose: false,
      }
    : undefined;
}

function toBound(sign: string | undefined, version: string, hasPre = false): Bound {
  const text = version.replace(/\.[x*]$/, '');
  let operator = SIGNS.get(sign ?? '');
  if (hasPre) {
    // A prerelease (`-0`, `-alpha.1`, `~`) sorts strictly before its bare version.
    if (operator === '>') operator = '>=';
    else if (operator === '<=') operator = '<';
  }
  return { operator, text, isWildcard: text !== version };
}

/** Every spelling of a sign. `~`, `~=`, and `~>` let the last component rise. */
const SIGNS: ReadonlyMap<string, Operator> = new Map([
  ['!=', '!='],
  ['<', '<'],
  ['<<', '<'],
  ['<=', '<='],
  ['=<', '<='],
  ['=', '='],
  ['==', '='],
  ['===', '='],
  ['>', '>'],
  ['>>', '>'],
  ['>=', '>='],
  ['=>', '>='],
  ['^', '^'],
  ['~', '~'],
  ['~=', '~'],
  ['~>', '~'],
]);

/** The number of a bound on the scale the product's cycles are named on: Java 1.8 is 8. */
function readNumbers(product: Product, { text }: Bound): readonly number[] {
  return readVersionTokens(product, text)[0]?.numbers ?? [];
}

/**
 * Whether some version of a release satisfies a bound. A release covers every version under its
 * number, so `>3.2.1` allows 3.2, and `>3.2` does not.
 */
function allows(
  { isWildcard, numbers: bound, operator }: Bound & { readonly numbers: readonly number[] },
  release: readonly number[],
): boolean {
  const isUnder = startsWithNumbers(release, bound);
  const order = compareNumbers(release, bound);
  switch (operator) {
    case '>=':
      return covers(release, bound) || order > 0;
    case '<=':
      return covers(release, bound) || order < 0;
    case '>':
      return covers(release, bound) ? !isUnder : order > 0;
    case '<':
      return !isUnder && order < 0;
    case '!=':
      return !(isWildcard && isUnder);
    case '^':
    case '~': {
      const fixed = operator === '^' ? bound.findIndex((part) => part > 0) + 1 : bound.length - 1;
      const kept = bound.slice(0, Math.max(1, fixed));
      return covers(release, kept) && (covers(release, bound) || order > 0);
    }
    default:
      return covers(release, bound);
  }
}

/** Whether one number is a finer form of the other: a release and its patch, or a major and a minor. */
function covers(a: readonly number[], b: readonly number[]): boolean {
  return startsWithNumbers(a, b) || startsWithNumbers(b, a);
}

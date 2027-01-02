/**
 * @fileoverview Separate version output from independent rows before whitespace folding.
 * @module services/resolver/inventory-rows
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { cyclesOf, findsCycle } from './cycle-hit.js';
import { findCycle } from './find-cycle.js';
import { splitHost } from './find-host.js';
import { findProduct } from './find-product.js';
import { availablePackage, firstRequirement } from './list-parts.js';
import { compact } from './normalize.js';
import { packageRows } from './package-tree.js';
import { powerShellTable } from './powershell-table.js';
import { readCycle } from './read-cycle.js';
import { ownsDebPackage } from './version-range.js';

interface InventoryRows {
  /** Full output left after dropping a leading prompt line; read as a normal version field. */
  readonly fullOutput?: true;
  readonly others: string;
  readonly tree: string;
  /** Already separated records whose fields must stay together in the notice. */
  readonly unchecked?: string[];
}

interface PromptSplit {
  readonly command: string;
  readonly kind: 'repl' | 'shell' | 'sql';
  readonly output: string;
  readonly prefix: string;
}

const NVM_ROW =
  /^(?:->\s|v?\d+(?:\.\d+)*$|system$|[\w.*/-]+\s+->\s|(?:.*[$%#>]\s+)?nvm\s+(?:ls|list)\b)/i;

const DIRECT_VERSION_FLAGS: ReadonlySet<string> = new Set([
  '-v',
  '--version',
  '-version',
  'version',
  'versions',
]);

const APACHE_OWNERS = ['apache-http-server'];
const MARIADB_OWNERS = ['mariadb', 'amazon-rds-mariadb'];
const MONGODB_OWNERS = ['mongodb', 'amazon-documentdb'];
const MYSQL_OWNERS = [
  'mysql',
  'mariadb',
  'amazon-rds-mysql',
  'amazon-aurora-mysql',
  'azure-database-for-mysql',
  'amazon-rds-mariadb',
];
const MYSQL_SQL_OWNERS = [...MYSQL_OWNERS, 'vitess'];
const POSTGRES_OWNERS = [
  'postgresql',
  'amazon-rds-postgresql',
  'amazon-aurora-postgresql',
  'azure-database-for-postgresql',
  'heroku-postgres',
];
const POSTGRES_SQL_OWNERS = [...POSTGRES_OWNERS, 'cockroachdb'];
const POWERSHELL_OWNERS = ['powershell', 'windows-powershell'];
const SELECT_AT_VERSION_OWNERS = ['mssqlserver', ...MYSQL_SQL_OWNERS];
const SELECT_VERSION_FUNC_OWNERS = [
  ...POSTGRES_SQL_OWNERS,
  ...MYSQL_SQL_OWNERS,
  'clickhouse',
  'duckdb',
];

/** Direct version-query executables mapped to every catalog product whose version they can report. */
const COMMAND_OWNERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['ansible', ['ansible', 'ansible-core']],
  ['apache2', APACHE_OWNERS],
  ['apachectl', APACHE_OWNERS],
  ['argo', ['argo-workflows', 'argo-cd']],
  ['httpd', APACHE_OWNERS],
  [
    'kubectl',
    [
      'kubernetes',
      'amazon-eks',
      'google-kubernetes-engine',
      'azure-kubernetes-service',
      'alibaba-ack',
    ],
  ],
  ['liquibase', ['liquibase', 'liquibase-secure']],
  ['mariadb', MARIADB_OWNERS],
  ['mariadbd', MARIADB_OWNERS],
  ['mongo', MONGODB_OWNERS],
  ['mongod', MONGODB_OWNERS],
  ['mongosh', MONGODB_OWNERS],
  ['mysql', MYSQL_OWNERS],
  ['mysqld', MYSQL_OWNERS],
  ['powershell', POWERSHELL_OWNERS],
  ['psql', POSTGRES_OWNERS],
  ['pwsh', POWERSHELL_OWNERS],
  ['redis-server', ['redis']],
]);

/** Bounded line-start prompt prefixes (O(1) per line, never matching ranges or inline comments). */
const REPL_PROMPT = /^>>>[ \t]+/;
const WINDOWS_PROMPT =
  /^(?:PS(?:[ \t]+(?:[A-Za-z]:\\|[/~])[^>\r\n]{0,120})?|[A-Za-z]:\\[^>\r\n]{0,120})>[ \t]+/;
const SQLCMD_PROMPT = /^\d{1,6}>[ \t]+(?=[a-zA-Z])/;
const PSQL_PROMPT = /^[\w.-]{1,40}(?:=>|[=-]#)[ \t]+(?=[a-zA-Z\\])/;
const NAMED_DB_PROMPT =
  /^(?:MariaDB[ \t]+\[[^\]\r\n]{1,40}\]|[\w.@:/-]{1,40}(?:[ \t]+\[[^\]\r\n]{1,40}\][ \t]+[\w.-]{1,40})?)>[ \t]+/;
const BARE_ANGLE_PROMPT = /^>[ \t]+/;
const BRACKET_SHELL_PROMPT = /^\[[^\s\]\r\n]{1,80}(?:[ \t]+[^\]\r\n]{1,80})?\][$%#][ \t]+/;
const BRANCH_SUFFIX = String.raw`(?:[ \t]{1,8}\([^)\r\n]{1,40}\))?`;
const USER_HOST_SHELL_PROMPT = new RegExp(
  String.raw`^(?:\([^)\r\n]{1,40}\)[ \t]{1,8})?[\w.-]{1,64}@[\w.-]{1,120}(?::[^\s$%#\r\n]{0,120}|[ \t]{1,8}[^\s$%#\r\n]{1,120})?${BRANCH_SUFFIX}[ \t]{0,8}[$%][ \t]+`,
);
const USER_HOST_ROOT_PROMPT = new RegExp(
  String.raw`^(?:\([^)\r\n]{1,40}\)[ \t]{1,8})?[\w.-]{1,64}@[\w.-]{1,120}(?::[^\s$%#\r\n]{0,120}|[ \t]{1,8}[~/][^\s$%#\r\n]{0,120})?${BRANCH_SUFFIX}[ \t]{0,8}#[ \t]+`,
);
const PATH_SHELL_PROMPT = new RegExp(
  String.raw`^(?:~(?:\/[^\s$%#\r\n]{0,120})?|\/[^\s$%#\r\n]{0,120})${BRANCH_SUFFIX}[ \t]{0,8}[$%#][ \t]+`,
);
const NAMED_SHELL_PROMPT = /^[a-z][\w.-]{0,30}[$%][ \t]+/i;
const BARE_SHELL_PROMPT = /^[$%][ \t]+(?=[a-zA-Z./~$\\('"])/;
const BARE_ROOT_PROMPT = /^#[ \t]+(?=[a-zA-Z./~$\\])/;

const VERSION_FLAG_ARG = String.raw`[ \t]+(?:-v|--version|-version|version)\b`;
const NAMED_DB_VERSION_COMMAND = new RegExp(String.raw`^[a-z][\w.-]*${VERSION_FLAG_ARG}`, 'i');
const ROOT_VERSION_COMMAND = new RegExp(String.raw`^[\w./~$-]+${VERSION_FLAG_ARG}`, 'i');
const NAMED_DB_COMMAND = new RegExp(
  String.raw`^(?:db\.version\(\)|(?:select|show|call|describe|explain|info|status|version)\b|\\\w+|[a-z][\w.]*\([^)\r\n]*\)|[a-z][\w.-]*${VERSION_FLAG_ARG})`,
  'i',
);
const BARE_ANGLE_COMMAND = new RegExp(
  String.raw`^(?:db\.version\(\)|(?:select|show)\b|[a-z][\w./-]*${VERSION_FLAG_ARG}|[a-z][\w.]*\(\))`,
  'i',
);

const SQL_CONTINUATION =
  /^(?:\d{1,6}>(?:[ \t]+.*)?|[\w.-]{1,40}(?:->|[=-]#)[ \t]+.*|(?:->|\.\.\.)[ \t]+.*)$/;
const SQL_BORDER = /^[+|\s-]+$/;
const SQL_HEADER =
  /^\|?[ \t]*(?:@@version|server_version|version(?:\(\))?|sqlite_version\(\)|banner(?:_full)?|variable_name[ \t]*\|[ \t]*value)[ \t]*\|?$/i;
const SQL_ROW_COUNT = /^(?:\(\d+ rows?\)|\d+ rows? in set\b.*|\(\d+ rows? affected\))$/i;

const INVENTORY_FIELD_START = /^(?:Metadata-Version|Version|Name|Host Name|Requires-Python):/i;
const MAVEN_XML_START = /^<(?:dependency|dependencies|project|groupId|artifactId|version)\b/i;

/** Finds the offset of the first line-leading Maven XML block (allowing leading XML comments) in one O(n) pass. */
function findMavenXmlStart(text: string): number {
  if (!text.includes('<')) return -1;
  let i = 0;
  let commentBlockStart = -1;
  while (i < text.length) {
    const lineStart = i;
    while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
    while (text.startsWith('<!--', i)) {
      if (commentBlockStart < 0) commentBlockStart = lineStart;
      const end = text.indexOf('-->', i + 4);
      if (end < 0) return -1;
      i = end + 3;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
    }
    if (text[i] === '\n' || text[i] === '\r') {
      if (text[i] === '\r') i++;
      if (text[i] === '\n') i++;
      continue;
    }
    if (text[i] === '<' && MAVEN_XML_START.test(text.slice(i, i + 20))) {
      return commentBlockStart >= 0 ? commentBlockStart : lineStart;
    }
    commentBlockStart = -1;
    const nl = text.indexOf('\n', i);
    i = nl < 0 ? text.length : nl + 1;
  }
  return -1;
}

function extractMavenXml(text: string, xmlStart: number): InventoryRows | undefined {
  const end = text.lastIndexOf('>');
  if (end < xmlStart) return;
  const before = text.slice(0, xmlStart).trim();
  const after = text.slice(end + 1).trim();
  if (after.includes('<')) return { tree: text.slice(xmlStart), others: before };
  return {
    tree: text.slice(xmlStart, end + 1),
    others: [before, after].filter(Boolean).join('\n'),
  };
}

/** nvm prints aliases with arrows too. Only an arrow at the start marks the active runtime. */
function activeNode(text: string, ownsNode: boolean): InventoryRows | undefined {
  const lines = text
    .trim()
    .split(/[\r\n]+/)
    .map((line) => line.trim());
  const active = lines.filter((line) => /^->\s/.test(line));
  if (!active.length) return;
  const versions = new Set(active.map((line) => /^->\s+(v?\d+(?:\.\d+)*)$/i.exec(line)?.[1]));
  const [only] = versions;
  const others = lines.filter((line) => !NVM_ROW.test(line));
  return { tree: ownsNode && only && versions.size === 1 ? only : '', others: others.join('\n') };
}

function resolveRequestedProducts(
  index: SnapshotIndex,
  requested: string | readonly Product[] | undefined,
): readonly Product[] | undefined {
  if (!requested) return;
  if (typeof requested !== 'string') return requested.length > 0 ? requested : undefined;
  const trimmed = requested.trim();
  if (!trimmed) return;
  let hit = findProduct(index, trimmed, '');
  if (hit.kind === 'none') {
    const host = splitHost(index, trimmed);
    if (host.text && host.text !== trimmed) hit = findProduct(index, host.text, '');
  }
  if (hit.kind === 'product') return [hit.product];
  return hit.kind === 'products' ? hit.products : undefined;
}

function normalizePypiName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

function matchInventoryName(
  product: Product,
  name: string,
  index: SnapshotIndex,
): { readonly owned: boolean; readonly phrase: string } {
  if (product.terms.pypiPackages.includes(normalizePypiName(name))) {
    return { owned: true, phrase: '' };
  }
  if (product.terms.names.includes(compact(name))) return { owned: true, phrase: '' };
  const hit = findProduct(index, name, '');
  if (hit.kind === 'product' && hit.product === product) {
    return { owned: true, phrase: hit.phrase };
  }
  if (/^[\w.+-]+$/.test(name) && ownsDebPackage(product, name, index)) {
    return { owned: true, phrase: '' };
  }
  return { owned: false, phrase: '' };
}

/**
 * Positive ownership check for `Name:` in `Name:`/`Version:` inventory records.
 * Keeps `Metadata-Version:` rows strictly PyPI-only.
 */
function ownsInventoryName(
  product: Product,
  name: string,
  index: SnapshotIndex,
  hasMetadataVersion: boolean,
): boolean {
  if (hasMetadataVersion) return product.terms.pypiPackages.includes(normalizePypiName(name));
  return matchInventoryName(product, name, index).owned;
}

/** Confirms that a release phrase embedded in `Name:` agrees with `Version:`. */
function phraseAgreesWithVersion(
  index: SnapshotIndex,
  product: Product,
  phrase: string,
  versionValue: string,
): boolean {
  const fromRelease = findCycle(index, product, versionValue);
  if (!findsCycle(fromRelease)) return false;
  const phraseCycles = cyclesOf(findCycle(index, product, phrase));
  if (phraseCycles.length === 0) return true;
  const releaseCycles = new Set(cyclesOf(fromRelease));
  const agreedCycles = cyclesOf(readCycle(index, product, phrase, versionValue));
  return (
    agreedCycles.length > 0 &&
    agreedCycles.every((cycle) => releaseCycles.has(cycle) && phraseCycles.includes(cycle))
  );
}

/**
 * Canonicalizes a display/package `Name:` line to `product.name` when it positively identifies
 * `product` and its release phrase (if any) agrees with `Version:`. Leaves conflicts and
 * `Metadata-Version:` rows untouched so `readManifestRange` rejects them cleanly.
 */
function canonicalizeNameField(
  metadata: readonly string[],
  product: Product | undefined,
  index: SnapshotIndex,
): readonly string[] {
  if (!product || metadata.some((line) => /^Metadata-Version:/i.test(line.trimStart()))) {
    return metadata;
  }
  const nameIndices: number[] = [];
  const versionValues: string[] = [];
  let nameValue = '';
  for (let i = 0; i < metadata.length; i++) {
    const trimmed = (metadata[i] ?? '').trimStart();
    const nameMatch = /^Name:[ \t]*(.*)$/i.exec(trimmed);
    if (nameMatch) {
      nameIndices.push(i);
      nameValue = (nameMatch[1] ?? '').trim();
      continue;
    }
    const verMatch = /^Version:[ \t]*(.*)$/i.exec(trimmed);
    if (verMatch) versionValues.push((verMatch[1] ?? '').trim());
  }
  const [nameIndex] = nameIndices;
  const [versionValue] = versionValues;
  if (
    nameIndex === undefined ||
    nameIndices.length !== 1 ||
    versionValues.length !== 1 ||
    !nameValue ||
    !versionValue
  ) {
    return metadata;
  }
  const ownership = matchInventoryName(product, nameValue, index);
  if (!ownership.owned) return metadata;
  if (
    ownership.phrase !== '' &&
    !phraseAgreesWithVersion(index, product, ownership.phrase, versionValue)
  ) {
    return metadata;
  }
  return metadata.with(nameIndex, `Name: ${product.name}`);
}

function lookupProducts(index: SnapshotIndex, slugs: readonly string[]): Product[] {
  const products: Product[] = [];
  for (const slug of slugs) {
    const product = index.byName.get(slug);
    if (product) products.push(product);
  }
  return products;
}

/**
 * Returns the catalog products that own a direct version query, or undefined for general commands
 * (such as `cat`, `sw_vers`, `python -c`, `psql -c`, `php bin/cake.php version`).
 */
function directCommandOwners(
  index: SnapshotIndex,
  command: string,
  kind: PromptSplit['kind'],
  prefix: string,
): readonly Product[] | undefined {
  if (kind === 'repl') return;
  const trimmed = command.trim();
  if (/^db\.version\(\)\s*;?$/i.test(trimmed)) return lookupProducts(index, MONGODB_OWNERS);
  if (/^show\s+server_version\s*;?$/i.test(trimmed)) return lookupProducts(index, POSTGRES_OWNERS);
  if (/^select\s+@@version\s*;?$/i.test(trimmed)) {
    return lookupProducts(
      index,
      /^mariadb\b/i.test(prefix)
        ? MARIADB_OWNERS
        : /^mysql\b/i.test(prefix)
          ? MYSQL_SQL_OWNERS
          : SELECT_AT_VERSION_OWNERS,
    );
  }
  if (/^select\s+version\(\s*\)\s*;?$/i.test(trimmed)) {
    return lookupProducts(
      index,
      /^mariadb\b/i.test(prefix)
        ? MARIADB_OWNERS
        : /^mysql\b/i.test(prefix)
          ? MYSQL_SQL_OWNERS
          : /(?:=>|[=-]#)[ \t]+$/.test(prefix)
            ? POSTGRES_SQL_OWNERS
            : SELECT_VERSION_FUNC_OWNERS,
    );
  }
  if (/^select\s+(?:banner(?:_full)?|\*)\s+from\s+v\$version\b/i.test(trimmed)) {
    return lookupProducts(index, ['oracle-database']);
  }
  if (/^select\s+version_no\s+from\s+apex_release\b/i.test(trimmed)) {
    return lookupProducts(index, ['oracle-apex']);
  }
  if (/^select\s+sqlite_version\(\s*\)\s*;?$/i.test(trimmed)) {
    return lookupProducts(index, ['sqlite']);
  }
  if (
    /^show\s+(?:global\s+|session\s+)?variables\s+like\s+['"]version%?['"]\s*;?$/i.test(trimmed)
  ) {
    return lookupProducts(index, /^mariadb\b/i.test(prefix) ? MARIADB_OWNERS : MYSQL_SQL_OWNERS);
  }
  if (kind !== 'shell') return;
  const tokens = trimmed.split(/[ \t]+/);
  let offset = 0;
  if (tokens[0]?.toLowerCase() === 'sudo' && tokens[1] && !tokens[1].startsWith('-')) offset = 1;
  const rawExe = tokens[offset];
  const flag = tokens[offset + 1]?.toLowerCase();
  if (!rawExe || !flag || !DIRECT_VERSION_FLAGS.has(flag)) return;
  const base = rawExe
    .split(/[\\/]/)
    .at(-1)
    ?.toLowerCase()
    .replace(/\.exe$/, '');
  if (!base) return;
  const exe = /^python[23](?:\.\d+)?$/.test(base) ? 'python' : base;
  const mapped = COMMAND_OWNERS.get(exe);
  const owners = mapped ? lookupProducts(index, mapped) : index.names.get(compact(exe));
  return owners && owners.length > 0 ? owners : undefined;
}

/** Strips a leading shell, Windows, database, or REPL prompt line without scanning past line 1. */
function parsePrompt(text: string): PromptSplit | undefined {
  const trimmed = text.trimStart();
  const lineEnd = trimmed.search(/[\r\n]/);
  const firstLine = (lineEnd < 0 ? trimmed : trimmed.slice(0, lineEnd)).trimEnd();
  const rest = lineEnd < 0 ? '' : trimmed.slice(lineEnd).replace(/^[\r\n]+/, '');
  const toSplit = (kind: PromptSplit['kind'], match: RegExpExecArray): PromptSplit => ({
    kind,
    prefix: match[0],
    command: firstLine.slice(match[0].length),
    output: rest,
  });

  const repl = REPL_PROMPT.exec(firstLine);
  if (repl) {
    const remaining = rest ? rest.split(/\r?\n/) : [];
    let i = 0;
    while (
      i < remaining.length &&
      /^(?:>>>|\.\.\.)(?:[ \t]|$)/.test((remaining[i] ?? '').trimStart())
    ) {
      i++;
    }
    return {
      kind: 'repl',
      prefix: repl[0],
      command: firstLine.slice(repl[0].length),
      output: remaining.slice(i).join('\n').trim(),
    };
  }

  const win = WINDOWS_PROMPT.exec(firstLine);
  if (win) return toSplit('shell', win);

  const sql = SQLCMD_PROMPT.exec(firstLine) ?? PSQL_PROMPT.exec(firstLine);
  if (sql) return toSplit('sql', sql);

  const namedDb = NAMED_DB_PROMPT.exec(firstLine);
  if (namedDb) {
    const command = firstLine.slice(namedDb[0].length);
    if (NAMED_DB_COMMAND.test(command)) {
      const kind =
        NAMED_DB_VERSION_COMMAND.test(command) && !/^(?:select|show)\b/i.test(command)
          ? 'shell'
          : 'sql';
      return toSplit(kind, namedDb);
    }
  }

  const bareAngle = BARE_ANGLE_PROMPT.exec(firstLine);
  if (bareAngle) {
    const command = firstLine.slice(bareAngle[0].length);
    if (BARE_ANGLE_COMMAND.test(command)) {
      const kind = /^(?:db\.version\(\)|(?:select|show)\b)/i.test(command) ? 'sql' : 'shell';
      return toSplit(kind, bareAngle);
    }
  }

  const shell =
    BRACKET_SHELL_PROMPT.exec(firstLine) ??
    USER_HOST_SHELL_PROMPT.exec(firstLine) ??
    USER_HOST_ROOT_PROMPT.exec(firstLine) ??
    PATH_SHELL_PROMPT.exec(firstLine) ??
    NAMED_SHELL_PROMPT.exec(firstLine) ??
    BARE_SHELL_PROMPT.exec(firstLine);
  if (shell) return toSplit('shell', shell);

  const bareRoot = BARE_ROOT_PROMPT.exec(firstLine);
  if (bareRoot && (rest !== '' || ROOT_VERSION_COMMAND.test(firstLine.slice(bareRoot[0].length)))) {
    return toSplit('shell', bareRoot);
  }
  return;
}

/** Strips SQL prompt continuations (`2> go`), ASCII table chrome, and row-count trailers. */
function cleanSqlOutput(output: string): string {
  if (!output) return '';
  const rawLines = output.split(/\r?\n/);
  let start = 0;
  while (start < rawLines.length) {
    const line = (rawLines[start] ?? '').trim();
    if (!line || SQL_CONTINUATION.test(line)) {
      start++;
      continue;
    }
    break;
  }
  const kept: string[] = [];
  for (let i = start; i < rawLines.length; i++) {
    const line = (rawLines[i] ?? '').trim();
    if (!line || SQL_BORDER.test(line) || SQL_HEADER.test(line) || SQL_ROW_COUNT.test(line)) {
      continue;
    }
    kept.push(
      line.startsWith('|') && line.endsWith('|') && line.length > 1
        ? line.slice(1, -1).trim()
        : line,
    );
  }
  return kept.filter(Boolean).join('\n');
}

function isPowerShell(requested: readonly Product[] | undefined): boolean {
  return (
    requested?.some(
      (product) => product.name === 'powershell' || product.name === 'windows-powershell',
    ) ?? false
  );
}

/** Parses one `Name:`/`Version:` block (single- or multi-line) and normalizes an owned display name. */
function parseNameVersionBlock(
  lines: readonly string[],
  product: Product | undefined,
  index: SnapshotIndex,
): InventoryRows | undefined {
  const metadata: string[] = [];
  const others: string[] = [];
  let hasIdentity = false;
  let hasVersion = false;
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (!INVENTORY_FIELD_START.test(trimmed)) {
      others.push(line);
      continue;
    }
    if (/^Host Name:/i.test(trimmed)) {
      hasIdentity = true;
      continue;
    }
    metadata.push(line);
    if (/^Version:/i.test(trimmed)) hasVersion = true;
    else if (/^(?:Name|Requires-Python):/i.test(trimmed)) hasIdentity = true;
  }
  if (!hasIdentity || !hasVersion) return;
  const normalized = canonicalizeNameField(metadata, product, index);
  return { tree: normalized.join(' '), others: others.join('\n') };
}

/** Parses `nvm ls` and `$PSVersionTable` before generic prompt stripping can alter them. */
function parseSpecializedInventory(
  text: string,
  requestedProducts: readonly Product[] | undefined,
): InventoryRows | undefined {
  const trimmed = text.trim();
  const firstLine = trimmed.split(/[\r\n]/, 1)[0]?.trimEnd() ?? '';
  if (text.includes('->') && NVM_ROW.test(firstLine)) {
    const ownsNode = requestedProducts?.some((product) => product.name === 'nodejs') ?? false;
    const active = activeNode(text, ownsNode);
    if (active) return active;
  }
  if (/[\r\n]/.test(text) && isPowerShell(requestedProducts)) {
    const table = powerShellTable(trimmed.split(/[\r\n]+/));
    if (table) return table;
  }
  return;
}

/** Parses non-prompt structured inventory formats (XML, apt madison, Name/Version, dependency trees). */
function parseStructuredBody(
  text: string,
  index: SnapshotIndex,
  requestedProducts: readonly Product[] | undefined,
): InventoryRows | undefined {
  const trimmed = text.trim();
  const singleProduct = requestedProducts?.length === 1 ? requestedProducts[0] : undefined;
  const xmlStart = findMavenXmlStart(text);
  if (xmlStart === 0) {
    const maven = extractMavenXml(text, xmlStart);
    if (maven) return maven;
  }
  if (!/[\r\n]/.test(text)) {
    if (INVENTORY_FIELD_START.test(trimmed)) {
      return parseNameVersionBlock(
        trimmed.split(/[ \t](?=[a-z][\w-]*:(?:[ \t]|$))/i),
        singleProduct,
        index,
      );
    }
    return;
  }
  const lines = trimmed.split(/[\r\n]+/);
  const firstLine = lines[0]?.trimEnd() ?? '';
  if (availablePackage(firstLine)) {
    return { tree: firstLine, others: '', unchecked: lines.slice(1) };
  }
  // Keep line boundaries for package fields. Later inventory rows cannot extend their values.
  if (INVENTORY_FIELD_START.test(lines[0] ?? '')) {
    const records = trimmed.split(/\r?\n(?:[ \t]*\r?\n|---\r?\n)/);
    if (records.length > 1 && singleProduct) {
      const owned = records.filter((row) => {
        const name = /^Name:[ \t]*(.+)$/im.exec(row)?.[1]?.trim();
        if (!name) return false;
        const hasMetadataVersion = /^Metadata-Version:/im.test(row);
        return ownsInventoryName(singleProduct, name, index, hasMetadataVersion);
      });
      if (owned.length === 1 && owned[0]) {
        const picked = owned[0];
        const parsed = parseNameVersionBlock(picked.trim().split(/[\r\n]+/), singleProduct, index);
        return {
          tree: parsed?.tree ?? picked,
          others: '',
          unchecked: records.filter((row) => row !== picked).map((row) => row.trim()),
        };
      }
    }
    const block = parseNameVersionBlock(lines, singleProduct, index);
    if (block) return block;
  }
  if (xmlStart > 0) {
    const maven = extractMavenXml(text, xmlStart);
    if (maven) return maven;
  }
  return packageRows(text);
}

/** Resolution and unchecked-item notices must agree about the rows consumed. */
export function inventoryRows(
  text: string,
  index: SnapshotIndex,
  requested: string | readonly Product[] | undefined,
): InventoryRows | undefined {
  const hasNewline = /[\r\n]/.test(text);
  const trimmedStart = text.trimStart();
  if (
    !hasNewline &&
    !trimmedStart.startsWith('->') &&
    !/[$%#>]/.test(trimmedStart) &&
    !INVENTORY_FIELD_START.test(trimmedStart)
  ) {
    return;
  }

  const requestedProducts = resolveRequestedProducts(index, requested);
  const specialized = parseSpecializedInventory(text, requestedProducts);
  if (specialized) return specialized;

  const prompt = parsePrompt(text);
  if (prompt) {
    const owners = directCommandOwners(index, prompt.command, prompt.kind, prompt.prefix);
    if (owners) {
      const allowed = requestedProducts?.some((product) => owners.includes(product)) ?? false;
      if (!allowed) return { tree: '', others: '', unchecked: [text.trim()] };
    }
    const body = prompt.kind === 'sql' ? cleanSqlOutput(prompt.output) : prompt.output.trim();
    if (!body) return { tree: '', others: '' };
    const structured =
      parseSpecializedInventory(body, requestedProducts) ??
      parseStructuredBody(body, index, requestedProducts);
    if (structured) return structured;
    return { tree: firstRequirement(body), others: body, fullOutput: true };
  }

  return parseStructuredBody(text, index, requestedProducts);
}

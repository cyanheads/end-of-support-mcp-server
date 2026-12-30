/**
 * @fileoverview Installed versions in npm, Yarn, pnpm, pipdeptree and uv dependency trees and locks.
 * @module services/resolver/package-tree
 */

import type { Product } from '@/services/snapshot/snapshot-types.js';
import { parsePurl } from './identifiers.js';

const BRANCH = /(?:[└├]─+┬?|[┗┣]━━|[`+]--)\s+/;
const CONNECTOR = new RegExp(`(?:^|[\\s│┃|])${BRANCH.source}`);
const TREE_ROW = new RegExp(`^([\\s│┃|]*)${BRANCH.source}`);
const NPM_HEADER = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+@v?\d\S*(?:\s|$)/i;
const YARN_LOCATOR = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+@npm:/i;
const PIP_PIN = /^[\w.-]+==[\d?]/;
const PIP_CHILD = /^-\s+[\w.-]+(?:\[[\w.,-]+\])?(?:==\S+\s+\[requires:|\s+\[required:)/i;
const YARN_HEADER = /^yarn list v\d/i;
const LOCK_HEADER = /^["']?\/?((?:@[\w.-]+\/)?[\w.-]+)@(.+?)["']?:$/;
const IMPORTER_KEY = /^["']?((?:@[\w.-]+\/)?[\w.-]+)["']?:$/;
const PNPM_EMPTY_SNAPSHOT = /^["']?\/?((?:@[\w.-]+\/)?[\w.-]+)@(.+?)["']?:\s*\{\s*\}$/;
const LOCK_VERSION = /^version:?\s+["']?(v?\d[\w.+-]*)["']?$/;
const LOCK_RESOLUTION = /^resolution:\s+["']?([^"'\s]+)["']?$/;
const PNPM_VERSION = /^(\d+(?:\.\d+)*(?:-[\da-z][\da-z.-]*)?(?:\+[\da-z.-]*)?)(?:$|[(_])/i;
const PNPM_FIELD =
  /^(?:resolution|engines|dependencies|optionalDependencies|peerDependencies|peerDependenciesMeta|transitivePeerDependencies|dev|os|cpu|libc|hasBin|deprecated|id):/;
const PNPM_NON_REGISTRY = /\b(?:directory:|type:\s*(?:git|directory)\b)/i;
const TREE_MESSAGE =
  /^(?:npm (?:error|ERR!|warn|WARN)\s|Resolved \d+ packages? in |(?:\$ )?(?:npm (?:ls|list)|uv (?:pip )?tree|pipdeptree)(?:\s|$))/;
const UV_ROOT = /^[\w.-]+(?:\[[\w.,-]+\])? v\d/i;

/**
 * Reduce a Yarn or pnpm lock stanza to the same locator used by yarn info. Nested dependency
 * fields are requests. A resolution, when present, owns the package even for aliases.
 */
function lockStanzas(rawLines: readonly string[]): { tree: string; others: string } | undefined {
  const lines = rawLines
    .filter((raw) => !raw.trimStart().startsWith('#'))
    .map((line) => line.replace(/[ \t]#.*$/, '').trimEnd());
  const tree: string[] = [];
  const others: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i] ?? '';
    const line = rawLine.trimStart();
    const headerIndent = rawLine.length - line.length;
    const emptySnap = PNPM_EMPTY_SNAPSHOT.exec(line);
    if (emptySnap?.[1] && emptySnap[2]) {
      const snapVer = PNPM_VERSION.exec(emptySnap[2])?.[1];
      if (snapVer) {
        tree.push(`└── ${emptySnap[1]}@npm:${snapVer}`);
        continue;
      }
    }
    const header = LOCK_HEADER.exec(line);
    const pnpmVersion = header?.[2] ? PNPM_VERSION.exec(header[2])?.[1] : undefined;
    const next = lines[i + 1] ?? '';
    const nextBody = next.trimStart();
    const indent = next.length - nextBody.length;
    // pnpm importers place the requested specifier beside the resolved version, without an @ key.
    const importer =
      nextBody.startsWith('specifier:') || nextBody.startsWith('version:')
        ? IMPORTER_KEY.exec(line)?.[1]
        : undefined;
    const isLockBody =
      indent > headerIndent &&
      (importer ||
        /^(?:version[: ]|resolution:)/.test(nextBody) ||
        (pnpmVersion !== undefined && PNPM_FIELD.test(nextBody)));
    if ((!header && !importer && line !== '__metadata:') || !isLockBody) {
      others.push(rawLine);
      continue;
    }
    let version: string | undefined;
    let hasSpecifier = false;
    let resolution: string | undefined;
    let pnpmResolution = false;
    let pnpmNonRegistry = false;
    let inResolution = false;
    while (i + 1 < lines.length) {
      const field = lines[i + 1] ?? '';
      const value = field.trimStart();
      const depth = field.length - value.length;
      if (depth < indent) break;
      if (
        depth === indent &&
        !/^(?:["']?[\w.@/-]+["']?:|(?:version|resolved|integrity) )/.test(value)
      )
        break;
      i++;
      if (depth > indent) {
        if (inResolution && PNPM_NON_REGISTRY.test(value)) pnpmNonRegistry = true;
        continue;
      }
      inResolution = false;
      if (value.startsWith('specifier:')) hasSpecifier = true;
      else if (value.startsWith('resolution:')) {
        const rest = value.slice('resolution:'.length).trim();
        if (rest === '' || rest.startsWith('{')) {
          pnpmResolution = true;
          inResolution = rest === '';
          if (PNPM_NON_REGISTRY.test(rest)) pnpmNonRegistry = true;
        } else {
          resolution = LOCK_RESOLUTION.exec(value)?.[1] ?? '';
        }
      } else if (value.startsWith('version:') || value.startsWith('version ')) {
        if (!importer) version = LOCK_VERSION.exec(value)?.[1];
        else
          version =
            version === undefined
              ? value
                  .slice('version:'.length)
                  .trim()
                  .replace(/^["']|["']$/g, '')
              : '';
      }
    }
    if (importer && hasSpecifier) {
      const alias = NPM_ENTRY.exec(version ?? '')?.groups;
      const locked = PNPM_VERSION.exec(alias?.ref ?? version ?? '')?.[1];
      tree.push(locked ? `└── ${alias?.pkg ?? importer}@npm:${locked}` : '└── (empty)');
      continue;
    }
    if (!header) continue;
    const [, name, request] = header;
    if (pnpmResolution || (resolution === undefined && version === undefined && pnpmVersion)) {
      tree.push(pnpmVersion && !pnpmNonRegistry ? `└── ${name}@npm:${pnpmVersion}` : '└── (empty)');
      continue;
    }
    let locator = resolution;
    if (locator === undefined && version && request && !/^(?!npm:)[a-z]+:/i.test(request)) {
      const alias = request.startsWith('npm:')
        ? NPM_ENTRY.exec(request.slice(4))?.groups?.pkg
        : undefined;
      locator = `${alias ?? name}@npm:${version}`;
    }
    // A malformed or non-registry record must still prevent fallback to its first number.
    if (
      locator &&
      YARN_LOCATOR.test(locator) &&
      (!version || locator.endsWith(`@npm:${version}`))
    ) {
      tree.push(`└── ${locator}`);
    } else {
      tree.push('└── (empty)');
    }
  }
  return tree.length ? { tree: tree.join(' '), others: others.join('\n') } : undefined;
}

function isPipChild(line: string): boolean {
  return PIP_CHILD.test(line.trim()) || (/^\s/.test(line) && PIP_PIN.test(line.trimStart()));
}

/**
 * Separate tree rows before whitespace folding loses indentation. Frozen pipdeptree output
 * uses indentation alone, so preserve that relationship with a branch marker.
 */
export function packageRows(text: string): { tree: string; others: string } | undefined {
  if (!/[\r\n]/.test(text)) return;
  const lines = text.trim().split(/[\r\n]+/);
  // Keep line boundaries for package fields. Later inventory rows cannot extend their values.
  if (/^(?:Metadata-Version|Version|Name|Requires-Python):/i.test(lines[0] ?? '')) {
    const metadata: string[] = [];
    const others: string[] = [];
    for (const line of lines) {
      if (/^(?:Metadata-Version|Version|Name|Requires-Python):/i.test(line.trimStart()))
        metadata.push(line);
      else others.push(line);
    }
    if (
      metadata.some((line) => /^(?:Name|Requires-Python):/i.test(line.trimStart())) &&
      metadata.some((line) => /^Version:/i.test(line.trimStart()))
    )
      return { tree: metadata.join(' '), others: others.join('\n') };
  }
  if ((text.includes('@') && text.includes(':')) || text.includes('specifier:')) {
    const locks = lockStanzas(lines);
    if (locks) return locks;
  }
  const first = lines[0] ?? '';
  let pip = PIP_PIN.test(first);
  const yarn = YARN_HEADER.test(first);
  const npm = NPM_HEADER.test(first);
  const tree = [first];
  const others: string[] = [];
  let dependenciesAt: number | undefined;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const row = line.trim();
    if (!row) continue;
    const branch = TREE_ROW.exec(line);
    const next = lines[i + 1] ?? '';
    if (branch) {
      const depth = branch[1]?.length ?? 0;
      const entry = line.slice(branch[0].length);
      // Yarn lists requested descriptors under both headings. Only their resolutions count.
      if (dependenciesAt !== undefined && depth <= dependenciesAt) dependenciesAt = undefined;
      if (/^(?:Peer )?dependencies:?$/i.test(entry.trim())) dependenciesAt = depth;
      else if (dependenciesAt !== undefined && !entry.includes(' → ')) continue;
      tree.push(row);
    } else if (npm && row === '(empty)') {
      tree.push(row);
    } else if (pip && isPipChild(line)) {
      tree.push(`└── ${row.replace(/^-\s+/, '')}`);
    } else if (
      !/^\s/.test(line) &&
      (PIP_PIN.test(row) || UV_ROOT.test(row)) &&
      (TREE_ROW.test(next) || (PIP_PIN.test(row) && isPipChild(next)))
    ) {
      pip = PIP_PIN.test(row);
      tree.push(`└── ${row}`);
    } else if (NPM_HEADER.test(row) && (TREE_ROW.test(next) || next.trim() === '(empty)')) {
      if (next.trim() === '(empty)') {
        tree.push('└── (empty)');
        i++;
      }
    } else if (
      !TREE_MESSAGE.test(row) &&
      !(yarn && /^Done in [\d.]+s\.$/i.test(row)) &&
      row !== '(*) Package tree already displayed'
    ) {
      others.push(line);
    }
  }
  const joined = tree.join(' ');
  if (!isPackageTree(joined)) return;
  return { tree: joined, others: others.join('\n') };
}

/** Shared by cycle matching and leftover detection, including empty and unrelated trees. */
export function isPackageTree(text: string): boolean {
  return (
    CONNECTOR.test(text) ||
    YARN_HEADER.test(text) ||
    YARN_LOCATOR.test(text) ||
    (text.endsWith('(empty)') && NPM_HEADER.test(text))
  );
}

const NPM_ENTRY = /^(?<pkg>(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@(?<ref>\S+)/i;
const NPM_VERSION = /^(?:npm:)?(v?\d+(?:\.\d+)*(?:[-+][\w.+-]+)?)(?=\s|$)/i;

/** Yarn prints requested descriptors before an arrow and resolved references after it. */
function npmVersion(entry: string, own: readonly string[]): string | undefined {
  const spec = NPM_ENTRY.exec(entry)?.groups;
  if (!spec?.pkg || !spec.ref) return;
  const arrow = entry.indexOf(' →');
  const target = arrow < 0 ? spec.ref : entry.slice(arrow + 2).trimStart();
  const alias = NPM_ENTRY.exec(target)?.groups;
  const pkg = (alias?.pkg ?? spec.pkg).toLowerCase();
  return own.includes(pkg) ? NPM_VERSION.exec(alias?.ref ?? target)?.[1] : undefined;
}

/** Only the leading package is installed. A reverse dependency may quote pins for
 * other packages, including extras and markers, anywhere inside its requirement.
 */
const PYTHON_ENTRY =
  /^(?:[✓⚠✗v!x] (?:[⭐*] )?)?(?<pkg>[\w.-]+)(?:\[[\w.,-]+\])?(?:==| v| \[required: [^\]]*?, installed: | required: \S+ installed: )(?<version>\d[\w.+-]*)(?=[\s,\]]|$)/i;

/** Exact distribution names only. A plain npm root is the user's project. */
export function treeVersions({ terms }: Product, text: string): string[] {
  const versions = new Set<string>();
  if (!terms.npmPackages.length && !terms.pypiPackages.length) return [];
  const [header = '', ...entries] = text.split(CONNECTOR);
  if (terms.npmPackages.length) {
    for (const entry of YARN_LOCATOR.test(header) ? [header, ...entries] : entries) {
      const version = npmVersion(entry, terms.npmPackages);
      if (version) versions.add(version);
    }
  }
  if (terms.pypiPackages.length) {
    for (const entry of [header, ...entries]) {
      const groups = PYTHON_ENTRY.exec(entry)?.groups;
      if (!groups?.pkg || !groups.version) continue;
      const { path } = parsePurl(`pkg:pypi/${groups.pkg}`);
      if (terms.pypiPackages.includes(path)) versions.add(groups.version);
    }
  }
  return [...versions];
}

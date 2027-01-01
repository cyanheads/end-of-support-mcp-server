/**
 * @fileoverview Separate version output from independent rows before whitespace folding.
 * @module services/resolver/inventory-rows
 */

import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { availablePackage } from './list-parts.js';
import { compact } from './normalize.js';
import { packageRows } from './package-tree.js';
import { powerShellTable } from './powershell-table.js';

interface InventoryRows {
  readonly others: string;
  readonly tree: string;
  /** Already separated records whose fields must stay together in the notice. */
  readonly unchecked?: string[];
}

const NVM_ROW =
  /^(?:->\s|v?\d+(?:\.\d+)*$|system$|[\w.*/-]+\s+->\s|(?:.*[$%#>]\s+)?nvm\s+(?:ls|list)\b)/i;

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

/** Executables without a catalog alias of their own. */
const COMMANDS = new Map([
  ['python2', 'python'],
  ['python3', 'python'],
  ['mongod', 'mongodb'],
  ['redis-server', 'redis'],
  ['kubectl', 'kubernetes'],
]);

/** Resolution and unchecked-item notices must agree about the rows consumed. */
export function inventoryRows(
  text: string,
  index: SnapshotIndex,
  requested: string | undefined,
): InventoryRows | undefined {
  if (!/[\r\n]/.test(text) && !text.trimStart().startsWith('->') && !text.includes('@')) return;
  const firstLine =
    text
      .trimStart()
      .split(/[\r\n]/, 1)[0]
      ?.trimEnd() ?? '';
  const owns = (command: string) => {
    const owners = index.names.get(compact(COMMANDS.get(command) ?? command));
    if (!owners) return true;
    const products = index.names.get(compact(requested ?? ''));
    return products?.some((product) => owners.includes(product)) ?? false;
  };
  if (text.includes('->') && NVM_ROW.test(firstLine)) {
    const active = activeNode(text, owns('nodejs'));
    if (active) return active;
  }
  const query = /(?:>|[=-]#)\s*(db\.version\(\)|show\s+server_version|select\s+@@version)\s*;?$/i
    .exec(firstLine)?.[1]
    ?.toLowerCase();
  const executable = /[$%#>]\s+(\S+)\s+(?:-v|--version)\b/i
    .exec(firstLine)?.[1]
    ?.split(/[\\/]/)
    .at(-1)
    ?.toLowerCase();
  if (query || executable) {
    let owner = executable;
    if (query?.startsWith('db.')) owner = 'mongodb';
    else if (query?.startsWith('show')) owner = 'postgresql';
    else if (query) owner = /^mariadb\b/i.test(firstLine) ? 'mariadb' : 'mysql';
    if (owner && !owns(owner)) return { tree: '', others: '', unchecked: [text.trim()] };
    const end = text.search(/[\r\n]/);
    const output =
      end < 0
        ? []
        : text
            .slice(end)
            .trim()
            .split(/[\r\n]+/);
    if (query) {
      const rows = output
        .map((line) => line.trim())
        .filter(
          (line) =>
            !/^(?:[+|-]+|\|? *(?:@@version|server_version) *\|?|\(1 row\)|1 row in set.*)$/i.test(
              line,
            ),
        );
      const value = rows[0]?.replace(/^\||\|$/g, '').trim();
      return { tree: value ?? '', others: rows.slice(1).join('\n') };
    }
    return { tree: output[0] ?? '', others: output.slice(1).join('\n') };
  }
  if (!/[\r\n]/.test(text)) return;
  const lines = text.trim().split(/[\r\n]+/);
  if (requested && /^(?:windows[- ]?)?powershell$/i.test(requested)) {
    const table = powerShellTable(lines);
    if (table) return table;
  }
  if (/^<(?:dependency|dependencies|project)\b/i.test(firstLine)) {
    const end = text.lastIndexOf('>');
    if (end >= 0) return { tree: text.slice(0, end + 1), others: text.slice(end + 1).trim() };
  }
  if (availablePackage(firstLine))
    return { tree: firstLine, others: '', unchecked: lines.slice(1) };
  // Keep line boundaries for package fields. Later inventory rows cannot extend their values.
  if (/^(?:Metadata-Version|Version|Name|Host Name|Requires-Python):/i.test(lines[0] ?? '')) {
    const records = text.trim().split(/\r?\n(?:[ \t]*\r?\n|---\r?\n)/);
    if (records.length > 1 && requested) {
      const [product, ...others] = index.names.get(compact(requested)) ?? [];
      if (product && !others.length) {
        const owned = records.filter((row) => {
          const name = /^Name:[ \t]*(.+)$/im.exec(row)?.[1]?.trim();
          return (
            name &&
            (product.terms.names.includes(compact(name)) ||
              product.terms.pypiPackages.includes(name.toLowerCase()))
          );
        });
        if (owned.length === 1 && owned[0]) {
          const tree = owned[0];
          return {
            tree,
            others: '',
            unchecked: records.filter((row) => row !== tree).map((row) => row.trim()),
          };
        }
      }
    }
    const metadata: string[] = [];
    const others: string[] = [];
    for (const line of lines) {
      if (/^(?:Metadata-Version|Version|Name|Requires-Python):/i.test(line.trimStart()))
        metadata.push(line);
      else if (!/^Host Name:/i.test(line.trimStart())) others.push(line);
    }
    if (
      lines.some((line) => /^(?:Name|Host Name|Requires-Python):/i.test(line.trimStart())) &&
      metadata.some((line) => /^Version:/i.test(line.trimStart()))
    )
      return { tree: metadata.join(' '), others: others.join('\n') };
  }
  return packageRows(text);
}

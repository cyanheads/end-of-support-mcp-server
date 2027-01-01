/**
 * @fileoverview Everyday names used across product lines that the catalog tracks separately.
 * @module services/resolver/shared-name
 */

import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import type { Resolution } from './resolver-types.js';

const LINES: ReadonlyMap<string, readonly [string, string]> = new Map([
  ['.net', ['dotnet', 'dotnetfx']],
  ['powershell', ['powershell', 'windows-powershell']],
  ['angular', ['angular', 'angularjs']],
  ['centos', ['centos', 'centos-stream']],
  ['ansible', ['ansible', 'ansible-core']],
  ['sonarqube', ['sonarqube-community', 'sonarqube-server']],
  ['varnish', ['varnish', 'vinyl-cache']],
  ['activemq', ['apache-activemq', 'apache-artemis']],
  ['liquibase', ['liquibase', 'liquibase-secure']],
  ['ros', ['ros', 'ros-2']],
]);

/** A slug alone loses the distinction between a shared name, a specific edition and an identifier. */
export function siblingRelease(
  index: SnapshotIndex,
  text: string,
  version: string,
  found: Resolution,
) {
  const name = /^\.?[a-z]+/i.exec(text)?.[0];
  if (!name) return;
  const pair = LINES.get(name.toLowerCase());
  if (!pair || (version && text.length !== name.length)) return;
  const [primary, other] = pair;
  if (found.outcome === 'cycle_not_found') {
    if (
      found.source.kind !== 'text' ||
      found.product.name !== primary ||
      found.unreadableRequirement ||
      found.unmatchedVersions
    )
      return;
  } else if (
    found.outcome !== 'product_not_found' ||
    primary !== 'ros' ||
    !index.byName.has(primary)
  )
    return;
  const release = (version || text.slice(name.length).replace(/^(?:: |[ /-])/, '')).replace(
    /^version:? /i,
    '',
  );
  const product = index.byName.get(other);
  if (!product) return;
  if (primary === 'ros') {
    const codename = release.toLowerCase();
    if (!product.cycles.some((cycle) => cycle.name === codename)) return;
  } else if (!/^v?\d+(?:\.\d+)*$/i.test(release)) {
    if (
      primary !== 'powershell' ||
      !/^PSVersion ?[:=]? ?v?\d+(?:\.\d+)*(?: PSEdition ?[:=]? ?Desktop)?$/i.test(release)
    )
      return;
  }
  return { product, version: release };
}

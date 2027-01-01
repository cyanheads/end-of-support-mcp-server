/**
 * @fileoverview The PSVersion row identifies the running shell. CLR and build versions do not.
 * @module services/resolver/powershell-table
 */

const TABLE_ROW =
  /^(?:Name\s+Value$|-+\s+-+$|(?:PSCompatibleVersions|BuildVersion|CLRVersion|WSManStackVersion|PSRemotingProtocolVersion|SerializationVersion|GitCommitId|Platform|OS)\b|(?:PS [^>]*> )?\$PSVersionTable$)/i;

/** Consume only known table rows. Conflicting versions or editions cannot establish a release. */
export function powerShellTable(lines: readonly string[]) {
  let tree: string | undefined;
  const others: string[] = [];
  for (const row of lines) {
    const line = row.trim();
    if (!line || TABLE_ROW.test(line)) continue;
    const version = /^PSVersion(?:\s*[:=])?\s+(v?\d+(?:\.\d+)*)$/i.exec(line)?.[1];
    if (version) {
      if (tree && version !== tree) return;
      tree = version;
    } else if (/^PSVersion\b/i.test(line)) return;
    else if (/^PSEdition\b/i.test(line)) {
      if (!/^PSEdition(?:\s*[:=])?\s+Desktop$/i.test(line)) return;
    } else others.push(row);
  }
  return tree ? { tree, others: others.join('\n') } : undefined;
}

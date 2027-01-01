/**
 * @fileoverview Reads direct Maven dependency coordinates from pasted POM fragments.
 * @module services/resolver/maven-version
 */

interface Element {
  fields: Map<string, string>;
  name: string;
}

const COORDINATE = /^(groupid|artifactid|version)$/;

/** Refuse partial XML and conflicting releases. No entities, includes or property evaluation. */
export function mavenVersion(text: string, packages: ReadonlySet<string>): string | null {
  const lone = /^<version>\s*(v?\d+(?:\.\d+)*)\s*<\/version>$/i.exec(text);
  if (lone?.[1]) return lone[1];

  const stack: Element[] = [];
  let version: string | undefined;
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf('<', cursor);
    if (start < 0) break;
    // Skipping markup inside a coordinate would turn the trailing fragment into the whole value.
    const field = stack.at(-1);
    if (field && COORDINATE.test(field.name) && !text.startsWith('</', start)) return null;
    const value = text.slice(cursor, start).trim();
    if (text.startsWith('<!--', start)) {
      const end = text.indexOf('-->', start + 4);
      if (end < 0) return null;
      cursor = end + 3;
      continue;
    }
    const end = text.indexOf('>', start + 1);
    if (end < 0) return null;
    const tag = text
      .slice(start + 1, end)
      .trim()
      .toLowerCase();
    cursor = end + 1;
    if (tag.endsWith('/') || tag.startsWith('?')) continue;
    if (!tag.startsWith('/')) {
      const name = tag.split(/\s/, 1)[0];
      if (!name || name.includes('<')) return null;
      stack.push({ name, fields: new Map() });
      continue;
    }
    const item = stack.pop();
    if (!item || item.name !== tag.slice(1)) return null;
    const parent = stack.at(-1);
    if (parent?.name === 'dependency' && COORDINATE.test(item.name)) {
      if (parent.fields.has(item.name)) return null;
      parent.fields.set(item.name, value);
    }
    if (item.name !== 'dependency') continue;
    const group = item.fields.get('groupid');
    const artifact = item.fields.get('artifactid');
    if (!group || !artifact || !packages.has(`${group}/${artifact}`.toLowerCase())) continue;
    const release = item.fields.get('version');
    if (!release || !/^v?\d+(?:\.\d+)*$/i.test(release) || (version && release !== version))
      return null;
    version = release;
  }
  return stack.length ? null : (version ?? null);
}

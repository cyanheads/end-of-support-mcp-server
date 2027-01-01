/**
 * @fileoverview Reads endoflife.date product pages in memory. No archive member is extracted to disk.
 * @module services/snapshot/policy-archive
 */

import { gunzipSync } from 'node:zlib';
import { serializationError } from '@cyanheads/mcp-ts-core/errors';
import { unpackTar } from 'modern-tar';

const MAX_COMPRESSED_BYTES = 8 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;

function invalidArchive() {
  return serializationError('The endoflife.date product page archive is invalid or incomplete.', {
    retryable: false,
  });
}

/** Read only regular files directly under products/. Reject a broken copy as a unit. */
export async function readPolicyArchive(response: Response): Promise<ReadonlyMap<string, string>> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > MAX_COMPRESSED_BYTES) throw invalidArchive();
    chunks.push(chunk);
  }
  try {
    return await parsePages(Buffer.concat(chunks, bytes));
  } catch (cause) {
    throw serializationError(
      'Could not decode the endoflife.date product pages.',
      { retryable: false },
      { cause },
    );
  }
}

async function parsePages(compressed: Buffer): Promise<ReadonlyMap<string, string>> {
  const tar = gunzipSync(compressed, { maxOutputLength: MAX_EXPANDED_BYTES });
  const pages = await unpackTar(tar, {
    strict: true,
    filter: ({ name, type }) => type === 'file' && /^[^/]+\/products\/[^/]+\.md$/.test(name),
  });
  const policies = new Map<string, string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const { data } of pages) {
    const lines = decoder.decode(data).split(/\r?\n/);
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 2) throw invalidArchive();
    const fields = lines.slice(1, end).filter((line) => line.startsWith('permalink:'));
    const name = fields[0]
      ?.slice('permalink:'.length)
      .trim()
      .match(/^\/([a-z0-9.+_-]+)\/?$/)?.[1];
    if (!name || fields.length !== 1 || policies.has(name)) throw invalidArchive();
    const text = cleanBody(lines.slice(end + 1).join('\n'));
    if (!text) throw invalidArchive();
    policies.set(name, text);
  }
  if (!policies.size) throw invalidArchive();
  return policies;
}

/** Liquid includes can span several lines. Leave dividers, footnotes and quoted warning text intact. */
function cleanBody(body: string): string {
  const parts: string[] = [];
  let cursor = 0;
  for (;;) {
    const start = body.indexOf('{%', cursor);
    if (start < 0) break;
    const end = body.indexOf('%}', start + 2);
    if (end < 0) throw invalidArchive();
    parts.push(body.slice(cursor, start));
    cursor = end + 2;
  }
  parts.push(body.slice(cursor));
  return parts
    .join('')
    .split('\n')
    .filter((line) => !/^[ \t]*(?:>[ \t]*)?\{:[^}]*\}[ \t]*$/.test(line))
    .join('\n')
    .replaceAll(/\]\(\/(?!\/)/g, '](https://endoflife.date/')
    .trim();
}

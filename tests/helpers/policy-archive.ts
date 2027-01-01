/**
 * @fileoverview Small endoflife.date branch archives for exercising the real archive reader.
 * @module tests/helpers/policy-archive
 */

import { gzipSync } from 'node:zlib';
import { packTar } from 'modern-tar';

export const ARCHIVE_URL =
  'https://codeload.github.com/endoflife-date/endoflife.date/tar.gz/refs/heads/master';

/** Use a filename distinct from the permalink so a filename lookup cannot pass. */
export async function policyArchive(names: string[], text = 'Example policy.'): Promise<Response> {
  const entries = names.map((name, i) => {
    const body = `---\ntitle: Product\npermalink: /${name}\n---\n\n${text}\n`;
    return {
      header: { name: `branch/products/page-${i}.md`, size: Buffer.byteLength(body) },
      body,
    };
  });
  return new Response(gzipSync(await packTar(entries)));
}

/**
 * @fileoverview Reads Markdown back through a real CommonMark parser, so a test asserts what a client
 * that renders `content[]` shows, not which bytes were written. The parser is the one built into Bun,
 * which runs this repository's scripts. Vitest itself runs on Node, so it is called as a subprocess.
 * @module tests/helpers/commonmark
 */

import { execFileSync } from 'node:child_process';

/** Turns a JSON list of Markdown texts on stdin into a JSON list of HTML texts. */
const RENDER = `
const texts = JSON.parse(await Bun.stdin.text());
process.stdout.write(JSON.stringify(texts.map((text) => Bun.markdown.html(text))));
`;

/** Markup the tools write themselves. Any other tag was brought to life by the text around it. */
const AUTHORED = /<\/?(?:p|ul|li|strong|blockquote|pre|code|h2|h3)>/g;

const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&gt;': '>',
  '&lt;': '<',
  '&quot;': '"',
};

/**
 * What a reader sees of each Markdown text: its words, every escape and entity resolved. A link reads
 * as its text and `<its target>`. Any markup the tools never write stays visible as `⟨em⟩`, so text
 * that turned into syntax no longer equals the text it came from.
 */
export function readMarkdown(texts: readonly string[]): string[] {
  const output = execFileSync('bun', ['-e', RENDER], {
    input: JSON.stringify(texts),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return (JSON.parse(output) as string[]).map(readHtml);
}

function readHtml(html: string): string {
  return html
    .replace(/<a href="([^"]*)">(.*?)<\/a>/gs, '$2 &lt;$1&gt;')
    .replace(/<br ?\/?>\n?/g, '\n')
    .replace(AUTHORED, '')
    .replace(/<([^>]*)>/g, '⟨$1⟩')
    .replace(/&(?:amp|gt|lt|quot);/g, (entity) => ENTITIES[entity] ?? entity);
}

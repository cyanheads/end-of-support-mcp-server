/**
 * @fileoverview Takes a text apart at the signs and line breaks that stand between the entries of a
 * list. What a part is about is not judged here.
 * @module services/resolver/list-parts
 */

/** One part of a text, as written. */
export interface ListPart {
  /** The word or sign between this part and the one in front, when it can also stand inside a name. */
  readonly link?: string;
  readonly text: string;
}

/**
 * What stands between entries: a line break, a comma, or a semicolon that no range goes on behind
 * (`>=3.2,<5`), and a word or sign with spaces around it. A bare slash is part of a banner,
 * `nginx/1.18.0`, unless a version stands in front of it and a name with its own behind it:
 * `PHP 7.4/MySQL 5.7`. Expects single spaces.
 */
const SEPARATOR =
  /\n| ?[,;] ?(?![ <>=~^!])| (?<link>and|with|[&+/|]) |(?<=\d)\/(?=[a-z][\w.+-]*(?: [a-z][\w.+-]*){0,3} v?\d)/gi;

/** Where a command goes on with legal text. Nothing behind it is about a version. */
const LEGAL_TEXT = /©|\(c\) ?(?:(?:19|20)\d\d|microsoft)|\bcopyright\b|\ball rights reserved\b/i;

/** The bullet or number of a list entry, or the word before the last one: `- nginx`, `2. redis`, `, and etcd`. */
const MARKER = /^(?:[-*•–]|\d{1,2}[.)]|\[[ x]\]|and|or) /i;

/** A JSON object, with its name in front or without: `"dependencies": { "react": "^17.0.2" }`. */
const OBJECT = /^(?:"[^"\n]*": ?)?\{([\s\S]*)\}[,;]?$/;

const BRACKETS: ReadonlyMap<string, string> = new Map([
  [')', '('],
  [']', '['],
  ['}', '{'],
]);

/**
 * The parts of a text, the empty ones left out. Separators inside brackets count for nothing, since
 * brackets hold details of what is in front of them.
 */
export function splitList(text: string): ListPart[] {
  const [listed = ''] = text.split(LEGAL_TEXT, 1);
  const lines = listed
    .replace(/[^\S\n\r]+/g, ' ')
    .replace(/ ?[\n\r][\n\r ]*/g, '\n')
    .trim();
  // The entries of an object are no details of what is in front of it.
  const spaced = (OBJECT.exec(lines)?.[1] ?? lines).trim();
  const isInside = markBrackets(spaced);
  const parts: ListPart[] = [];
  let start = 0;
  let link: string | undefined;
  const add = (end: number) => {
    const part = spaced
      .slice(start, end)
      .replace(MARKER, '')
      .replace(/^"([^"]*)"$/, '$1')
      .trim();
    if (part !== '') parts.push({ text: part, ...(link && { link }) });
  };
  for (const separator of spaced.matchAll(SEPARATOR)) {
    if (isInside[separator.index]) continue;
    add(separator.index);
    start = separator.index + separator[0].length;
    link = separator.groups?.link;
  }
  add(spaced.length);
  return parts;
}

/** Whether each character stands inside a pair of brackets. One without a partner is no bracket. */
function markBrackets(text: string): boolean[] {
  const open = new Map([...BRACKETS.values()].map((sign): [string, number[]] => [sign, []]));
  const steps = new Array<number>(text.length + 1).fill(0);
  for (let at = 0; at < text.length; at++) {
    const char = text[at] ?? '';
    open.get(char)?.push(at);
    const start = open.get(BRACKETS.get(char) ?? '')?.pop();
    if (start === undefined) continue;
    steps[start] = (steps[start] ?? 0) + 1;
    steps[at] = (steps[at] ?? 0) - 1;
  }
  let depth = 0;
  return steps.map((step) => {
    depth += step;
    return depth > 0;
  });
}

/**
 * @fileoverview Finds the fields of a tool's output that its Markdown leaves out. Each value in turn is
 * replaced by a marker, the output is rendered again, and the marker has to be readable in the result.
 * That proves where a value on the page came from, which a search for the value itself cannot: a `0` or
 * an `ended` is on every page.
 * @module tests/helpers/rendered-fields
 */

import { type AnyToolDefinition, z } from '@cyanheads/mcp-ts-core';
import { readMarkdown } from './commonmark.js';

/** Text that means something in Markdown at every turn, with a no-break space inside. */
const LIVE_TEXT = 'q7 *a* _b_ ~~c~~ & &copy; | `d` ``e` [f](g) <i>h</i>\u00a0\\* **';
/** For values from a closed set and dates, which are written without escapes. */
const PLAIN_TEXT = 'q7marker';
const URL_TEXT = 'https://marker.test/q7_a_(b)*c*?d=1&copy;2';
const NUMBER = 7_654_321;

type Path = readonly (number | string)[];

/** The parts of JSON Schema that Zod writes for tool outputs. */
interface Schema {
  readonly additionalProperties?: Schema | false;
  readonly anyOf?: readonly Schema[];
  readonly const?: unknown;
  readonly enum?: readonly unknown[];
  readonly items?: Schema;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly type?: string | readonly string[];
}

/** One value to replace, and what a reader has to see then. */
interface Probe {
  /** Text the page has to hold, or nothing when any difference will do. */
  readonly expected?: string;
  readonly path: Path;
  readonly value: unknown;
}

/** What {@link probeFields} found, each field by its path with positions left out. */
export interface FieldReport {
  readonly missing: string[];
  readonly rendered: string[];
}

/** Every field an output can have, by its path with positions left out. */
export function listFields(definition: AnyToolDefinition): string[] {
  return [...leavesOf(schemaOf(definition), [])].map(nameOf).toSorted();
}

/** Replaces each value of an output in turn and reports which replacements a reader can see. */
export function probeFields(definition: AnyToolDefinition, reply: object): FieldReport {
  const { format } = definition;
  if (!format) throw new Error(`${definition.name} has no format().`);
  const output = definition.output.parse(reply);
  const render = (value: unknown) =>
    format(value as never)
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n\n');

  const probes = [...probesOf(schemaOf(definition), output, [])];
  const [original, ...pages] = readMarkdown([
    render(output),
    ...probes.map(({ path, value }) => render(withValueAt(output, path, value))),
  ]);
  const results = probes.map(({ expected, path }, i) => {
    const page = pages[i] ?? '';
    return {
      name: nameOf(path),
      isRendered: expected === undefined ? page !== original : page.includes(expected),
    };
  });
  const names = (wanted: boolean) => [
    ...new Set(results.filter(({ isRendered }) => isRendered === wanted).map(({ name }) => name)),
  ];
  return { missing: names(false), rendered: names(true) };
}

function schemaOf({ output }: AnyToolDefinition): Schema {
  return z.toJSONSchema(output, { io: 'output' }) as Schema;
}

/** `results.[].cycle.name`. The keys of a record are data, so they read as `*`. */
function nameOf(path: Path): string {
  return path
    .map((key, i) => (typeof key === 'number' ? '[]' : path[i - 1] === 'custom' ? '*' : key))
    .join('.');
}

function withoutNull(schema: Schema): Schema {
  return schema.anyOf?.find(({ type }) => type !== 'null') ?? schema;
}

function* leavesOf(nullable: Schema, path: Path): Generator<Path> {
  const schema = withoutNull(nullable);
  if (schema.items) yield* leavesOf(schema.items, [...path, 0]);
  else if (schema.properties) {
    for (const [key, field] of Object.entries(schema.properties)) {
      yield* leavesOf(field, [...path, key]);
    }
  } else if (schema.additionalProperties) {
    yield* leavesOf(schema.additionalProperties, [...path, '*']);
  } else yield path;
}

function* probesOf(nullable: Schema, value: unknown, path: Path): Generator<Probe> {
  const schema = withoutNull(nullable);
  if (schema.items) {
    for (const [i, item] of ((value ?? []) as unknown[]).entries()) {
      yield* probesOf(schema.items, item, [...path, i]);
    }
  } else if (schema.properties || schema.additionalProperties) {
    const held = (value ?? {}) as Record<string, unknown>;
    const fields =
      schema.properties ??
      Object.fromEntries(Object.keys(held).map((key) => [key, schema.additionalProperties]));
    for (const [key, field] of Object.entries(fields as Record<string, Schema>)) {
      if (key in held) yield* probesOf(field, held[key], [...path, key]);
    }
  } else yield { path, ...markerFor(schema, value) };
}

function markerFor(schema: Schema, value: unknown): Omit<Probe, 'path'> {
  // A flag that is only ever `true` says something by being there, so it is taken away.
  if (schema.const === true) return { value: undefined };
  if (schema.type === 'boolean') return { value: !value };
  if ([schema.type].flat().includes('number')) return { value: NUMBER, expected: String(NUMBER) };
  if (schema.enum || value === null || /^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    return { value: PLAIN_TEXT, expected: PLAIN_TEXT };
  }
  return String(value).startsWith('https://')
    ? { value: URL_TEXT, expected: `<${URL_TEXT}>` }
    : { value: LIVE_TEXT, expected: LIVE_TEXT };
}

function withValueAt(output: unknown, path: Path, value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  if (Array.isArray(output)) {
    return output.map((item, i) => (i === key ? withValueAt(item, rest, value) : item));
  }
  const held = output as Record<string, unknown>;
  return { ...held, [key]: withValueAt(held[key], rest, value) };
}

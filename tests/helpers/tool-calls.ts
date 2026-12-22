/**
 * @fileoverview Calls a tool the way a client does: through its input schema, handler, output schema,
 * and rendering. Hands back both halves of the result.
 * @module tests/helpers/tool-calls
 */

import type { AnyToolDefinition, CallToolResult, z } from '@cyanheads/mcp-ts-core';
import { type MockContextOptions, runToolContract } from '@cyanheads/mcp-ts-core/testing';

/** Everything `structuredContent` holds: the output and what the handler enriched it with. */
type Structured<D extends AnyToolDefinition> = z.output<D['output']> &
  (D extends { enrichment?: infer Shape extends z.ZodRawShape }
    ? z.output<z.ZodObject<Shape>>
    : unknown);

/** Both halves of a successful call. */
export interface ToolReply<D extends AnyToolDefinition> {
  /** `structuredContent`. */
  readonly data: Structured<D>;
  /** Every text block of `content[]`, as Markdown. */
  readonly text: string;
}

/** The error a client receives. */
export interface ToolFailure {
  readonly code: number;
  readonly data: Record<string, unknown>;
  readonly message: string;
  /** Every text block of `content[]`. */
  readonly text: string;
}

/** Calls a tool that has to succeed. */
export async function callTool<D extends AnyToolDefinition>(
  definition: D,
  input: z.input<D['input']>,
): Promise<ToolReply<D>> {
  const result = await runToolContract(definition, input);
  if (result.isError) throw new Error(`${definition.name} failed: ${textOf(result)}`);
  return { data: result.structuredContent as Structured<D>, text: textOf(result) };
}

/** Calls a tool that has to fail. `input` is open, since most failures are of its shape. */
export async function failTool(
  definition: AnyToolDefinition,
  input: Record<string, unknown>,
  context?: MockContextOptions,
): Promise<ToolFailure> {
  const result = await runToolContract(definition, input, { ...(context && { context }) });
  if (!result.isError) throw new Error(`${definition.name} was expected to fail.`);
  const { error } = result.structuredContent as { error: Omit<ToolFailure, 'text'> };
  return { ...error, text: textOf(result) };
}

function textOf({ content }: CallToolResult): string {
  return content.map((block) => (block.type === 'text' ? block.text : '')).join('\n\n');
}

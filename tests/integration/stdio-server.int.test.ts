/**
 * @fileoverview The server as a client meets it: a process of its own, spoken to over stdio, with only
 * the upstream request faked. It runs on the real clock, so nothing here depends on the day.
 * @module tests/integration/stdio-server.int.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StdioServer, startStdioServer } from '../helpers/stdio-server.js';

const TOOLS = [
  'lifecycle_check_versions',
  'lifecycle_get_product',
  'lifecycle_search_products',
  'lifecycle_list_expiring',
  'lifecycle_list_reference',
];

interface ListedTool {
  annotations: object;
  description: string;
  inputSchema: { properties: Record<string, { description?: string; maxItems?: number }> };
  name: string;
  outputSchema?: object;
}

describe('a session', () => {
  let server: StdioServer;

  beforeAll(async () => {
    server = await startStdioServer();
  }, 60_000);

  afterAll(() => server.stop());

  const call = async (name: string, args: object) =>
    (await server.request('tools/call', { name, arguments: args })).result;

  it('opens with the name of the server and instructions that name every tool', () => {
    expect(server.hello.serverInfo).toMatchObject({
      name: 'end-of-support-mcp-server',
      title: 'end-of-support-mcp-server',
    });
    for (const tool of TOOLS) expect(server.hello.instructions).toContain(tool);
  });

  it('lists the five tools, all read-only, with every input described', async () => {
    const { result } = await server.request('tools/list');
    const tools: ListedTool[] = result.tools;
    expect(tools.map(({ name }) => name)).toEqual(TOOLS);
    for (const { annotations, description, inputSchema, name, outputSchema } of tools) {
      expect(annotations, name).toMatchObject({
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      });
      expect(description, name).not.toBe('');
      expect(outputSchema, name).toBeDefined();
      for (const [field, schema] of Object.entries(inputSchema.properties)) {
        expect(schema.description, `${name} ${field}`).toBeTruthy();
      }
    }
    expect(tools[0]?.inputSchema.properties.items?.maxItems).toBe(5_000);
  });

  it('publishes its skill as the only resource, and no prompts', async () => {
    const { result: resources } = await server.request('resources/list');
    const uris = (resources.resources as { uri: string }[]).map(({ uri }) => uri);
    expect(uris).toEqual(['skill://end-of-support-guide/SKILL.md']);
    const { result: skill } = await server.request('resources/read', { uri: uris[0] });
    expect(skill.contents[0].text).toContain('lifecycle_check_versions');
    const { result: prompts } = await server.request('prompts/list');
    expect(prompts.prompts).toEqual([]);
  });

  it('answers with the same item in both halves', async () => {
    const { content, isError, structuredContent } = await call('lifecycle_check_versions', {
      items: ['node 20', { product: 'postgres', version: '16.1' }],
    });
    expect(isError).toBeFalsy();
    expect(structuredContent.results).toMatchObject([
      { outcome: 'matched', product: 'nodejs', cycle: { name: '20' } },
      { outcome: 'matched', product: 'postgresql', cycle: { name: '16' } },
    ]);
    expect(structuredContent.checked_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const text = (content as { text: string }[]).map((block) => block.text).join('\n');
    expect(text).toContain('**Cycle:** `20`');
    expect(text).toContain('**Cycle:** `16`');
    expect(text).toContain(`**Checked on:** \`${structuredContent.checked_on}\``);
  });

  it.each([
    ['lifecycle_get_product', { product: 'nodejs' }, 'cycles'],
    ['lifecycle_search_products', { text: 'galaxy s21' }, 'products'],
    ['lifecycle_list_expiring', { from: '2026-01-01', to: '2026-12-31' }, 'events'],
    ['lifecycle_list_reference', { topic: 'coverage' }, 'entries'],
  ])('%s returns rows', async (name, args, rows) => {
    const { isError, structuredContent } = await call(name, args);
    expect(isError).toBeFalsy();
    expect(structuredContent[rows].length).toBeGreaterThan(0);
  });

  it('returns an error a client can act on', async () => {
    const { content, isError, structuredContent } = await call('lifecycle_list_expiring', {
      from: '2027-01-01',
      to: '2026-01-01',
    });
    expect(isError).toBe(true);
    expect(structuredContent.error.data).toMatchObject({
      reason: 'invalid_window',
      recovery: { hint: expect.stringContaining('YYYY-MM-DD') },
    });
    expect(content[0].text).toContain('Call lifecycle_list_expiring again');
  });

  it('writes nothing but messages to stdout', () => {
    expect(server.noise).toEqual([]);
  });
});

const loggedErrors = ({ log }: StdioServer) =>
  log.filter((line) => line.includes('Error in tool:'));

describe('a call that a client got wrong', () => {
  it('is no error in the log of the server', async () => {
    const server = await startStdioServer();
    try {
      const { result } = await server.request('tools/call', {
        name: 'lifecycle_list_expiring',
        arguments: { from: '2027-01-01', to: '2026-01-01' },
      });
      expect(result.structuredContent.error.data.reason).toBe('invalid_window');
    } finally {
      await server.stop();
    }
    expect(loggedErrors(server)).toEqual([]);
  }, 60_000);
});

describe('a server whose upstream is down', () => {
  it('starts, explains itself, and shuts down', async () => {
    const server = await startStdioServer('down');
    try {
      const reference = await server.request('tools/call', {
        name: 'lifecycle_list_reference',
        arguments: { topic: 'data' },
      });
      expect(reference.result.isError).toBeFalsy();
      expect(reference.result.structuredContent.data_generated_at).toBeNull();
      const check = await server.request('tools/call', {
        name: 'lifecycle_check_versions',
        arguments: { items: ['node 20'] },
      });
      expect(check.result.isError).toBe(true);
      expect(check.result.structuredContent.error.data.reason).toBe('snapshot_unavailable');
    } finally {
      expect(await server.stop()).toBe(0);
    }
    expect(loggedErrors(server)).toHaveLength(1);
  }, 60_000);
});

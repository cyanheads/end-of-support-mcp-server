/**
 * @fileoverview Tests that a call with many entries shares the process with other callers: the event
 * loop turns between two entries, an abort stops the call there, and equal entries are read once.
 * @module tests/tools/long-calls.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { answerEach } from '@/mcp-server/tools/shared/answer-each.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => service.stop());

const ENTRIES = 40;
const distinct = Array.from({ length: ENTRIES }, (_, i) => `nginx 1.${i}`);

/** Each tool that reads a list, with a call for it. */
const TOOLS = [
  {
    name: 'lifecycle_check_versions',
    call: (texts: string[]) => callTool(checkVersionsTool, { items: texts as never }),
    fail: (texts: string[], signal: AbortSignal) =>
      failTool(checkVersionsTool, { items: texts }, { signal }),
  },
  {
    name: 'lifecycle_list_expiring',
    call: (texts: string[]) => callTool(listExpiringTool, { products: texts }),
    fail: (texts: string[], signal: AbortSignal) =>
      failTool(listExpiringTool, { products: texts }, { signal }),
  },
];

/** Counts the turns of the event loop until a call resolves. */
async function countTurns(call: () => Promise<unknown>): Promise<number> {
  let turns = 0;
  let isDone = false;
  const tick = () => {
    turns++;
    if (!isDone) setImmediate(tick);
  };
  setImmediate(tick);
  await call();
  isDone = true;
  return turns;
}

describe.each(TOOLS)('$name with many entries', ({ call, fail }) => {
  it('lets a callback run that was waiting when the call began', async () => {
    const order: string[] = [];
    setImmediate(() => order.push('the other caller'));
    await call(distinct);
    order.push('this call');
    expect(order).toEqual(['the other caller', 'this call']);
  });

  it('gives the event loop a turn after each distinct entry', async () => {
    expect(await countTurns(() => call(distinct))).toBeGreaterThanOrEqual(ENTRIES - 1);
  });

  it('is rejected when the caller aborts partway', async () => {
    const controller = new AbortController();
    setImmediate(() => controller.abort(new Error('The caller left.')));
    const { code, text } = await fail(distinct, controller.signal);
    expect(code).toBe(JsonRpcErrorCode.RequestCancelled);
    expect(text).toContain('The caller left.');
  });

  it('reads equal entries once', async () => {
    const { index } = await service.getSnapshot(new AbortController().signal);
    const lookUp = vi.spyOn(index.names, 'get');
    await call(['PostgreSQL 14 on Ubuntu 22.04']);
    const once = lookUp.mock.calls.length;
    lookUp.mockClear();
    await call(Array.from({ length: ENTRIES }, () => 'PostgreSQL 14 on Ubuntu 22.04'));
    expect(once).toBeGreaterThan(0);
    expect(lookUp.mock.calls.length).toBe(once);
  });
});

describe('equal entries of lifecycle_list_expiring', () => {
  it('each have a row on both surfaces, in the order sent', async () => {
    const products = ['EKS 1.35', 'Frobnicator 3', 'nginx', 'EKS 1.35', 'Frobnicator 3'];
    const { data, text } = await callTool(listExpiringTool, { products });
    expect(data.scope?.map(({ input }) => input)).toEqual(['EKS 1.35', 'nginx', 'EKS 1.35']);
    expect(data.unresolved_products?.map(({ input }) => input)).toEqual([
      'Frobnicator 3',
      'Frobnicator 3',
    ]);
    expect(text.match(/^- EKS 1\.35: /gm)).toHaveLength(2);
    expect(text.match(/^- Frobnicator 3: /gm)).toHaveLength(2);
  });
});

describe('answerEach', () => {
  const live = () => new AbortController().signal;

  it('answers in order and hands equal inputs the same answer', async () => {
    const toAnswer = vi.fn((input: string) => ({ length: input.length }));
    const answered = await answerEach(['a', 'bb', 'a'], (input) => input, toAnswer, live());
    expect(answered.map(({ input }) => input)).toEqual(['a', 'bb', 'a']);
    expect(answered.map(({ answer }) => answer.length)).toEqual([1, 2, 1]);
    expect(answered[2]?.answer).toBe(answered[0]?.answer);
    expect(toAnswer).toHaveBeenCalledTimes(2);
  });

  it('has nothing to do for no inputs', async () => {
    expect(await answerEach([], String, () => ({}), live())).toEqual([]);
  });

  it('works out nothing more once the signal is aborted', async () => {
    const controller = new AbortController();
    const toAnswer = vi.fn((input: number) => {
      if (input === 2) controller.abort(new Error('Enough.'));
      return {};
    });
    const answering = answerEach([0, 1, 2, 3, 4], String, toAnswer, controller.signal);
    await expect(answering).rejects.toThrow('Enough.');
    expect(toAnswer).toHaveBeenCalledTimes(3);
  });

  it('works out nothing for a signal that is aborted already', async () => {
    const toAnswer = vi.fn(() => ({}));
    await expect(
      answerEach([1], String, toAnswer, AbortSignal.abort(new Error('Too late.'))),
    ).rejects.toThrow('Too late.');
    expect(toAnswer).not.toHaveBeenCalled();
  });
});

/**
 * @fileoverview Runs the server as its own process and talks to it over stdio, one JSON-RPC message per
 * line, as an MCP client does.
 * @module tests/helpers/stdio-server
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PRELOAD = fileURLToPath(new URL('./fake-upstream.preload.ts', import.meta.url));

/** The answer to one request, whatever the method. */
export interface RpcReply {
  readonly error?: { readonly code: number; readonly message: string };
  readonly id: number;
  /** Its shape depends on the method, and the tests assert it. */
  readonly result?: any;
}

/** A running server with an open session. */
export interface StdioServer {
  /** The result of `initialize`. */
  readonly hello: { capabilities: object; instructions?: string; serverInfo: { name: string } };
  /** Lines on stderr: its log, errors only. Complete once `stop()` has returned. */
  readonly log: readonly string[];
  /** Lines on stdout that were not JSON-RPC. A client cannot read past one. */
  readonly noise: readonly string[];
  request(method: string, params?: object): Promise<RpcReply>;
  /** Ends the process and returns its exit code. */
  stop(): Promise<number | null>;
}

/** Starts the server on a faked upstream and opens a session. Always `stop()` it. */
export async function startStdioServer(upstream: 'down' | 'up' = 'up'): Promise<StdioServer> {
  const child = spawn('bun', ['--preload', PRELOAD, 'src/index.ts'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      FAKE_UPSTREAM: upstream,
      MCP_LOG_LEVEL: 'error',
      MCP_TRANSPORT_TYPE: 'stdio',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const exited = once(child, 'close') as Promise<[number | null]>;
  const waiting = new Map<number, PromiseWithResolvers<RpcReply>>();
  const log: string[] = [];
  const noise: string[] = [];

  createInterface({ input: child.stderr }).on('line', (line) => log.push(line));
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const message = JSON.parse(line) as RpcReply;
      waiting.get(message.id)?.resolve(message);
    } catch {
      noise.push(line);
    }
  });
  exited.then(([code]) => {
    for (const { reject } of waiting.values()) {
      reject(new Error(`The server exited with code ${code}.`));
    }
  });

  let lastId = 0;
  const send = (message: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const request = (method: string, params: object = {}) => {
    const id = ++lastId;
    const reply = Promise.withResolvers<RpcReply>();
    waiting.set(id, reply);
    send({ id, method, params });
    return reply.promise.finally(() => waiting.delete(id));
  };

  const { result } = await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.0.0' },
  });
  send({ method: 'notifications/initialized' });

  return {
    hello: result,
    log,
    noise,
    request,
    async stop() {
      child.kill('SIGTERM');
      const [code] = await exited;
      return code;
    },
  };
}

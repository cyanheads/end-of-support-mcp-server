/**
 * @fileoverview Optional product policy text. Catalog readiness and request latency never depend on it.
 * @module services/snapshot/policy-service
 */

import { serializationError } from '@cyanheads/mcp-ts-core/errors';
import {
  fetchWithTimeout,
  logger,
  requestContextService,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import { readPolicyArchive } from './policy-archive.js';

const ARCHIVE_URL =
  'https://codeload.github.com/endoflife-date/endoflife.date/tar.gz/refs/heads/master';
const DAY_MS = 24 * 60 * 60 * 1000;

/** One in-memory archive shared by the server. A failed refresh keeps the previous copy. */
class PolicyService {
  private policies: ReadonlyMap<string, string> = new Map();
  private stale = false;
  private readonly shutdown = new AbortController();
  private running: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;

  /** Begin refreshing in the background without holding up setup. */
  start(): void {
    this.refresh();
    this.timer = setInterval(() => this.refresh(), DAY_MS);
    this.timer.unref();
  }

  /** Stop future loads and cancel an outstanding request. */
  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.shutdown.abort();
    await this.running;
  }

  /** Return immediately even if a refresh is still in progress. */
  lookup(name: string): { text: string | null; notice?: string } {
    const text = this.policies.get(name);
    if (!text)
      return {
        text: null,
        notice: 'Policy text is unavailable for this product. See product_url for the page.',
      };
    return this.stale
      ? {
          text,
          notice: 'Policy text could not be refreshed. Check product_url for the current policy.',
        }
      : { text };
  }

  /** Join an in-flight refresh or run a single load. */
  refresh(): Promise<void> {
    this.running ??= this.load().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async load(): Promise<void> {
    const context = requestContextService.createRequestContext({ operation: 'loadPolicies' });
    try {
      const pages = await withRetry(
        async ({ signal, remainingMs }) => {
          const response = await fetchWithTimeout(
            ARCHIVE_URL,
            Math.min(30_000, remainingMs),
            context,
            { signal },
          );
          return readPolicyArchive(response);
        },
        {
          operation: 'loadPolicies',
          context,
          signal: this.shutdown.signal,
          deadlineMs: 45_000,
          maxRetries: 2,
        },
      );
      if (this.shutdown.signal.aborted) return;
      if (pages.size < this.policies.size * 0.8) {
        throw serializationError(
          'The endoflife.date archive has far fewer pages than the previous copy.',
        );
      }
      this.policies = pages;
      this.stale = false;
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      this.stale = true;
      logger.warning('Policy text refresh failed', {
        ...context,
        extra: { error: error instanceof Error ? error.name : 'unknown', held: this.policies.size },
      });
    }
  }
}

let service: PolicyService | undefined;

/** Initialize alongside the independent catalog service at startup. */
export function initPolicyService(): PolicyService {
  service = new PolicyService();
  return service;
}

/** Access the process-wide product page archive after setup. */
export function getPolicyService(): PolicyService {
  if (!service) throw new Error('PolicyService is not initialized. Call it after setup().');
  return service;
}

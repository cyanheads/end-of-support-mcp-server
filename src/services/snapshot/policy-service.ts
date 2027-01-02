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
import { FAILURE_DELAYS_MS } from './snapshot-service.js';

const ARCHIVE_URL =
  'https://codeload.github.com/endoflife-date/endoflife.date/tar.gz/refs/heads/master';
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const UNLOADED_NOTICE =
  'Policy text has not loaded yet. Repeat the call shortly, or see product_url for the page.';
const UNAVAILABLE_NOTICE =
  'Policy text is unavailable for this product. See product_url for the page.';
const STALE_NOTICE =
  'Policy text could not be refreshed. Check product_url for the current policy.';
const STALE_ABSENT_NOTICE =
  'Policy text could not be refreshed and none is held for this product. Check product_url for the current policy.';

/** One in-memory archive shared by the server. A failed refresh keeps the previous copy. */
class PolicyService {
  private policies: ReadonlyMap<string, string> | undefined;
  private stale = false;
  private started = false;
  private failedLoads = 0;
  private readonly shutdown = new AbortController();
  private running: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;

  /** Begin refreshing in the background without holding up setup. */
  start(): void {
    if (this.started || this.shutdown.signal.aborted) return;
    this.started = true;
    this.refresh();
  }

  /** Stop future loads and cancel an outstanding request. */
  async stop(): Promise<void> {
    this.shutdown.abort();
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /** Return immediately even if a refresh is still in progress. */
  lookup(name: string): { text: string | null; notice?: string } {
    if (this.policies === undefined) {
      return { text: null, notice: UNLOADED_NOTICE };
    }
    const text = this.policies.get(name);
    if (text === undefined) {
      return {
        text: null,
        notice: this.stale ? STALE_ABSENT_NOTICE : UNAVAILABLE_NOTICE,
      };
    }
    return this.stale ? { text, notice: STALE_NOTICE } : { text };
  }

  /** Join an in-flight refresh or run a single load. */
  refresh(): Promise<void> {
    if (this.shutdown.signal.aborted) return Promise.resolve();
    this.running ??= this.load().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private schedule(delayMs: number): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.shutdown.signal.aborted) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.refresh();
    }, delayMs);
    this.timer.unref();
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
      if (this.policies && pages.size < this.policies.size * 0.8) {
        throw serializationError(
          'The endoflife.date archive has far fewer pages than the previous copy.',
        );
      }
      this.policies = pages;
      this.stale = false;
      this.failedLoads = 0;
      if (this.started) this.schedule(DAY_MS);
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      if (this.policies !== undefined) this.stale = true;
      logger.warning('Policy text refresh failed', {
        ...context,
        extra: {
          error: error instanceof Error ? error.name : 'unknown',
          held: this.policies?.size ?? 0,
        },
      });
      if (this.started) {
        this.schedule(FAILURE_DELAYS_MS[this.failedLoads] ?? FAILURE_DELAYS_MS.at(-1) ?? MINUTE_MS);
        this.failedLoads++;
      }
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

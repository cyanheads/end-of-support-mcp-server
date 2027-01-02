/**
 * @fileoverview Loads the endoflife.date catalog into memory, revalidates it daily, and keeps serving
 * the last good copy when a refresh fails. Product page text refreshes independently.
 * @module services/snapshot/snapshot-service
 */

import { McpError, serializationError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import {
  createCounter,
  fetchWithTimeout,
  logger,
  type RequestContext,
  type RetryAttempt,
  requestContextService,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import { buildSnapshotIndex } from './snapshot-index.js';
import type { SnapshotIndex } from './snapshot-types.js';
import { parseCatalog, type SkippedProduct } from './upstream-schema.js';

const CATALOG_URL = 'https://endoflife.date/api/v1/products/full';
const SUPPORTED_SCHEMA_MAJOR = '1';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

const ATTEMPT_TIMEOUT_MS = 30 * SECOND_MS;
const LOAD_DEADLINE_MS = 45 * SECOND_MS;
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = SECOND_MS;

/** Ten times the size of the catalog. */
const MAX_BODY_MB = 32;
/** A refresh with a smaller share of the products held is a broken build, so the held copy stays. */
const MIN_KEPT_SHARE = 0.8;

const REFRESH_INTERVAL_MS = 24 * 60 * MINUTE_MS;
/** Waits between background loads while they fail. The last one repeats. */
export const FAILURE_DELAYS_MS: readonly number[] = [1, 2, 5, 10, 30].map(
  (minutes) => minutes * MINUTE_MS,
);

/** How long a call waits for a first copy. */
const FIRST_COPY_WAIT_MS = 10 * SECOND_MS;
/** How long after a failure a call may start a load of its own. */
const CALL_LOAD_COOLDOWN_MS = 30 * SECOND_MS;

const loadCounter = createCounter(
  'lifecycle.snapshot.load',
  'Catalog loads by result: loaded, not_modified, failed',
  '{loads}',
);

/** The catalog as served to one call. */
export interface CurrentSnapshot {
  readonly index: SnapshotIndex;
  /** When the source last confirmed or replaced this copy, ISO 8601. */
  readonly lastCheckedAt: string;
  /** Whether the latest refresh failed, so the copy may be behind the source. */
  readonly refreshFailed: boolean;
  readonly skippedProducts: readonly SkippedProduct[];
}

/** The state of the catalog, for reporting. */
export interface SnapshotStatus {
  readonly generatedAt: string | null;
  readonly isLoading: boolean;
  readonly lastCheckedAt: string | null;
  /** The latest failure. Null once a load succeeds. */
  readonly lastFailure: { readonly at: string; readonly message: string } | null;
  readonly productCount: number;
  readonly skippedProducts: readonly SkippedProduct[];
}

interface LoadedCopy {
  readonly etag: string | null;
  readonly index: SnapshotIndex;
  readonly skipped: readonly SkippedProduct[];
}

/** Owns the catalog, its refresh timer, and the server's one clock. */
export class SnapshotService {
  private copy: LoadedCopy | undefined;
  private failedLoads = 0;
  private lastCheckedAt: Date | undefined;
  private lastFailure: { at: Date; message: string } | undefined;
  /** Shared by everyone who waits. Never rejects: a failure is recorded in `lastFailure`. */
  private running: Promise<void> | undefined;
  private readonly now: () => Date;
  private readonly shutdown = new AbortController();
  private timer: NodeJS.Timeout | undefined;

  constructor({ now }: { readonly now: () => Date }) {
    this.now = now;
  }

  /** Starts the first load in the background. A failure never stops the server. */
  start(): void {
    this.load();
  }

  /** Clears the timer, aborts a running load, and resolves when nothing is left running. */
  async stop(): Promise<void> {
    this.shutdown.abort();
    clearTimeout(this.timer);
    this.timer = undefined;
    await this.running;
  }

  /** Today in UTC, `YYYY-MM-DD`. A handler reads it once per call. */
  checkedOn(): string {
    return this.now().toISOString().slice(0, 10);
  }

  /**
   * Returns the catalog, waiting for the first copy if none has loaded. Throws `ServiceUnavailable`
   * with reason `snapshot_unavailable` when there is none in time, and the signal's reason when the
   * caller aborts. An abort ends only that caller's wait, never the load.
   */
  async getSnapshot(signal: AbortSignal): Promise<CurrentSnapshot> {
    signal.throwIfAborted();
    if (!this.copy && (this.running || this.mayLoadForCall())) {
      await waitAtMost(this.load(), FIRST_COPY_WAIT_MS, signal);
    }
    if (!this.copy || !this.lastCheckedAt) {
      throw serviceUnavailable('The endoflife.date catalog has not loaded yet.', {
        reason: 'snapshot_unavailable',
      });
    }
    return {
      index: this.copy.index,
      skippedProducts: this.copy.skipped,
      lastCheckedAt: this.lastCheckedAt.toISOString(),
      refreshFailed: this.lastFailure !== undefined,
    };
  }

  /** Reports the load state. Never waits and never throws. */
  getStatus(): SnapshotStatus {
    return {
      generatedAt: this.copy?.index.generatedAt ?? null,
      isLoading: this.running !== undefined,
      lastCheckedAt: this.lastCheckedAt?.toISOString() ?? null,
      lastFailure: this.lastFailure
        ? { at: this.lastFailure.at.toISOString(), message: this.lastFailure.message }
        : null,
      productCount: this.copy?.index.products.length ?? 0,
      skippedProducts: this.copy?.skipped ?? [],
    };
  }

  private mayLoadForCall(): boolean {
    if (this.shutdown.signal.aborted) return false;
    const sinceFailure = this.now().getTime() - (this.lastFailure?.at.getTime() ?? 0);
    return !this.lastFailure || sinceFailure > CALL_LOAD_COOLDOWN_MS;
  }

  /** Joins the running load, or starts one. */
  private load(): Promise<void> {
    this.running ??= this.runLoad().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async runLoad(): Promise<void> {
    const context = requestContextService.createRequestContext({ operation: 'loadCatalog' });
    try {
      const fresh = await withRetry((attempt) => this.fetchCopy(attempt, context), {
        operation: 'loadCatalog',
        context,
        maxRetries: MAX_RETRIES,
        baseDelayMs: RETRY_BASE_DELAY_MS,
        deadlineMs: LOAD_DEADLINE_MS,
        signal: this.shutdown.signal,
      });
      if (fresh) this.copy = fresh;
      this.lastCheckedAt = this.now();
      this.lastFailure = undefined;
      this.failedLoads = 0;
      loadCounter.add(1, { result: fresh ? 'loaded' : 'not_modified' });
      logger.info(fresh ? 'Catalog loaded' : 'Catalog is current', {
        ...context,
        extra: { products: this.copy?.index.products.length },
      });
      this.schedule(REFRESH_INTERVAL_MS);
    } catch (error) {
      if (this.shutdown.signal.aborted) return;
      this.recordFailure(error, context);
    }
  }

  private recordFailure(error: unknown, context: RequestContext): void {
    const message = error instanceof Error ? error.message : String(error);
    this.lastFailure = { at: this.now(), message };
    loadCounter.add(1, { result: 'failed' });
    logger.warning('Catalog could not be loaded', {
      ...context,
      extra: { error: message, isServing: this.copy !== undefined },
    });
    // A load that a call started leaves the pending background retry where it was.
    if (this.timer) return;
    this.schedule(FAILURE_DELAYS_MS[this.failedLoads] ?? FAILURE_DELAYS_MS.at(-1) ?? MINUTE_MS);
    this.failedLoads++;
  }

  private schedule(delayMs: number): void {
    clearTimeout(this.timer);
    if (this.shutdown.signal.aborted) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.load();
    }, delayMs);
    this.timer.unref();
  }

  /** Fetches, parses, and indexes one copy. Returns undefined when the held copy is current. */
  private async fetchCopy(
    { remainingMs, signal }: RetryAttempt,
    context: RequestContext,
  ): Promise<LoadedCopy | undefined> {
    const etag = this.copy?.etag;
    let response: Response;
    try {
      response = await fetchWithTimeout(
        CATALOG_URL,
        Math.min(ATTEMPT_TIMEOUT_MS, remainingMs),
        context,
        {
          signal,
          expectedStatuses: [304],
          headers: { accept: 'application/json', ...(etag && { 'if-none-match': etag }) },
        },
      );
    } catch (error) {
      // A 304 arrives as an error, because it is not a 2xx.
      if (etag && error instanceof McpError && error.data?.status === 304) return;
      throw error;
    }

    const catalog = parseCatalog(parseJson(await readBody(response)));
    const held = this.copy?.index.products.length ?? 0;
    if (catalog.products.length < held * MIN_KEPT_SHARE) {
      throw serializationError(
        'The endoflife.date response has far fewer products than the copy being served.',
        { held, received: catalog.products.length, retryable: false },
      );
    }
    if (catalog.schemaVersion.split('.')[0] !== SUPPORTED_SCHEMA_MAJOR) {
      logger.warning('Catalog has a new schema version', {
        ...context,
        extra: { schemaVersion: catalog.schemaVersion },
      });
    }
    if (catalog.skipped.length > 0) {
      logger.warning('Catalog products skipped', {
        ...context,
        extra: { skipped: catalog.skipped },
      });
    }
    return {
      etag: response.headers.get('etag'),
      index: buildSnapshotIndex(catalog),
      skipped: catalog.skipped,
    };
  }
}

/** Reads a body as text. Throws a non-retryable `SerializationError` once it is over the limit. */
async function readBody(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let sizeBytes = 0;
  let text = '';
  for await (const chunk of response.body ?? []) {
    sizeBytes += chunk.byteLength;
    if (sizeBytes > MAX_BODY_MB * 1024 * 1024) {
      throw serializationError(`The endoflife.date response is larger than ${MAX_BODY_MB} MB.`, {
        retryable: false,
      });
    }
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** An HTML page or a cut-off body with status 200 is an outage in passing, so it is retryable. */
function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch (cause) {
    throw serviceUnavailable(
      'endoflife.date answered with a body that is not JSON.',
      { sizeChars: body.length },
      { cause },
    );
  }
}

/** Waits for work that never rejects. Rejects with the signal's reason when it aborts first. */
function waitAtMost(work: Promise<void>, timeoutMs: number, signal: AbortSignal): Promise<void> {
  const { promise, reject, resolve } = Promise.withResolvers<void>();
  const timer = setTimeout(resolve, timeoutMs);
  const onAbort = () => reject(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  return Promise.race([work, promise]).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  });
}

let service: SnapshotService | undefined;

/** Creates the service. Call it in `setup()`. `now` is replaced only by tests. */
export function initSnapshotService(
  options: { readonly now: () => Date } = { now: () => new Date() },
): SnapshotService {
  service = new SnapshotService(options);
  return service;
}

/** Returns the service, and throws when `setup()` has not created it. */
export function getSnapshotService(): SnapshotService {
  if (!service) throw new Error('SnapshotService is not initialized. Call it after setup().');
  return service;
}

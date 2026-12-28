/**
 * @fileoverview Schemas for the endoflife.date v1 `products/full` response, and the parser that turns
 * a response body into typed products.
 * @module services/snapshot/upstream-schema
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serializationError } from '@cyanheads/mcp-ts-core/errors';

/** A larger share of unreadable products means the format changed, so the whole load is refused. */
const MAX_SKIPPED_SHARE = 0.05;

const day = z.iso.date();

/**
 * Unknown fields, categories, tags, and identifier types all pass: v1 may add them at any time. The
 * phase columns are absent when the product has no such phase.
 */
const ReleaseSchema = z.object({
  name: z.string().min(1),
  codename: z.string().nullable(),
  label: z.string().min(1),
  releaseDate: day,
  isLts: z.boolean(),
  ltsFrom: day.nullable(),
  isEoas: z.boolean().nullable().optional(),
  eoasFrom: day.nullable().optional(),
  isEol: z.boolean(),
  eolFrom: day.nullable(),
  isEoes: z.boolean().nullable().optional(),
  eoesFrom: day.nullable().optional(),
  isDiscontinued: z.boolean().nullable().optional(),
  discontinuedFrom: day.nullable().optional(),
  // An empty name stands for none recorded, as null does.
  latest: z
    .object({ name: z.string(), date: day.nullable(), link: z.string().nullable() })
    .nullable(),
  custom: z.record(z.string(), z.string().nullable()).nullable(),
});

const ProductSchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string()),
  label: z.string().min(1),
  category: z.string(),
  tags: z.array(z.string()),
  versionCommand: z.string().nullable(),
  identifiers: z.array(z.object({ type: z.string(), id: z.string() })),
  labels: z.object({
    eoas: z.string().nullable(),
    eol: z.string(),
    eoes: z.string().nullable(),
    discontinued: z.string().nullable(),
  }),
  links: z.object({ html: z.string(), releasePolicy: z.string().nullable() }),
  releases: z.array(ReleaseSchema),
});

const EnvelopeSchema = z.object({
  schema_version: z.string(),
  generated_at: z.iso.datetime({ offset: true }),
  result: z.array(z.unknown()),
});

const NamedSchema = ProductSchema.pick({ name: true });

/** One release as the source sends it. */
export type UpstreamRelease = z.infer<typeof ReleaseSchema>;

/** One product as the source sends it. */
export type UpstreamProduct = z.infer<typeof ProductSchema>;

/** A product left out of the catalog because it did not match the schema. */
export interface SkippedProduct {
  /** The product's name, or its position when even the name is unreadable. */
  readonly name: string;
  readonly problem: string;
}

/** A validated response. */
export interface ParsedCatalog {
  readonly generatedAt: string;
  readonly products: readonly UpstreamProduct[];
  readonly schemaVersion: string;
  readonly skipped: readonly SkippedProduct[];
}

/**
 * Validates a decoded response body product by product, so one malformed product costs only itself.
 * Throws a non-retryable `SerializationError` when the envelope is invalid, no product survives, or
 * too many were skipped: the same body would fail again.
 */
export function parseCatalog(body: unknown): ParsedCatalog {
  const envelope = EnvelopeSchema.safeParse(body);
  if (!envelope.success) {
    throw serializationError('The endoflife.date response does not have the expected envelope.', {
      problem: z.prettifyError(envelope.error),
      retryable: false,
    });
  }
  const { generated_at: generatedAt, result, schema_version: schemaVersion } = envelope.data;

  const products: UpstreamProduct[] = [];
  const skipped: SkippedProduct[] = [];
  for (const [position, entry] of result.entries()) {
    const product = ProductSchema.safeParse(entry);
    if (product.success) {
      products.push(product.data);
      continue;
    }
    const named = NamedSchema.safeParse(entry);
    skipped.push({
      name: named.success ? named.data.name : `#${position}`,
      problem: z.prettifyError(product.error),
    });
  }

  if (products.length === 0 || skipped.length > result.length * MAX_SKIPPED_SHARE) {
    throw serializationError('Too few products in the endoflife.date response could be read.', {
      read: products.length,
      skipped: skipped.length,
      retryable: false,
    });
  }
  return { generatedAt, products, schemaVersion, skipped };
}

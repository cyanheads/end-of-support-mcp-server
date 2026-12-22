/**
 * @fileoverview The reference behind the other tools: what their values mean, how text is matched,
 * where to read a version, which categories and tags exist, and how fresh the catalog is. Every miss
 * leads here, so what can be answered without a loaded catalog is.
 * @module mcp-server/tools/definitions/list-reference.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import {
  CATALOG_TOPICS,
  describeData,
  type ReferenceEntry,
  STATIC_TOPICS,
} from '@/mcp-server/tools/shared/reference-topics.js';
import { code, labeledLiteral } from '@/mcp-server/tools/shared/render-lifecycle.js';
import {
  buildMeta,
  metaFields,
  metaTrailer,
  readCatalog,
} from '@/mcp-server/tools/shared/response-meta.js';
import { getSnapshotService } from '@/services/snapshot/snapshot-service.js';

const TOPICS = [
  'status',
  'matching',
  'find_version',
  'product_notes',
  'categories',
  'tags',
  'identifiers',
  'coverage',
  'data',
] as const;
type Topic = (typeof TOPICS)[number];

export const listReferenceTool = tool('lifecycle_list_reference', {
  title: 'Look up lifecycle reference',
  description:
    'Look up how to read the other lifecycle tools: support statuses and phases, how names and versions are matched, where to find a version on a phone or computer, notes on products whose dates mislead, valid categories and tags, what the catalog covers, and how fresh the data is. One topic per call.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  input: z.object({
    topic: z
      .enum(TOPICS)
      .describe(
        'status: statuses, phases, and date_status values. matching: outcomes, matched_by, behind_latest, move_to, relations, and how text is read. find_version: where to read a version or model on each system. product_notes: every caveat, by note id. categories, tags: filter values with product counts. identifiers: CPE, purl, and Repology forms. coverage: device and AI model lists, and what is not tracked. data: load state, build time, last failure, and license.',
      ),
  }),
  output: z.object({
    topic: z.enum(TOPICS).describe('The topic sent.'),
    entries: z
      .array(
        z
          .object({
            name: z
              .string()
              .describe(
                'Value, rule, or product explained. For categories and tags, the value to filter by.',
              ),
            description: z
              .string()
              .describe('What it means. For categories and tags, some of the products in it.'),
            count: z
              .number()
              .nullable()
              .describe(
                'Products in a category or tag, identifiers of a type, models of a product, or products loaded or skipped. Null where nothing is counted.',
              ),
            url: z.string().nullable().describe('Page to read more on.'),
          })
          .describe('One entry of the topic.'),
      )
      .describe('Everything there is on the topic.'),
  }),
  enrichment: {
    ...metaFields,
    data_generated_at: metaFields.data_generated_at
      .nullable()
      .describe(
        'When endoflife.date built this copy of its catalog, ISO 8601. Null when none has loaded.',
      ),
  },
  enrichmentTrailer: {
    ...metaTrailer,
    data_generated_at: {
      render: (builtAt) => `**Catalog built:** ${builtAt === null ? 'not loaded' : code(builtAt)}`,
    },
  },
  errors: [
    {
      reason: 'snapshot_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'No copy of the endoflife.date catalog has loaded since the server started, and the topic is read from it.',
      retryable: true,
      thrownBy: 'service',
      recovery:
        'Retry the same call in about 30 seconds. Call lifecycle_list_reference with topic data to see the load state.',
    },
  ],

  async handler({ topic }, ctx) {
    ctx.log.info('Reference listed', { topic });
    if (isCatalogTopic(topic)) {
      const { describe, index } = await readCatalog(ctx.signal);
      ctx.enrich(describe([]));
      return { topic, entries: CATALOG_TOPICS[topic](index) };
    }
    // Never waits for a load, since these answers do not depend on one.
    const service = getSnapshotService();
    const status = service.getStatus();
    const { generatedAt, lastCheckedAt, lastFailure } = status;
    const freshness = { generatedAt, lastCheckedAt, refreshFailed: lastFailure !== null };
    ctx.enrich(buildMeta(freshness, service.checkedOn(), []));
    return { topic, entries: topic === 'data' ? describeData(status) : STATIC_TOPICS[topic]() };
  },

  format: ({ entries, topic }) => [
    { type: 'text', text: [`## ${topic}`, ...entries.map(renderEntry)].join('\n\n') },
  ],
});

function isCatalogTopic(topic: Topic): topic is keyof typeof CATALOG_TOPICS {
  return Object.hasOwn(CATALOG_TOPICS, topic);
}

function renderEntry({ count, description, name, url }: ReferenceEntry): string {
  // The license is the one text with paragraphs of its own.
  const text = description.includes('\n')
    ? `${labeledLiteral(name, description)}\n`
    : `${code(name)}: ${escapeMarkdownInline(description)} `;
  const facts = [
    ...(count === null ? [] : [`count ${count}`]),
    ...(url === null ? [] : [markdownLink('page', url)]),
  ];
  return `${text}${facts.length > 0 ? `(${facts.join(', ')})` : ''}`.trimEnd();
}

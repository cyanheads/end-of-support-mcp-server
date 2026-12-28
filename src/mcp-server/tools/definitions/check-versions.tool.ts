/**
 * @fileoverview The tool most callers use: whether devices, systems, software, and AI models are still
 * supported, until when, and what to move to, for a batch of names and versions as people have them.
 * @module mcp-server/tools/definitions/check-versions.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createCounter, escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import { answerEach } from '@/mcp-server/tools/shared/answer-each.js';
import { productFields, toProductFacts } from '@/mcp-server/tools/shared/cycle-schemas.js';
import { optionalText } from '@/mcp-server/tools/shared/optional-text.js';
import { code, plural, renderProductFacts } from '@/mcp-server/tools/shared/render-lifecycle.js';
import { renderVersionCheck } from '@/mcp-server/tools/shared/render-version-check.js';
import { metaFields, metaTrailer, readCatalog } from '@/mcp-server/tools/shared/response-meta.js';
import {
  checkVersion,
  OUTCOMES,
  VersionCheckSchema,
  type VersionItem,
} from '@/mcp-server/tools/shared/version-check.js';
import { STATUSES } from '@/services/lifecycle/support-status.js';

const CHECK_LIMIT = 500;
const INPUT_LIMIT = 5_000;

const outcomeCounter = createCounter(
  'lifecycle.check.outcome',
  'Items checked, by what came of them',
  '{items}',
);

const ItemSchema = z
  .object({
    product: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe(
        'Name, alias, device model, whole phrase ("Windows 10 Home", "Galaxy S21", "Ubuntu 22.04"), container image ("node:20-alpine"), CPE, purl or indexed Repology ID ("python:django 3.2.25"). A family with an OS ("iPhone iOS 17") still needs a model.',
      ),
    version: optionalText(z.string().max(1000)).describe(
      'Version, codename, build number, edition, model, or pasted version-command output. Omit when product already carries it.',
    ),
  })
  .strict()
  .describe('One thing to check.');

export const checkVersionsTool = tool('lifecycle_check_versions', {
  title: 'Check support status',
  description:
    'Check whether devices, operating systems, software, cloud services, and hosted AI models still get security updates or support, and until when: status, end date of each support phase, latest patch, and what to move to. Send up to 500 at a time. If a longer list is accepted, resend the items in not_checked. Each item takes a name, model, whole phrase, image, CPE, or purl in product, with the version, build, edition, or pasted command output in version when it is separate. Words that fit several releases return them as candidates with their status, which often settles the question without the exact version. Dates come from endoflife.date; a missing date is reported as missing.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  input: z.object({
    items: z
      .preprocess(
        loneItemToList,
        z.lazy(() =>
          z
            .array(z.preprocess(textToItem, ItemSchema))
            .min(1)
            .max(getServerConfig().clampLimits ? INPUT_LIMIT : CHECK_LIMIT),
        ),
      )
      .describe(
        `Send 1 to ${CHECK_LIMIT} items for a complete check. When maxItems permits a longer list, all entries are validated and not_checked identifies the rest to resend.`,
      ),
  }),
  output: z.object({
    results: z
      .array(VersionCheckSchema)
      .describe('One result per checked item, in the order sent.'),
    not_checked: z
      .object({
        from_index: z.number().describe('Zero-based index of the first unchecked item.'),
        count: z.number().describe('Number of unchecked items from that index to the end.'),
      })
      .optional()
      .describe('Remaining items to send in another call. Absent when all items were checked.'),
    products: z
      .array(z.object(productFields).describe('Facts about one product.'))
      .describe(
        'Source page, release policy, and where to read the installed version, once for each product in results and related.',
      ),
    notes: z
      .array(
        z
          .object({
            id: z.string().describe('Id that note_ids refers to.'),
            text: z.string().describe('What to know before relying on the dates.'),
            url: z.string().nullable().describe('Page the note is based on.'),
          })
          .describe('A caveat on how to read the dates.'),
      )
      .describe('Text of every note the results refer to.'),
  }),
  enrichment: {
    ...metaFields,
    outcome_counts: z
      .record(z.enum(OUTCOMES), z.number().describe('Items with this outcome.'))
      .describe('How many items had each outcome.'),
    status_counts: z
      .record(z.enum(STATUSES), z.number().describe('Items with this status.'))
      .describe('How many items had each status, counting only items whose status is set.'),
  },
  enrichmentTrailer: {
    ...metaTrailer,
    outcome_counts: { render: (counts) => renderCounts('Outcomes', counts) },
    status_counts: { render: (counts) => renderCounts('Statuses', counts) },
  },
  errors: [
    {
      reason: 'snapshot_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'No copy of the endoflife.date catalog has loaded since the server started.',
      retryable: true,
      thrownBy: 'service',
      recovery:
        'Retry the same call in about 30 seconds. Call lifecycle_list_reference with topic data to see the load state.',
    },
  ],

  async handler({ items }, ctx) {
    const { checkedOn, describe, index } = await readCatalog(ctx.signal);
    // An inventory repeats the same few systems, so equal items share one answer.
    const answered = await answerEach(
      items.slice(0, CHECK_LIMIT),
      keyOf,
      (item) => checkVersion(index, item, checkedOn),
      ctx.signal,
    );
    const results = answered.map(({ answer, input: { product, version } }, position) => ({
      index: position,
      input: { product, ...(version !== undefined && { version }) },
      ...answer.check,
    }));
    const distinct = [...new Set(answered.map(({ answer }) => answer))];

    const outcomeCounts = countEach(
      OUTCOMES,
      results.map(({ outcome }) => outcome),
    );
    const statusCounts = countEach(
      STATUSES,
      results.map(({ status }) => status),
    );
    for (const outcome of OUTCOMES) {
      if (outcomeCounts[outcome] > 0) outcomeCounter.add(outcomeCounts[outcome], { outcome });
    }
    ctx.log.info('Versions checked', { items: results.length, distinct: distinct.length });
    const unchecked = answered.flatMap(({ answer }, position) =>
      answer.others.map((other) => `item ${position}: "${other}"`),
    );
    const notices =
      unchecked.length > 0
        ? [
            `Each item is read as one product. These parts of items were not checked: ${unchecked.join(', ')}. Send every product among them as an item of its own.`,
          ]
        : [];
    const remaining = items.length - results.length;
    if (remaining > 0) {
      notices.push(
        `Send the remaining ${plural(remaining, 'item')} starting at zero-based index ${results.length} in another call. Send up to ${CHECK_LIMIT} at a time.`,
      );
    }
    ctx.enrich({
      ...describe(notices),
      outcome_counts: outcomeCounts,
      status_counts: statusCounts,
    });

    const products = new Set(distinct.flatMap((answer) => answer.products));
    const notes = new Map(
      distinct.flatMap((answer) => answer.notes).map((note) => [note.id, note]),
    );
    return {
      results,
      ...(remaining > 0 && { not_checked: { from_index: results.length, count: remaining } }),
      products: [...products].map(toProductFacts),
      notes: [...notes.values()],
    };
  },

  format: ({ notes, products, results, not_checked }) => [
    {
      type: 'text',
      text: [
        ...results.map(renderVersionCheck),
        ...(not_checked
          ? [`**Not checked:** from_index ${not_checked.from_index}, count ${not_checked.count}`]
          : []),
        ...(products.length > 0 ? ['## Products'] : []),
        ...products.map((product) => renderProductFacts(product).join('\n')),
        ...(notes.length > 0 ? ['## Notes'] : []),
        ...notes.map(
          ({ id, text, url }) =>
            `${code(id)}: ${escapeMarkdownInline(text)}${url === null ? '' : ` ${markdownLink('Source', url)}`}`,
        ),
      ].join('\n\n'),
    },
  ],
});

/** What makes two items equal. The fields stay apart, since `node 20` can be one or both. */
function keyOf({ product, version }: VersionItem): string {
  return JSON.stringify([product, version]);
}

/** A single item sent without the list around it, as an object or bare text. A list sent as JSON stays. */
function loneItemToList(value: unknown): unknown {
  const isLone =
    typeof value === 'string'
      ? !/^\s*[[{]/.test(value)
      : typeof value === 'object' && value !== null && !Array.isArray(value);
  return isLone ? [value] : value;
}

/** An item sent as bare text, which can only be the product. */
function textToItem(value: unknown): unknown {
  return typeof value === 'string' ? { product: value } : value;
}

/** Counts each key among the values, zeros included. */
function countEach<K extends string>(
  keys: readonly K[],
  values: readonly (K | undefined)[],
): Record<K, number> {
  return Object.fromEntries(
    keys.map((key) => [key, values.filter((value) => value === key).length]),
  ) as Record<K, number>;
}

function renderCounts(title: string, counts: Readonly<Record<string, number>>): string {
  const parts = Object.entries(counts).map(([key, count]) => `${key} ${count}`);
  return `**${title}:** ${parts.join(', ')}`;
}

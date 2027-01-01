/**
 * @fileoverview Finds products of the catalog by words, category, tag, or identifier, and lists the
 * whole catalog without filters.
 * @module mcp-server/tools/definitions/search-products.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import {
  categoryInput,
  explainUnknownFilter,
  tagInput,
} from '@/mcp-server/tools/shared/catalog-filters.js';
import {
  CycleRefSchema,
  productFields,
  toCycleRef,
} from '@/mcp-server/tools/shared/cycle-schemas.js';
import {
  cutPage,
  limitInput,
  nextOffsetOutput,
  offsetInput,
} from '@/mcp-server/tools/shared/list-page.js';
import { optionalText } from '@/mcp-server/tools/shared/optional-text.js';
import { findAbsentCatalogEntry } from '@/mcp-server/tools/shared/reference-topics.js';
import {
  code,
  codeList,
  plural,
  renderCycleRef,
  renderPageLine,
} from '@/mcp-server/tools/shared/render-lifecycle.js';
import { metaFields, metaTrailer, readCatalog } from '@/mcp-server/tools/shared/response-meta.js';
import { listSupported } from '@/services/lifecycle/support-status.js';
import { searchWords } from '@/services/resolver/filter-cycles.js';
import { isIdentifier } from '@/services/resolver/identifiers.js';
import { resolve } from '@/services/resolver/resolve.js';
import {
  type CatalogSearch,
  type ProductMatch,
  type SearchFilters,
  searchCatalog,
  withTag,
} from '@/services/resolver/search-catalog.js';
import type { SnapshotIndex } from '@/services/snapshot/snapshot-types.js';

const TOOL = 'lifecycle_search_products';

/** Holds the whole catalog, some 490 products. */
const MAX_PRODUCTS = 500;

/** Cycle names listed for a product found through its cycles. The count is always complete. */
const MAX_CYCLE_NAMES = 10;

const { category, label, name, product_url } = productFields;

const ProductSummarySchema = z
  .object({
    name,
    label,
    aliases: z.array(z.string()).describe('Other names the catalog lists for it.'),
    category,
    tags: z.array(z.string()).describe('Catalog tags. Each works as tag here.'),
    supported_cycle_count: z
      .number()
      .describe('Released cycles with standard support on checked_on.'),
    newest_supported: CycleRefSchema.nullable().describe(
      'The newest of them. Null when no release has standard support.',
    ),
    product_url,
    matched_cycles: z
      .object({
        count: z.number().describe('How many cycles match the words or model alias.'),
        names: z
          .array(z.string())
          .describe(
            `Their names, the first ${MAX_CYCLE_NAMES}. lifecycle_get_product with the same text as cycle_filter, include_ended true, and limit 500 returns all of them.`,
          ),
      })
      .optional()
      .describe('Present when text matches the product through its cycles or their aliases.'),
  })
  .describe('One product.');

/** Finds products in the catalog. */
export const searchProductsTool = tool(TOOL, {
  title: 'Search products',
  description:
    'Find products in the endoflife.date catalog by words, category, tag, CPE, or purl. Filters combine with AND, and no filters lists the whole catalog. Text also searches release names, so a phone model or codename finds its product. Use it when lifecycle_check_versions reports product_not_found, or to list what a vendor tag covers.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },

  input: z.object({
    text: optionalText(z.string().trim().max(200)).describe(
      'Words to find in a product\'s name, alias, or label. Words not found there must all be in one of its cycles, e.g. "galaxy s21", "windows 24h2". With no word match, an exact model alias such as "gpt-4o-2024-08-06" finds the cycles that list it.',
    ),
    category: categoryInput,
    tag: tagInput,
    identifier: optionalText(z.string().trim().max(500)).describe(
      'A CPE or purl. A version inside it is ignored.',
    ),
    limit: limitInput('Products', MAX_PRODUCTS),
    offset: offsetInput('Products'),
  }),

  output: z.object({
    products: z
      .array(ProductSummarySchema)
      .describe(
        'Products whose name is exactly the text first, then those found by name, then those found through a cycle, each alphabetical.',
      ),
    total: z.number().describe('Products that pass every filter, on every page.'),
    next_offset: nextOffsetOutput,
  }),

  enrichment: metaFields,
  enrichmentTrailer: metaTrailer,

  errors: [
    {
      reason: 'snapshot_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'No copy of the endoflife.date catalog has loaded since the server started',
      recovery:
        'Retry the same call in about 30 seconds. Call lifecycle_list_reference with topic data to see the load state.',
      retryable: true,
      thrownBy: 'service',
    },
  ],

  async handler({ limit, offset, ...filters }, ctx) {
    const { checkedOn, describe, index } = await readCatalog(ctx.signal);
    const search = searchCatalog(index, filters);
    const page = cutPage(ctx, search.matches, {
      tool: TOOL,
      rows: 'products',
      cap: MAX_PRODUCTS,
      limit,
      offset,
    });
    ctx.enrich(describe([...explainEmptySearch(index, search, filters), ...page.notices]));
    return {
      products: page.items.map((match) => toSummary(match, checkedOn)),
      total: search.matches.length,
      ...page.continuation,
    };
  },

  format: ({ next_offset, products, total }) => {
    const lines = [renderPageLine('Products', products.length, { total, next_offset })];
    for (const product of products) lines.push('', ...renderSummary(product));
    return [{ type: 'text', text: lines.join('\n') }];
  },
});

type ProductSummary = z.infer<typeof ProductSummarySchema>;

function toSummary({ cycles, product }: ProductMatch, checkedOn: string): ProductSummary {
  const supported = listSupported(product, checkedOn);
  const [newest] = supported;
  return {
    name: product.name,
    label: product.label,
    aliases: [...product.aliases],
    category: product.category,
    tags: [...product.tags],
    supported_cycle_count: supported.length,
    newest_supported: newest ? toCycleRef(product, newest, checkedOn) : null,
    product_url: product.links.html,
    ...(cycles && {
      matched_cycles: {
        count: cycles.length,
        names: cycles.slice(0, MAX_CYCLE_NAMES).map((cycle) => cycle.name),
      },
    }),
  };
}

/** Names the filter that emptied the result, and what to send instead. */
function explainEmptySearch(
  index: SnapshotIndex,
  { matches, toDrop, unmatched }: CatalogSearch,
  filters: SearchFilters,
): string[] {
  if (matches.length > 0) return [];
  if (unmatched.length === 0) {
    return [
      `Each filter matches products, but none matches all. ${toDrop ? `Drop ${toDrop}.` : 'Use fewer filters.'}`,
    ];
  }
  return unmatched.map((filter) => {
    const value = filters[filter] ?? '';
    switch (filter) {
      case 'text':
        return explainUnknownText(index, value);
      case 'identifier':
        return isIdentifier(value)
          ? "No product lists this identifier. Search by the product's name in text."
          : `"${value}" is not a CPE or purl. Send names as text.`;
      default:
        return explainUnknownFilter(filter, value);
    }
  });
}

/** Says where else a text that no product or release holds can lead. */
function explainUnknownText(index: SnapshotIndex, text: string): string {
  const isPhrase = searchWords(text).length > 1;
  const miss = `No product or release contains ${isPhrase ? 'every word of ' : ''}"${text}"`;
  // Every category is a tag as well.
  if (withTag(index, text).size > 0) {
    return `${miss}, but it is a tag. Send it as tag to list what it covers.`;
  }
  const found = resolve(index, text);
  if ('product' in found) {
    const { label, name } = found.product;
    return `${miss}. ${label} is in the catalog: send its name alone, or call lifecycle_get_product with product "${name}" to see its releases.`;
  }
  const absent = findAbsentCatalogEntry(index, text);
  if (absent) return `${miss}. ${absent.description} ${absent.url}`;
  return `${miss}. ${isPhrase ? 'Use fewer words, check' : 'Check'} the spelling, or browse with category or tag: lifecycle_list_reference lists both, and its topic coverage the device brands and AI model providers.`;
}

function renderSummary(product: ProductSummary): string[] {
  const { matched_cycles: matched, newest_supported: newest } = product;
  const unlisted = matched ? matched.count - matched.names.length : 0;
  return [
    `### ${code(product.name)} (${escapeMarkdownInline(product.label)})`,
    `**Category:** ${escapeMarkdownInline(product.category)} · **Tags:** ${codeList(product.tags)} · **Aliases:** ${codeList(product.aliases)}`,
    `**Cycles with standard support:** ${product.supported_cycle_count}`,
    `**Newest supported:** ${newest ? renderCycleRef(newest) : 'none'}`,
    ...(matched
      ? [
          `**Matching cycles:** ${matched.count}: ${codeList(matched.names)}${unlisted > 0 ? `, and ${plural(unlisted, 'more cycle')}` : ''}`,
        ]
      : []),
    `**Source:** ${markdownLink('product page', product.product_url)}`,
  ];
}

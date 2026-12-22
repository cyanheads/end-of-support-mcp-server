/**
 * @fileoverview The category and tag inputs, and what the caller is told when the catalog has no such
 * value. Both are open text, because the source may add values.
 * @module mcp-server/tools/shared/catalog-filters
 */

import { z } from '@cyanheads/mcp-ts-core';
import { optionalText } from './optional-text.js';

const MAX_VALUE_LENGTH = 100;

/** The `category` input. */
export const categoryInput = optionalText(z.string().trim().max(MAX_VALUE_LENGTH)).describe(
  'Category name, e.g. "os", "device", "database", "service" for cloud services. lifecycle_list_reference topic categories lists them.',
);

/** The `tag` input. */
export const tagInput = optionalText(z.string().trim().max(MAX_VALUE_LENGTH)).describe(
  'Tag name, vendors included, e.g. "microsoft", "amazon" for AWS. lifecycle_list_reference topic tags lists them.',
);

/** Says that no product has the category or tag, and where the valid ones are listed. */
export function explainUnknownFilter(filter: 'category' | 'tag', value: string): string {
  const topic = filter === 'category' ? 'categories' : 'tags';
  return `No ${filter} is named "${value}". Call lifecycle_list_reference with topic ${topic}.`;
}

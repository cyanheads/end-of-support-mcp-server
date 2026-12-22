/**
 * @fileoverview Markdown for the shapes the tools share. Every field of a shape is rendered, since
 * some clients read only `content[]`. Upstream and caller text is escaped or set as a code literal.
 * @module mcp-server/tools/shared/render-lifecycle
 */

import { escapeMarkdownInline, markdown, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import type {
  CycleRef,
  Latest,
  ProductCandidate,
  ProductFacts,
  SupportPhase,
} from './cycle-schemas.js';

/**
 * A code span. The value reads back as written and can be copied into the next call. One that holds a
 * line break is escaped text instead, since a blank line ends a span.
 */
export function code(value: string): string {
  return /[\r\n]/.test(value) ? escapeMarkdownInline(value) : markdown().inlineCode(value).build();
}

/** A labeled literal of any length: a code span, or a fenced block when it holds a line break. */
export function labeledLiteral(label: string, value: string): string {
  const title = `**${escapeMarkdownInline(label)}:**`;
  return /[\r\n]/.test(value)
    ? `${title}\n${markdown().codeBlock(value).build()}`
    : `${title} ${code(value)}`;
}

/** `yes` or `no`. */
export function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}

/** A count with its noun: `1 day`, `3 days`. */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Literals in a row, or `none`. */
export function codeList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.map(code).join(', ');
}

/** How much of a list a page holds, and where the next one starts. */
export function renderPageLine(
  rows: string,
  shown: number,
  {
    next_offset: next,
    total,
  }: { readonly next_offset?: number | undefined; readonly total: number },
): string {
  const more = next === undefined ? '' : `. Next page: offset ${next}`;
  return `**${rows}:** ${shown} of ${total}${more}`;
}

/** Days before or after a date, in words. */
export function renderDays(days: number): string {
  if (days === 0) return 'last day';
  return days > 0 ? `${plural(days, 'day')} left` : `${plural(-days, 'day')} ago`;
}

/** One line for a cycle reference. */
export function renderCycleRef(ref: CycleRef): string {
  const { label, name, standard_until: until, standard_until_is_earliest: isEarliest } = ref;
  const date = until === null ? 'no date published' : `${isEarliest ? 'at least ' : ''}${until}`;
  return `${code(name)} (${escapeMarkdownInline(label)}): ${ref.status}, standard support until: ${date}`;
}

/** One line for a support phase. */
export function renderSupportPhase(support: SupportPhase): string {
  const { date_status: dateStatus, days_left: daysLeft, label, phase, state, until } = support;
  const name = label === null ? phase : `${phase} (${escapeMarkdownInline(label)})`;
  const limit = dateStatus === 'earliest' ? 'at least until' : 'until';
  const date = until === null ? `no date (${dateStatus})` : `${limit} ${until} (${dateStatus})`;
  return [`${name}: ${state}`, date, ...(daysLeft === null ? [] : [renderDays(daysLeft)])].join(
    ', ',
  );
}

/** The newest patch. */
export function renderLatest({ released, url, version }: Latest): string {
  return [
    `**Latest:** ${code(version)}`,
    released === null ? 'release date not recorded' : `released ${released}`,
    ...(url === null ? [] : [markdownLink('release notes', url)]),
  ].join(', ');
}

/** The facts of a product, one per line. */
export function renderProductFacts(facts: ProductFacts): string[] {
  const { release_policy_url: policy, version_command: command, find_version: hint } = facts;
  return [
    `**Product:** ${code(facts.name)} (${escapeMarkdownInline(facts.label)}), category ${escapeMarkdownInline(facts.category)}`,
    `**Source:** ${markdownLink('product page', facts.product_url)}${policy === null ? '' : `, ${markdownLink('release policy', policy)}`}`,
    ...(hint === null ? [] : [`**Find the version:** ${escapeMarkdownInline(hint)}`]),
    ...(command === null ? [] : [labeledLiteral('Version command', command)]),
  ];
}

/** One line for a product the input may have meant. */
export function renderProductCandidate(candidate: ProductCandidate): string {
  const { candidate_count: count, cycle, label, product } = candidate;
  return [
    `${code(product)} (${escapeMarkdownInline(label)})`,
    ...(cycle ? [renderCycleRef(cycle)] : []),
    ...(count === undefined ? [] : [`the version fits ${plural(count, 'cycle')}`]),
  ].join(': ');
}

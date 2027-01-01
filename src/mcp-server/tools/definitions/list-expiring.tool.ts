/**
 * @fileoverview Lists the support phases that end in a date window, across the catalog or the products
 * and versions a caller names.
 * @module mcp-server/tools/definitions/list-expiring.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { answerEach } from '@/mcp-server/tools/shared/answer-each.js';
import {
  categoryInput,
  explainUnknownFilter,
  tagInput,
} from '@/mcp-server/tools/shared/catalog-filters.js';
import {
  CycleRefSchema,
  productFields,
  SupportPhaseSchema,
  statusSchema,
  toCycleRef,
  toExtension,
} from '@/mcp-server/tools/shared/cycle-schemas.js';
import { explainUnresolved, nameCycle } from '@/mcp-server/tools/shared/guidance.js';
import {
  cutPage,
  limitInput,
  nextOffsetOutput,
  offsetInput,
} from '@/mcp-server/tools/shared/list-page.js';
import { renderGuidance } from '@/mcp-server/tools/shared/maker-pages.js';
import { optionalText, withoutBlanks } from '@/mcp-server/tools/shared/optional-text.js';
import { findAbsentForMiss } from '@/mcp-server/tools/shared/reference-topics.js';
import {
  code,
  codeList,
  plural,
  renderCycleRef,
  renderDays,
  renderPageLine,
  renderSupportPhase,
} from '@/mcp-server/tools/shared/render-lifecycle.js';
import { metaFields, metaTrailer, readCatalog } from '@/mcp-server/tools/shared/response-meta.js';
import { addDays, isCalendarDate } from '@/services/lifecycle/calendar-date.js';
import { findRenewalTarget } from '@/services/lifecycle/move-to.js';
import {
  type DateWindow,
  findNearestEnd,
  isWithin,
  listPhaseEnds,
  type PhaseEnd,
} from '@/services/lifecycle/phase-ends.js';
import { findProductNote } from '@/services/lifecycle/product-notes.js';
import {
  type ExcludedProduct,
  readEntry,
  readScope,
  type ScopeEntry,
  type ScopeRequest,
  type SupportScope,
} from '@/services/lifecycle/support-scope.js';
import { daysBetween, PHASES, readSupport } from '@/services/lifecycle/support-status.js';
import { LINUX_TAG } from '@/services/resolver/resolver-tables.js';
import { inCategory, withTag } from '@/services/resolver/search-catalog.js';
import type { Cycle, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';

const TOOL = 'lifecycle_list_expiring';

/** A full page stays under 1 MB. */
const MAX_EVENTS = 2500;

const MAX_PRODUCTS = 500;
const DEFAULT_WINDOW_DAYS = 90;

/** Room for a date in any notation, time zone included, so that a wrong one is named in the error. */
const MAX_DATE_LENGTH = 50;

const EventSchema = z
  .object({
    product: z.string().describe('Product name. Pass it as product.'),
    product_label: z.string().describe('Product name as endoflife.date displays it.'),
    cycle: z.string().describe('Cycle name. Pass it as version.'),
    cycle_label: z.string().describe('Cycle name as endoflife.date displays it.'),
    phase: z
      .enum(PHASES)
      .describe(
        'Phase that ends. active: features and fixes. standard: free or included security fixes. extended: support beyond that, usually paid.',
      ),
    phase_label: z.string().nullable().describe("The product's own name for the phase."),
    date: z.string().describe('Last supported day, YYYY-MM-DD.'),
    date_status: z
      .enum(['published', 'earliest'])
      .describe('published: a stated date. earliest: a lower bound, so support may run longer.'),
    days_from_today: z
      .number()
      .describe('Days from checked_on to date. 0 is today, negative is past.'),
    extended_until: z
      .string()
      .nullable()
      .describe(
        'Last day of the extended phase, YYYY-MM-DD. Null when the cycle has none or its date is not published.',
      ),
    move_to: CycleRefSchema.nullable().describe(
      'Release to plan for: the newest on the same track whose support ends later or has no published end. For a long-term release, the newest later long-term one, or another only when that one is known to last longer. For an AI model, the first recommended replacement the catalog lists; lifecycle_check_versions returns the full wording. Null for devices and for a package its Linux distribution builds. Also null when no newer release is known to last longer: lifecycle_check_versions still names the newest.',
    ),
    product_url: productFields.product_url,
  })
  .describe('The end of one support phase of one cycle.');

const NamedCyclesSchema = z
  .object({
    product: z.string().describe('Product name.'),
    cycles: z.array(z.string()).describe('Names of its cycles without an end date.'),
  })
  .describe('A product with undated cycles.');

const ScopeRowSchema = z
  .object({
    input: z.string().describe('The entry of products as sent.'),
    products: z.array(z.string()).describe('Products it was read as.'),
    cycles: z
      .array(z.string())
      .optional()
      .describe('Cycles its version means. Absent when every cycle counts.'),
    status: statusSchema
      .optional()
      .describe(
        'Status of those cycles on checked_on, when they agree. extended_only means standard support is already over.',
      ),
    current_extension: SupportPhaseSchema.optional().describe(
      'Extended phase in effect on checked_on for one included product and release in extended_only, even when its end is outside the window or the requested phases.',
    ),
    event_count: z
      .number()
      .describe(
        'Events in the window it accounts for. At 0, either nothing it covers has an end date there (read status, or call lifecycle_check_versions for its dates) or category/tag excluded it (see notice).',
      ),
  })
  .describe('How one entry was read.');

/** Lists support phases by end date. */
export const listExpiringTool = tool(TOOL, {
  title: 'List support that ends in a period',
  description:
    'List support phases that end in a date window, soonest first, across the whole catalog, a list of products or installed versions, a category, or a vendor tag. Use it to plan upgrades and renewals. Defaults to standard support ending in the next 90 days. Add extended to list when extensions run out. Past windows work too. For installed versions, scope also shows current extensions even without an event. Check lifecycle_check_versions for all support dates. Phases without a published end date cannot produce events. See undated_count.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },

  input: z.object({
    from: optionalText(z.string().trim().max(MAX_DATE_LENGTH)).describe(
      'First day of the window, YYYY-MM-DD. Defaults to today (UTC).',
    ),
    to: optionalText(z.string().trim().max(MAX_DATE_LENGTH)).describe(
      'Last day of the window, included, YYYY-MM-DD. Defaults to 90 days after from.',
    ),
    phases: z
      .array(optionalText(z.enum(PHASES)))
      .optional()
      .describe(
        'Phases whose end to list. Defaults to standard, whose end is the day free or included security fixes stop. The end of extended is the last day of extended support, not its start.',
      ),
    products: z
      .array(z.string().trim().max(300))
      .max(MAX_PRODUCTS)
      .optional()
      .describe(
        'Limit to these, each in any form lifecycle_check_versions accepts as product. A version narrows the releases ("EKS 1.35", "python:django 3.2.25"). Without one, every release counts. Send the OS separately from the device model for its own dates.',
      ),
    category: categoryInput,
    tag: tagInput,
    limit: limitInput('Events', MAX_EVENTS),
    offset: offsetInput('Events'),
  }),

  output: z.object({
    events: z.array(EventSchema).describe('Phase ends in the window, soonest first.'),
    total: z.number().describe('Phase ends in the window, on every page.'),
    next_offset: nextOffsetOutput,
    notes: z
      .array(
        z
          .object({
            product: z.string().describe('Product name, as in events or scope.'),
            text: z.string().describe('What its phases and dates do and do not mean.'),
            url: z.string().nullable().describe('Page the note is based on.'),
          })
          .describe('A note on one product.'),
      )
      .optional()
      .describe(
        'Notes for products in this page of events or with a current_extension in scope. Read them before quoting a date, especially for eligibility and costs.',
      ),
    scope: z
      .array(ScopeRowSchema)
      .optional()
      .describe(
        'How each entry of products was read, including current extensions across all pages. Present with products.',
      ),
    unresolved_products: z
      .array(
        z
          .object({
            input: z.string().describe('The entry of products as sent.'),
            guidance: z.string().describe('Why it adds nothing, and what to send instead.'),
          })
          .describe('An entry that was not found.'),
      )
      .optional()
      .describe('Entries of products that are missing from the list. Present when there are any.'),
    undated_count: z
      .number()
      .describe(
        'Cycles in scope with a requested phase in effect or upcoming and no published end date.',
      ),
    undated: z
      .array(NamedCyclesSchema)
      .optional()
      .describe('Those cycles by name. Present with products when undated_count is above 0.'),
  }),

  enrichment: {
    ...metaFields,
    window: z
      .object({
        from: z.string().describe('First day, YYYY-MM-DD.'),
        to: z.string().describe('Last day, YYYY-MM-DD.'),
      })
      .describe('The window that was searched, defaults applied.'),
    applied_phases: z.array(z.enum(PHASES)).describe('The phases that were searched.'),
  },
  enrichmentTrailer: {
    ...metaTrailer,
    window: { render: ({ from, to }: DateWindow) => `**Window:** ${from} to ${to}` },
    applied_phases: {
      render: (phases: readonly string[]) => `**Phases searched:** ${phases.join(', ')}`,
    },
  },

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
    {
      reason: 'invalid_window',
      code: JsonRpcErrorCode.ValidationError,
      when: 'from is after to, or a value is not a calendar date',
      recovery:
        'Call lifecycle_list_expiring again with from on or before to, both as YYYY-MM-DD. For a past window send both dates.',
      severity: 'notice',
    },
  ],

  async handler(input, ctx) {
    const { category, limit, offset, tag } = input;
    const { checkedOn, describe, index } = await readCatalog(ctx.signal);

    for (const [field, value] of [
      ['from', input.from],
      ['to', input.to],
    ] as const) {
      if (value !== undefined && !isCalendarDate(value)) {
        throw ctx.fail('invalid_window', `${field} "${value}" is not a calendar date.`);
      }
    }
    const from = input.from ?? checkedOn;
    const window: DateWindow = { from, to: input.to ?? addDays(from, DEFAULT_WINDOW_DAYS) };
    if (window.from > window.to) {
      const origin = input.from === undefined ? ', the default' : '';
      throw ctx.fail('invalid_window', `from (${from}${origin}) is after to (${window.to}).`);
    }

    const asked = PHASES.filter((phase) => input.phases?.includes(phase));
    const phases = asked.length > 0 ? asked : (['standard'] as const);
    const inputs = withoutBlanks(input.products);
    const request: ScopeRequest = { products: inputs, category, tag };
    const read = await answerEach(
      inputs,
      (text) => text,
      (text) => readEntry(index, text),
      ctx.signal,
    );
    const readings = read.map(({ answer }) => answer);
    const scope = readScope(index, request, readings);
    const { ends, undated } = listPhaseEnds(scope.cycles, phases, checkedOn);
    const inWindow = ends.filter(({ date }) => isWithin(window, date));
    const eventCounts = new Map<Cycle, number>();
    for (const { cycle } of inWindow) eventCounts.set(cycle, (eventCounts.get(cycle) ?? 0) + 1);
    const page = cutPage(ctx, inWindow, {
      tool: TOOL,
      rows: 'events',
      cap: MAX_EVENTS,
      limit,
      offset,
    });

    const undatedCount = [...undated.values()].reduce((sum, cycles) => sum + cycles.length, 0);
    const notices = [...explainOthers(scope), ...explainUnlistedSystems(scope)];
    if (scope.cycles.size === 0) {
      notices.push(...explainEmptyScope(index, request, scope.entries));
    } else {
      notices.push(...explainExcluded(scope, request));
      if (inWindow.length === 0) {
        notices.push(explainEmptyWindow(window, findNearestEnd(ends, window)));
      }
    }
    if (undatedCount > 0 && inputs.length === 0) {
      notices.push(
        `${plural(undatedCount, 'release')} ${undatedCount === 1 ? 'has' : 'have'} no published end date. Send products to see which.`,
      );
    }
    ctx.enrich({
      ...describe([...notices, ...page.notices]),
      window: { ...window },
      applied_phases: [...phases],
    });

    const rows = scope.entries.map((entry) =>
      toScopeRow(entry, scope.cycles, eventCounts, checkedOn),
    );
    const notes = listNotes(page.items, rows);
    return {
      events: page.items.map((end) => toEvent(end, scope.packaged, checkedOn)),
      total: inWindow.length,
      ...page.continuation,
      ...(notes.length > 0 && { notes }),
      ...(inputs.length > 0 && { scope: rows }),
      ...(scope.unresolved.length > 0 && {
        unresolved_products: scope.unresolved.map(({ input: text, others, resolution }) => ({
          input: text,
          guidance: explainUnresolved(
            resolution,
            findAbsentForMiss(index, resolution, {
              product: text,
              productHasOthers: others.length > 0,
            }),
          ),
        })),
      }),
      undated_count: undatedCount,
      ...(inputs.length > 0 &&
        undatedCount > 0 && {
          undated: [...undated].map(([product, cycles]) => ({
            product: product.name,
            cycles: cycles.map(({ name }) => name),
          })),
        }),
    };
  },

  format: (result) => {
    const { events, next_offset, notes, scope, total, undated, unresolved_products } = result;
    const lines = [
      renderPageLine('Events', events.length, { total, next_offset }),
      ...events.map(renderEvent),
    ];
    if (notes) {
      lines.push(
        '',
        '## Notes',
        ...notes.map(
          ({ product, text, url }) =>
            `- ${code(product)}: ${escapeMarkdownInline(text)}${url === null ? '' : ` (${markdownLink('source', url)})`}`,
        ),
      );
    }
    if (scope) {
      lines.push(
        '',
        '## Scope',
        ...(scope.length === 0 ? ['No entry of products was found.'] : []),
        ...scope.map(
          ({ cycles, event_count: count, input, products, status, current_extension: extension }) =>
            `- ${escapeMarkdownInline(input)}: ${codeList(products)}, ${cycles ? `cycles ${codeList(cycles)}` : 'every cycle'}${status ? `, ${status}` : ''}, ${plural(count, 'event')}${extension ? ` · ${renderSupportPhase(extension)}` : ''}`,
        ),
      );
    }
    if (unresolved_products) {
      lines.push(
        '',
        '## Products not found',
        ...unresolved_products.map(
          ({ guidance, input }) => `- ${escapeMarkdownInline(input)}: ${renderGuidance(guidance)}`,
        ),
      );
    }
    lines.push('', `**Cycles without a published end date:** ${result.undated_count}`);
    if (undated) {
      lines.push(
        ...undated.map(({ cycles, product }) => `- ${code(product)}: ${codeList(cycles)}`),
      );
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});

type ExpiringEvent = z.infer<typeof EventSchema>;

function toEvent(end: PhaseEnd, packaged: ReadonlySet<Cycle>, checkedOn: string) {
  const { cycle, date, phase, product, support } = end;
  // Upstream's next release does not replace a distribution's package.
  const target = packaged.has(cycle) ? undefined : findRenewalTarget(end, checkedOn);
  return {
    product: product.name,
    product_label: product.label,
    cycle: cycle.name,
    cycle_label: cycle.label,
    phase: phase.phase,
    phase_label: phase.label,
    date,
    date_status: phase.dateStatus === 'earliest' ? ('earliest' as const) : ('published' as const),
    days_from_today: daysBetween(checkedOn, date),
    extended_until: support.phases.find((other) => other.phase === 'extended')?.until ?? null,
    move_to: target ? toCycleRef(product, target, checkedOn) : null,
    product_url: product.links.html,
  } satisfies ExpiringEvent;
}

/** Each product note once, including extensions that have no event on this page. */
function listNotes(ends: readonly PhaseEnd[], rows: readonly ScopeRow[]) {
  const products = new Set(ends.map(({ product }) => product.name));
  for (const row of rows) {
    if (!row.current_extension) continue;
    for (const name of row.products) products.add(name);
  }
  return [...products].toSorted().flatMap((product) => {
    const note = findProductNote(product);
    return note ? [{ product, text: note.text, url: note.url }] : [];
  });
}

type ScopeRow = z.infer<typeof ScopeRowSchema>;

/** One entry of `products` as it was read, with its share of the events. */
function toScopeRow(
  { input, meanings }: ScopeEntry,
  included: SupportScope['cycles'],
  eventCounts: ReadonlyMap<Cycle, number>,
  checkedOn: string,
): ScopeRow {
  const versions = meanings.flatMap(({ cycles, product }) =>
    (cycles ?? []).map((cycle) => ({
      name: cycle.name,
      product,
      support: readSupport(product, cycle, checkedOn),
    })),
  );
  const [status, ...otherStatuses] = new Set(versions.map(({ support }) => support.status));
  const [only] = versions;
  const extension =
    only &&
    meanings.length === 1 &&
    versions.length === 1 &&
    status === 'extended_only' &&
    included.has(only.product) &&
    toExtension(only.support);
  return {
    input,
    products: meanings.map(({ product }) => product.name),
    // Several products can have a cycle of the same name.
    ...(versions.length > 0 && { cycles: [...new Set(versions.map(({ name }) => name))] }),
    ...(status && otherStatuses.length === 0 && { status }),
    ...(extension && { current_extension: extension }),
    event_count: meanings
      .flatMap(({ cycles, product }) => cycles ?? product.cycles)
      .reduce((sum, cycle) => sum + (eventCounts.get(cycle) ?? 0), 0),
  };
}

/** Names what entries list behind the product they were read as, since its dates are not listed. */
function explainOthers({ entries, unresolved }: SupportScope): string[] {
  const others = new Set([...entries, ...unresolved].flatMap((entry) => entry.others));
  return others.size === 0
    ? []
    : [
        `Each entry of products is read as one product. These parts of entries were left out: ${[...others].map((other) => `"${other}"`).join(', ')}. Send every product among them as an entry of its own.`,
      ];
}

/** Names the systems the entries mention that no entry covers, since their dates are not listed. */
function explainUnlistedSystems({ cycles: covered, entries }: SupportScope): string[] {
  const notices = new Set<string>();
  const names = new Set<string>();
  let hasDistribution = false;
  for (const { meanings, systems } of entries) {
    const [family] = meanings;
    if (
      meanings.length === 1 &&
      family &&
      !family.cycles &&
      family.product.category === 'device' &&
      covered.has(family.product) &&
      systems.some(({ cycle }) => cycle)
    ) {
      notices.add(
        `No model was given for ${family.product.label}. The whole device family is in scope.`,
      );
    }
    for (const { product, cycle } of systems) {
      const listed = covered.get(product);
      if (listed && (!cycle || listed.includes(cycle))) continue;
      names.add(cycle ? nameCycle(product, cycle) : product.label);
      hasDistribution ||= product.tags.includes(LINUX_TAG);
    }
  }
  if (names.size > 0) {
    notices.add(
      `products also names systems whose dates are not listed: ${[...names].join(', ')}. Send each as an entry of its own.${hasDistribution ? " A distribution's packages follow its dates, not the ones listed here." : ''}`,
    );
  }
  return [...notices];
}

/** Names resolved products excluded by `category` or `tag` when other products remained in scope. */
function explainExcluded({ excluded }: SupportScope, { category, tag }: ScopeRequest): string[] {
  if (excluded.length === 0) return [];
  const {
    both = [],
    onlyCategory = [],
    onlyTag = [],
  } = Object.groupBy(excluded, ({ byCategory, byTag }) =>
    byCategory && byTag ? 'both' : byCategory ? 'onlyCategory' : 'onlyTag',
  );
  const formatGroup = (
    items: readonly ExcludedProduct[],
    reason: (isSingle: boolean) => string,
    drop: string,
  ): string[] => {
    if (items.length === 0) return [];
    const isSingle = items.length === 1;
    const names = items.map(({ product }) => product.name).join(', ');
    return [
      `${names} ${reason(isSingle)}, so ${isSingle ? 'it was' : 'they were'} not checked. Drop ${drop} to include ${isSingle ? 'it' : 'them'}.`,
    ];
  };
  return [
    ...formatGroup(
      both,
      (isSingle) =>
        `${isSingle ? 'is' : 'are'} not in category "${category}" and ${isSingle ? 'does' : 'do'} not have tag "${tag}"`,
      'category and tag',
    ),
    ...formatGroup(
      onlyCategory,
      (isSingle) => `${isSingle ? 'is' : 'are'} not in category "${category}"`,
      'category',
    ),
    ...formatGroup(
      onlyTag,
      (isSingle) => `${isSingle ? 'does' : 'do'} not have tag "${tag}"`,
      'tag',
    ),
  ];
}

/** Names the input that leaves no product in scope. */
function explainEmptyScope(
  index: SnapshotIndex,
  { category, products, tag }: ScopeRequest,
  entries: readonly ScopeEntry[],
): string[] {
  const unknown = [
    ...(category !== undefined && inCategory(index, category).size === 0
      ? [explainUnknownFilter('category', category)]
      : []),
    ...(tag !== undefined && withTag(index, tag).size === 0
      ? [explainUnknownFilter('tag', tag)]
      : []),
  ];
  if (unknown.length > 0) return unknown;
  if (products.length > 0 && entries.length === 0) {
    return [
      'No entry of products was found, so nothing is in scope. unresolved_products says why.',
    ];
  }
  const given = [...(category === undefined ? [] : ['category']), ...(tag ? ['tag'] : [])];
  return [`No product passes every filter. Drop ${given.join(' or ')}.`];
}

function explainEmptyWindow({ from, to }: DateWindow, nearest: PhaseEnd | undefined): string {
  const empty = `Nothing in scope ends between ${from} and ${to}`;
  return nearest
    ? `${empty}. The nearest end date is ${nearest.date} (${nameCycle(nearest.product, nearest.cycle)}, ${nearest.phase.phase}).`
    : `${empty}, and no end date is published for the phases asked for.`;
}

function renderEvent(event: ExpiringEvent): string {
  const { extended_until: extended, move_to: target, phase_label: label } = event;
  const phase = label === null ? event.phase : `${event.phase} (${escapeMarkdownInline(label)})`;
  return [
    `- **${event.date}** (${event.date_status}, ${renderDays(event.days_from_today)}): ${escapeMarkdownInline(event.product_label)} (${code(event.product)}) ${code(event.cycle)} (${escapeMarkdownInline(event.cycle_label)}), ${phase} ${renderVerb(event)}`,
    `extended support until: ${extended ?? 'none or not published'}`,
    `move to: ${target ? renderCycleRef(target) : 'none named'}`,
    markdownLink('product page', event.product_url),
  ].join('; ');
}

/** A lower bound that has passed is not an end, so it never reads as one. */
function renderVerb({ date_status, days_from_today }: ExpiringEvent): string {
  if (date_status === 'earliest') return 'could end from then on';
  return days_from_today < 0 ? 'ended' : 'ends';
}

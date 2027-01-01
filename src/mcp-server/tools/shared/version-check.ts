/**
 * @fileoverview The answer for one item of `lifecycle_check_versions`: its output shape, and the
 * function that fills it from what the resolver found and what the lifecycle rules make of it.
 * @module mcp-server/tools/shared/version-check
 */

import { z } from '@cyanheads/mcp-ts-core';
import { BEHIND_LATEST, compareWithLatest } from '@/services/lifecycle/behind-latest.js';
import { findMoveTo, type MoveTo } from '@/services/lifecycle/move-to.js';
import type { Note } from '@/services/lifecycle/product-notes.js';
import {
  findRelated,
  isPackaged,
  RELATIONS,
  type RelatedRecord,
} from '@/services/lifecycle/related-records.js';
import {
  type AnswerFacts,
  explainRelatedSystem,
  isDistributionBuild,
  selectNotes,
} from '@/services/lifecycle/select-notes.js';
import {
  type CycleSupport,
  listSupported,
  readSupport,
} from '@/services/lifecycle/support-status.js';
import { findOthers, findOthersInVersion } from '@/services/resolver/find-others.js';
import { joinText } from '@/services/resolver/normalize.js';
import { resolve } from '@/services/resolver/resolve.js';
import type { MatchedBy, Resolution } from '@/services/resolver/resolver-types.js';
import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import {
  CycleRefSchema,
  cycleFields,
  cycleRefFromSupport,
  type Latest,
  LatestSchema,
  ProductCandidateSchema,
  STATUS_MEANING,
  SupportPhaseSchema,
  statusSchema,
  toCycleFields,
  toCycleRef,
  toExtension,
  toLatest,
  toProductCandidates,
  toSupportPhases,
} from './cycle-schemas.js';
import { explainOutcome } from './guidance.js';
import { findAbsentForMiss } from './reference-topics.js';

/** What can come of an item, best first. */
export const OUTCOMES = [
  'matched',
  'ambiguous_cycle',
  'version_needed',
  'cycle_not_found',
  'ambiguous_product',
  'product_not_found',
] as const satisfies readonly Resolution['outcome'][];

const MATCHED_BY = [
  'name',
  'codename',
  'version',
  'edition',
  'build',
  'build_range',
  'model',
] as const satisfies readonly MatchedBy[];

/** Most cycles listed for one item. A fleet repeats these lists, so each has its total beside it. */
const MAX_AMBIGUOUS = 20;
const MAX_SUPPORTED = 10;
const MAX_ALTERNATIVES = 5;

const MoveToSchema = z
  .object({
    newest: CycleRefSchema.optional().describe(
      'Newest release with standard support on the same track. Absent when that is the one checked.',
    ),
    newest_lts: CycleRefSchema.optional().describe(
      'Newest long-term support release with standard support. Absent when it is older than the one checked.',
    ),
    replacement: z
      .object({
        text: z.string().describe("The provider's recommendation, which may name several models."),
        cycles: z
          .array(CycleRefSchema)
          .describe('The recommended models found in this product, each with its own status.'),
      })
      .optional()
      .describe('Recommended replacement of an AI model.'),
  })
  .describe('What to upgrade to.');

const RelatedSchema = z
  .object({
    relation: z
      .enum(RELATIONS)
      .describe(
        'packaged_by: the distribution that built this package and backports its fixes. installed_on: the system the text names. base_image: the system inside the container image. runs_os: the newest system version the device runs.',
      ),
    product: z.string().describe('Product name of that system. Key into products[].'),
    product_label: z.string().describe('Its display name.'),
    cycle: CycleRefSchema.optional().describe('Its release. Absent when the input names none.'),
    extended: SupportPhaseSchema.optional().describe(
      'The extension offered for this release, including upcoming and past phases. Check note and note_ids for eligibility.',
    ),
    note: z.string().optional().describe('What the evidence leaves open.'),
  })
  .describe('Another system whose support also matters for this item.');

/** One result of `lifecycle_check_versions`. */
export const VersionCheckSchema = z
  .object({
    index: z.number().describe('Zero-based position of the item in items.'),
    input: z
      .object({
        product: z.string().describe('The product text sent.'),
        version: z.string().optional().describe('The version text sent.'),
      })
      .describe('The item as sent.'),
    outcome: z
      .enum(OUTCOMES)
      .describe(
        'matched: one release. ambiguous_cycle: several releases fit, see candidates. version_needed: product found, but no usable version supplied. cycle_not_found: the release could not be identified, see guidance. ambiguous_product: several products use the name. product_not_found: not in the catalog, so support is unknown.',
      ),
    product: z
      .string()
      .optional()
      .describe('Name of the product found. Key into products[], and accepted by every tool.'),
    product_label: z.string().optional().describe('Its display name.'),
    cycle: z.object(cycleFields).optional().describe('The release or model found, when matched.'),
    matched_by: z.enum(MATCHED_BY).optional().describe('What in the input identified the cycle.'),
    status: statusSchema
      .optional()
      .describe(`${STATUS_MEANING} Set when matched, or when every candidate has the same status.`),
    standard_support: z
      .enum(['active', 'ended'])
      .optional()
      .describe(
        'active: free or included security fixes still ship, under status supported or maintenance. ended: they have stopped. Set when matched, or when it is the same for every candidate, which settles the question without the exact version.',
      ),
    support: z
      .array(SupportPhaseSchema)
      .optional()
      .describe('Each support phase the product has, when matched.'),
    latest: LatestSchema.optional().describe(
      'Newest patch of the matched cycle. Absent when none is recorded.',
    ),
    behind_latest: z
      .enum(BEHIND_LATEST)
      .optional()
      .describe(
        'Whether latest is newer than the version sent. unknown when no exact version was sent, or the two numbers cannot be compared. Absent without latest.',
      ),
    patched_after_end: z
      .object({
        support_ended: z.string().describe('Last day of standard support, YYYY-MM-DD.'),
        latest_patch: z.string().describe('Date of the later patch, YYYY-MM-DD.'),
      })
      .optional()
      .describe(
        'Present when a patch came out after standard support ended. The recorded end still stands.',
      ),
    move_to: MoveToSchema.optional().describe(
      'What to upgrade to. Absent for devices, for software a distribution packages (packaged_by in related), when no newer release has standard support, and for an AI model without a recommended replacement. For ambiguous_cycle, only targets that are the same for every candidate.',
    ),
    alternatives: z
      .array(CycleRefSchema)
      .optional()
      .describe(
        `Other cycles the same words fit, up to ${MAX_ALTERNATIVES}. lifecycle_get_product with include_ended true and limit 500 lists every cycle of the product.`,
      ),
    alternatives_total: z
      .number()
      .optional()
      .describe('How many other cycles the words fit, listed or not.'),
    candidates: z
      .array(CycleRefSchema)
      .optional()
      .describe(
        `ambiguous_cycle: the cycles the words fit, up to ${MAX_AMBIGUOUS}. version_needed: the newest with standard support, up to ${MAX_SUPPORTED}. cycle_not_found: the nearest on each side.`,
      ),
    candidate_count: z
      .number()
      .optional()
      .describe('How many candidates there are, listed or not.'),
    product_candidates: z
      .array(ProductCandidateSchema)
      .optional()
      .describe('Products the text may mean. Send the right one as product.'),
    related: z
      .array(RelatedSchema)
      .optional()
      .describe('Systems the input shows underneath or around this item.'),
    note_ids: z
      .array(z.string().describe('Id of an entry in notes[].'))
      .optional()
      .describe('Notes that apply. Their text is in notes[].'),
    guidance: z.string().optional().describe('What to send next. Absent when matched.'),
  })
  .describe('The answer for one item.');
export type VersionCheck = z.infer<typeof VersionCheckSchema>;

/** One item to check. */
export interface VersionItem {
  readonly product: string;
  readonly version?: string | undefined;
}

/** What one item adds to the response. */
export interface VersionAnswer {
  /** The result without its position and input, so equal items can share it. */
  readonly check: Omit<VersionCheck, 'index' | 'input'>;
  readonly notes: readonly Note[];
  /** Parts of the item that the result says nothing about: `Redis 6`. */
  readonly others: readonly string[];
  /** The product found and those related to it. */
  readonly products: readonly Product[];
}

/** The fields that depend on the outcome, with the facts that decide the notes. */
interface Findings {
  readonly fields: Partial<VersionCheck>;
  readonly known?: Pick<AnswerFacts, 'replacement' | 'status' | 'support'>;
}

/** Answers one item. Every miss is an answer too, with the next step in `guidance`. */
export function checkVersion(
  index: SnapshotIndex,
  { product: text, version }: VersionItem,
  checkedOn: string,
): VersionAnswer {
  const found = resolve(index, text, version);
  const productOthers = findOthers(index, text, found, 'inventory');
  const versionOthers = version === undefined ? [] : findOthersInVersion(index, version, found);
  const absent = findAbsentForMiss(index, found, {
    product: text,
    productHasOthers: productOthers.length > 0,
    version,
    versionHasOthers: versionOthers.length > 0,
  });
  const related = findRelated(index, found, joinText(text, version));
  const { fields, known } = readFindings(found, related, checkedOn);
  const productCandidates = absent ? [] : toProductCandidates(found, checkedOn);
  const product = 'product' in found ? found.product : undefined;
  const notes =
    'product' in found
      ? selectNotes({ product: found.product, source: found.source, related, ...known }, checkedOn)
      : [];
  // A related system can supply an eligibility note even when the main product is unknown.
  const systems = related.map((record) => toRelated(record, checkedOn, notes));

  return {
    products: [...(product ? [product] : []), ...related.map((record) => record.product)],
    notes,
    others: [...new Set([...productOthers, ...versionOthers])],
    check: {
      outcome: found.outcome,
      ...(product && { product: product.name, product_label: product.label }),
      ...fields,
      ...(productCandidates.length > 0 && { product_candidates: productCandidates }),
      ...(systems.length > 0 && { related: systems }),
      ...(notes.length > 0 && { note_ids: notes.map(({ id }) => id) }),
      ...(found.outcome !== 'matched' && {
        guidance: explainOutcome(found, {
          absent,
          checkedOn,
          input: text,
          shown: fields.candidates?.length ?? 0,
          takesVersion: true,
        }),
      }),
    },
  };
}

function readFindings(
  found: Resolution,
  related: readonly RelatedRecord[],
  checkedOn: string,
): Findings {
  switch (found.outcome) {
    case 'matched':
      return readMatch(found, related, checkedOn);
    case 'ambiguous_cycle':
      return readAmbiguity(found, related, checkedOn);
    case 'version_needed': {
      const { product } = found;
      const supported = listSupported(product, checkedOn);
      return { fields: listCandidates(product, supported, MAX_SUPPORTED, checkedOn) };
    }
    case 'cycle_not_found': {
      const { nearest, product } = found;
      return { fields: listCandidates(product, nearest, nearest.length, checkedOn) };
    }
    case 'ambiguous_product':
    case 'product_not_found':
      return { fields: {} };
    default:
      return found satisfies never;
  }
}

function readMatch(
  found: Extract<Resolution, { outcome: 'matched' }>,
  related: readonly RelatedRecord[],
  checkedOn: string,
): Findings {
  const { alternatives, by, cycle, product } = found;
  const support = readSupport(product, cycle, checkedOn);
  const { status } = support;
  const latest = toLatest(cycle);
  const latePatch = findLatePatch(support, latest);
  const moveTo = findSharedTargets(product, [cycle], related, checkedOn);

  return {
    known: { status, support, replacement: moveTo.replacement },
    fields: {
      cycle: toCycleFields(cycle, checkedOn),
      matched_by: by,
      status,
      standard_support: toStandardSupport(support),
      support: toSupportPhases(support),
      ...(latest && {
        latest,
        behind_latest: compareWithLatest(found, isDistributionBuild(related)),
      }),
      ...(latePatch && { patched_after_end: latePatch }),
      ...describeMoveTo(product, moveTo, checkedOn),
      ...(alternatives.length > 0 && {
        alternatives: toCycleRefs(product, alternatives.slice(0, MAX_ALTERNATIVES), checkedOn),
        alternatives_total: alternatives.length,
      }),
    },
  };
}

/** The dates that contradict each other when a patch came out after standard support ended. */
function findLatePatch(
  { standard }: CycleSupport,
  latest: Latest | null,
): VersionCheck['patched_after_end'] {
  if (standard.state !== 'over' || standard.until === null || !latest?.released) return;
  return latest.released > standard.until
    ? { support_ended: standard.until, latest_patch: latest.released }
    : undefined;
}

/** Several cycles fit, and what they agree on still answers. */
function readAmbiguity(
  { cycles, product }: Extract<Resolution, { outcome: 'ambiguous_cycle' }>,
  related: readonly RelatedRecord[],
  checkedOn: string,
): Findings {
  const supports = cycles.map((cycle) => readSupport(product, cycle, checkedOn));
  const moveTo = findSharedTargets(product, cycles, related, checkedOn);
  const status = agreeOn(supports.map((support) => support.status));
  const standardSupport = agreeOn(supports.map(toStandardSupport));
  return {
    known: { status, replacement: moveTo.replacement },
    fields: {
      ...(status && { status }),
      ...(standardSupport && { standard_support: standardSupport }),
      ...describeMoveTo(product, moveTo, checkedOn),
      ...listCandidates(product, cycles, MAX_AMBIGUOUS, checkedOn),
    },
  };
}

/**
 * The targets every cycle shares. A distribution's package has none, since the distribution's next
 * release replaces it and upstream's does not.
 */
function findSharedTargets(
  product: Product,
  cycles: readonly Cycle[],
  related: readonly RelatedRecord[],
  checkedOn: string,
): MoveTo {
  if (isPackaged(related)) return {};
  const targets = cycles.map((cycle) => findMoveTo(product, cycle, checkedOn));
  const newest = agreeOn(targets.map((target) => target.newest));
  const newestLts = agreeOn(targets.map((target) => target.newestLts));
  // Each model has a record of its own, so the wording is what they share.
  const wording = agreeOn(targets.map((target) => target.replacement?.text));
  const replacement = wording === undefined ? undefined : targets[0]?.replacement;
  return {
    ...(newest && { newest }),
    ...(newestLts && { newestLts }),
    ...(replacement && { replacement }),
  };
}

function listCandidates(
  product: Product,
  cycles: readonly Cycle[],
  most: number,
  checkedOn: string,
): Pick<VersionCheck, 'candidate_count' | 'candidates'> {
  if (cycles.length === 0) return {};
  return {
    candidates: toCycleRefs(product, cycles.slice(0, most), checkedOn),
    candidate_count: cycles.length,
  };
}

function describeMoveTo(
  product: Product,
  { newest, newestLts, replacement }: MoveTo,
  checkedOn: string,
): Pick<VersionCheck, 'move_to'> {
  if (!newest && !newestLts && !replacement) return {};
  return {
    move_to: {
      ...(newest && { newest: toCycleRef(product, newest, checkedOn) }),
      ...(newestLts && { newest_lts: toCycleRef(product, newestLts, checkedOn) }),
      ...(replacement && {
        replacement: {
          text: replacement.text,
          cycles: toCycleRefs(product, replacement.cycles, checkedOn),
        },
      }),
    },
  };
}

function toRelated(
  record: RelatedRecord,
  checkedOn: string,
  notes: Note[],
): z.infer<typeof RelatedSchema> {
  const { cycle, note, product, relation } = record;
  const support = cycle && readSupport(product, cycle, checkedOn);
  const extended = support && toExtension(support);
  const warning = explainRelatedSystem(record, extended !== undefined, notes);
  const detail = note && warning ? `${note} ${warning}` : (note ?? warning);
  return {
    relation,
    product: product.name,
    product_label: product.label,
    ...(cycle && support && { cycle: cycleRefFromSupport(cycle, support) }),
    ...(extended && { extended }),
    ...(detail && { note: detail }),
  };
}

function toCycleRefs(product: Product, cycles: readonly Cycle[], checkedOn: string) {
  return cycles.map((cycle) => toCycleRef(product, cycle, checkedOn));
}

function toStandardSupport({ standard }: CycleSupport): 'active' | 'ended' {
  return standard.state === 'over' ? 'ended' : 'active';
}

/** The value every entry has, or undefined when they differ. */
function agreeOn<T>(values: readonly T[]): T | undefined {
  return new Set(values).size === 1 ? values[0] : undefined;
}

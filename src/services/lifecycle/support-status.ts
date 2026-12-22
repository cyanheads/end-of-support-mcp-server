/**
 * @fileoverview Reads a cycle's support phases on a given day and the one status they add up to. The
 * date decides, and the source's boolean only where there is no date.
 * @module services/lifecycle/support-status
 */

import type { Cycle, Milestone, Product } from '@/services/snapshot/snapshot-types.js';

/** The support phases, in the order a cycle goes through them. */
export const PHASES = ['active', 'standard', 'extended'] as const;
export type Phase = (typeof PHASES)[number];

/** What a cycle's phases add up to. */
export const STATUSES = ['supported', 'maintenance', 'extended_only', 'ended'] as const;
export type SupportStatus = (typeof STATUSES)[number];

/** Where a phase stands on the check date. Only extended support is ever `upcoming`. */
export const PHASE_STATES = ['in_effect', 'upcoming', 'over', 'not_offered'] as const;
export type PhaseState = (typeof PHASE_STATES)[number];

/** What is known about the end date of a phase. */
export const DATE_STATUSES = [
  'published',
  'earliest',
  'not_published',
  'ended_date_unknown',
  'not_applicable',
] as const;
export type DateStatus = (typeof DATE_STATUSES)[number];

/** One phase of a cycle on the check date. */
export interface PhaseSupport {
  readonly dateStatus: DateStatus;
  /** 0 on the last supported day, negative after it. */
  readonly daysLeft: number | null;
  /** The product's own words for the phase. */
  readonly label: string | null;
  readonly phase: Phase;
  readonly state: PhaseState;
  /** Last supported day, `YYYY-MM-DD`. */
  readonly until: string | null;
}

/** A cycle's support on the check date. */
export interface CycleSupport {
  /** One entry for each phase the product has. */
  readonly phases: readonly PhaseSupport[];
  readonly standard: PhaseSupport;
  readonly status: SupportStatus;
}

type PhaseColumn = 'eoas' | 'eoes' | 'eol';
interface PhaseColumns {
  readonly active: PhaseColumn | null;
  readonly extended: PhaseColumn | null;
  readonly standard: PhaseColumn;
}

const DEFAULT_COLUMNS: PhaseColumns = { active: 'eoas', standard: 'eol', extended: 'eoes' };

/**
 * Products that record the end of free security fixes in another column. AWS stops patching a Lambda
 * runtime at `eoas`, Liquibase Secure stops fixes there, and Pulsar's `eoes` is free security support.
 */
const PHASE_COLUMNS: ReadonlyMap<string, PhaseColumns> = new Map<string, PhaseColumns>([
  ['apache-pulsar', { active: 'eol', standard: 'eoes', extended: null }],
  ['aws-lambda', { active: null, standard: 'eoas', extended: 'eol' }],
  ['liquibase-secure', { active: null, standard: 'eoas', extended: 'eol' }],
]);

/** Products whose standard date, while still ahead, is the first day support could end. */
const EARLIEST_DATE_PRODUCTS: ReadonlySet<string> = new Set([
  'freebsd',
  'microsoft-build-of-openjdk',
]);
/** The same, for long-term cycles only. */
const EARLIEST_LTS_DATE_PRODUCTS: ReadonlySet<string> = new Set(['eclipse-temurin']);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Reads every phase of a cycle, and its status, on a day. */
export function readSupport(product: Product, cycle: Cycle, checkedOn: string): CycleSupport {
  const columns = PHASE_COLUMNS.get(product.name) ?? DEFAULT_COLUMNS;
  const read = (phase: Phase): PhaseSupport | undefined => {
    const column = columns[phase];
    const milestone = column && cycle[column];
    return milestone ? readPhase(phase, product.labels[column], milestone, checkedOn) : undefined;
  };

  const recordedStandard = read('standard');
  const standard = withEarliestDate(
    product,
    cycle,
    checkedOn,
    // A cycle without the separate security phase its product has ends with the general one.
    recordedStandard && recordedStandard.state !== 'not_offered'
      ? recordedStandard
      : readPhase('standard', product.labels.eol, cycle.eol, checkedOn),
  );
  const isStandardOver = standard.state === 'over';
  const recordedActive = read('active');
  // A few cycles still say active support is on after standard support ended.
  const active =
    recordedActive && isStandardOver && recordedActive.state === 'in_effect'
      ? { ...recordedActive, state: 'over' as const, dateStatus: endedDateStatus(recordedActive) }
      : recordedActive;
  const recordedExtended = read('extended');
  // The source records only when extended support ends. It takes over from standard support.
  const extended =
    recordedExtended?.state === 'in_effect' && !isStandardOver
      ? { ...recordedExtended, state: 'upcoming' as const }
      : recordedExtended;

  return {
    standard,
    phases: [active, standard, extended].filter((phase) => phase !== undefined),
    status: isStandardOver
      ? extended?.state === 'in_effect'
        ? 'extended_only'
        : 'ended'
      : active?.state === 'over'
        ? 'maintenance'
        : 'supported',
  };
}

/** Whether free or included security fixes still ship for a cycle. */
export function hasStandardSupport(product: Product, cycle: Cycle, checkedOn: string): boolean {
  return readSupport(product, cycle, checkedOn).standard.state !== 'over';
}

/** The released cycles with standard support, newest first. */
export function listSupported(product: Product, checkedOn: string): Cycle[] {
  return product.cycles.filter(
    (cycle) => cycle.releaseDate <= checkedOn && hasStandardSupport(product, cycle, checkedOn),
  );
}

/** The product's own label for each phase, null for a phase it does not have. */
export function phaseLabels(product: Product): Record<Phase, string | null> {
  const columns = PHASE_COLUMNS.get(product.name) ?? DEFAULT_COLUMNS;
  const label = (phase: Phase) => {
    const column = columns[phase];
    return column && product.labels[column];
  };
  return {
    active: label('active'),
    standard: label('standard'),
    extended: label('extended'),
  };
}

/** Whether a cycle is a long-term support release on a day. Some become one after their release. */
export function isLongTerm(cycle: Cycle, checkedOn: string): boolean {
  return cycle.isLts || (cycle.ltsFrom !== null && cycle.ltsFrom <= checkedOn);
}

/** Whole days from one `YYYY-MM-DD` day to another, negative when the second is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function readPhase(
  phase: Phase,
  label: string | null,
  { date, reached }: Milestone,
  checkedOn: string,
): PhaseSupport {
  const base = {
    phase,
    label,
    until: date,
    daysLeft: date === null ? null : daysBetween(checkedOn, date),
  };
  if (date === null && reached === null) {
    return { ...base, state: 'not_offered', dateStatus: 'not_applicable' };
  }
  const isOver = date === null ? reached === true : date < checkedOn;
  return isOver
    ? { ...base, state: 'over', dateStatus: endedDateStatus(base) }
    : { ...base, state: 'in_effect', dateStatus: date === null ? 'not_published' : 'published' };
}

function endedDateStatus({ until }: { readonly until: string | null }): DateStatus {
  return until === null ? 'ended_date_unknown' : 'published';
}

/**
 * Marks a standard date that is only a lower bound. Anthropic publishes "not sooner than" dates for
 * models it has not deprecated, so those stay in effect even after the date passes.
 */
function withEarliestDate(
  product: Product,
  cycle: Cycle,
  checkedOn: string,
  standard: PhaseSupport,
): PhaseSupport {
  if (standard.until === null) return standard;
  const isUnscheduledModel =
    product.name === 'claude' && cycle.eoas?.reached === false && cycle.eoas.date === null;
  const isLowerBound =
    standard.state === 'in_effect' &&
    (EARLIEST_DATE_PRODUCTS.has(product.name) ||
      (EARLIEST_LTS_DATE_PRODUCTS.has(product.name) && isLongTerm(cycle, checkedOn)));
  return isUnscheduledModel || isLowerBound
    ? { ...standard, state: 'in_effect', dateStatus: 'earliest' }
    : standard;
}

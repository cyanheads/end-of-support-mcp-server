/**
 * @fileoverview Chooses the notes an answer needs: the product's own, and the ones that its status,
 * dates, and related records call for.
 * @module services/lifecycle/select-notes
 */

import type { InputForm } from '@/services/resolver/resolver-types.js';
import type { Product } from '@/services/snapshot/snapshot-types.js';
import type { Replacement } from './move-to.js';
import {
  explainsExtendedPhase,
  findProductNote,
  type GeneralNoteId,
  getGeneralNote,
  type Note,
} from './product-notes.js';
import { LINUX_TAG, type RelatedRecord } from './related-records.js';
import {
  type CycleSupport,
  listSupported,
  readSupport,
  type SupportStatus,
} from './support-status.js';

/** What is known about an item whose product was found. */
export interface AnswerFacts {
  readonly product: Product;
  readonly related: readonly RelatedRecord[];
  readonly replacement?: Replacement | undefined;
  readonly source: InputForm;
  /** Set when one cycle matched, or when every candidate agrees. */
  readonly status?: SupportStatus | undefined;
  /** Set when one cycle matched. */
  readonly support?: CycleSupport | undefined;
}

/** The notes for one answer, in reading order. */
export function selectNotes(facts: AnswerFacts, checkedOn: string): Note[] {
  const { product, related, replacement, source, status, support } = facts;
  const isPackaged = related.some(({ relation }) => relation === 'packaged_by');
  const isOnLinux = isInstalledOnLinux(related);
  const isImage = source.kind === 'image' && product.category !== 'os';
  const isEarliest = support?.standard.dateStatus === 'earliest';

  const conditions: readonly (readonly [GeneralNoteId, boolean])[] = [
    ['distribution_build', isPackaged],
    ['host_distribution', isOnLinux],
    [
      'extended_support',
      status === 'extended_only' &&
        !explainsExtendedPhase(product.name) &&
        !isPackaged &&
        !isOnLinux,
    ],
    // The note on Claude says what its earliest dates mean.
    ['earliest_date', isEarliest && product.name !== 'claude'],
    ['image_os_not_named', isImage && !related.some(({ relation }) => relation === 'base_image')],
    ['no_supported_release', listSupported(product, checkedOn).length === 0],
    [
      'replacement_ended',
      replacement?.cycles.some(
        (cycle) => readSupport(product, cycle, checkedOn).status === 'ended',
      ) ?? false,
    ],
  ];
  const own = findProductNote(product.name);
  return [
    ...(own ? [own] : []),
    ...conditions.flatMap(([id, applies]) => (applies ? [getGeneralNote(id)] : [])),
  ];
}

/**
 * Whether the software is, or may be, a Linux distribution's build. Distributions fix a package under
 * its old number, so the number says nothing about how current it is.
 */
export function isDistributionBuild(related: readonly RelatedRecord[]): boolean {
  return related.some(({ relation }) => relation === 'packaged_by') || isInstalledOnLinux(related);
}

function isInstalledOnLinux(related: readonly RelatedRecord[]): boolean {
  return related.some(
    ({ product, relation }) => relation === 'installed_on' && product.tags.includes(LINUX_TAG),
  );
}

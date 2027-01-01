/**
 * @fileoverview Markdown for one result of `lifecycle_check_versions`. Every field is rendered. Lines
 * about the item come first, then its lists, each a block of its own.
 * @module mcp-server/tools/shared/render-version-check
 */

import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { renderGuidance } from './maker-pages.js';
import {
  code,
  labeledLiteral,
  renderCycleRef,
  renderLatest,
  renderProductCandidate,
  renderSupportPhase,
  yesNo,
} from './render-lifecycle.js';
import type { VersionCheck } from './version-check.js';

/** Renders one result under a heading with its position and outcome. */
export function renderVersionCheck(check: VersionCheck): string {
  const { alternatives, candidates, guidance, input } = check;
  const lines = [
    labeledLiteral('Product sent', input.product),
    ...(input.version === undefined ? [] : [labeledLiteral('Version sent', input.version)]),
    ...renderAnswer(check),
    ...(guidance === undefined ? [] : [`**Next step:** ${renderGuidance(guidance)}`]),
    ...(check.note_ids ? [`**Notes:** ${check.note_ids.map(code).join(', ')}`] : []),
  ];
  return [
    `### ${check.index}. ${check.outcome}`,
    lines.join('\n'),
    ...renderList('Support', check.support?.map(renderSupportPhase)),
    ...renderList('Move to', renderMoveTo(check.move_to)),
    ...renderList('Related', check.related?.map(renderRelated)),
    ...renderList(
      `Candidates (${candidates?.length} of ${check.candidate_count})`,
      candidates?.map(renderCycleRef),
    ),
    ...renderList('Possible products', check.product_candidates?.map(renderProductCandidate)),
    ...renderList(
      `Also possible (${alternatives?.length} of ${check.alternatives_total})`,
      alternatives?.map(renderCycleRef),
    ),
  ].join('\n\n');
}

/** What is known about the item, one fact per line. */
function renderAnswer(check: VersionCheck): string[] {
  const { cycle, latest, patched_after_end: patched, product, product_label: label } = check;
  const states = [
    ...(check.status ? [`**Status:** ${check.status}`] : []),
    ...(check.standard_support ? [`**Standard support:** ${check.standard_support}`] : []),
    ...(check.behind_latest ? [`**Behind latest:** ${check.behind_latest}`] : []),
  ];
  return [
    ...(product === undefined
      ? []
      : [`**Product:** ${code(product)} (${escapeMarkdownInline(label ?? '')})`]),
    ...(cycle
      ? [
          `**Cycle:** ${code(cycle.name)} (${escapeMarkdownInline(cycle.label)}), matched by ${check.matched_by}, released ${cycle.released}, LTS: ${yesNo(cycle.lts)}${cycle.lts_from === null ? '' : ` (from ${cycle.lts_from})`}`,
        ]
      : []),
    ...(states.length > 0 ? [states.join(' · ')] : []),
    ...(latest ? [renderLatest(latest)] : []),
    ...(patched
      ? [
          `**Patched after the end:** standard support ended ${patched.support_ended}, newest patch ${patched.latest_patch}`,
        ]
      : []),
  ];
}

function renderMoveTo(moveTo: VersionCheck['move_to']): string[] {
  if (!moveTo) return [];
  const { newest, newest_lts: newestLts, replacement } = moveTo;
  const isSame = newest !== undefined && newest.name === newestLts?.name;
  return [
    ...(newest ? [`newest${isSame ? ' and newest LTS' : ''}: ${renderCycleRef(newest)}`] : []),
    ...(newestLts && !isSame ? [`newest LTS: ${renderCycleRef(newestLts)}`] : []),
    ...(replacement
      ? [
          `replacement: ${escapeMarkdownInline(replacement.text)}`,
          ...replacement.cycles.map((ref) => `replacement model: ${renderCycleRef(ref)}`),
        ]
      : []),
  ];
}

function renderRelated({
  cycle,
  extended,
  note,
  product,
  product_label: label,
  relation,
}: NonNullable<VersionCheck['related']>[number]): string {
  return [
    `${relation}: ${code(product)} (${escapeMarkdownInline(label)})`,
    ...(cycle ? [renderCycleRef(cycle)] : []),
    ...(extended ? [renderSupportPhase(extended)] : []),
    ...(note === undefined ? [] : [escapeMarkdownInline(note)]),
  ].join(' · ');
}

/** A titled list, or nothing when it is empty. */
function renderList(title: string, rows: readonly string[] | undefined): string[] {
  if (!rows || rows.length === 0) return [];
  return [`**${title}:**\n${rows.map((row) => `- ${row}`).join('\n')}`];
}

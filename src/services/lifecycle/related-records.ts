/**
 * @fileoverview Finds the other systems an input gives evidence of: the distribution that packaged the
 * software, the system it runs on, the system under a container image, and the newest system a device
 * runs. Nothing is reported without evidence in the text.
 * @module services/lifecycle/related-records
 */

import { contract, joinText, words } from '@/services/resolver/normalize.js';
import { resolve } from '@/services/resolver/resolve.js';
import { LINUX_TAG } from '@/services/resolver/resolver-tables.js';
import type { HostSystem, Resolution } from '@/services/resolver/resolver-types.js';
import type { Cycle, Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';

/** How another record relates to the item. */
export const RELATIONS = ['packaged_by', 'installed_on', 'base_image', 'runs_os'] as const;
export type Relation = (typeof RELATIONS)[number];

/** Another product the input shows, with the release when the evidence names one. */
export interface RelatedRecord {
  readonly cycle?: Cycle;
  readonly note?: string;
  readonly product: Product;
  readonly relation: Relation;
}

const REBUILD_NOTE =
  'CentOS, CentOS Stream, AlmaLinux, Rocky Linux, and Oracle Linux packages carry the same tag. If the host runs one of those, check that system instead. EPEL and vendor repositories use it too, and the dates of RHEL do not cover their packages.';

/** What marks a build by the project itself or a third party, made for a distribution's release. */
const VENDOR_BUILD =
  /pgdg|\.ngx\b|\.remi\b|nodesource|\b(?:docker-ce|mongodb-org|mysql-community)\b/i;

/** Distributions whose packages carry the `.el` tag of the RHEL release they rebuild. */
const RHEL_FAMILY: ReadonlySet<string> = new Set([
  'almalinux',
  'centos',
  'centos-stream',
  'eurolinux',
  'oracle-linux',
  'rhel',
  'rocky-linux',
]);

/** Release tags in package versions, most specific first. The first group, when there is one, is the release. */
const PACKAGE_TAGS: readonly (readonly [pattern: RegExp, product: string])[] = [
  [/[+~.-]deb(\d{1,2})(?:u\d+)?\b/, 'debian'],
  [/ubuntu0\.(\d\d\.\d\d)\b/, 'ubuntu'],
  [/~(\d\d\.(?:04|10))(?:\.\d+)?\b/, 'ubuntu'],
  [/\.fc(\d+)\b/, 'fedora'],
  [/\.amzn(\d+)\b/, 'amazon-linux'],
  [/\.el(\d+)uek\b/, 'oracle-linux'],
  // A rebuild of RHEL adds its own name to the packages it changed.
  [/\.(?:module[+_])?el(\d+)\S*\.centos\b/, 'centos'],
  [/\.(?:module[+_])?el(\d+)\S*\.alma\b/, 'almalinux'],
  [/\.(?:module[+_])?el(\d+)\S*\.rocky\b/, 'rocky-linux'],
  [/\.(?:module[+_])?el(\d+)(?:_\d+)?\b/, 'rhel'],
  [/\dubuntu\d/, 'ubuntu'],
];

/** Distribution suffixes at the end of a version string, such as `BIND 9.16.1-Ubuntu` or `-RH`. */
const BUILD_SUFFIXES: readonly (readonly [pattern: RegExp, product: string])[] = [
  [/-ubuntu(?=$|[,;])/, 'ubuntu'],
  [/-debian(?=$|[,;])/, 'debian'],
  [/-rh(?=$|[,;])/, 'rhel'],
];

/** Suffixes distributions add to the version of their own kernels. */
const KERNEL_TAGS: readonly (readonly [pattern: RegExp, product: string])[] = [
  [/-\d+-(?:generic|lowlatency|aws|azure|gcp|gke|ibm|kvm|oracle|raspi)\b/, 'ubuntu'],
  [/-\d+-(?:cloud-|rt-)?(?:amd64|arm64|686(?:-pae)?)\b/, 'debian'],
  [/-pve\b/, 'proxmox-ve'],
];

/** Systems an image tag names with their own word: `alpine3.18`, `ubi9`, `debian-11`. */
const IMAGE_SYSTEMS: ReadonlyMap<string, string> = new Map([
  ['al', 'amazon-linux'],
  ['almalinux', 'almalinux'],
  ['alpine', 'alpine-linux'],
  ['amazonlinux', 'amazon-linux'],
  ['debian', 'debian'],
  ['fedora', 'fedora'],
  ['nanoserver', 'windows-nano-server'],
  ['oraclelinux', 'oracle-linux'],
  ['rockylinux', 'rocky-linux'],
  ['ubi', 'rhel'],
  ['ubuntu', 'ubuntu'],
  ['windowsservercore', 'windows-server-core'],
]);
const IMAGE_SYSTEM = new RegExp(
  String.raw`(?:^|[-_.])(?<name>${[...IMAGE_SYSTEMS.keys()].join('|')})(?:[-_]?(?:ltsc)?(?<release>\d[\d.]*|\d\dh\d))?(?=$|[-_])`,
);

/** Distributions whose image tags are often a bare codename. */
const CODENAMED = ['debian', 'ubuntu'];

/** The custom column with the system versions of a device, and the systems it may have run. */
const DEVICE_SYSTEMS: ReadonlyMap<string, { column: string; systems: readonly string[] }> = new Map(
  [
    ['apple-watch', { column: 'supportedWatchOsVersions', systems: ['watchos'] }],
    // An iPad ran iOS until iPadOS became a system of its own.
    ['ipad', { column: 'supportedIpadOsVersions', systems: ['ipados', 'ios'] }],
    ['iphone', { column: 'supportedIosVersions', systems: ['ios'] }],
  ],
);

/**
 * Finds every related record the input gives evidence of, whatever its outcome. `input` is the
 * caller's product and version text as sent, since the resolver's version text has lost punctuation.
 */
export function findRelated(
  index: SnapshotIndex,
  resolution: Resolution,
  input: string,
): RelatedRecord[] {
  const { host } = resolution;
  const packager = 'product' in resolution ? findPackager(index, resolution, input) : undefined;
  const isHostKnown = packager && packager.product === host?.product;
  return [
    ...(packager ? [toRecord('packaged_by', packager)] : []),
    ...(host && !isHostKnown ? [toRecord('installed_on', host)] : []),
    ...('product' in resolution ? findBaseImage(index, resolution) : []),
    ...(resolution.outcome === 'matched' ? findDeviceSystem(index, resolution) : []),
  ];
}

/** Whether a distribution built the package, so that its own next release replaces it. */
export function isPackaged(related: readonly RelatedRecord[]): boolean {
  return related.some(({ relation }) => relation === 'packaged_by');
}

type ProductResolution = Extract<Resolution, { product: Product }>;

interface Packager extends HostSystem {
  readonly note?: string;
}

function toRecord(relation: Relation, { cycle, note, product }: Packager): RelatedRecord {
  return { relation, product, ...(cycle && { cycle }), ...(note && { note }) };
}

/* ---------- distribution packages ---------- */

/**
 * The distribution that built the package. Only the version itself and a parenthesized word right
 * after it count, since pasted output goes on to name compilers and other systems.
 */
function findPackager(
  index: SnapshotIndex,
  resolution: ProductResolution,
  input: string,
): Packager | undefined {
  const { host, product, source } = resolution;
  const isKernel = product.name === 'linux';
  if (product.category === 'os' && !isKernel) return;
  // The version of an identifier is percent-encoded in the input.
  const text = contract(source.kind === 'text' ? input : resolution.version);
  if (VENDOR_BUILD.test(input)) return;

  const named = source.kind === 'purl' ? readDistro(index, source) : undefined;
  if (named) return named;
  const installed = resolution.outcome === 'matched' ? resolution.installed?.text : undefined;
  const tagged = findPackageTag(index, packageText(text, installed), isKernel);
  if (!tagged) {
    const alpine = index.byName.get('alpine-linux');
    return source.kind === 'purl' && source.type === 'apk' && alpine
      ? { product: alpine }
      : undefined;
  }
  // The text says which rebuild of RHEL the package came from, or which release of the distribution.
  if (host && tagged.product.name === 'rhel' && RHEL_FAMILY.has(host.product.name)) return host;
  return host && host.product === tagged.product && !tagged.cycle ? host : tagged;
}

function findPackageTag(
  index: SnapshotIndex,
  { build, comment }: PackageText,
  isKernel: boolean,
): Packager | undefined {
  const patterns = isKernel ? [...PACKAGE_TAGS, ...KERNEL_TAGS] : PACKAGE_TAGS;
  for (const [pattern, name] of patterns) {
    const match = pattern.exec(build) ?? pattern.exec(comment);
    const product = match && index.byName.get(name);
    if (!product) continue;
    const system = toSystem(index, product, match[1]);
    return name === 'rhel' ? { ...system, note: REBUILD_NOTE } : system;
  }
  if (/\d/.test(build)) {
    for (const [pattern, name] of BUILD_SUFFIXES) {
      if (!pattern.test(build)) continue;
      const product = index.byName.get(name);
      if (!product) continue;
      return name === 'rhel' ? { product, note: REBUILD_NOTE } : { product };
    }
  }
  const [named, ...others] = index.names.get(words(comment).join('')) ?? [];
  return named?.tags.includes(LINUX_TAG) && others.length === 0 ? { product: named } : undefined;
}

interface PackageText {
  /** The version with everything joined to it: `5.15.0-91-generic`. */
  readonly build: string;
  /** The parenthesized text right after it: `ubuntu` in `nginx/1.18.0 (Ubuntu)`. */
  readonly comment: string;
}

/**
 * Cuts out the version. Without a known one, it starts at the first dotted number, or else at the
 * first number that begins a word: `redis 7-1.el9`.
 */
function packageText(text: string, installed: string | undefined): PackageText {
  const starts = [
    installed === undefined ? -1 : text.indexOf(installed),
    text.search(/\d+\.\d/),
    text.search(/(?<![\w-])\d/),
  ];
  const start = starts.find((position) => position >= 0) ?? 0;
  const parts = /^(?<build>\S*)(?:\s*\(+(?<comment>[^()]*)\))?/.exec(text.slice(start))?.groups;
  return { build: parts?.build ?? '', comment: parts?.comment ?? '' };
}

/** Reads a purl's `distro` qualifier: `debian-11`, `ubuntu-22.04`, or a codename such as `jammy`. */
function readDistro(
  index: SnapshotIndex,
  source: Extract<ProductResolution['source'], { kind: 'purl' }>,
): HostSystem | undefined {
  const { base, distro } = source;
  if (!distro) return;
  const [, vendor = ''] = base.slice('pkg:'.length).split('/');
  const text = distro
    .replace(/[-_](?=\d)/, ' ')
    .replace(/^(?:amazon|amzn)(?= )/, 'amazon linux')
    .replace(/^(?:ol|oracle)(?= )/, 'oracle linux');
  for (const phrase of [text, joinText(vendor, text)]) {
    const found = resolve(index, phrase);
    if (!('product' in found) || !found.product.tags.includes(LINUX_TAG)) continue;
    return {
      product: found.product,
      ...(found.outcome === 'matched' && { cycle: found.cycle }),
    };
  }
  return;
}

/** A system with the release a tag names, when it is one of the system's cycles. */
function toSystem(index: SnapshotIndex, product: Product, release: string | undefined): HostSystem {
  if (!release) return { product };
  const found = resolve(index, product.name, release);
  return found.outcome === 'matched' ? { product, cycle: found.cycle } : { product };
}

/* ---------- images ---------- */

/** The system under an image, from its tag. An image of a system has none beneath it. */
function findBaseImage(
  index: SnapshotIndex,
  { product, source }: ProductResolution,
): RelatedRecord[] {
  if (source.kind !== 'image' || !source.tag || product.category === 'os') return [];
  const tag = source.tag.toLowerCase();
  const named = IMAGE_SYSTEM.exec(tag)?.groups;
  const system = named?.name && index.byName.get(IMAGE_SYSTEMS.get(named.name) ?? '');
  const base = findCodename(index, tag) ?? (system && toSystem(index, system, named?.release));
  return base ? [toRecord('base_image', base)] : [];
}

function findCodename(index: SnapshotIndex, tag: string): HostSystem | undefined {
  const parts = new Set(tag.split(/[-_.]/));
  for (const name of CODENAMED) {
    const product = index.byName.get(name);
    const cycle = product?.cycles.find(({ codename }) => {
      const [first] = words(codename ?? '');
      return first !== undefined && parts.has(first);
    });
    if (product && cycle) return { product, cycle };
  }
  return;
}

/* ---------- devices ---------- */

/** The newest system a device runs: the last number in `11 - 16`. */
function findDeviceSystem(
  index: SnapshotIndex,
  { cycle, product }: Extract<Resolution, { outcome: 'matched' }>,
): RelatedRecord[] {
  const device = DEVICE_SYSTEMS.get(product.name);
  const newest = device && cycle.custom?.[device.column]?.match(/\d+(?:\.\d+)*/g)?.at(-1);
  if (!newest) return [];
  const systems = device.systems.flatMap((name) => index.byName.get(name) ?? []);
  const found = systems
    .map((system) => toSystem(index, system, newest))
    .find((system) => system.cycle);
  const [first] = systems;
  const system = found ?? (first && { product: first });
  return system ? [toRecord('runs_os', system)] : [];
}

/**
 * @fileoverview What `lifecycle_list_reference` answers with: the meaning of every status and outcome,
 * the matching rules, notes, catalog vocabularies, coverage, and the load state. Topics about the
 * catalog are computed from it, and the rest are static text.
 * @module mcp-server/tools/shared/reference-topics
 */

import type { BehindLatest } from '@/services/lifecycle/behind-latest.js';
import { FIND_VERSION, listNotes } from '@/services/lifecycle/product-notes.js';
import type { Relation } from '@/services/lifecycle/related-records.js';
import type {
  DateStatus,
  Phase,
  PhaseState,
  SupportStatus,
} from '@/services/lifecycle/support-status.js';
import { splitList } from '@/services/resolver/list-parts.js';
import { joinedRuns, joinText, words } from '@/services/resolver/normalize.js';
import type { MatchedBy, Resolution } from '@/services/resolver/resolver-types.js';
import type { SnapshotStatus } from '@/services/snapshot/snapshot-service.js';
import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';

/** One line of a topic. */
export interface ReferenceEntry {
  readonly count: number | null;
  readonly description: string;
  readonly name: string;
  readonly url: string | null;
}

/** How many products a category or tag is illustrated with. */
const EXAMPLES = 3;

const REPOSITORY_URL = 'https://github.com/endoflife-date/endoflife.date';

/** The upstream license, whose text has to travel with the data. */
const LICENSE = `Copyright 2020 endoflife.date contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const STATUS_TEXT: Record<SupportStatus, string> = {
  supported:
    'Standard support is in effect, and so is active support where the product has it. Security fixes are free or included.',
  maintenance:
    'Active support is over and standard support is in effect: usually security fixes only.',
  extended_only:
    'Standard support is over and an extended phase is in effect, which usually has to be bought or enrolled in. Without it, treat the release as unsupported.',
  ended: 'Standard support is over and no extended phase is in effect.',
};

const PHASE_TEXT: Record<Phase, string> = {
  active: 'New features and fixes of every kind. Many products do not record it.',
  standard:
    'Security fixes that are free or included. Its last day is standard_until wherever a cycle is pointed to.',
  extended: 'Support beyond the standard phase, usually paid. A product note says when it is not.',
};

const STATE_TEXT: Record<PhaseState, string> = {
  in_effect: 'Running on checked_on. Active and standard support run side by side.',
  upcoming:
    'Extended support that takes over when standard support ends. until is when it will end.',
  over: 'Its last day is before checked_on. The last day itself still counts as supported.',
  not_offered: 'The product has the phase, but not for this release.',
};

const DATE_STATUS_TEXT: Record<DateStatus, string> = {
  published:
    'until is the last supported day as endoflife.date records it. Some products publish estimates, which read the same.',
  earliest:
    'until is a lower bound. It is not a scheduled end, and support can go on after it has passed.',
  not_published:
    'The phase is in effect or upcoming and no end date is recorded. That does not mean support is unlimited.',
  ended_date_unknown: 'The phase is over and the day it ended is not recorded.',
  not_applicable: 'The phase is not offered, so there is no date.',
};

/** Products whose phases do not mean what their columns are called upstream. */
const PHASE_EXCEPTIONS: Record<string, string> = {
  'apache-pulsar':
    'active is its general support and standard the free security support after it. No extended phase.',
  'aws-lambda':
    'standard ends when AWS stops patching the runtime, extended when functions on it can no longer be updated. No active phase.',
  'liquibase-secure':
    'standard ends when fixes stop, extended when technical support without fixes ends. No active phase.',
};

const OUTCOME_TEXT: Record<Resolution['outcome'], string> = {
  matched:
    'One release or model fits best. alternatives lists others the same words could mean, when there are any.',
  ambiguous_cycle:
    'Several releases fit, and candidates lists them. When all of them agree, standard_support is set and answers the question.',
  version_needed:
    'The product was found, but no usable version was supplied. This includes floating tags such as latest and dependencies another package can satisfy.',
  cycle_not_found:
    'The release was not identified. The version may name another product or contain an unreadable requirement. See guidance.',
  ambiguous_product:
    'Several products use the name. When a version was sent, each candidate shows the release it means there.',
  product_not_found:
    'Nothing in the catalog matched. Support is unknown, which is not the same as unsupported.',
};

const MATCHED_BY_TEXT: Record<MatchedBy, string> = {
  name: 'The text is the name or label of the cycle.',
  codename: 'A codename, such as jammy or Bookworm.',
  version:
    'A version number, by its longest leading part: 14.12 is PostgreSQL 14, and 10.1.48 is Tomcat 10.1.',
  edition: 'An edition or service pack, such as Home, Enterprise LTSC, or SP3.',
  build: 'A Windows build number, such as 19045.',
  build_range:
    'A build of SQL Server, Exchange, or SharePoint, placed in the first release whose newest build is not older, or an NVIDIA driver for Windows, placed in its branch.',
  model: 'The words of a device or AI model.',
};

const BEHIND_LATEST_TEXT: Record<BehindLatest, string> = {
  yes: 'A newer patch of the same cycle exists.',
  no: 'The version sent is the newest patch, or later than the one recorded.',
  unknown:
    'No exact version was sent, or the numbers cannot be compared: Windows builds, packages of a Linux distribution, and .NET SDK versions, for example.',
};

const MOVE_TO_TEXT = {
  newest:
    'The newest release with standard support on the same track. A Windows edition, a Lambda language, or an NVIDIA driver system is a track of its own.',
  newest_lts:
    'The newest long-term support release with standard support, unless it is older than the one checked.',
  replacement:
    'What the provider of an AI model recommends, with the status of each model it names, since a replacement can be retired too.',
};

const RELATION_TEXT: Record<Relation, string> = {
  packaged_by:
    "The version is a distribution's package or kernel build. The distribution backports fixes, so its dates decide. Check related for the standard deadline and any extended phase. An extension does not establish enrollment.",
  installed_on:
    'The text names the system the software runs on. That does not prove where the software came from. Use the system’s standard and extended dates for packages it supplies.',
  base_image: 'The tag of the container image names the system inside it.',
  runs_os: 'The newest system version an iPhone, iPad, or Apple Watch runs.',
};

const MATCHING_RULES = {
  'whole phrases':
    'product can hold everything at once: name, version, edition, and the system it runs on. A word before the version that neither the product nor its releases explain causes a miss, never a guess. Text after the version is ignored, since pasted output goes on to name other things, unless it names a system or a managed service: PostgreSQL 14 on RDS is read as Amazon RDS. A text that says anything else about a service, such as "no longer on RDS", is a miss that names both.',
  'both fields':
    'version is read together with the version text in product. When the two name different releases, the result is ambiguous.',
  images:
    'In repository:tag, a leading version identifies the release. A prerelease marker on that version makes behind_latest unknown. A system named in the tag becomes base_image. A repository in an unknown namespace is not matched by its last word.',
  'ranges and lists':
    'A range such as >=18, ^3.9 or ≠3.8.* (the same as !=3.8.*), or a list such as 20.04, 22.04, stands for every release it allows. It is no installed version, so it matches only when one release is left, and behind_latest stays unknown.',
  'several products':
    'Each item is read as one product. In PostgreSQL 14, Redis 6, Adobe Reader only the first is checked, and notice names the parts left over, whether or not the catalog has them.',
  'CPE and purl':
    'Looked up as identifiers, with the version they carry. A purl from a language registry never matches by name: pkg:npm/openssl is not OpenSSL.',
  vendors:
    'A vendor name with or without a number can match more than one product. A brand alone does not select its devices when the vendor also has software. Use tag to search or list the whole portfolio (amazon for AWS). An exact product name or alias takes priority.',
  Java: 'java, jdk, and openjdk stand for every vendor, each with its own dates. The whole output of java -version names the vendor.',
  Windows:
    'Home and Pro have earlier dates than Enterprise and Education. The line winver shows, a release such as 23H2, or a build number narrows the answer.',
  devices:
    "Model words in any order, with a brand or family word such as Galaxy or iPhone. Storage sizes, colors, case materials, connection words (Wi-Fi, GPS, Cellular) when not part of the product's model names, and words such as phone are ignored. Regulatory codes such as SM-G991B and Apple hardware identifiers such as iPhone11,2 or Mac14,2 are not in the data.",
  'AI models':
    "Model IDs of the provider's own API, with or without a listed snapshot date. A cycle name takes priority over a listed alias. A shared alias can identify several cycles. Search and cycle_filter try a whole alias when words find nothing. IDs in a cloud platform's form are not matched, because the platform sets its own dates.",
  'systems in the text':
    'on, from, under, or in before an operating system makes it installed_on, as in OpenSSL 1.1.1k on RHEL 8.10. So does its name with a release right after a version or a device, as in iPhone 12 iOS 18. In iPhone iOS 17, the system is known but the model is still needed.',
};

const MAKER_ONLY = "Not in the catalog. Check the maker's own support pages.";

/** Something people often ask about that the catalog does not track yet. */
export interface AbsentCatalogEntry {
  readonly description: string;
  readonly name: string;
  readonly words: readonly string[];
}

/** What people ask about that the catalog lacks. An entry goes away once a product has the word. */
const ABSENT: readonly AbsentCatalogEntry[] = [
  {
    name: 'ChromeOS',
    words: ['chromeos', 'chromebook', 'chromebooks'],
    description:
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
  },
  {
    name: 'Google Gemini',
    words: ['gemini'],
    description: 'Gemini models are not in the catalog. Anthropic Claude and OpenAI models are.',
  },
  {
    name: 'home routers',
    words: ['linksys', 'netgear', 'tplink'],
    description:
      "Home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the maker's own support pages.",
  },
  { name: 'Huawei phones', words: ['huawei'], description: MAKER_ONLY },
  { name: 'SonicWall SonicOS', words: ['sonicos', 'sonicwall'], description: MAKER_ONLY },
  { name: 'Synology DSM', words: ['synology', 'dsm'], description: MAKER_ONLY },
  { name: 'Xiaomi phones', words: ['xiaomi'], description: MAKER_ONLY },
];

const ABSENT_WORDS: ReadonlyMap<string, AbsentCatalogEntry> = new Map(
  ABSENT.flatMap((item) => item.words.map((word) => [word, item] as const)),
);

/** The absent-catalog entry whose word appears in `text`, while no catalog product carries it. */
export function findAbsentCatalogEntry(
  index: SnapshotIndex,
  text: string,
): AbsentCatalogEntry | undefined {
  const tokens = words(text);
  for (let i = 0; i < tokens.length; i++) {
    for (const run of joinedRuns(tokens, i, 2)) {
      const found = ABSENT_WORDS.get(run);
      if (found && isAbsentActive(found, index.products)) return found;
    }
  }
  return;
}

/**
 * The absent-catalog entry for a `product_not_found` miss, reading only the first part of any list
 * field that had left-over entries.
 */
export function findAbsentForMiss(
  index: SnapshotIndex,
  resolution: Resolution,
  input: {
    readonly product: string;
    readonly productHasOthers: boolean;
    readonly version?: string | undefined;
    readonly versionHasOthers?: boolean;
  },
): AbsentCatalogEntry | undefined {
  if (
    resolution.outcome !== 'product_not_found' ||
    resolution.isUnlistedService ||
    resolution.hardwareId ||
    resolution.separateLifecycle
  ) {
    return;
  }
  const lead = (value: string, hasOthers: boolean) =>
    hasOthers ? (splitList(value)[0]?.text ?? value) : value;
  return findAbsentCatalogEntry(
    index,
    joinText(
      lead(input.product, input.productHasOthers),
      input.version === undefined
        ? undefined
        : lead(input.version, input.versionHasOthers === true),
    ),
  );
}

function isAbsentActive(
  { words: entryWords }: AbsentCatalogEntry,
  products: readonly Product[],
): boolean {
  return !products.some(({ terms }) =>
    entryWords.some((word) => terms.nameWords.has(word) || terms.names.includes(word)),
  );
}

/** Topics that need no catalog, so they work before one has loaded. */
export const STATIC_TOPICS = {
  status: () => [
    ...describeValues('status', STATUS_TEXT),
    entry(
      'standard_support',
      'active while the status is supported or maintenance, ended when it is extended_only or ended.',
    ),
    ...describeValues('phase', PHASE_TEXT),
    entry(
      'phase label',
      "The product's own name for the phase. Debian calls its standard phase Debian LTS.",
    ),
    ...describeValues('state', STATE_TEXT),
    ...describeValues('date_status', DATE_STATUS_TEXT),
    entry(
      'lts',
      'Whether endoflife.date marks the release as long-term support on checked_on. lts_from is the day it became or becomes that, when it was not from the start.',
    ),
    ...describeValues('phases of', PHASE_EXCEPTIONS),
  ],
  matching: () => [
    ...describeValues('outcome', OUTCOME_TEXT),
    ...describeValues('matched_by', MATCHED_BY_TEXT),
    ...describeValues('behind_latest', BEHIND_LATEST_TEXT),
    ...describeValues('move_to', MOVE_TO_TEXT),
    ...describeValues('relation', RELATION_TEXT),
    ...describeValues('rule', MATCHING_RULES),
  ],
  find_version: () => Object.entries(FIND_VERSION).map(([system, text]) => entry(system, text)),
  product_notes: () => listNotes().map(({ id, text, url }) => entry(id, text, { url })),
} satisfies Record<string, () => ReferenceEntry[]>;

/** Topics read from the catalog. */
export const CATALOG_TOPICS = {
  categories: ({ products }) => describeGroups(products, ({ category }) => [category]),
  tags: ({ products }) => describeGroups(products, ({ tags }) => tags),
  identifiers: ({ products }) => describeIdentifiers(products),
  coverage: ({ products }) => describeCoverage(products),
} satisfies Record<string, (index: SnapshotIndex) => ReferenceEntry[]>;

/** The load state of the catalog and the terms its data comes with. */
export function describeData(status: SnapshotStatus): ReferenceEntry[] {
  const { generatedAt, isLoading, lastCheckedAt, lastFailure, productCount, skippedProducts } =
    status;
  const waiting = isLoading ? 'not loaded, load in progress' : 'not loaded';
  return [
    entry('catalog', generatedAt === null ? waiting : 'loaded', { count: productCount }),
    entry('built', generatedAt ?? 'not loaded'),
    entry('last checked against the source', lastCheckedAt ?? 'never'),
    entry('last failure', lastFailure ? `${lastFailure.at}: ${lastFailure.message}` : 'none'),
    entry(
      'skipped products',
      skippedProducts.map(({ name, problem }) => `${name}: ${problem}`).join('; ') || 'none',
      { count: skippedProducts.length },
    ),
    entry(
      'refresh',
      'The copy is checked against the source once a day. Statuses and days are computed at the time of each call.',
    ),
    entry(
      'accuracy',
      "Dates are the contributors' reading of vendor pages. The vendor's own policy, linked as release_policy_url, is the authority.",
    ),
    entry('license', LICENSE, { url: REPOSITORY_URL }),
  ];
}

function describeGroups(
  products: readonly Product[],
  groupsOf: (product: Product) => readonly string[],
): ReferenceEntry[] {
  const members = new Map<string, string[]>();
  for (const product of products) {
    for (const group of new Set(groupsOf(product))) {
      members.set(group, [...(members.get(group) ?? []), product.label]);
    }
  }
  return [...members]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([group, labels]) =>
      entry(
        group,
        labels.length > EXAMPLES
          ? `${labels.slice(0, EXAMPLES).join(', ')}, and ${labels.length - EXAMPLES} more`
          : labels.join(', '),
        { count: labels.length },
      ),
    );
}

function describeIdentifiers(products: readonly Product[]): ReferenceEntry[] {
  const all = products.flatMap(({ identifiers }) => identifiers);
  const purlTypes = Map.groupBy(
    all.filter(({ type }) => type === 'purl'),
    ({ id }) => id.replace(/^pkg:/, '').split('/')[0] ?? '',
  );
  const byType = [...purlTypes]
    .toSorted(([, a], [, b]) => b.length - a.length)
    .map(([type, ids]) => `${type} ${ids.length}`)
    .join(', ');
  const countOf = (wanted: string) => ({
    count: all.filter(({ type }) => type === wanted).length,
  });
  return [
    entry(
      'cpe',
      'cpe:2.3:a:vendor:product:version or cpe:/a:vendor:product:version, looked up by vendor and product. The part letter is ignored.',
      countOf('cpe'),
    ),
    entry(
      'purl',
      `pkg:type/namespace/name@version, looked up without version, qualifiers, and subpath. A distro qualifier names the distribution. Recorded by type: ${byType}.`,
      countOf('purl'),
    ),
    entry(
      'repology',
      'Repology project names, returned by lifecycle_get_product with include_identifiers true. Use a listed prefix:name as the product input, with an optional version after a space (python:django 3.2.25). Bare project names are not indexed as Repology IDs. The search identifier filter takes only CPEs and purls.',
      countOf('repology'),
    ),
  ];
}

function describeCoverage(products: readonly Product[]): ReferenceEntry[] {
  const releases = products.reduce((sum, { cycles }) => sum + cycles.length, 0);
  const absent = ABSENT.filter((item) => isAbsentActive(item, products));
  return [
    entry('products', `Products tracked, with ${releases} releases and models between them.`, {
      count: products.length,
    }),
    ...products
      .filter(({ hasModels }) => hasModels)
      .map(({ category, cycles, label, links, name }) =>
        entry(name, `${category === 'device' ? 'Device' : 'AI'} models listed under ${label}.`, {
          count: cycles.length,
          url: links.html,
        }),
      ),
    entry(
      'not tracked: computers by model',
      'Laptops and desktops are checked by operating system. Microsoft Surface is the exception.',
    ),
    ...absent.map(({ description, name }) => entry(`not tracked: ${name}`, description)),
    entry(
      'not tracked: vulnerabilities',
      'Only support dates are recorded. A supported release can still have open vulnerabilities.',
    ),
  ];
}

function describeValues(field: string, texts: Readonly<Record<string, string>>): ReferenceEntry[] {
  return Object.entries(texts).map(([value, text]) => entry(`${field}: ${value}`, text));
}

function entry(
  name: string,
  description: string,
  { count = null, url = null }: Partial<Pick<ReferenceEntry, 'count' | 'url'>> = {},
): ReferenceEntry {
  return { name, description, count, url };
}

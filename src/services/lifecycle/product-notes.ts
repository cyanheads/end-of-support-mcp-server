/**
 * @fileoverview Notes on products whose dates mislead when read without context, and where to read an
 * installed version. Static text without dates, since dates go stale. A product note says what the
 * product page or the linked vendor page says: re-read both before changing one.
 * @module services/lifecycle/product-notes
 */

import { LINUX_TAG } from '@/services/resolver/resolver-tables.js';

/** A note as shown to the caller. */
export interface Note {
  readonly id: string;
  readonly text: string;
  readonly url: string | null;
}

interface ProductNote {
  /** Whether the note says what the extended phase is, so the general note on it would repeat it. */
  readonly explainsExtended?: true;
  /** Also applies when this system is the host or image base. */
  readonly explainsMinor?: true;
  readonly products: readonly string[];
  readonly text: string;
  /** The vendor's page. Defaults to the product page. */
  readonly url?: string;
}

const PRODUCT_NOTES: readonly ProductNote[] = [
  {
    products: ['almalinux', 'rocky-linux'],
    explainsMinor: true,
    text: 'Dates cover the major release. Each minor release reaches end of life when the next one ships. Update to the latest minor release for security fixes.',
  },
  {
    products: ['oracle-linux'],
    explainsMinor: true,
    text: 'Dates cover the major release. Oracle Linux updates are rolling snapshots. Follow the latest update within the major release instead of pinning a snapshot.',
  },
  {
    products: ['rhel'],
    explainsMinor: true,
    text: 'Dates cover the major release. How long a minor release receives fixes depends on the release and the Red Hat subscription.',
    url: 'https://access.redhat.com/support/policy/updates/errata',
  },
  {
    products: ['windows'],
    explainsExtended: true,
    text: "(W) is Home, Pro, Pro Education, and Pro for Workstations; (E) is Enterprise, Education, and IoT Enterprise; no suffix is every edition. The extended date is for organizations that buy Extended Security Updates. Home users can enroll Windows 10 22H2 in Microsoft's consumer program, free or paid, which ends sooner: check its page before quoting a date.",
    url: 'https://www.microsoft.com/windows/extended-security-updates',
  },
  {
    products: ['iphone', 'ipad', 'apple-watch'],
    text: 'Ended means roughly that no new major system version is coming. Apple publishes no end dates and sometimes patches older devices, so check the system release the device runs as well.',
  },
  {
    products: ['ios', 'ipados', 'macos', 'watchos'],
    text: 'Apple usually patches recent releases but guarantees only the newest.',
  },
  {
    products: ['android'],
    text: "Dates follow Google's security bulletins. The phone's maker decides what a phone receives, so check the model.",
  },
  {
    products: ['linux'],
    text: "Dates are upstream kernel.org support. A distribution's kernel follows the distribution.",
  },
  {
    products: ['claude'],
    text: "A model with an active-support end date is shut off on its standard date, and requests to it then fail. One without has no scheduled retirement: its date is the earliest it could be retired, and a passed date does not mean it is shut off. Dates cover Anthropic's own API. Amazon Bedrock and Google Cloud set their own.",
    url: 'https://platform.claude.com/docs/en/about-claude/model-deprecations',
  },
  {
    products: ['openai-api-models'],
    text: 'After the standard date, requests to the model through the OpenAI API fail. Other platforms set their own dates.',
    url: 'https://developers.openai.com/api/docs/deprecations',
  },
  {
    products: ['aws-lambda'],
    explainsExtended: true,
    text: "Security patches stop at the standard date, which is AWS's deprecation date. The extended date is when functions on the runtime can no longer be updated. It is not paid support, and existing functions can still be invoked after it.",
  },
  {
    products: [
      'amazon-aurora-mysql',
      'amazon-aurora-postgresql',
      'amazon-documentdb',
      'amazon-eks',
      'amazon-elasticache-redis',
      'amazon-elasticsearch',
      'amazon-opensearch',
      'amazon-rds-mysql',
      'amazon-rds-postgresql',
      'azure-database-for-mysql',
    ],
    explainsExtended: true,
    text: "Extended support starts on its own when standard support ends, at an extra charge. Prices are on the provider's page, not in this data.",
  },
  {
    products: ['liquibase-secure'],
    explainsExtended: true,
    text: 'Fixes ship only in the newest release. The extended date is the end of technical support without fixes.',
  },
  {
    products: ['red-hat-ansible-automation-platform'],
    explainsExtended: true,
    text: 'The extended phase, Maintenance Support 2, is part of the subscription and still brings critical security fixes.',
  },
  {
    products: ['samsung-galaxy-tab', 'samsung-galaxy-watch', 'samsung-mobile'],
    text: 'Most dates are approximate and vary by country.',
  },
  {
    products: ['raspberry-pi'],
    text: 'The date is the end of production, not of software support.',
  },
  {
    products: ['pci-dss', 'tls'],
    text: 'The date is when the standard was deprecated or retired, not an end of patches.',
  },
  {
    products: ['github-actions-runner-images'],
    text: 'The date is when the image label is removed.',
  },
  {
    products: ['ghc'],
    text: 'The dates cover the releases recommended for use. They are not a support promise.',
  },
];

const NOTES_BY_PRODUCT: ReadonlyMap<string, ProductNote> = new Map(
  PRODUCT_NOTES.flatMap((note) => note.products.map((product) => [product, note] as const)),
);

/** Notes that depend on the answer instead of the product, by id. */
const GENERAL_NOTES = {
  extended_support:
    'This support usually has to be bought or enrolled in. Without it, treat the release as unsupported. See lifecycle_get_product for policy details when available.',
  earliest_date: 'The source records this as the earliest end date. Support may run longer.',
  distribution_build:
    "This is a distribution's build. The distribution backports fixes, so its own support dates decide. If the release is missing from related, check it as a separate item.",
  host_distribution:
    "The text names this Linux distribution. If the software came from its packages, fixes are backported and the distribution's dates decide. If its release is missing from related, check it as a separate item. If the software was installed another way, these upstream dates apply.",
  image_os_not_named:
    'The image tag does not say which operating system the image is built on. Read /etc/os-release in the image and check that system too.',
  no_supported_release:
    'No release of this product has standard support. Plan a move to a different product.',
  replacement_ended:
    "The recommended replacement has itself been shut down. Check the provider's current models.",
} as const;

/** The id of a note that depends on the answer. */
export type GeneralNoteId = keyof typeof GENERAL_NOTES;

/** Where to read an installed version on each kind of system. */
export const FIND_VERSION = {
  Windows: 'Press Windows+R, type winver, press Enter. Send the whole line, including "OS Build".',
  Mac: 'Apple menu, About This Mac.',
  iPhone:
    'Settings, General, About: Model Name for the device, iOS or iPadOS Version for the system.',
  iPad: 'Settings, General, About: Model Name for the device, iOS or iPadOS Version for the system.',
  Android: 'Settings, About phone: the model name and Android version.',
  'Apple Watch': "On the iPhone's Watch app: General, About.",
  Linux:
    'Run cat /etc/os-release and send its PRETTY_NAME line. For the kernel, send the output of uname -r.',
} as const;

const FIND_VERSION_PRODUCTS: ReadonlyMap<string, keyof typeof FIND_VERSION> = new Map(
  (
    [
      ['Windows', ['windows', 'windows-server']],
      ['Mac', ['macos']],
      ['iPhone', ['ios', 'iphone']],
      ['iPad', ['ipad', 'ipados']],
      [
        'Android',
        [
          'android',
          'fairphone',
          'google-nexus',
          'motorola-mobility',
          'nokia',
          'oneplus',
          'pixel',
          'samsung-galaxy-tab',
          'samsung-mobile',
          'sony-xperia',
        ],
      ],
      ['Apple Watch', ['apple-watch', 'watchos']],
      ['Linux', ['linux']],
    ] satisfies [keyof typeof FIND_VERSION, string[]][]
  ).flatMap(([system, products]) => products.map((product) => [product, system] as const)),
);

/** The note on a product, or undefined when its dates mean what they say. */
export function findProductNote(product: string): Note | undefined {
  const note = NOTES_BY_PRODUCT.get(product);
  return (
    note && {
      id: `product:${product}`,
      text: note.text,
      url: note.url ?? `https://endoflife.date/${product}`,
    }
  );
}

/** Whether the product's own note already says what its extended phase is. */
export function explainsExtendedPhase(product: string): boolean {
  return NOTES_BY_PRODUCT.get(product)?.explainsExtended ?? false;
}

/** Whether the major cycle needs a separate qualification for pinned minor releases. */
export function explainsMinorRelease(product: string): boolean {
  return NOTES_BY_PRODUCT.get(product)?.explainsMinor ?? false;
}

/** A note that depends on the answer. */
export function getGeneralNote(id: GeneralNoteId): Note {
  return { id, text: GENERAL_NOTES[id], url: null };
}

/** Every note, product notes first, each product with its own entry. */
export function listNotes(): Note[] {
  return [
    ...[...NOTES_BY_PRODUCT.keys()].toSorted().flatMap((product) => findProductNote(product) ?? []),
    ...(Object.keys(GENERAL_NOTES) as GeneralNoteId[]).map(getGeneralNote),
  ];
}

/** Where to read the installed version of a product, or null when only a command may know. */
export function findVersionHint(product: {
  readonly name: string;
  readonly tags: readonly string[];
}): string | null {
  const system =
    FIND_VERSION_PRODUCTS.get(product.name) ??
    (product.tags.includes(LINUX_TAG) ? 'Linux' : undefined);
  return system ? FIND_VERSION[system] : null;
}

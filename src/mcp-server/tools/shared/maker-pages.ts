/**
 * @fileoverview Support pages for frequent misses. Only the listed destinations become links.
 * @module mcp-server/tools/shared/maker-pages
 */

import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';

/** A maker page applies until the catalog gains a product with one of its names. */
export interface AbsentCatalogEntry {
  readonly description: string;
  readonly name: string;
  readonly url: string;
  readonly words: readonly string[];
}

const GOOGLE_CLOUD = 'https://docs.cloud.google.com/gemini/platform/models/model-versions';

/** Google Cloud and the Gemini API publish different retirement dates. */
export const MAKER_PAGES: readonly AbsentCatalogEntry[] = [
  {
    name: 'ChromeOS',
    words: ['chromeos', 'chromebook', 'chromebooks'],
    description:
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    url: 'https://support.google.com/chrome/a/answer/6220366',
  },
  {
    name: 'Google Gemini',
    words: ['gemini'],
    description: `Gemini models are not in the catalog. Anthropic Claude and OpenAI models are. Retirement dates differ by platform. Google Cloud ${GOOGLE_CLOUD} · Gemini API`,
    url: 'https://aistudio.google.com/docs/deprecations',
  },
  {
    name: 'TP-Link',
    words: ['tplink'],
    description:
      'TP-Link home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the US list for the model and hardware version.',
    url: 'https://www.tp-link.com/us/support/faq/3562/',
  },
  {
    name: 'NETGEAR',
    words: ['netgear'],
    description:
      'NETGEAR home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the model’s end of service.',
    url: 'https://www.netgear.com/about/eos/',
  },
  {
    name: 'Linksys',
    words: ['linksys'],
    description:
      'Linksys home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the model’s end of life.',
    url: 'https://www.linksys.com/pages/linksys-product-end-of-life',
  },
  {
    name: 'Huawei phones',
    words: ['huawei'],
    description: 'Huawei phones are not in the catalog. Check the security bulletins.',
    url: 'https://consumer.huawei.com/en/support/bulletin/',
  },
  {
    name: 'SonicWall SonicOS',
    words: ['sonicos', 'sonicwall'],
    description: 'SonicWall SonicOS is not in the catalog. Check the product lifecycle tables.',
    url: 'https://www.sonicwall.com/support/product-lifecycle-tables/',
  },
  {
    name: 'Synology DSM',
    words: ['synology', 'dsm'],
    description: 'Synology DSM is not in the catalog. Check the DSM lifecycle table.',
    url: 'https://kb.synology.com/en-us/WP/Software_Life_Cycle_Policy/2',
  },
  {
    name: 'Xiaomi phones',
    words: ['xiaomi'],
    description: 'Xiaomi phones are not in the catalog. Check the phone update policy.',
    url: 'https://trust.mi.com/misrc/updates/phone',
  },
];

const destinations = new Set([GOOGLE_CLOUD, ...MAKER_PAGES.map(({ url }) => url)]);

/** Keep the address visible in plain text as well as in rendered Markdown. */
export function renderGuidance(value: string): string {
  if (!value.includes('https://')) return escapeMarkdownInline(value);
  return value
    .split(/(https:\/\/\S+)/)
    .map((part) => (destinations.has(part) ? markdownLink(part, part) : escapeMarkdownInline(part)))
    .join('');
}

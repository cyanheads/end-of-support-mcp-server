/**
 * @fileoverview Expected guidance for products outside the frozen catalog.
 * @module tests/helpers/maker-guidance
 */

import { expect } from 'vitest';
import { readMarkdown } from './commonmark.js';

/** Both the visible URL and its destination must survive a CommonMark parse. */
export function expectMakerLinks(text: string, guidance: string): void {
  expect(readMarkdown([text])[0]).toContain(guidance.replaceAll(/https:\/\/\S+/g, '$& <$&>'));
}

/** Text and destinations shared by the four lookup tools. */
export const makerGuidance = {
  chrome:
    'Chromebooks are not in the catalog. Google publishes an update end date for each model. https://support.google.com/chrome/a/answer/6220366',
  gemini:
    'Gemini models are not in the catalog. Anthropic Claude and OpenAI models are. Retirement dates differ by platform. Google Cloud https://docs.cloud.google.com/gemini/platform/models/model-versions · Gemini API https://aistudio.google.com/docs/deprecations',
  tp: 'TP-Link home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the US list for the model and hardware version. https://www.tp-link.com/us/support/faq/3562/',
  netgear:
    'NETGEAR home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the model’s end of service. https://www.netgear.com/about/eos/',
  linksys:
    'Linksys home routers are not in the catalog. MikroTik RouterOS and OpenWrt are. Check the model’s end of life. https://www.linksys.com/pages/linksys-product-end-of-life',
  huawei:
    'Huawei phones are not in the catalog. Check the security bulletins. https://consumer.huawei.com/en/support/bulletin/',
  xiaomi:
    'Xiaomi phones are not in the catalog. Check the phone update policy. https://trust.mi.com/misrc/updates/phone',
  sonic:
    'SonicWall SonicOS is not in the catalog. Check the product lifecycle tables. https://www.sonicwall.com/support/product-lifecycle-tables/',
  synology:
    'Synology DSM is not in the catalog. Check the DSM lifecycle table. https://kb.synology.com/en-us/WP/Software_Life_Cycle_Policy/2',
} as const;

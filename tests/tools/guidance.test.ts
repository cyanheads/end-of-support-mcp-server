/**
 * @fileoverview The next step after every input without a single answer, word for word, since it is the
 * only thing that turns a miss into a second call that works.
 * @module tests/tools/guidance.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

const NOT_FOUND = 'No product in the catalog matched, so its support is unknown.';
const COMPUTERS =
  'Computers are checked by operating system, not model. Search with lifecycle_search_products.';
const BY_NAME = 'Search for the software by name with lifecycle_search_products.';
const SEND_VERSION =
  'Send the installed version as version. The products list says where to read it.';
const PICK_ONE =
  'Several products use this name. Pick from product_candidates and send its product value.';
const JAVA_OUTPUT =
  'Or call lifecycle_check_versions with the whole output of java -version as version: its second line names the vendor.';

describe('lifecycle_check_versions', () => {
  async function guidanceFor(product: string, version?: string) {
    const { data } = await callTool(checkVersionsTool, {
      items: [{ product, ...(version !== undefined && { version }) }],
    });
    return data.results[0];
  }

  it.each([
    [
      'every candidate has lost support',
      'Windows 10 Home',
      'All 14 releases these words can mean have lost standard support. For exact dates: send the installed version as version. The products list says where to read it.',
    ],
    [
      'every candidate still has support',
      'Raspberry Pi 4',
      'All 3 models these words can mean still have standard support. For exact dates: send the exact model as version.',
    ],
    [
      'the candidates disagree',
      'Windows 11',
      `The answer depends on the release: 9 of 16 still have standard support. ${SEND_VERSION}`,
    ],
    [
      'the candidates are models and nothing says where to read one',
      'Surface Pro',
      'The answer depends on the model: 9 of 16 still have standard support. Send the exact model as version.',
    ],
    [
      'one candidate is only partly named',
      'galaxy fold 4',
      'The words fit only Samsung Mobile Galaxy Z Fold4, but do not fully name it. If that is what this is, send version "galaxy-z-fold4".',
    ],
    [
      'there are more than twenty candidates',
      'Windows 10',
      `The answer depends on the release: 3 of 28 still have standard support. ${SEND_VERSION} 20 of 28 are listed. lifecycle_get_product with product "windows", include_ended true, and limit 500 lists every release.`,
    ],
  ])('ambiguous_cycle: %s', async (_, product, guidance) => {
    expect(await guidanceFor(product)).toMatchObject({ outcome: 'ambiguous_cycle', guidance });
  });

  it.each([
    [
      'every supported release is listed',
      'postgresql',
      `${SEND_VERSION} candidates lists the releases with standard support.`,
    ],
    [
      'nothing says where to read the version',
      'react',
      'Send the installed version as version. candidates lists the releases with standard support.',
    ],
    [
      'no release is supported',
      'centos',
      `${SEND_VERSION} No release of CentOS has standard support.`,
    ],
    [
      'more than ten releases are supported',
      'windows',
      `${SEND_VERSION} candidates lists the releases with standard support. 10 of 12 are shown. lifecycle_get_product with product "windows" and limit 500 lists the rest.`,
    ],
    [
      'more than ten models are supported',
      'iphone',
      'Send the exact model as version. The products list says where to read it. candidates lists the models with standard support. 10 of 34 are shown. lifecycle_get_product with product "iphone" and limit 500 lists the rest.',
    ],
  ])('version_needed: %s', async (_, product, guidance) => {
    expect(await guidanceFor(product)).toMatchObject({ outcome: 'version_needed', guidance });
  });

  it.each([
    [
      'there are releases on each side',
      ['elasticsearch', '8.11.1'],
      'Elasticsearch has no release matching "8.11.1". candidates holds the nearest releases. lifecycle_get_product with product "elasticsearch", include_ended true, and limit 500 lists all of them.',
    ],
    [
      'nothing is near',
      ['Motorola Moto G7'],
      'Motorola Mobility has no model matching "Moto G7". lifecycle_get_product with product "motorola-mobility", include_ended true, and limit 500 lists all of them.',
    ],
    [
      'the text names another product',
      ['windows', '10.0.20348.2159'],
      'The text names Microsoft Windows Server, not Microsoft Windows. Send product "windows-server".',
    ],
  ])('cycle_not_found: %s', async (_, [product = '', version], guidance) => {
    expect(await guidanceFor(product, version)).toMatchObject({
      outcome: 'cycle_not_found',
      guidance,
    });
  });

  it('quotes at most 80 characters of a long version text', async () => {
    const version = `99.${'8'.repeat(97)}`;
    const result = await guidanceFor('postgresql', version);
    expect(result?.guidance).toMatch(
      /^PostgreSQL has no release matching "99\.8{77}…"\. candidates holds/,
    );
    // The result repeats the whole text.
    expect(result?.input.version).toBe(version);
  });

  it.each([
    ['several products share the name', 'Proxmox 7', PICK_ONE],
    ['the products are Java distributions', 'Java 8', `${PICK_ONE} ${JAVA_OUTPUT}`],
    ['no vendor has the version', 'openjdk 99', `${PICK_ONE} ${JAVA_OUTPUT}`],
  ])('ambiguous_product: %s', async (_, product, guidance) => {
    expect(await guidanceFor(product)).toMatchObject({ outcome: 'ambiguous_product', guidance });
  });

  it.each([
    ['nothing is close', 'Zoom', `${NOT_FOUND} ${COMPUTERS}`],
    [
      'one product is close',
      'OnePlus Nord 3',
      `${NOT_FOUND} Closest: OnePlus. If that is what this is, send product "oneplus" with the version. ${COMPUTERS}`,
    ],
    [
      'several products are close',
      'Python Django 3.2',
      `${NOT_FOUND} Closest: Python, Django. If one of those is what this is, send its product value with the version. ${COMPUTERS}`,
    ],
    [
      'the text names a system and its release',
      'Zoom on Ubuntu 22.04',
      `${NOT_FOUND} The text also names Ubuntu 22.04 'Jammy Jellyfish' (LTS), which is in the catalog. Check that as its own item.`,
    ],
    [
      'the text names a system without a release',
      'Zoom on Windows',
      `${NOT_FOUND} The text also names Microsoft Windows, which is in the catalog. Check that as its own item with its version.`,
    ],
    ['it is a CPE', 'cpe:2.3:a:zoom:zoom:5.0', `${NOT_FOUND} ${BY_NAME}`],
    [
      'it is a purl that holds a tracked name',
      'pkg:npm/openssl@1.0.0',
      `${NOT_FOUND} Closest: OpenSSL. If that is what this is, send product "openssl" with the version. ${BY_NAME}`,
    ],
  ])('product_not_found: %s', async (_, product, guidance) => {
    expect(await guidanceFor(product)).toMatchObject({ outcome: 'product_not_found', guidance });
  });
});

describe('lifecycle_get_product', () => {
  // It takes no version, so its guidance never asks for one.
  it.each([
    ['nothing is close', 'Zoom', `${NOT_FOUND} ${COMPUTERS}`],
    [
      'one product is close',
      'OnePlus Nord 3',
      `${NOT_FOUND} Closest: OnePlus. If that is what this is, send product "oneplus". ${COMPUTERS}`,
    ],
    [
      'several products are close',
      'Python Django 3.2',
      `${NOT_FOUND} Closest: Python, Django. If one of those is what this is, send its product value. ${COMPUTERS}`,
    ],
    ['several products share the name', 'Proxmox', PICK_ONE],
  ])('%s', async (_, product, guidance) => {
    expect((await callTool(getProductTool, { product })).data.guidance).toBe(guidance);
  });
});

describe('unresolved_products of lifecycle_list_expiring', () => {
  it.each([
    [
      'the product has no such release',
      'elasticsearch 8.11.1',
      'Elasticsearch has no release matching "8.11.1". Send "elasticsearch" for all of them, or call lifecycle_check_versions for the nearest.',
    ],
    [
      'the product has no such model',
      'Motorola Moto G7',
      'Motorola Mobility has no model matching "Moto G7". Send "motorola-mobility" for all of them, or call lifecycle_check_versions for the nearest.',
    ],
    [
      'the text names another product',
      'windows 10.0.20348.2159',
      'The text names Microsoft Windows Server. Send "windows-server".',
    ],
    [
      'products are close',
      'Python Django 3.2',
      'No product in the catalog matched. Closest: Python ("python"), Django ("django"). Send that name if it is what you meant, or search with lifecycle_search_products.',
    ],
    [
      'nothing is close',
      'Zoom',
      'No product in the catalog matched. Search with lifecycle_search_products.',
    ],
  ])('%s', async (_, input, guidance) => {
    const { data } = await callTool(listExpiringTool, { products: [input] });
    expect(data.unresolved_products).toEqual([{ input, guidance }]);
    expect(data.scope).toEqual([]);
  });

  it('names every product of a shared name when none has the version', async () => {
    const { data } = await callTool(listExpiringTool, { products: ['openjdk 99'] });
    const [entry] = data.unresolved_products ?? [];
    expect(entry?.guidance).toMatch(
      /^Several products use this name, and none has a release matching "99"\. They are Alibaba Dragonwell \("alibaba-dragonwell"\), Amazon Corretto \("amazon-corretto"\), .+, SapMachine \("sapmachine"\)\. Send one of those names for all its releases\.$/,
    );
  });
});

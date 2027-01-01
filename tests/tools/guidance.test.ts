/**
 * @fileoverview The next step after every input without a single answer, word for word, since it is the
 * only thing that turns a miss into a second call that works.
 * @module tests/tools/guidance.test
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { getProductTool } from '@/mcp-server/tools/definitions/get-product.tool.js';
import { listExpiringTool } from '@/mcp-server/tools/definitions/list-expiring.tool.js';
import { nameCycle } from '@/mcp-server/tools/shared/guidance.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { productNamed } from '../helpers/catalog.js';
import { cycleOf } from '../helpers/lifecycle.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { expectMakerLinks, makerGuidance } from '../helpers/maker-guidance.js';
import { callTool } from '../helpers/tool-calls.js';

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

const NOT_FOUND = 'No product in the catalog matched, so its support is unknown.';
const COMPUTERS =
  'For a computer, send its operating system, not its model. For anything else, search with lifecycle_search_products.';
const BY_NAME =
  "Search for the software by name with lifecycle_search_products. A package with version numbers of its own does not follow that product's dates.";
const SEND_VERSION =
  'Send the installed version as version. The products list says where to read it.';
const UNLISTED =
  "The text names a managed service, and the catalog has no dates for this software there. The provider sets them, and they can differ from the project's own, so check the provider's page.";
const UNKNOWN_HERE = 'Its support is unknown here.';
const PICK_ONE =
  'Several products use this name. Pick from product_candidates and send its product value.';
const JAVA_OUTPUT =
  'Or call lifecycle_check_versions with the whole output of java -version as version: its second line names the vendor.';
const { chrome: ABSENT_CHROMEOS, gemini: ABSENT_GEMINI } = makerGuidance;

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
      'The words fit only Samsung Mobile Galaxy Z Fold4, but do not match its name exactly. If that is what this is, send version "galaxy-z-fold4".',
    ],
    [
      'one release stands apart',
      'Visual Studio 2019',
      'Of these releases, only 2019 - 16.11 has standard support. The other 11 have lost it. Send the installed version as version.',
    ],
    [
      'half of them have support',
      'redis 6',
      `The answer depends on the release: 1 of 2 still has standard support. ${SEND_VERSION}`,
    ],
    [
      'the installed version is the same for every candidate',
      'Mule Runtime 4.9.16',
      'The answer depends on the release: 1 of 2 still has standard support. The version number is the same for each, so send the name with it as version: "4.9 LTS" or "4.9 Edge".',
    ],
    [
      'the version is a range',
      'python >=3.8,<3.11',
      `A range or a list is not an installed version. All 3 releases these words can mean have lost standard support. For exact dates: ${SEND_VERSION.replace('Send', 'send')}`,
    ],
    [
      'there are more than twenty candidates',
      'Windows 10',
      `Of these releases, only 10 21H2 IoT (LTS), 10 21H2 (E) (LTS), 10 1809 (E) (LTS) have standard support. All 3 are long-term releases (LTS or LTSC). The other 25 have lost it. ${SEND_VERSION} 20 of 28 are listed. lifecycle_get_product with product "windows", include_ended true, and limit 500 lists every release.`,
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
      'The text reads like a release of Microsoft Windows Server, not Microsoft Windows. If it is one, send product "windows-server". Otherwise, send the installed version as version. The products list says where to read it.',
    ],
  ])('cycle_not_found: %s', async (_, [product = '', version], guidance) => {
    expect(await guidanceFor(product, version)).toMatchObject({
      outcome: 'cycle_not_found',
      guidance,
    });
  });

  it('asks for the installed server version when the package is a client', async () => {
    const result = await guidanceFor('redis', 'ioredis@5.0.1');
    expect(result).toMatchObject({
      outcome: 'cycle_not_found',
      guidance:
        'Could not read this requirement for Redis. Send the installed version alone as version to lifecycle_check_versions with product "redis".',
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
      'the label of the release repeats the name of its system',
      'MacBook on macOS Sonoma 14.8.9',
      `${NOT_FOUND} The text also names Apple macOS 14 (Sonoma), which is in the catalog. Check that as its own item.`,
    ],
    [
      'the text names a system without a release',
      'Zoom on Windows',
      `${NOT_FOUND} The text also names Microsoft Windows, which is in the catalog. Check that as its own item with its version.`,
    ],
    // The dates of the project are not those of the service, so its name is nothing to send.
    ['a service has no dates here', 'PostgreSQL 14 on Cloud SQL', `${UNLISTED} ${UNKNOWN_HERE}`],
    ['a service lacks the software', 'SQL Server 2019 on RDS', `${UNLISTED} ${UNKNOWN_HERE}`],
    ['the service is not the one tracked', 'EKS Anywhere 1.27', `${UNLISTED} ${UNKNOWN_HERE}`],
    ['it is a CPE', 'cpe:2.3:a:zoom:zoom:5.0', `${NOT_FOUND} ${BY_NAME}`],
    [
      'it is a purl that holds a tracked name',
      'pkg:npm/openssl@1.0.0',
      `${NOT_FOUND} Closest: OpenSSL. If that is what this is, send product "openssl" with the version. ${BY_NAME}`,
    ],
    ['absent Chromebook', 'Acer Chromebook 314', ABSENT_CHROMEOS],
    ['absent ChromeOS', 'ChromeOS', ABSENT_CHROMEOS],
    ['absent Chrome OS (two words, no Closest)', 'Chrome OS 120', ABSENT_CHROMEOS],
    ['absent Gemini model', 'gemini-2.5-pro', ABSENT_GEMINI],
    ['absent Google Gemini', 'Google Gemini', ABSENT_GEMINI],
    ['absent Netgear router', 'Netgear R7000', makerGuidance.netgear],
    ['absent TP-Link router', 'TP-Link Archer C7', makerGuidance.tp],
    ['absent TP Link router', 'TP Link Archer C7', makerGuidance.tp],
    ['absent Linksys router', 'Linksys WRT1900AC', makerGuidance.linksys],
    ['absent Synology DSM', 'Synology DSM 7.2', makerGuidance.synology],
    ['absent SonicOS', 'SonicOS 7.0', makerGuidance.sonic],
    ['absent SonicWall', 'SonicWall TZ370', makerGuidance.sonic],
    ['absent Huawei phone', 'Huawei P30', makerGuidance.huawei],
    ['absent Xiaomi phone', 'Xiaomi 14', makerGuidance.xiaomi],
    [
      'absent entry that also names an in-catalog host',
      'Chrome OS 120 on Ubuntu 22.04',
      `${ABSENT_CHROMEOS} The text also names Ubuntu 22.04 'Jammy Jellyfish' (LTS), which is in the catalog. Check that as its own item.`,
    ],
  ])('product_not_found: %s', async (_, product, guidance) => {
    expect(await guidanceFor(product)).toMatchObject({ outcome: 'product_not_found', guidance });
  });

  it.each([
    ['Acer', 'Chromebook 314', ABSENT_CHROMEOS],
    ['Google', 'Gemini 2.5 Pro', ABSENT_GEMINI],
    ['Synology', 'DSM 7.2', makerGuidance.synology],
  ])(
    'product_not_found across split product/version: %s / %s',
    async (product, version, guidance) => {
      const result = await guidanceFor(product, version);
      expect(result).toMatchObject({ outcome: 'product_not_found', guidance });
      expect(result).not.toHaveProperty('product_candidates');
    },
  );
});

describe('a release named on its own', () => {
  it.each([
    ['nodejs', '20', 'Node.js 20 (LTS)'],
    ['iphone', '12', 'Apple iPhone 12'],
    ['samsung-mobile', 'galaxy-s22', 'Samsung Mobile Galaxy S22'],
    // These labels begin with words the product's label ends with.
    ['macos', '14', 'Apple macOS 14 (Sonoma)'],
    ['windows-server', '2025', 'Microsoft Windows Server 2025 (LTSC)'],
    ['redhat-build-of-openjdk', '11', 'Red Hat build of OpenJDK 11'],
    ['dapr', '1.13', 'Dapr Runtime 1.13'],
    // The oldest releases of macOS had another name.
    ['macos', '10.11', 'Apple macOS OS X 10.11 (El Capitan)'],
  ])('%s %s is %s', (product, cycle, expected) => {
    const found = productNamed(product);
    expect(nameCycle(found, cycleOf(found, cycle))).toBe(expected);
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
    ['absent Chrome OS', 'Chrome OS 120', ABSENT_CHROMEOS],
    ['absent Google Gemini', 'Google Gemini', ABSENT_GEMINI],
    ['absent TP-Link router', 'TP-Link Archer C7', makerGuidance.tp],
    ['absent Synology DSM', 'Synology DSM 7.2', makerGuidance.synology],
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
      'The text reads like a release of Microsoft Windows Server, not Microsoft Windows. If it is one, start the entry with "windows-server".',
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
    ['a service has no dates here', 'PostgreSQL 14 on Cloud SQL', UNLISTED],
    ['absent Chrome OS', 'Chrome OS 120', ABSENT_CHROMEOS],
    ['absent Google Gemini', 'Google Gemini', ABSENT_GEMINI],
    ['absent TP-Link router', 'TP-Link Archer C7', makerGuidance.tp],
    ['absent Synology DSM', 'Synology DSM 7.2', makerGuidance.synology],
    ['absent SonicOS', 'SonicOS 7.0', makerGuidance.sonic],
    ['absent Huawei phone', 'Huawei P30', makerGuidance.huawei],
    ['absent Xiaomi phone', 'Xiaomi 14', makerGuidance.xiaomi],
  ])('%s', async (_, input, guidance) => {
    const { data, text } = await callTool(listExpiringTool, { products: [input] });
    expect(data.unresolved_products).toEqual([{ input, guidance }]);
    if (guidance.includes('https://')) expectMakerLinks(text, guidance);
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

describe('Apple hardware identifiers and separate-lifecycle components', () => {
  it.each<[string, string | undefined, string, string]>([
    ['iPhone11,2', undefined, 'cycle_not_found', 'Settings, General, About'],
    ['iPhone14,5', undefined, 'cycle_not_found', 'Settings, General, About'],
    ['iPad11,3', undefined, 'cycle_not_found', 'Settings, General, About'],
    ['Watch6,1', undefined, 'cycle_not_found', 'Watch app: General, About'],
    ['iPhone', 'iPhone11,2', 'cycle_not_found', 'Settings, General, About'],
    ['Mac14,2', undefined, 'product_not_found', 'Apple menu, About This Mac'],
    ['iMacPro1,1', undefined, 'product_not_found', 'Apple menu, About This Mac'],
    ['macOS', 'Mac14,2', 'cycle_not_found', 'Apple menu, About This Mac'],
    ['AppleTV14,1', undefined, 'product_not_found', 'tvos'],
    ['RealityDevice14,1', undefined, 'product_not_found', 'visionos'],
    ['iPod9,1', undefined, 'product_not_found', 'Apple hardware identifier'],
    ['AudioAccessory5,1', undefined, 'product_not_found', 'Apple hardware identifier'],
  ])(
    'check_versions gives hardware-id guidance for %s (%s)',
    async (product, version, outcome, expected) => {
      const { data } = await callTool(checkVersionsTool, {
        items: [{ product, ...(version !== undefined && { version }) }],
      });
      const [result] = data.results;
      expect(result?.outcome).toBe(outcome);
      expect(result?.guidance).toContain(expected);
      expect(result).not.toHaveProperty('candidates');
      expect(result).not.toHaveProperty('product_candidates');
    },
  );

  it('routes Apple hardware identifiers to unresolved_products in lifecycle_list_expiring', async () => {
    const inputs = [
      'iPhone11,2',
      'iPad11,3',
      'Watch6,1',
      'Mac14,2',
      'iMacPro1,1',
      'RealityDevice14,1',
    ];
    const { data } = await callTool(listExpiringTool, { products: inputs });
    expect(data.scope).toEqual([]);
    expect(data.unresolved_products?.map(({ input }) => input)).toEqual(inputs);
    expect(data.unresolved_products?.[0]?.guidance).toContain('Settings, General, About');
    expect(data.unresolved_products?.[2]?.guidance).toContain('Watch app: General, About');
    expect(data.unresolved_products?.[3]?.guidance).toContain('Apple menu, About This Mac');
    expect(data.unresolved_products?.[5]?.guidance).toContain('visionos');
  });

  it('gives Mac hardware-id guidance in lifecycle_get_product without returning macOS', async () => {
    const { data } = await callTool(getProductTool, { product: 'Mac14,2' });
    expect(data.outcome).toBe('product_not_found');
    expect(data.guidance).toContain('Apple menu, About This Mac');
    expect(data).not.toHaveProperty('product_candidates');
  });

  it('gives Microsoft Office guidance for separate-lifecycle VSTO Runtime across all three tools', async () => {
    const vsto = 'Microsoft Visual Studio 2010 Tools for Office Runtime (x64)';
    const check = await callTool(checkVersionsTool, {
      items: [
        vsto,
        { product: 'Microsoft Visual Studio', version: '2010 Tools for Office Runtime (x64)' },
      ],
    });
    for (const result of check.data.results) {
      expect(result.outcome).toBe('product_not_found');
      expect(result.guidance).toContain('Microsoft Office');
      expect(result).not.toHaveProperty('product_candidates');
    }

    const got = await callTool(getProductTool, { product: vsto });
    expect(got.data.outcome).toBe('product_not_found');
    expect(got.data.guidance).toContain('Microsoft Office');
    expect(got.data).not.toHaveProperty('product_candidates');

    const expiring = await callTool(listExpiringTool, { products: [vsto] });
    expect(expiring.data.scope).toEqual([]);
    expect(expiring.data.unresolved_products).toEqual([
      { input: vsto, guidance: expect.stringContaining('Microsoft Office') },
    ]);
  });
});

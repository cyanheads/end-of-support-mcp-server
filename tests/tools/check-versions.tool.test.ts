/**
 * @fileoverview Tests for `lifecycle_check_versions`: what each outcome carries, how a batch is read and
 * summed up, and which inputs are refused. Dates are the frozen catalog's own.
 * @module tests/tools/check-versions.tool.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkVersionsTool } from '@/mcp-server/tools/definitions/check-versions.tool.js';
import { checkVersion } from '@/mcp-server/tools/shared/version-check.js';
import { buildSnapshotIndex } from '@/services/snapshot/snapshot-index.js';
import type { SnapshotService } from '@/services/snapshot/snapshot-service.js';
import { parseCatalog } from '@/services/snapshot/upstream-schema.js';
import { catalogBody, TODAY } from '../helpers/catalog.js';
import { loadSnapshotService } from '../helpers/loaded-service.js';
import { callTool, failTool } from '../helpers/tool-calls.js';

type Item = string | { product: string; version?: string };

let service: SnapshotService;

beforeAll(async () => {
  service = await loadSnapshotService();
});

afterAll(() => service.stop());

const check = async (...items: Item[]) =>
  (await callTool(checkVersionsTool, { items: items as never })).data;

/** The only result of a one-item call. */
async function checkOne(item: Item) {
  const { results } = await check(item);
  expect(results).toHaveLength(1);
  return results[0] as (typeof results)[number];
}

const names = (refs: readonly { name: string }[] | undefined) => refs?.map(({ name }) => name);

describe('a matched item', () => {
  it('reads the Exchange edition and cumulative update from PowerShell output', async () => {
    const version =
      'Name : MBX01\nEdition : Enterprise\nAdminDisplayVersion : Version 15.2 (Build 1748.10)';
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product: 'Exchange Server', version }],
    });
    expect(data.results[0]).toMatchObject({
      outcome: 'matched',
      cycle: { name: '2019' },
      behind_latest: 'unknown',
    });
    expect(text).toContain('**Cycle:** `2019`');
    expect(text).toContain('**Behind latest:** unknown');
    expect(data.notice).toBeUndefined();
  });

  it('has the whole answer', async () => {
    expect(await checkOne({ product: 'node', version: 'v20.11.1' })).toEqual({
      index: 0,
      input: { product: 'node', version: 'v20.11.1' },
      outcome: 'matched',
      product: 'nodejs',
      product_label: 'Node.js',
      cycle: {
        name: '20',
        label: '20 (LTS)',
        released: '2023-04-18',
        lts: true,
        lts_from: '2023-10-24',
      },
      matched_by: 'version',
      status: 'extended_only',
      standard_support: 'ended',
      support: [
        {
          phase: 'active',
          label: 'Active Support',
          state: 'over',
          until: '2024-10-22',
          date_status: 'published',
          days_left: -791,
        },
        {
          phase: 'standard',
          label: 'Security Support',
          state: 'over',
          until: '2026-04-30',
          date_status: 'published',
          days_left: -236,
        },
        {
          phase: 'extended',
          label: 'Commercial Support',
          state: 'in_effect',
          until: null,
          date_status: 'not_published',
          days_left: null,
        },
      ],
      latest: {
        version: '20.20.2',
        released: '2026-03-24',
        url: 'https://github.com/nodejs/node/blob/main/doc/changelogs/CHANGELOG_V20.md#20.20.2',
      },
      behind_latest: 'yes',
      move_to: {
        newest: {
          name: '26',
          label: '26 (LTS)',
          status: 'supported',
          standard_until: '2029-04-30',
        },
        newest_lts: {
          name: '26',
          label: '26 (LTS)',
          status: 'supported',
          standard_until: '2029-04-30',
        },
      },
      note_ids: ['extended_support'],
    });
  });

  it('counts the last supported day as supported', async () => {
    const { standard_support, support } = await checkOne('discourse 2026.10');
    expect(standard_support).toBe('active');
    expect(support?.find(({ phase }) => phase === 'standard')).toMatchObject({
      state: 'in_effect',
      until: '2026-12-22',
      days_left: 0,
    });
  });

  it('keeps a model the provider still serves supported after its earliest date', async () => {
    const { status, support } = await checkOne('claude-haiku-4-5-20251001');
    expect(status).toBe('supported');
    expect(support?.find(({ phase }) => phase === 'standard')).toMatchObject({
      state: 'in_effect',
      until: '2026-10-15',
      date_status: 'earliest',
      days_left: -68,
    });
  });

  it('has the dates of a patch that came out after support ended', async () => {
    const late = await checkOne('kafka_2.13-3.6.0');
    expect(late.patched_after_end).toEqual({
      support_ended: '2024-02-27',
      latest_patch: '2024-04-04',
    });
    expect(late).toMatchObject({ status: 'ended', standard_support: 'ended' });
    // Node.js 20 was last patched before its support ended.
    expect(await checkOne('node 20')).not.toHaveProperty('patched_after_end');
  });

  it('lists five other cycles the words fit, and counts them all', async () => {
    // stable/14 is one branch. The words also fit its releases, 14.0 to 14.5.
    const { alternatives, alternatives_total, cycle } = await checkOne('FreeBSD 14');
    expect(cycle?.name).toBe('14');
    expect(names(alternatives)).toEqual(['14.5', '14.4', '14.3', '14.2', '14.1']);
    expect(alternatives_total).toBe(6);
    expect(alternatives?.[0]).toEqual({
      name: '14.5',
      label: 'releng/14.5',
      status: 'supported',
      standard_until: '2027-06-30',
      standard_until_is_earliest: true,
    });
    // Its end has passed, so it is a plain date again.
    expect(alternatives?.[2]).not.toHaveProperty('standard_until_is_earliest');
  });

  it('gives a retired AI model its replacement, with the status of that model', async () => {
    const { move_to } = await checkOne('o1-mini');
    expect(move_to).toEqual({
      replacement: {
        text: 'o4-mini',
        cycles: [expect.objectContaining({ name: 'o4-mini', status: 'ended' })],
      },
    });
  });

  it('has no latest patch, comparison, or target when the catalog records none', async () => {
    const phone = await checkOne('Galaxy S21');
    expect(phone).toMatchObject({ outcome: 'matched', status: 'ended' });
    for (const field of ['latest', 'behind_latest', 'move_to', 'candidates', 'guidance']) {
      expect(phone).not.toHaveProperty(field);
    }
  });

  it('answers for the distribution when the version is one of its packages', async () => {
    const kernel = await checkOne({ product: 'linux', version: '5.14.0-362.13.1.el9_3.x86_64' });
    expect(kernel).toMatchObject({ outcome: 'matched', behind_latest: 'unknown' });
    expect(kernel).not.toHaveProperty('move_to');
    expect(kernel.related).toEqual([
      {
        relation: 'packaged_by',
        product: 'rhel',
        product_label: 'Red Hat Enterprise Linux',
        cycle: expect.objectContaining({ name: '9' }),
        extended: {
          phase: 'extended',
          label: 'Extended Life Cycle Support',
          state: 'upcoming',
          until: '2036-05-31',
          date_status: 'published',
          days_left: 3448,
        },
        note: expect.stringContaining('AlmaLinux'),
      },
    ]);
  });

  it.each<[string, Item, string, boolean]>([
    ['Ubuntu named -v', 'BIND 9.16.1-Ubuntu (Stable Release) <id:d497c32>', 'ubuntu', false],
    [
      'Ubuntu named -v (two fields)',
      { product: 'BIND', version: '9.16.1-Ubuntu (Stable Release) <id:d497c32>' },
      'ubuntu',
      false,
    ],
    ['Debian named -v', 'BIND 9.18.24-Debian (Extended Support Version)', 'debian', false],
    ['RHEL named -v', 'BIND 9.16.23-RH (Extended Support Version) <id:fde3b1f>', 'rhel', true],
  ])(
    'treats named -v distribution suffixes as distribution builds: %s',
    async (_, item, distro, hasNote) => {
      const { data, text } = await callTool(checkVersionsTool, { items: [item] as never });
      const [result] = data.results;
      expect(result).toMatchObject({
        outcome: 'matched',
        product: 'bind-9',
        behind_latest: 'unknown',
        note_ids: ['distribution_build'],
        related: [{ relation: 'packaged_by', product: distro }],
      });
      expect(result).not.toHaveProperty('move_to');
      if (hasNote) {
        expect(result?.related?.[0]?.note).toContain('Rocky Linux');
      } else {
        expect(result?.related?.[0]).not.toHaveProperty('note');
      }
      expect(text).toContain('distribution_build');
      expect(text).toContain(`packaged_by: \`${distro}\``);
    },
  );

  it('narrows BIND -RH to its RHEL-family host without a duplicate installed_on', async () => {
    const result = await checkOne('BIND 9.16.23-RH on Rocky Linux 9');
    expect(result).toMatchObject({
      outcome: 'matched',
      product: 'bind-9',
      behind_latest: 'unknown',
      note_ids: ['distribution_build'],
      related: [{ relation: 'packaged_by', product: 'rocky-linux', cycle: { name: '9' } }],
    });
    expect(result).not.toHaveProperty('move_to');
    expect(result.related?.[0]).not.toHaveProperty('note');
  });

  it('keeps matches intact when input also contains an absent-catalog brand', async () => {
    expect(await checkOne('OpenWrt 22.03 on TP-Link Archer C7')).toMatchObject({
      outcome: 'matched',
      product: 'openwrt',
      cycle: { name: '22.03' },
    });
    expect(await checkOne('Intel Gemini Lake')).toMatchObject({
      outcome: 'matched',
      product: 'intel-processors',
    });
  });
});

describe('several cycles fit', () => {
  it('preserves text that merely resembles a comparison in miss guidance', async () => {
    const version = '99 <b>x</b> &copy; <!-- y --> <script>';
    const result = await checkOne({ product: 'postgresql', version });
    expect(result.guidance).toContain(`"${version}"`);
  });

  it('considers every Exchange server returned by Get-ExchangeServer', async () => {
    const version =
      'Name : EX01\nEdition : Enterprise\nAdminDisplayVersion : Version 15.2 (Build 2562.17)\n\nName : EX02\nEdition : Standard\nAdminDisplayVersion : Version 15.2 (Build 1748.10)';
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product: 'Exchange Server', version }],
    });
    const [answer] = data.results;
    expect(answer?.outcome).toBe('ambiguous_cycle');
    expect(names(answer?.candidates)).toEqual(['subscription', '2019']);
    expect(answer).not.toHaveProperty('standard_support');
    expect(text).toContain('**Candidates (2 of 2):**');
  });

  it.each([
    ['django', 'project v1.0\n├── django v3.2.25\n└── django v99.3.2', '99.3.2'],
    ['django', 'project v1.0\n├── django v1.0.0\n└── django v6.1.2', '1.0.0'],
    ['react', '├─ react@npm:17.0.2\n└─ react-dom@npm:99.0.0', '99.0.0'],
    ['msexchange', 'Version 15.2 (Build 1748.10)\nVersion 15.2 (Build 9999.1)', '15.2.9999.1'],
  ])(
    'reports unknown support when only part of a %s inventory resolves',
    async (product, version, unknown) => {
      const { data, text } = await callTool(checkVersionsTool, { items: [{ product, version }] });
      const [answer] = data.results;
      expect(answer?.outcome).toBe('cycle_not_found');
      expect(answer?.guidance).toContain(unknown);
      expect(answer?.guidance).toContain('each version separately');
      expect(text).toContain('each version separately');
      for (const field of ['standard_support', 'status', 'move_to'])
        expect(answer).not.toHaveProperty(field);
    },
  );

  it.each([
    ['Django>=3.2.1; python_version < "3.12"', undefined],
    ['Django[tz] (>=3.2.1) ; "3.12" > python_version', undefined],
    ['Django>=3.2.1; os_name == "posix", Redis 7.2', 'Redis 7.2'],
    ['Django>=3.2.1; Extra Tools 2', 'Extra Tools 2'],
    ['Django[argon2, bcrypt]>=3.2.1; os_name == "posix" and extra == "test"', undefined],
    ['Django>=3.2.1\nnumpy>=1.26', 'numpy>=1.26'],
    ['Django>=3.2.1\nRedis 7.2', 'Redis 7.2'],
    ['Django   >=3.2.1, Redis 7.2', 'Redis 7.2'],
  ])('keeps the package constraint in %s', async (version, other) => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product: 'django', version }],
    });
    expect(data.results[0]?.outcome).toBe('ambiguous_cycle');
    expect(text).toContain('A range or a list is not an installed version.');
    if (other) expect(data.notice).toContain(other);
    else expect(data.notice).toBeUndefined();
  });

  it('reports compact requirements without treating the bound as installed', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        { product: 'python', version: 'python>=3.8' },
        { product: 'django', version: 'Django>=3.2,<4.0' },
      ],
    });
    expect(data.results).toMatchObject([
      { outcome: 'ambiguous_cycle', candidate_count: 8 },
      { outcome: 'matched', cycle: { name: '3.2' }, behind_latest: 'unknown' },
    ]);
    expect(text).toContain('A range or a list is not an installed version.');
    expect(text).toContain('**Candidates (8 of 8):**');
    expect(text).toContain('**Cycle:** `3.2`');
    expect(text).toContain('**Behind latest:** unknown');
  });

  it('still answers on standard support when every candidate has lost it', async () => {
    const home = await checkOne('Windows 10 Home');
    expect(home).toMatchObject({
      outcome: 'ambiguous_cycle',
      product: 'windows',
      standard_support: 'ended',
      candidate_count: 14,
    });
    // One of the fourteen can still buy updates, so there is no one status.
    expect(new Set(home.candidates?.map(({ status }) => status))).toEqual(
      new Set(['extended_only', 'ended']),
    );
    expect(home).not.toHaveProperty('status');
    for (const field of ['cycle', 'support', 'latest', 'matched_by', 'alternatives']) {
      expect(home).not.toHaveProperty(field);
    }
  });

  it('has a status when every candidate has the same one', async () => {
    expect(await checkOne('python 2')).toMatchObject({
      status: 'ended',
      standard_support: 'ended',
      candidate_count: 7,
    });
    expect(await checkOne('Raspberry Pi 4')).toMatchObject({
      status: 'supported',
      standard_support: 'active',
      candidate_count: 3,
    });
  });

  it('answers on neither when the candidates disagree', async () => {
    const eleven = await checkOne('Windows 11');
    expect(eleven).toMatchObject({ outcome: 'ambiguous_cycle', candidate_count: 16 });
    expect(eleven.candidates).toHaveLength(16);
    expect(eleven).not.toHaveProperty('standard_support');
    expect(eleven).not.toHaveProperty('status');
  });

  it('names only the targets every candidate shares', async () => {
    const redis = await checkOne('redis 7');
    expect(redis.move_to).toEqual({
      newest: { name: '8.12', label: '8.12', status: 'supported', standard_until: null },
    });
    // Enterprise LTSC releases of Windows 10 move to another track than the editions beside them.
    expect(await checkOne('Windows 10')).not.toHaveProperty('move_to');
  });

  it('names the replacement every candidate model shares', async () => {
    const sonnet = await checkOne('claude-3-5-sonnet');
    expect(sonnet).toMatchObject({ outcome: 'ambiguous_cycle', candidate_count: 2 });
    expect(sonnet.move_to).toEqual({
      replacement: {
        text: 'claude-sonnet-5-5',
        cycles: [expect.objectContaining({ name: 'claude-sonnet-5-5' })],
      },
    });
  });

  it.each([
    'pkg:deb/debian/redis@7-1?distro=debian-12',
    { product: 'redis', version: '7-1+deb12u1' },
  ])('has no upstream target when a distribution built the package: %j', async (item) => {
    const redis = await checkOne(item);
    expect(redis).toMatchObject({
      outcome: 'ambiguous_cycle',
      related: [{ relation: 'packaged_by', product: 'debian', cycle: { name: '12' } }],
    });
    expect(redis).not.toHaveProperty('move_to');
  });

  it('lists twenty and counts them all', async () => {
    const ten = await checkOne('Windows 10');
    expect(ten.candidates).toHaveLength(20);
    expect(ten.candidate_count).toBe(28);
  });

  it('weighs the candidates it does not list', () => {
    // Twenty-five releases of one major version, of which only the three oldest are still supported.
    const [template] = catalogBody().result.filter(({ name }) => name === 'postgresql');
    if (!template) throw new Error('The fixture has no PostgreSQL.');
    const [release] = template.releases;
    if (!release) throw new Error('The fixture has no release of PostgreSQL.');
    const releases = Array.from({ length: 25 }, (_, i) => ({
      ...release,
      name: `3.${24 - i}`,
      label: `3.${24 - i}`,
      isEol: i < 22,
      eolFrom: i < 22 ? '2025-01-01' : '2030-01-01',
    }));
    const index = buildSnapshotIndex(
      parseCatalog({ ...catalogBody(), total: 1, result: [{ ...template, releases }] }),
    );
    const { check: result } = checkVersion(index, { product: 'postgresql', version: '3' }, TODAY);
    expect(result.outcome).toBe('ambiguous_cycle');
    expect(result.candidate_count).toBe(25);
    expect(new Set(result.candidates?.map(({ status }) => status))).toEqual(new Set(['ended']));
    expect(result).not.toHaveProperty('standard_support');
    expect(result).not.toHaveProperty('status');
    expect(result.guidance).toContain('only 3.2, 3.1, 3.0 have standard support.');
    expect(result.guidance).toContain('The other 22 have lost it.');
  });
});

describe('an item that lists several products', () => {
  it('keeps version output separate from a second product in the same item', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        { product: 'httpd', version: 'Server version: Apache/2.4.37 (Red Hat Enterprise Linux)' },
        { product: 'django', version: 'django v3.2.25\n└── sqlparse v0.5.1' },
        { product: 'react', version: '└─ react@npm:17.0.2\n   └─ Version: 17.0.2' },
        {
          product: 'mongodb',
          version: 'db version v4.4.6\nBuild Info: {\n  "modules": []\n}\nBuild Tools 2022',
        },
      ],
    });
    const cycles = ['2.4', '3.2', '17', '4.4'];
    expect(data.results.map(({ cycle }) => cycle?.name)).toEqual(cycles);
    for (const cycle of cycles) expect(text).toContain(`**Cycle:** \`${cycle}\``);
    expect(data.notice).toBe(
      'Each item is read as one product. These parts of items were not checked: item 3: "Build Tools 2022". Send every product among them as an item of its own.',
    );
    expect(text).toContain('were not checked: item 3: "Build Tools 2022"');
  });

  it('is answered for the first, with a notice that names the others', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: ['nginx', 'PostgreSQL 14 and Redis 6', 'MySQL 5.7 / PHP 7.4'] as never,
    });
    expect(data.results.map(({ product }) => product)).toEqual(['nginx', 'postgresql', 'mysql']);
    expect(data.notice).toBe(
      'Each item is read as one product. These parts of items were not checked: item 1: "Redis 6", item 2: "PHP 7.4". Send every product among them as an item of its own.',
    );
    expect(text).toContain('Redis 6');
  });

  it('names every part of it, whether or not the catalog has it', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        'Ubuntu 20.04, Debian 11',
        'Windows 10 22H2, Office 2016, Adobe Reader',
        'Node 18; lodash 4.17',
        'Python 3.8\nDjango 3.2\nCelery 5.2',
        'Zoom 5, Redis 6',
      ] as never,
    });
    expect(data.results.map(({ outcome }) => outcome)).toEqual([
      ...['matched', 'matched', 'matched', 'matched', 'product_not_found'],
    ]);
    expect(data.notice).toBe(
      'Each item is read as one product. These parts of items were not checked: item 0: "Debian 11", item 1: "Office 2016", item 1: "Adobe Reader", item 2: "lodash 4.17", item 3: "Django 3.2", item 3: "Celery 5.2", item 4: "Redis 6". Send every product among them as an item of its own.',
    );
    for (const part of ['Adobe Reader', 'lodash 4.17', 'Celery 5.2']) expect(text).toContain(part);
  });

  it('quotes the version of the first product alone when no release has it', async () => {
    const result = await checkOne('PostgreSQL 99, Redis 6');
    expect(result.outcome).toBe('cycle_not_found');
    expect(result.guidance).toContain('PostgreSQL has no release matching "99".');
  });

  it('is compared by the version that decided, wherever it stands', async () => {
    const [plain, prerelease] = [
      await checkOne('Horizon 7, 7.13.3'),
      await checkOne('Horizon 7, 7.13.3-rc1'),
    ];
    expect(plain).toMatchObject({ outcome: 'matched', behind_latest: 'no' });
    expect(prerelease).toMatchObject({ outcome: 'matched', behind_latest: 'unknown' });
  });

  it('names those in the version field too, and each only once', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        { product: 'Windows 10', version: '22H2, Office 2016' },
        { product: 'nginx 1.18, Redis 6', version: '1.18.0, Redis 6, Adobe Reader' },
      ],
    });
    expect(data.results.map(({ cycle }) => cycle?.name)).toEqual(['10-22h2', '1.18']);
    expect(data.notice).toBe(
      'Each item is read as one product. These parts of items were not checked: item 0: "Office 2016", item 1: "Redis 6", item 1: "Adobe Reader". Send every product among them as an item of its own.',
    );
    expect(text).toContain('Office 2016');
  });
});

describe('a product without a version', () => {
  it('lists the newest cycles with standard support', async () => {
    const node = await checkOne('nodejs');
    expect(node).toMatchObject({
      outcome: 'version_needed',
      product: 'nodejs',
      candidate_count: 3,
    });
    expect(names(node.candidates)).toEqual(['26', '24', '22']);
    expect(node).not.toHaveProperty('status');
    expect(node).not.toHaveProperty('standard_support');
  });

  it('lists ten and counts them all', async () => {
    const phone = await checkOne('iPhone');
    expect(phone).toMatchObject({ outcome: 'version_needed', candidate_count: 34 });
    expect(phone.candidates).toHaveLength(10);
  });

  it('lists none when nothing has standard support', async () => {
    const centos = await checkOne('centos');
    expect(centos).toMatchObject({
      outcome: 'version_needed',
      note_ids: ['no_supported_release'],
    });
    expect(centos).not.toHaveProperty('candidates');
    expect(centos).not.toHaveProperty('candidate_count');
  });
});

describe('a miss', () => {
  it('has the nearest cycle on each side of a version that does not exist', async () => {
    const search = await checkOne({ product: 'elasticsearch', version: '8.11.1' });
    expect(search).toMatchObject({ outcome: 'cycle_not_found', product: 'elasticsearch' });
    expect(search.candidate_count).toBe(2);
    expect(names(search.candidates)).toEqual(['8.16', '7']);
  });

  it('names the product the version text belongs to', async () => {
    const build = await checkOne({ product: 'windows', version: '10.0.20348.2159' });
    expect(build).toMatchObject({
      outcome: 'cycle_not_found',
      product: 'windows',
      product_candidates: [{ product: 'windows-server', label: 'Microsoft Windows Server' }],
    });
    expect(build).not.toHaveProperty('candidates');
    expect(build).not.toHaveProperty('candidate_count');
  });

  it('shows what a version means in each product that shares the name', async () => {
    const { outcome, product, product_candidates = [] } = await checkOne('Java 17');
    expect(outcome).toBe('ambiguous_product');
    expect(product).toBeUndefined();
    // Each vendor has its own dates.
    expect(product_candidates).toEqual(
      expect.arrayContaining([
        {
          product: 'eclipse-temurin',
          label: 'Eclipse Temurin',
          cycle: {
            name: '17',
            label: '17 (LTS)',
            status: 'supported',
            standard_until: '2029-01-31',
            standard_until_is_earliest: true,
          },
        },
        {
          product: 'oracle-jdk',
          label: 'Oracle JDK',
          cycle: {
            name: '17',
            label: '17 (LTS)',
            status: 'extended_only',
            standard_until: '2026-09-30',
          },
        },
      ]),
    );
  });

  it('counts the cycles where a version fits more than one', async () => {
    const { product_candidates } = await checkOne('Oracle 19');
    // Oracle APEX 19 is two releases, 19.1 and 19.2.
    expect(product_candidates).toContainEqual({
      product: 'oracle-apex',
      label: 'Oracle APEX',
      candidate_count: 2,
    });
  });

  it('says nothing about support when the product is not in the catalog', async () => {
    expect(await checkOne('Zoom')).toEqual({
      index: 0,
      input: { product: 'Zoom' },
      outcome: 'product_not_found',
      guidance: expect.stringContaining('its support is unknown'),
    });
  });

  it('offers no product to send for a service the catalog lacks', async () => {
    const found = await checkOne('PostgreSQL 14 on Cloud SQL');
    expect(found.outcome).toBe('product_not_found');
    expect(found.guidance).toContain('The provider sets them');
    expect(found).not.toHaveProperty('product_candidates');
  });

  it('names the software and the service when the text does not say that one runs the other', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [{ product: 'PostgreSQL 14, no longer on RDS' }],
    });
    expect(data.results).toMatchObject([
      {
        outcome: 'product_not_found',
        product_candidates: [{ product: 'postgresql' }, { product: 'amazon-rds-postgresql' }],
        guidance: expect.stringContaining('Closest: PostgreSQL, Amazon RDS for PostgreSQL.'),
      },
    ]);
    for (const name of ['`postgresql`', '`amazon-rds-postgresql`']) expect(text).toContain(name);
  });

  it('still has the system the text names', async () => {
    const { outcome, related } = await checkOne('Zoom on Ubuntu 22.04');
    expect(outcome).toBe('product_not_found');
    expect(related).toEqual([
      expect.objectContaining({
        relation: 'installed_on',
        product: 'ubuntu',
        cycle: expect.objectContaining({ name: '22.04' }),
      }),
    ]);
  });

  it.each<[string, Item, string]>([
    [
      'Chrome OS 120 suppresses chrome',
      'Chrome OS 120',
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'Chrome OS suppresses chrome',
      'Chrome OS',
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
    [
      'split Google + Gemini 2.5 Pro suppresses cloud-sql-auth-proxy',
      { product: 'Google', version: 'Gemini 2.5 Pro' },
      'Gemini models are not in the catalog. Anthropic Claude and OpenAI models are.',
    ],
    [
      'split Acer + Chromebook 314',
      { product: 'Acer', version: 'Chromebook 314' },
      'Chromebooks are not in the catalog. Google publishes an update end date for each model.',
    ],
  ])('suppresses product_candidates on absent-catalog misses: %s', async (_, item, guidance) => {
    const { data, text } = await callTool(checkVersionsTool, { items: [item] as never });
    const [result] = data.results;
    expect(result).toMatchObject({ outcome: 'product_not_found', guidance });
    expect(result).not.toHaveProperty('product_candidates');
    expect(text).toContain(guidance);
    expect(text).not.toContain('Possible products');
  });

  it('stops using absent-catalog guidance once a matching product joins the catalog', () => {
    const body = catalogBody();
    const [template] = body.result.filter(({ name }) => name === 'postgresql');
    if (!template) throw new Error('The fixture has no PostgreSQL.');
    const chromeOs = { ...template, name: 'chrome-os', label: 'Chrome OS', aliases: [] };
    const index = buildSnapshotIndex(
      parseCatalog({ ...body, result: [...body.result, chromeOs], total: body.total + 1 }),
    );
    const { check: result } = checkVersion(index, { product: 'Acer Chromebook 314' }, TODAY);
    expect(result.outcome).toBe('product_not_found');
    expect(result.guidance).toContain('lifecycle_search_products');
  });

  it('keeps Apple hardware identifiers intact in notices and renders tailored guidance', async () => {
    const { data, text } = await callTool(checkVersionsTool, {
      items: [
        'Ubuntu 22.04, Mac14,2',
        'iPhone11,2',
        'Mac14,2',
        { product: 'macOS', version: 'Mac14,2' },
        'Microsoft Visual Studio 2010 Tools for Office Runtime (x64)',
      ] as never,
    });
    expect(data.results[0]).toMatchObject({
      outcome: 'matched',
      product: 'ubuntu',
      cycle: { name: '22.04' },
    });
    expect(data.notice).toContain('"Mac14,2"');
    expect(data.notice).not.toContain('"Mac14, 2"');
    expect(data.results[1]).toMatchObject({ outcome: 'cycle_not_found', product: 'iphone' });
    expect(data.results[2]).toMatchObject({ outcome: 'product_not_found' });
    expect(data.results[3]).toMatchObject({ outcome: 'cycle_not_found', product: 'macos' });
    expect(data.results[4]).toMatchObject({ outcome: 'product_not_found' });
    expect(data.results[4]).not.toHaveProperty('product_candidates');
    expect(text).toContain('Settings, General, About');
    expect(text).toContain('Apple menu, About This Mac');
    expect(text).toContain('Microsoft Office');
  });
});

describe('a batch', () => {
  it('has one result per item in the order sent, repeats included', async () => {
    const { products, results } = await check(
      'Zoom',
      { product: 'node', version: '20.11.1' },
      'Windows 11',
      { product: 'node', version: '20.11.1' },
      { product: 'node', version: '22' },
      'Zoom',
    );
    expect(results.map(({ index }) => index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(results.map(({ input }) => input)).toEqual([
      { product: 'Zoom' },
      { product: 'node', version: '20.11.1' },
      { product: 'Windows 11' },
      { product: 'node', version: '20.11.1' },
      { product: 'node', version: '22' },
      { product: 'Zoom' },
    ]);
    expect(results.map(({ cycle }) => cycle?.name)).toEqual([
      undefined,
      '20',
      undefined,
      '20',
      '22',
      undefined,
    ]);
    expect(products.map(({ name }) => name)).toEqual(['nodejs', 'windows']);
  });

  it('keeps apart items that only join to the same text', async () => {
    const { results } = await check({ product: 'node', version: '20' }, 'node 20', {
      product: 'node 20',
      version: '',
    });
    expect(results.map(({ input }) => input)).toEqual([
      { product: 'node', version: '20' },
      { product: 'node 20' },
      { product: 'node 20' },
    ]);
  });

  it('counts every outcome and status, zeros included', async () => {
    const { outcome_counts, status_counts } = await check(
      'node 20', // extended_only
      'node 20',
      'node 22', // maintenance
      'node 26', // supported
      'node 19', // ended
      'python 2', // ambiguous, all ended
      'Windows 11', // ambiguous, no single status
      'nodejs',
      { product: 'elasticsearch', version: '8.11.1' },
      'Java 17',
      'Zoom',
    );
    expect(outcome_counts).toEqual({
      matched: 5,
      ambiguous_cycle: 2,
      version_needed: 1,
      cycle_not_found: 1,
      ambiguous_product: 1,
      product_not_found: 1,
    });
    expect(status_counts).toEqual({
      supported: 1,
      maintenance: 1,
      extended_only: 2,
      ended: 2,
    });
  });

  it('lists each product and note once, with every one the results refer to', async () => {
    const { notes, products, results } = await check(
      'Windows 11',
      'Windows 10 Home',
      'node 20',
      { product: 'node', version: '18' },
      'nginx on Ubuntu 20.04',
      'Ubuntu 20.04',
      'Zoom on Debian 12',
      'iPhone 12',
    );
    const once = (values: readonly string[]) => [...new Set(values)];
    const productNames = products.map(({ name }) => name);
    expect(productNames).toEqual(once(productNames));
    expect(productNames.toSorted()).toEqual(
      ['debian', 'ios', 'iphone', 'nginx', 'nodejs', 'ubuntu', 'windows'].toSorted(),
    );
    const noteIds = notes.map(({ id }) => id);
    expect(noteIds).toEqual(once(noteIds));
    expect(noteIds.toSorted()).toEqual(
      once(results.flatMap(({ note_ids = [] }) => note_ids)).toSorted(),
    );
    expect(noteIds).toContain('product:windows');
    expect(notes.every(({ text }) => text.length > 0)).toBe(true);
  });

  it('has the facts of each product', async () => {
    const { products } = await check('nodejs', 'Galaxy S21');
    expect(products).toEqual([
      {
        name: 'nodejs',
        label: 'Node.js',
        category: 'framework',
        product_url: 'https://endoflife.date/nodejs',
        release_policy_url: 'https://nodejs.org/en/about/previous-releases',
        version_command: 'node --version',
        find_version: null,
      },
      {
        name: 'samsung-mobile',
        label: 'Samsung Mobile',
        category: 'device',
        product_url: 'https://endoflife.date/samsung-mobile',
        release_policy_url: 'https://security.samsungmobile.com/workScope.smsb',
        version_command: null,
        find_version: 'Settings, About phone: the model name and Android version.',
      },
    ]);
  });

  it('says how fresh the answer is', async () => {
    expect(await check('Zoom')).toMatchObject({
      checked_on: '2026-12-22',
      data_generated_at: '2026-12-22T00:08:37+00:00',
      attribution: 'Data: endoflife.date contributors (MIT), https://endoflife.date',
      products: [],
      notes: [],
    });
  });
});

describe('the shape of items', () => {
  it('reads bare text as a product, beside objects', async () => {
    const { results } = await check('node 20', { product: 'postgres', version: '16.1' });
    expect(results.map(({ product }) => product)).toEqual(['nodejs', 'postgresql']);
  });

  it('reads an item without a list around it as a list of one', async () => {
    const { data } = await callTool(checkVersionsTool, {
      items: { product: 'node', version: '20' },
    } as never);
    expect(data.results).toHaveLength(1);
    expect(data.results[0]).toMatchObject({ outcome: 'matched', product: 'nodejs' });
  });

  it('reads bare text without a list around it as a list of one', async () => {
    const { data } = await callTool(checkVersionsTool, { items: 'node 20' } as never);
    expect(data.results).toHaveLength(1);
    expect(data.results[0]).toMatchObject({ input: { product: 'node 20' }, product: 'nodejs' });
  });

  it.each(['', '   ', '\n\t'])('reads the blank version %j as none', async (version) => {
    const result = await checkOne({ product: 'nodejs', version });
    expect(result.outcome).toBe('version_needed');
    expect(result.input).toEqual({ product: 'nodejs' });
  });

  it('takes 500 items', async () => {
    const { results, ...meta } = await check(...Array.from({ length: 500 }, () => 'node 20'));
    expect(results).toHaveLength(500);
    expect(results.at(-1)).toMatchObject({ index: 499, outcome: 'matched' });
    expect(meta).not.toHaveProperty('not_checked');
    expect(meta.notice).toBeUndefined();
  });

  it.each([501, 5_000])(
    'validates %i items and accounts for only the first 500',
    async (length) => {
      const items = Array.from({ length }, (_, index) => ({
        product: index >= 500 ? 'EKS 1.35' : index % 2 ? 'ubuntu 22.04' : 'nodejs 20',
      }));
      const { data, text } = await callTool(checkVersionsTool, { items });
      expect(data.results.map(({ input }) => input)).toEqual(items.slice(0, 500));
      expect(data.products.map(({ name }) => name)).toEqual(['nodejs', 'ubuntu']);
      expect(data.outcome_counts.matched).toBe(500);
      expect(Object.values(data.status_counts).reduce((a, b) => a + b)).toBe(500);
      expect(data.not_checked).toEqual({ from_index: 500, count: length - 500 });
      expect(data.notice).toContain('another call');
      expect(text).toContain(`from_index 500, count ${length - 500}`);
      expect(text).toContain('another call');
      expect(text).not.toContain('EKS 1.35');
      expect(JSON.stringify(data)).not.toContain('EKS 1.35');
    },
  );

  it('validates even the last unchecked item', async () => {
    const items = [...Array.from({ length: 4_999 }, () => 'node 20'), { product: ' ' }];
    const failure = await failTool(checkVersionsTool, { items });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(failure.text).toContain('4999');
  });

  it('separates unchecked parts of an item from unchecked rows', async () => {
    const items = Array.from({ length: 502 }, (_, i) => ({
      product: i === 0 ? 'PostgreSQL 14, Redis 6' : i > 499 ? 'Windows 10 Home 22H2' : 'Zoom',
    }));
    const { data, text } = await callTool(checkVersionsTool, { items });
    expect(data.notice).toContain('item 0: "Redis 6"');
    expect(data.notice).toContain('zero-based index 500');
    expect(data.notes.map(({ id }) => id)).not.toContain('product:windows');
    expect(data.outcome_counts.product_not_found).toBe(499);
    expect(text).toContain('Redis 6');
    expect(text).not.toContain('Windows 10 Home 22H2');
  });

  it.each([
    ['no items', []],
    ['5,001 items', Array.from({ length: 5_001 }, () => 'node 20')],
    ['a blank product', ['   ']],
    ['a product over 300 characters', ['x'.repeat(301)]],
    ['a version over 1,000 characters', [{ product: 'node', version: '1'.repeat(1001) }]],
    ['a missing product', [{ version: '20' }]],
  ])('refuses %s', async (_, items) => {
    const { code } = await failTool(checkVersionsTool, { items });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
  });

  it('refuses a key it does not know and names it', async () => {
    const { code, text } = await failTool(checkVersionsTool, {
      items: [{ product: 'node', release: '20' }],
    });
    expect(code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(text).toContain('release');
  });
});

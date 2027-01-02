/**
 * @fileoverview Tests for version texts that name a range or a list, as `package.json`,
 * `pyproject.toml`, and inventory cells hold them. None of them is an installed version, so none is
 * ever answered with one of its ends. Numbers in pasted output are not a range.
 * @module tests/services/resolver/version-range.test
 */

import { describe, expect, it } from 'vitest';
import { splitList } from '@/services/resolver/list-parts.js';
import { splitRange } from '@/services/resolver/version-range.js';
import { outline, resolveText } from '../../helpers/resolution.js';

/** The releases of Python 3 in the frozen catalog from one to another, newest first. */
const python = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `3.${to - i}`);

describe('a version text that allows several releases', () => {
  it('preserves a named distributor requirement and independent exact output', () => {
    expect(
      outline('eclipse-temurin', 'javaVersion: ">=17"\ntemurinVersion: ">=21"').cycles?.at(-1),
    ).toBe('21');
    expect(outline('Python 3.8.12 (built with gcc >= 7)')).toMatchObject({
      cycle: '3.8',
      installed: '3.8.12',
    });
    expect(outline('mysql', 'mysql>8.0.34').outcome).toBe('ambiguous_cycle');
    expect(
      outline('mariadb', 'mariadb-server (>= 10.11) | mariadb-server (<< 10.1)').cycles,
    ).toEqual(expect.arrayContaining(['10.11', '10.0']));
  });
  it.each<[string, string, string[]]>([
    ['python', '>=3.8,<3.12', python(8, 11)],
    ['python', '>= 3.8, < 3.12', python(8, 11)],
    ['python', '>=3.8 <3.12', python(8, 11)],
    ['python', '>=3.8.5,<3.11.4', python(8, 11)],
    ['python', '>=3.8,<3.11.0', python(8, 10)],
    ['python', '^3.9', python(9, 15)],
    ['python', '~=3.12', python(12, 15)],
    ['python', '3.12+', python(12, 15)],
    ['python', '≥3.12', python(12, 15)],
    ['python', '3.12 or later', python(12, 15)],
    ['python', '3.12 and up', python(12, 15)],
    ['python', 'at least 3.12', python(12, 15)],
    ['python', '3.8 - 3.11', python(8, 11)],
    ['python', '3.8 to 3.11', python(8, 11)],
    ['python', 'between 3.8 and 3.11', python(8, 11)],
    ['python', '3.8–3.11', python(8, 11)],
    ['nodejs', '18 - 20.11', ['20', '19', '18']],
    ['windows-server', '2012 R2 - 2019', ['2019', '2016', '2012-r2', '2012']],
    ['python', '3.8, 3.9', python(8, 9)],
    ['python', 'Python 3.8, Python 3.9', python(8, 9)],
    ['python', '3.8 | 3.9', python(8, 9)],
    ['php', '^7.4 || ^8.4', ['8.6', '8.5', '8.4', '7.4']],
    ['nodejs', '18.x || 20.x || >=24', ['26', '25', '24', '20', '18']],
    ['postgresql', '12-15', ['15', '14', '13', '12']],
    ['ubuntu', '20.04, 22.04', ['22.04', '20.04']],
    ['ubuntu', '20.04 or 22.04', ['22.04', '20.04']],
    ['ubuntu', '20.04 LTS / 22.04 LTS', ['22.04', '20.04']],
    ['nodejs', '18, 20 and 22', ['22', '20', '18']],
    ['windows-server', '2016/2019', ['2019', '2016']],
    ['windows-server', '2012 R2, 2016', ['2016', '2012-r2']],
    ['mssqlserver', '2019 or 2022', ['16.0', '15.0']],
    ['mssqlserver', '>=2019', ['17.0', '16.0', '15.0']],
    ['iphone', '12/13', ['13', '12']],
    ['dotnet', 'net6.0;net8.0', ['8', '6']],
    ['dotnet', 'netcoreapp3.1;net6.0', ['6', '3.1']],
  ])('%s %s is every one of them', (product, version, cycles) => {
    const found = outline(product, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product });
    expect(found.cycles?.toSorted()).toEqual(cycles.toSorted());
    expect(resolveText(product, version)).toMatchObject({ isRange: true });
  });

  it('leaves out the release a bound excludes', () => {
    expect(outline('django', '> 3.2').cycles).not.toContain('3.2');
    expect(outline('django', '> 3.2').cycles).toContain('4.0');
    expect(outline('django', '> 3.2.1').cycles).toContain('3.2');
    expect(outline('nodejs', '<18').cycles).not.toContain('18');
    expect(outline('nodejs', '<=18').cycles).toContain('18');
  });

  it('holds every release on both sides of Windows 10 and 11', () => {
    const { cycles } = outline('windows', '10/11');
    expect(cycles).toEqual(expect.arrayContaining(['10-22h2', '11-24h2-w']));
    expect(cycles).not.toContain('8.1');
  });

  it.each([
    ['node >=18', 'nodejs', '18', '26'],
    ['django>=3.2,<5', 'django', '3.2', '4.2'],
    ['Python 3.8 or later', 'python', '3.8', '3.15'],
    ['python3.8+', 'python', '3.8', '3.15'],
    ['Windows Server 2016/2019', 'windows-server', '2016', '2019'],
    ['Ubuntu 20.04, 22.04', 'ubuntu', '20.04', '22.04'],
    ['Python 3.8 - 3.11', 'python', '3.8', '3.11'],
    ['PostgreSQL 12 – 15', 'postgresql', '12', '15'],
    ['Windows Server 2012 R2 - 2019', 'windows-server', '2012-r2', '2019'],
    ['kubernetes >=1.33 on EKS', 'amazon-eks', '1.33', '1.35'],
    ['"node": ">=18"', 'nodejs', '18', '26'],
    ['"node": ">=18",\n"npm": ">=6"', 'nodejs', '18', '26'],
    ['Django = ">=3.2"', 'django', '3.2', '6.1'],
    ["Django = '>=3.2,<5'", 'django', '3.2', '4.2'],
  ])('is read behind the name too: %s', (text, product, first, last) => {
    const found = outline(text);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product });
    expect(found.cycles).toEqual(expect.arrayContaining([first, last]));
  });

  it.each([
    ['BIND 9 >=9.18', 'bind-9', ['9.21', '9.20', '9.18']],
    ['BIND 9: 9.16, 9.18', 'bind-9', ['9.18', '9.16']],
    ['log4j 1.2, 2.17', 'log4j', ['2', '1']],
    ['typo3>=13', 'typo3', ['14', '13']],
    ['Neo4j 5.25, 5.26', 'neo4j', ['5.26', '5.25']],
    ['PHP 8 or 8.1', 'php', ['8.6', '8.5', '8.4', '8.3', '8.2', '8.1', '8.0']],
    ['PHP 8, 8.1, 8.2', 'php', ['8.6', '8.5', '8.4', '8.3', '8.2', '8.1', '8.0']],
  ])('is read behind a name with a number too: %s', (text, product, cycles) => {
    expect(outline(text)).toEqual({ outcome: 'ambiguous_cycle', product, cycles });
  });

  it('is read for every product of a shared name', () => {
    const { candidates, outcome } = outline('java', '>=21');
    expect(outcome).toBe('ambiguous_product');
    expect(candidates?.['eclipse-temurin']).toEqual(expect.arrayContaining(['21', '25']));
  });

  it('has no release when it allows none', () => {
    expect(outline('nodejs', '>=99')).toMatchObject({
      outcome: 'cycle_not_found',
      nearest: ['26'],
    });
  });

  it.each<[string, string, string, string]>([
    ['python', 'requires-python = ">=3.8"', '3.8', '3.15'],
    ['python', 'python_requires=">=3.8"', '3.8', '3.15'],
    ['python', "requires-python = '>=3.8,<3.12'", '3.8', '3.11'],
    ['php', '"php": ">=7.4"', '7.4', '8.6'],
    ['nodejs', '"node": ">=14"', '14', '26'],
    ['nodejs', 'node: >=14', '14', '26'],
    ['nodejs', '"node": ">=18",', '18', '26'],
    ['nodejs', '"engines": { "node": ">=14" }', '14', '26'],
    ['nodejs', '"engines": { "npm": ">=6", "node": ">=14" }', '14', '26'],
    ['django', 'Django = ">=3.2"', '3.2', '6.1'],
  ])('reads a manifest requirement line in version: %s %s', (product, version, first, last) => {
    const found = outline(product, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product });
    expect(found.cycles).toEqual(expect.arrayContaining([first, last]));
    expect(resolveText(product, version)).toMatchObject({ isRange: true });
  });

  it.each([
    ['terraform', 'required_version = ">= 1.5.0"', '1.5', '1.6'],
    ['terraform', 'terraform {\n  required_version = ">= 1.5.0"\n}', '1.5', '1.6'],
    [
      'terraform',
      'terraform {\n  required_version = ">= 1.5.0"\n  required_providers {\n    aws = {\n      source = "hashicorp/aws"\n      version = "~> 5.0"\n    }\n  }\n}',
      '1.5',
      '1.6',
    ],
    ['packer', 'required_version = ">= 1.14.0"', '1.14', '1.15'],
    ['packer', 'packer {\n  required_version = ">= 1.14.0"\n}', '1.14', '1.15'],
    ['opentofu', 'required_version = ">= 1.11.0"', '1.11', '1.12'],
    ['opentofu', 'terraform {\n  required_version = ">= 1.11.0"\n}', '1.11', '1.12'],
    ['python', 'python3 (>= 3.8)', '3.8', '3.9'],
    ['python', 'python3 (>= 3.8~)', '3.8', '3.9'],
    ['python', 'python3 (>= 3.10~bpo11+1)', '3.10', '3.11'],
    ['python', 'python3 (>> 3.10~)', '3.10', '3.11'],
    ['python', 'python3>=3.8', '3.8', '3.9'],
    ['python', 'python_version >= "3.8"', '3.8', '3.9'],
    ['go', 'golang-go (>= 2:1.17~)', '1.17', '1.18'],
    ['go', 'golang-go (>= 1.17)', '1.17', '1.18'],
    ['kubernetes', 'kubeVersion: ">=1.27.0-0"', '1.27', '1.28'],
    ['kubernetes', 'kubeVersion: ">=1.27.0"', '1.27', '1.28'],
    ['kubernetes', '>=1.27.0-0', '1.27', '1.28'],
    ['kubernetes', '>=1.27.0-alpha.1', '1.27', '1.28'],
    ['rails', 'gem "rails", ">= 6.1"', '6.1', '7.0'],
    ['rails', "gem 'rails', '>= 6.1', '< 7.2'", '6.1', '7.0'],
  ])('reads %s constraints from %j', (product, version, first, second) => {
    const result = outline(product, version);
    expect(result.outcome).toBe('ambiguous_cycle');
    expect(result.cycles).toEqual(expect.arrayContaining([first, second]));
    expect(result.installed).toBeUndefined();
  });

  it('reads single-cycle HCL, Debian tilde, and Gemfile ranges without installed patches', () => {
    for (const [product, version, cycle] of [
      ['python', 'python3 (<< 3.11), python3 (>= 3.10~), python3:any', '3.10'],
      ['packer', 'required_version = "~> 1.14.0"', '1.14'],
      ['packer', 'packer {\n  required_version = "~> 1.14.0"\n}', '1.14'],
      [
        'packer',
        '// packer\npacker {\n  # comment with }\n  required_version = "~> 1.14.0"\n}',
        '1.14',
      ],
      ['opentofu', 'required_version = "~> 1.12.0"', '1.12'],
      ['opentofu', 'terraform {\n  required_version = "~> 1.12.0"\n}', '1.12'],
      ['terraform', 'terraform {\n  # pin 1.5\n  required_version = "~> 1.5.0" // min\n}', '1.5'],
      ['jekyll', 'gem "jekyll", "~> 4.3"', '4'],
      ['jekyll', "gem 'jekyll', '~> 4.3', :group => :development", '4'],
      ['rails', 'gem "railties", "~> 6.1.7"', '6.1'],
      ['puppet', "gem 'puppet', '~> 7.0'", '7'],
    ] as const) {
      const found = outline(product, version);
      expect(found, `${product} ${version}`).toMatchObject({ outcome: 'matched', cycle });
      expect(found, `${product} ${version}`).not.toHaveProperty('installed');
    }
    expect(outline('pkg:gem/puppet@7.28.0')).toMatchObject({
      outcome: 'matched',
      product: 'puppet',
      cycle: '7',
      installed: '7.28.0',
    });
  });

  it.each([
    ['python', 'python3 (<< 3.11~)', '3.10', '3.11'],
    ['python', 'python3 (<= 3.11~)', '3.10', '3.11'],
    ['kubernetes', '>=1.27.0-0 <1.30.0-0', '1.29', '1.30'],
    ['kubernetes', '>=1.27.0-0 <=1.30.0-0', '1.29', '1.30'],
  ] as const)(
    'keeps tilde and prerelease upper bounds exclusive for %s %s',
    (product, version, allowed, excluded) => {
      const result = outline(product, version);
      expect(result.outcome).toBe('ambiguous_cycle');
      expect(result.cycles).toContain(allowed);
      expect(result.cycles).not.toContain(excluded);
    },
  );

  it('never turns an unparseable comparison into an installed version', () => {
    for (const [product, version] of [
      ['python', '>= 3.8, < bogus'],
      ['python', '<< 3.11, >= 3.10!bad'],
      ['python', 'python3 (>= foo)'],
      ['kubernetes', 'kubeVersion: ">= bogus"'],
    ] as const) {
      const found = outline(product, version);
      expect(found.outcome, `${product} ${version}`).toBe('cycle_not_found');
      expect(found.installed, `${product} ${version}`).toBeUndefined();
    }
  });

  it('keeps installed Debian package versions in Version/product lines and multi-line Gemfiles/HCL blocks', () => {
    for (const [product, version, cycle, installed] of [
      ['openssl', 'Version: 3.0.14-1~deb12u2', '3.0', '3.0.14'],
      ['openssl', 'OpenSSL: 3.0.14-1~deb12u2', '3.0', '3.0.14'],
      ['python', 'Version: 3.10.12-1~22.04.3', '3.10', '3.10.12'],
      ['nginx', 'Version: 1.18.0-6.1~deb11u3', '1.18', '1.18.0'],
      ['bind-9', 'Version: 9.16.1-Ubuntu <id:d497c32>', '9.16', '9.16.1'],
    ] as const) {
      expect(outline(product, version), `${product} ${version}`).toMatchObject({
        outcome: 'matched',
        cycle,
        installed,
      });
    }
    expect(outline('rails', 'gem "rails", "~> 7.1"\ngem "jekyll", "~> 4.3"')).toMatchObject({
      outcome: 'ambiguous_cycle',
      product: 'rails',
      cycles: expect.arrayContaining(['7.1', '7.2']),
    });
    const hclTrailing = outline(
      'terraform',
      'terraform {\n  required_version = ">= 1.5.0"\n}\nredis 6',
    );
    expect(hclTrailing.outcome).toBe('ambiguous_cycle');
    expect(hclTrailing.cycles).toEqual(expect.arrayContaining(['1.5', '1.6']));
    expect(hclTrailing.installed).toBeUndefined();
  });

  it('matches Unicode comparison signs with spaces to their ASCII equivalents', () => {
    for (const [unicode, ascii] of [
      ['Python ≥ 3.8', 'Python >= 3.8'],
      ['Node.js ≥ 18', 'Node.js >= 18'],
      ['Python ≥ 3.8, < 3.12', 'Python >= 3.8, < 3.12'],
      ['Python ≤ 3.10', 'Python <= 3.10'],
      ['Python ≠ 3.8.*', 'Python != 3.8.*'],
      ['BIND 9 ≥ 9.18', 'BIND 9 >= 9.18'],
    ] as const) {
      expect(outline(unicode), unicode).toEqual(outline(ascii));
    }
    expect(outline('Veeam Backup & Replication 12')).toMatchObject({
      outcome: 'matched',
      product: 'veeam-backup-and-replication',
      cycle: '12',
    });
  });

  it.each([
    ['python', 'python3 (>> 3.8)', '3.9', '3.8'],
    ['python', 'python3 (<< 3.8)', '3.7', '3.8'],
    ['python', 'python≠3.8.*', '3.9', '3.8'],
    ['python', 'python>=3.7,≠3.8.*,<3.11', '3.7', '3.8'],
    ['python≠3.8.*', undefined, '3.9', '3.8'],
    ['Django ≠4.2.*', undefined, '5.0', '4.2'],
    ['nodejs ≠18.x', undefined, '19', '18'],
  ] as const)('excludes cycles for %s %s', (product, version, allowed, excluded) => {
    const result = outline(product, version);
    expect(result.cycles).toContain(allowed);
    expect(result.cycles).not.toContain(excluded);
  });

  it('leaves other patches available and keeps upper bounds', () => {
    expect(outline('python', 'python≠3.8.1,>=3.7,<3.10').cycles).toEqual(['3.9', '3.8', '3.7']);
    expect(outline('terraform', 'required_version = ">=1.5.0, <1.6.0"')).toEqual({
      outcome: 'matched',
      product: 'terraform',
      by: 'version',
      cycle: '1.5',
      alternatives: [],
    });
    expect(outline('rails', 'gem "rails", ">= 6.1", "< 7"').installed).toBeUndefined();
  });

  it.each([
    ['python3 (>= 3.8)', '3.8'],
    ['python3>=3.8', '3.8'],
    ['python_version >= "3.8"', '3.8'],
  ])('also reads %s in the product field', (product, lower) => {
    expect(outline(product)).toMatchObject({
      outcome: 'ambiguous_cycle',
      product: 'python',
      cycles: expect.arrayContaining([lower, '3.9']),
    });
  });

  it.each([
    ['rails', 'gem "rack", ">= 6.1"'],
    ['redis', 'gem "redis", ">= 6.0"'],
    ['python', 'required_version = ">= 3.8"'],
    ['packer', 'terraform {\n  required_version = ">= 1.5.0"\n}'],
    ['terraform', 'packer {\n  required_version = "~> 1.14.0"\n}'],
    ['python', 'Django>=3.2; python_version >= "3.8"'],
    ['django', 'python3>=3.8'],
  ])('never applies a foreign requirement to %s: %j', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it('retains comparisons in repeated requirements and Gemfile options', () => {
    expect(outline('python', 'python_version >= "3.8" and python_version < "3.10"').cycles).toEqual(
      ['3.9', '3.8'],
    );
    expect(outline('python', 'python3 (>= 3.8), python3 (<< 3.11)').cycles).toEqual([
      '3.10',
      '3.9',
      '3.8',
    ]);
    expect(outline('rails', 'gem "rails", ">= 6.1", "< 7.1", require: false').cycles).toEqual([
      '7.0',
      '6.1',
    ]);
  });

  it('keeps extras off exact pins in both fields', () => {
    const pin = 'Django[tz]==3.2.25';
    expect(outline(pin).installed).toBe('3.2.25');
    expect(outline('django', pin).installed).toBe('3.2.25');
  });

  it('keeps exact package pins and foreign comparisons distinct from ranges', () => {
    expect(outline('django', 'Django==3.2.25')).toMatchObject({
      outcome: 'matched',
      cycle: '3.2',
      installed: '3.2.25',
    });
    expect(outline('python', 'Django>=3.2')).toMatchObject({
      outcome: 'cycle_not_found',
      elsewhere: 'django',
    });
    expect(outline('python', 'python>3.8').cycles).toEqual(python(9, 15));
  });

  it.each<[string, string, string[]]>([
    ['python', 'python>=3.8', python(8, 15)],
    ['python', 'PYTHON<=3.13,>=3.11', python(11, 13)],
    ['python', 'python~=3.12', python(12, 15)],
    ['python', 'python!=3.9.*,>=3.8,<3.12', ['3.11', '3.10', '3.8']],
    ['python', 'python>=3.11,<3.13 # supported', python(11, 12)],
    ['typo3', 'typo3>=13', ['14', '13']],
    ['nestjs', '@nestjs/core>=10,<12', ['11', '10']],
  ])('preserves the operator after the name in %s %s', (product, version, cycles) => {
    expect(outline(product, version)).toEqual({ outcome: 'ambiguous_cycle', product, cycles });
    expect(resolveText(product, version)).toMatchObject({ isRange: true });
  });

  it('keeps other patches in the cycle of an excluded version', () => {
    const found = outline('django', 'Django!=3.2');
    expect(found.outcome).toBe('ambiguous_cycle');
    expect(found.cycles).toEqual(expect.arrayContaining(['3.2', '4.0', '6.1']));
  });

  it('does not read another key in a multi-key engines block as the product range', () => {
    const found = outline('nodejs', '"engines": { "npm": ">=6", "node": ">=14" }');
    expect(found.cycles).not.toContain('6');
    expect(found.cycles).not.toContain('12');
    expect(found.cycles).toContain('14');
  });

  it.each<[string, string | undefined, string]>([
    ['python', 'requires-python = ">=3.8" # minimum supported', '3.8'],
    ['nodejs', 'node: >=14 # LTS', '14'],
    ['Django = ">=3.2" # LTS', undefined, '3.2'],
  ])('ignores trailing inline comments on manifest ranges: %s %s', (product, version, expected) => {
    const found = resolveText(product, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', isRange: true });
    expect(outline(product, version).cycles).toContain(expected);
  });

  it.each<[string, string, string]>([
    ['python', 'django = ">=3.2"', 'django'],
    ['python', '"dependencies": { "django": ">=3.2" }', 'django'],
  ])('never strips a manifest key naming another product: %s %s', (product, version, elsewhere) => {
    expect(outline(product, version)).toEqual({
      outcome: 'cycle_not_found',
      product,
      nearest: [],
      elsewhere,
    });
  });
});

describe('conditional requirements in either input field', () => {
  it.each([
    ['python3 >= 3.8 and < 3.10', python(8, 9)],
    ['python3>=3.13 or python3>=3.14', python(13, 15)],
    ['python3 (>=3.14)|python3 (>=3.13)', python(13, 15)],
    ['python_version >= "3.8", Redis 7', python(8, 15)],
    ['python_version >= "3.14" or python_version >= "3.13"', python(13, 15)],
    ['python3 (>= 3.8), python3 (<< 3.11), libc6 (>= 2.34)', python(8, 10)],
    ['python>=3.8 and Django>=4.2', python(8, 15)],
    ['python>=3.8,python<3.11,libc6>=2.34', python(8, 10)],
    ['python3:any (>= 3.8-1) [amd64 !i386] <!nocheck> <stage1>', python(8, 15)],
    ['python3:native (>= 3.8) [amd64]', python(8, 15)],
    [
      'python3 (>= 3.8) | python3 (<< 3.3)',
      [...python(8, 15), '3.2', '2.7', '3.1', '3.0', '2.6', '2.5', '2.4', '2.3', '2.2', '2.1'],
    ],
    ['python_version >= "3.8" and sys_platform == "win32"', python(8, 15)],
    ['sys_platform == "win32" and python_version >= "3.8"', python(8, 15)],
    ['"3.8" <= python_version', python(8, 15)],
    [
      '(os_name != "nt" and ("3.8" <= python_version and python_full_version < "3.11"))',
      python(8, 10),
    ],
    [
      'python_version >= "3.8" and (sys_platform == "win32" or platform_machine == "arm64")',
      python(8, 15),
    ],
    ['python_version >= "3.8" and python_version < "3.10" and os_name != "nt"', python(8, 9)],
  ] as const)('keeps the applicable comparisons in %s', (input, cycles) => {
    for (const result of [outline(input), outline('python', input)]) {
      expect(result).toEqual({ outcome: 'ambiguous_cycle', product: 'python', cycles });
    }
  });

  it.each([
    'python_version >= "3.8" or sys_platform == "win32"',
    'python3 (>= 3.8) | python3-minimal (>= 3.8)',
    'python_version >= "3.8" and (os_name == "nt"',
    'python_version >= "3.11" and python_version < "3.8"',
  ])('does not guess a release for %s', (input) => {
    for (const result of [outline(input), outline('python', input)]) {
      expect(['cycle_not_found', 'version_needed']).toContain(result.outcome);
    }
  });

  it.each([
    ['nginx', 'VERSION=9\nNGINX_VERSION=1.24.0', '1.24.0'],
    ['python', 'PYTHON_VERSION=3.9.18', '3.9.18'],
    ['python', 'Python 3.8.12 (built with gcc >= 7)', '3.8.12'],
    ['django', 'Django==3.2.25; python_version >= "3.8" and os_name == "posix"', '3.2.25'],
  ])('keeps the installed version from %s %s', (product, input, installed) => {
    expect(outline(product, input).installed).toBe(installed);
  });
});

describe('a range within one release', () => {
  it.each([
    ['react', '^17.0.2', '17'],
    ['django', 'Django>=3.2,<4.0', '3.2'],
    ['django', 'Django[tz]>=3.2.1,<4', '3.2'],
    ['django', 'Django>=3.2.1,<4; python_version >= "3.8"', '3.2'],
    ['django', 'Django>=3.2.1,<4\nnumpy>=1.26', '3.2'],
    ['python', 'python~=3.8.1', '3.8'],
    ['react', '"react": "^17.0.2"', '17'],
    ['nestjs', '"@nestjs/core": "^10.0.0"', '10'],
    ['laravel', '"laravel/framework": "^10.0"', '10'],
    ['nodejs', '~18.12', '18'],
    ['nodejs', '>=18.12 <19', '18'],
    ['rails', '~> 6.1.4', '6.1'],
    ['python', '3.8.1, 3.8.10', '3.8'],
  ])('%s %s matches it, without an installed version', (product, version, cycle) => {
    const found = outline(product, version);
    expect(found).toMatchObject({ outcome: 'matched', product, cycle });
    expect(found).not.toHaveProperty('installed');
  });

  it.each(['==3.2.18', '= 3.2.18', '===3.2.18'])('%s is one exact version', (version) => {
    expect(outline('django', version)).toMatchObject({
      outcome: 'matched',
      cycle: '3.2',
      installed: '3.2.18',
    });
  });

  it.each<[string, string, string, string]>([
    ['nodejs', '"node": "18.16.0"', '18', '18.16.0'],
    ['python', 'requires-python = "==3.11.4"', '3.11', '3.11.4'],
    ['nodejs', 'version: 18.16.0', '18', '18.16.0'],
    ['nodejs', "{ node: '18.16.0', acorn: '8.8.2', v8: '10.2.154.26-node.26' }", '18', '18.16.0'],
    ['nodejs', '{"npm":"9.5.1","node":"18.16.0","v8":"10.2.154.26-node.26"}', '18', '18.16.0'],
  ])('keeps exact manifest versions installed: %s %s', (product, version, cycle, installed) => {
    expect(outline(product, version)).toMatchObject({
      outcome: 'matched',
      product,
      cycle,
      installed,
    });
  });
});

describe('numbers that are no range', () => {
  it.each([
    ['visual-studio', '2022 17.8.3', '17.8'],
    ['erlang', '26 [erts-14.2.1]', '26'],
    ['linux', '5.15.0-91-generic', '5.15'],
    ['linux', '5.15.0-91', '5.15'],
    ['postgresql', '15.5-0', '15'],
    ['postgresql', '16-1', '16'],
    ['postgresql', '14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14)', '14'],
    ['php', 'PHP 8.1.2 (cli)  Zend Engine v4.1.2, with Zend OPcache v8.1.2, Copyright (c)', '8.1'],
    ['ibm-aix', '7200-05', '7.2.5'],
    ['docker', '24.0.7, build afdd53b', '24.0'],
    ['docker', '24.0.7, 1.43', '24.0'],
    ['haproxy', '2.8.3-86e043a 2023/09/07', '2.8'],
    ['temurin', '17.0.9+9', '17'],
    ['mssqlserver', '2019, 15.0.4326.1', '15.0'],
    ['Fairphone', '3+', '3+'],
    ['windows', '10-22h2', '10-22h2'],
  ])('%s %s', (product, version, cycle) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle });
  });

  it('a release of Windows behind a hyphen', () => {
    const { cycles = [] } = outline('windows', '10-1809');
    expect(cycles.length).toBeGreaterThan(0);
    expect(cycles.every((name) => name.startsWith('10-1809'))).toBe(true);
  });

  it.each([
    ['Windows 10 – 22H2', '10-22h2', '10'],
    ['Visual Studio 2022 - 17.14', '17.14', '17.14'],
    ['SQL Server 2019 - 15.0', '15.0', '15.0'],
    ['SQL Server 2019 - 15.0.4430', '15.0', '15.0.4430'],
    ['Exchange 2019 - 15.2.1544', '2019', '15.2.1544'],
    ['Neo4j - 5.26', '5.26', '5.26'],
    ['RHEL 8 - 8.10', '8', '8.10'],
    ['macOS 14 - 14.5', '14', '14.5'],
    ['Kubernetes v1.33.5-eks-3025e55', '1.33', '1.33.5'],
  ])('a dash inside the name of one release: %s', (text, cycle, installed) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    ['BIND 9, 9.18.24', 'bind-9', '9.18'],
    ['BIND 9 - 9.18.24', 'bind-9', '9.18'],
    ['log4j/2.17.1', 'log4j', '2'],
    ['Apache Log4j, 2.17.1', 'log4j', '2'],
    ['TYPO3 - 12.4', 'typo3', '12'],
    ['typo3; 12.4.20', 'typo3', '12'],
    ['neo4j, 5.26', 'neo4j', '5.26'],
    ['pgadmin4 – 9', 'pgadmin', '9'],
    ['flux2/2.10.2', 'flux', '2.10'],
    ['sqlite3, 3.45.1', 'sqlite', '3'],
    ['Veeam Backup for Microsoft 365, 8', 'veeam-backup-for-microsoft-365', '8'],
    ['veeam-backup-365, 5.0.3.1063', 'veeam-backup-for-microsoft-365', '5'],
  ])('a number that belongs to the name: %s', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['PHP 8, 8.1.30', '8.1', '8.1.30'],
    ['PHP 8/8.1', '8.1', '8.1'],
    ['Python 3; 3.12.4', '3.12', '3.12.4'],
    ['PHP v8, v8.1.30', '8.1', '8.1.30'],
    ['PHP 8.1.30, 8', '8.1', '8.1.30'],
    ['Horizon 7, 7.13.3', '7', '7.13.3'],
    ['Redis 6.2 / 6', '6.2', '6.2'],
    ['PostgreSQL 14.5, 14', '14', '14.5'],
    ['Windows 10, 19045', '10-22h2', '10'],
    ['Windows 10, version 22H2', '10-22h2', '10'],
    ['Windows 10, 22H2', '10-22h2', '10'],
    ['Visual Studio 2019, 16.11.3', '16.11', '16.11.3'],
    ['SQL Server 2019, 15.0.4316.3', '15.0', '15.0.4316.3'],
    ['Exchange 2016, 15.1.2507.6', '2016', '15.1.2507.6'],
    ['Windows Server 2019, 1809', '2019', '2019'],
    ['Windows Server 2019, version 1809', '2019', '2019'],
    ['Windows Server Core 2016 / 1607', '2016', '2016'],
  ])('a release and another form of it: %s', (text, cycle, installed) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    ['Debian 11, 5.10.0', '11'],
    ['Ubuntu 20.04, 5.4.0', '20.04'],
    ['Node 18, 9.8', '18'],
  ])('a longer number behind the version, which may be of something else: %s', (text, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', cycle });
  });

  it.each([
    ['RHEL', '8.6, 4.18', '8', '8.6'],
    ['RHEL', '9.2, 5.14', '9', '9.2'],
    ['Debian', '11.7, 5.10', '11', '11.7'],
    ['Debian', '11, 5.10.0', '11', '11'],
  ])(
    'a number past the newest build of its release: %s %s',
    (product, version, cycle, installed) => {
      const answer = { outcome: 'matched', cycle, installed };
      expect(outline(`${product} ${version}`)).toMatchObject(answer);
      expect(outline(product, version)).toMatchObject(answer);
    },
  );

  it.each([
    ['Windows Server 2016, 1809', ['1809-sac', '2016']],
    ['Windows Server 2019 or 1809', ['1809-sac', '2019']],
    ['Couchbase Server 4.6, 5.0', ['5.0', '4.6']],
    // Neither has a build recorded.
    ['FileMaker 19.6, 2026', ['2026', '19.6']],
    ['Tomcat 9.0.58, 11.0.18', ['11.0', '9.0']],
    ['Tomcat 9.0.999, 11.0.1', ['11.0', '9.0']],
    ['RHEL 8.6, 4.8', ['8', '4']],
  ])('two releases are a list: %s', (text, cycles) => {
    expect(outline(text)).toMatchObject({ outcome: 'ambiguous_cycle', cycles });
  });

  it('narrows comma-separated Windows major and feature release instead of taking their union', () => {
    expect(outline('windows', '10, version 22H2')).toMatchObject({
      outcome: 'matched',
      product: 'windows',
      cycle: '10-22h2',
    });
    const win11 = outline('Windows 11, version 22H2');
    expect(win11).toMatchObject({ outcome: 'ambiguous_cycle', product: 'windows' });
    expect(win11.cycles?.toSorted()).toEqual(['11-22h2-e', '11-22h2-w']);
    expect(resolveText('Windows 11, version 22H2')).not.toHaveProperty('isRange');

    const win10 = outline('Windows 10, version 21H2');
    expect(win10.cycles?.toSorted()).toEqual([
      '10-21h2-e',
      '10-21h2-e-lts',
      '10-21h2-iot-lts',
      '10-21h2-w',
    ]);
    expect(resolveText('Windows 10, version 21H2')).not.toHaveProperty('isRange');

    // Genuine Windows lists still stay lists.
    const both = outline('Windows 10, 11');
    expect(both.outcome).toBe('ambiguous_cycle');
    expect(both.cycles).toEqual(expect.arrayContaining(['10-22h2', '11-24h2-w']));
    expect(resolveText('Windows 10, 11')).toMatchObject({ isRange: true });
  });
});

describe('Apple hardware identifiers are never ranges or lists', () => {
  it.each([
    'iPhone11,2',
    'iPhone14,5',
    'iPad11,3',
    'Watch6,1',
    'Mac14,2',
    'Mac13,1',
    'Mac15,3',
    'MacBook10,1',
    'MacBookAir10,1',
    'MacBookPro18,1',
    'MacPro7,1',
    'Macmini9,1',
    'iMac21,1',
    'iMacPro1,1',
    'iPod9,1',
    'AppleTV14,1',
    'AudioAccessory5,1',
    'RealityDevice14,1',
    'iphone11,2',
    'MAC14,2',
  ])('splitRange refuses %s', (token) => {
    expect(splitRange(token, 0)).toBeUndefined();
  });

  it('splitList keeps Apple hardware identifier commas intact', () => {
    expect(splitList('Ubuntu 22.04, Mac14,2').map(({ text }) => text)).toEqual([
      'Ubuntu 22.04',
      'Mac14,2',
    ]);
    expect(splitList('iPhone11,2, iPhone14,5').map(({ text }) => text)).toEqual([
      'iPhone11,2',
      'iPhone14,5',
    ]);
    expect(splitList('iPhone11,2,iPhone14,5').map(({ text }) => text)).toEqual([
      'iPhone11,2',
      'iPhone14,5',
    ]);
  });

  it('keeps negative controls on their existing readings', () => {
    expect(outline('Mac 14')).toMatchObject({ outcome: 'matched', product: 'macos', cycle: '14' });
    expect(outline('Mac14')).toMatchObject({ outcome: 'matched', product: 'macos', cycle: '14' });
    for (const text of ['iPhone 12,13', 'iPhone12, 13', 'iPhone 12, 13', 'iPhone 12 and 13']) {
      const found = outline(text);
      expect(found, text).toMatchObject({ outcome: 'ambiguous_cycle', product: 'iphone' });
      expect(found.cycles?.toSorted(), text).toEqual(['12', '13']);
    }
    expect(outline('iOS 17,18')).toMatchObject({ outcome: 'ambiguous_cycle', product: 'ios' });
    expect(outline('Ubuntu20,22')).toMatchObject({ outcome: 'ambiguous_cycle', product: 'ubuntu' });
    expect(outline('php7,8')).toMatchObject({ outcome: 'ambiguous_cycle', product: 'php' });
  });
});

describe('ownership of a comparison in pasted text', () => {
  it.each([
    ['redis', 'Depends: redis-server'],
    ['redis', 'Depends: redis-server, valkey (>= 7)'],
    ['python', 'python3 | python3 (>= 3.12)'],
    ['postgresql', 'postgresql | mysql-server (>= 8)'],
  ])('keeps %s open for an unqualified first package: %s', (product, version) => {
    expect(outline(product, version).outcome).toBe('version_needed');
  });
  it('distinguishes a quoted package declaration from a client version banner', () => {
    expect(outline('redis', 'ioredis: "5.0.0"').outcome).toBe('cycle_not_found');
    expect(outline('eclipse-temurin', 'javascriptVersion: 17').outcome).toBe('cycle_not_found');
    expect(outline('macos', 'ProductVersion: 14.2.1').installed).toBe('14.2.1');
  });
  it('respects duplicate importer versions in either field order', () => {
    expect(
      outline('vue', 'vue:\n  version: 3.4.21\n  version: 2.7.16\n  specifier: ^3.0.0').outcome,
    ).toBe('version_needed');
  });
  it('accepts home paths and command prompts in version output', () => {
    expect(outline('nodejs', '~/.nvm/versions/node/v20.11.1/bin/node').installed).toBe('20.11.1');
  });
  it.each([
    '> = 3.9',
    '< = 3.9',
    '~ = 3.9',
    '> junk 3.9',
    '~ bogus 3.9',
    '> v 3.9',
    '^ = 3.9',
    '! = 3.9',
  ])('does not promote a malformed %s to an installation', (version) => {
    expect(outline('python', version).outcome).toBe('cycle_not_found');
    expect(outline(`Python ${version}`).outcome).not.toBe('matched');
  });

  it.each(['>=3.10 required by my app', '>= 3.9, < x', '> = 3.9'])(
    'keeps a separate exact value beside %s',
    (requirement) => {
      expect(outline(`Python ${requirement}`, '3.10.8')).toMatchObject({
        cycle: '3.10',
        installed: '3.10.8',
      });
      expect(outline('Python 3.10.8', requirement)).toMatchObject({
        cycle: '3.10',
        installed: '3.10.8',
      });
    },
  );

  it.each([
    ['python', 'Name: Django\nVersion: 3.2.25'],
    ['redis', '"ioredis": "5.0.0"'],
    ['redis', '{"ioredis": "5.0.0"}'],
    ['redis', '"ioredis": "5.0.0-beta.1"'],
    ['redis', 'ioredis@5.0.1'],
    ['redis', '{"dependencies":{"ioredis":"5.0.1"}}'],
    ['redis', '{"dependencies":{"ioredis":"5.0.0-beta.1"}}'],
    ['nginx', '"opensslVersion": "1.1.1k"'],
    ['nginx', 'opensslVersion: 1.1.1'],
    ['mandrel', 'jdkVersion: "23.1"'],
    ['eclipse-temurin', 'javascriptVersion: "17"'],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}}}}',
    ],
  ])('rejects foreign exact version for %s from %j', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it.each([
    'Depends',
    'Pre-Depends',
    'Recommends',
    'Suggests',
    'Build-Depends',
    'Build-Depends-Arch',
    'Build-Depends-Indep',
  ])('reads positive Debian %s fields', (key) => {
    const text = `${key}: redis-server (>= 5:7.0~)`;
    for (const hit of [outline('redis', text), outline(text)]) {
      expect(hit).toMatchObject({ outcome: 'ambiguous_cycle', product: 'redis' });
      expect(hit.cycles?.at(-1)).toBe('7.0');
    }
  });

  it.each([
    'redis-server | redis-server (>= 5:7.0~)',
    'redis-server:any|valkey-server (>= 7)',
    'Depends: redis-server | other',
    'redis-server (>= 5:7.0~) | redis-server',
  ])('keeps unbounded alternatives open: %s', (value) => {
    expect(outline('redis', value)).toMatchObject({ outcome: 'version_needed' });
  });
  it('keeps release numbers beside shell prompts, labels and matching formula names', () => {
    for (const version of ['> python -V\nPython 3.9.2', 'Version: 3.9.2', 'python@3.9.2']) {
      expect(outline('python', version)).toMatchObject({ cycle: '3.9', installed: '3.9.2' });
    }
    expect(outline('python', 'compiler: 3.8.1')).toMatchObject({ installed: '3.8.1' });
  });
  it('keeps interpreter bounds separate from distribution metadata with spaced comparisons', () => {
    expect(
      outline(
        'python',
        'Name: Django\nVersion: 3.2.25\nRequires-Python: >= 3.6, < 3.9\nSummary: test',
      ).cycles,
    ).toEqual(['3.8', '3.7', '3.6']);
  });

  it('ignores ambiguous XML records and multiple metadata records', () => {
    expect(outline('log4j', '<version><version>2.17.1</version>').outcome).toBe('cycle_not_found');
    expect(
      outline('django', 'Name: Django\nVersion: 3.2.25\nName: Django\nVersion: 4.2.3').outcome,
    ).toBe('cycle_not_found');
  });
  it.each([
    ['Python >= 3.8 required', '3.12.1', '3.12.1'],
    ['Python >= 3.8.14', '3.8', '3.8'],
    ['Python 3.8', '>=3.8.14', '3.8'],
  ])(
    'never substitutes a range endpoint for the exact field %s %s',
    (product, version, installed) => {
      expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
    },
  );

  it('keeps two constraints free of patch evidence even when they intersect in one cycle', () => {
    const hit = outline('Python >= 3.8.14', '<3.9');
    expect(hit).toMatchObject({ outcome: 'matched', cycle: '3.8' });
    expect(hit.installed).toBeUndefined();
  });

  it('does not assign a different distribution’s Python metadata to Django', () => {
    expect(outline('django', 'Name: other\nVersion: 3.2.25\nRequires-Python: >=3.6').outcome).toBe(
      'cycle_not_found',
    );
  });

  it.each(['≥ 3.8 misunderstood', '> bogus', '~ bogus', '>= 3.8, < bogus'])(
    'marks %s as an unreadable comparison',
    (version) => {
      expect(resolveText('python', version)).toMatchObject({
        outcome: 'cycle_not_found',
        unreadableRequirement: true,
      });
    },
  );

  it.each([
    ['redis', 'redis-server (>= 5:6.0~)', '6.0'],
    ['mariadb', 'mariadb-client (>= 1:10.11~)', '10.11'],
    ['rails', 'spec.add_dependency "rails", ">= 6.1"', '6.1'],
    ['rails', "s.add_runtime_dependency('railties', '>= 6.1', '< 7.1')", '6.1'],
    ['eclipse-temurin', 'javaVersion: ">=17"', '17'],
    ['eclipse-temurin', 'java-version: ">=17"', '17'],
    ['amazon-corretto', 'jdkVersion: ">=17"', '17'],
    ['python', '>= 3.8 required', '3.8'],
  ])('reads the requirement %s %s as a range', (product, version, lower) => {
    const result = outline(product, version);
    expect(result.outcome).toBe('ambiguous_cycle');
    expect(result.cycles?.at(-1)).toBe(lower);
  });

  it.each([
    ['go', 'golang-any (>= 2:1.17~)'],
    ['rails', 'spec.add_dependency "rack", ">= 6.1"'],
    ['redis', '"ioredis": "^5.0.0"'],
    ['nodejs', 'javaVersion: ">=17"'],
    ['mandrel', 'javaVersion: ">=21"'],
    ['eclipse-temurin', 'javascriptVersion: ">=17"'],
    ['log4j', '<version>[2.16.0,2.18.0)</version>'],
    ['python', 'Python >= 3.8, < bogus'],
    ['python', 'package2 >= 3.8'],
    ['python', 'package2 (>= 3.8)'],
    [
      'log4j',
      '<dependency><groupId>foreign</groupId><artifactId>other</artifactId><version>2.17.1</version></dependency>',
    ],
    ['log4j', '<dependency><version>[2.16,2.18)</version></dependency>'],
  ])('refuses a foreign or unreadable requirement %s %s', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it.each([
    ['log4j', '<version>2.17.1</version>', '2.17.1'],
    [
      'log4j',
      '<dependency><groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>2.17.1</version></dependency>',
      '2.17.1',
    ],
    [
      'django',
      '  Metadata-Version: 2.1\n  Name: Django\n  Version: 3.2.25\n  Requires-Python: >=3.6',
      '3.2.25',
    ],
    [
      'django',
      'Name: Django\nVersion: 3.2.25\nSummary: A framework\nRequires: asgiref, pytz',
      '3.2.25',
    ],
    ['mysql', 'mysql> select @@version;\n8.0.34', '8.0.34'],
    ['nodejs', '~ % node -v\nv18.16.0', '18.16.0'],
    ['nodejs', 'Node: 18.16.0 - ~/.nvm/versions/node/v18.16.0/bin/node', '18.16.0'],
    ['python', ">>> import platform; platform.python_version()\n'3.8.10'", '3.8.10'],
    ['vue', 'vue:\n  specifier: ^2.6.0\n  version: 2.7.16', '2.7.16'],
    ['django', 'Version: 3.2.25\nRequires-Python: >=3.6', '3.2.25'],
    ['django', 'Requires-Python: >=3.6\nVersion: 3.2.25', '3.2.25'],
  ])('retains the exact patch in %s %j', (product, version, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', installed });
  });

  it('pins pre-change prose ranges, catalog model/minimal names, and FFmpeg codename', () => {
    for (const [product, version, lower] of [
      ['python', 'at least Python 3.8', '3.8'],
      ['python', 'minimum Python 3.8', '3.8'],
      ['python', 'Requires at least Python 3.8', '3.8'],
      ['python', 'Requires Python >= 3.8', '3.8'],
      ['python', 'Python 3.8 or later is required', '3.8'],
      ['python', 'Python 3.8+ is required', '3.8'],
    ] as const) {
      const hit = outline(product, version);
      expect(hit.outcome, `${product} ${version}`).toBe('ambiguous_cycle');
      expect(hit.cycles?.at(-1), `${product} ${version}`).toBe(lower);
    }
    expect(outline('python', 'up to Python 3.11').cycles?.[0]).toBe('3.11');
    for (const [product, version, cycle] of [
      ['python', '3.8.12 (minimum required by plugin is 3.8)', '3.8'],
      ['python', '3.11.4 (needs upgrade)', '3.11'],
      ['Ubuntu 22.04 minimal', undefined, '22.04'],
      ['Oracle Linux 9 minimal', undefined, '9'],
      ['PostgreSQL 14 supported', undefined, '14'],
      ['Python 3.12 (supported)', undefined, '3.12'],
      ['iPhone 12 mini', undefined, '12-mini'],
      ['iPhone 15 Pro Max', undefined, '15-pro-max'],
      ['Galaxy J7 Max', undefined, 'galaxy-j7-max'],
      ['openai-api-models', 'GPT-5.1-Codex-Max', 'gpt-5.1-codex-max'],
      ['Galaxy S21+', undefined, 'galaxy-s21+-5g'],
      ['ffmpeg', 'Works with HTML5', '0.6'],
    ] as const) {
      expect(outline(product, version), `${product} ${version ?? ''}`).toMatchObject({
        outcome: 'matched',
        cycle,
      });
    }
  });

  it.each<[string, string | undefined, string, string]>([
    ['python', 'This package requires Python 3.8 or later', 'python', '3.8'],
    ['python', 'Supports Python 3.8 or later', 'python', '3.8'],
    ['python', 'Supports Python >= 3.8', 'python', '3.8'],
    ['python', 'This package requires Python >= 3.8', 'python', '3.8'],
    ['python', 'Minimum version: 3.8', 'python', '3.8'],
    ['python', 'Minimum: 3.8', 'python', '3.8'],
    ['python', 'min: 3.8', 'python', '3.8'],
    ['python', 'min_version: 3.8', 'python', '3.8'],
    ['python', 'minimum_version: 3.8', 'python', '3.8'],
    ['python', 'minimum-version: 3.8', 'python', '3.8'],
    ['python', 'min version: 3.8', 'python', '3.8'],
    ['python', 'Minimum Python version: 3.8', 'python', '3.8'],
    ['python', 'Minimum Python: 3.8', 'python', '3.8'],
    ['python', 'min Python 3.8', 'python', '3.8'],
    ['python', 'min_python_version: 3.8', 'python', '3.8'],
    ['python', '3.8 minimum', 'python', '3.8'],
    ['python', '3.8 min', 'python', '3.8'],
    ['python', '3.8 minimum required', 'python', '3.8'],
    ['python', '3.8 or better', 'python', '3.8'],
    ['python', 'v3.8 or better', 'python', '3.8'],
    ['python', 'Python 3.8 or better required', 'python', '3.8'],
    ['python', 'Python 3.8 and better', 'python', '3.8'],
    ['python', '3.8 or later is supported', 'python', '3.8'],
    ['python', 'Compatible with Python 3.8 or later', 'python', '3.8'],
    ['python', 'Works with Python 3.8+', 'python', '3.8'],
    ['python', 'Tested with Python 3.8 or later', 'python', '3.8'],
    ['python', 'Must be Python 3.8 or newer', 'python', '3.8'],
    ['python', '$ cat req.txt\nSupports Python 3.8 or later', 'python', '3.8'],
    ['nodejs', 'needs Node.js 16 or later', 'nodejs', '16'],
    ['nodejs', 'Needs Node.js >= 18', 'nodejs', '18'],
    ['nodejs', 'This app requires Node.js 18+', 'nodejs', '18'],
    ['Python 3.8 minimum', undefined, 'python', '3.8'],
    ['Python 3.8 min', undefined, 'python', '3.8'],
    ['Python 3.8 or better', undefined, 'python', '3.8'],
    ['Python 3.8 and better', undefined, 'python', '3.8'],
    ['Python 3.8 or better required', undefined, 'python', '3.8'],
    ['Python 3.8 minimum required', undefined, 'python', '3.8'],
    ['Python 3.8 or later is supported', undefined, 'python', '3.8'],
    ['This package requires Python 3.8 or later', undefined, 'python', '3.8'],
    ['Supports Python 3.8 or later', undefined, 'python', '3.8'],
    ['Supports Python >= 3.8', undefined, 'python', '3.8'],
    ['Supports Python 3.8+', undefined, 'python', '3.8'],
    ['needs Node.js 16 or later', undefined, 'nodejs', '16'],
    ['Needs Node.js 16+', undefined, 'nodejs', '16'],
    ['Compatible with Python 3.8 or later', undefined, 'python', '3.8'],
    ['Works with Python 3.8+', undefined, 'python', '3.8'],
    ['Tested with Python 3.8 or later', undefined, 'python', '3.8'],
    ['Must be Python 3.8 or newer', undefined, 'python', '3.8'],
    ['This app requires Node.js 18+', undefined, 'nodejs', '18'],
    ['Python minimum version: 3.8', undefined, 'python', '3.8'],
    ['Minimum Python version: 3.8', undefined, 'python', '3.8'],
    ['Minimum Python: 3.8', undefined, 'python', '3.8'],
    ['min Python 3.8', undefined, 'python', '3.8'],
    ['minimum Python 3.8', undefined, 'python', '3.8'],
    ['at least Python 3.8', undefined, 'python', '3.8'],
  ])('reads spoken lower bound %s %j as a range from %s %s', (product, version, name, lower) => {
    const found = outline(product, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: name });
    expect(found.cycles?.at(-1)).toBe(lower);
    expect(found.installed).toBeUndefined();
    expect(resolveText(product, version)).toMatchObject({ isRange: true });
  });

  it.each<[string, string | undefined, string, string]>([
    ['python', 'Maximum version: 3.11', 'python', '3.11'],
    ['python', 'max version: 3.11', 'python', '3.11'],
    ['python', 'max_version: 3.11', 'python', '3.11'],
    ['python', 'maximum-version: 3.11', 'python', '3.11'],
    ['python', 'max Python 3.11', 'python', '3.11'],
    ['python', 'max_python_version: 3.11', 'python', '3.11'],
    ['python', '3.11 maximum', 'python', '3.11'],
    ['python', '3.11 or earlier only', 'python', '3.11'],
    ['Python 3.11 maximum', undefined, 'python', '3.11'],
    ['Python 3.11 or earlier only', undefined, 'python', '3.11'],
    ['up to Python 3.11', undefined, 'python', '3.11'],
    ['max Python 3.11', undefined, 'python', '3.11'],
    ['Maximum Python version: 3.11', undefined, 'python', '3.11'],
  ])('reads spoken upper bound %s %j as a range up to %s %s', (product, version, name, upper) => {
    const found = outline(product, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: name });
    expect(found.cycles?.[0]).toBe(upper);
    expect(found.installed).toBeUndefined();
    expect(resolveText(product, version)).toMatchObject({ isRange: true });
  });

  it.each<[string, string | undefined, string, string, boolean]>([
    ['python', 'Supports Python before 3.12', 'python', '3.12', false],
    ['python', 'Supports Python above 3.8', 'python', '3.8', false],
    ['python', 'Supports Python from 3.8', 'python', '3.8', true],
    ['python', 'Supports Python since 3.8', 'python', '3.8', true],
    ['python', 'Supports Python below 3.12', 'python', '3.12', false],
    ['python', 'Supports Python under 3.12', 'python', '3.12', false],
    ['python', 'Needs Python above 3.8', 'python', '3.8', false],
    ['python', 'This package requires Python before 3.12', 'python', '3.12', false],
    ['python', 'This package supports Python before 3.12', 'python', '3.12', false],
    ['python', 'This library works with Python from 3.8', 'python', '3.8', true],
    ['python', 'This package is compatible with Python under 3.12', 'python', '3.12', false],
    ['nodejs', 'Works with Node.js from 18', 'nodejs', '18', true],
    ['php', 'Compatible with PHP under 8.3', 'php', '8.3', false],
    ['Supports Python before 3.12', undefined, 'python', '3.12', false],
    ['Supports Python above 3.8', undefined, 'python', '3.8', false],
    ['Supports Python from 3.8', undefined, 'python', '3.8', true],
    ['Supports Python since 3.8', undefined, 'python', '3.8', true],
    ['Supports Python below 3.12', undefined, 'python', '3.12', false],
    ['Supports Python under 3.12', undefined, 'python', '3.12', false],
    ['Needs Python above 3.8', undefined, 'python', '3.8', false],
    ['This package requires Python before 3.12', undefined, 'python', '3.12', false],
    ['This package supports Python before 3.12', undefined, 'python', '3.12', false],
    ['This library works with Python from 3.8', undefined, 'python', '3.8', true],
    ['Works with Node.js from 18', undefined, 'nodejs', '18', true],
    ['Compatible with PHP under 8.3', undefined, 'php', '8.3', false],
  ])(
    'reads prose wrapper with bare preposition %s %j as a range',
    (product, version, name, bound, inclusive) => {
      const found = outline(product, version);
      expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product: name });
      expect(found.installed).toBeUndefined();
      expect(resolveText(product, version)).toMatchObject({ isRange: true });
      if (inclusive) expect(found.cycles).toContain(bound);
      else expect(found.cycles).not.toContain(bound);
    },
  );

  it('keeps non-range preposition and model negative controls intact', () => {
    expect(outline('ffmpeg', 'Works with HTML5')).toMatchObject({
      outcome: 'matched',
      cycle: '0.6',
    });
    expect(outline('Windows', 'laptop from 2019')).toMatchObject({
      outcome: 'cycle_not_found',
      elsewhere: 'windows-server',
    });
    expect(outline('openjdk-builds-from-oracle', '21')).toMatchObject({
      outcome: 'matched',
      product: 'openjdk-builds-from-oracle',
      cycle: '21',
    });
    expect(outline('iPhone 15 Pro Max')).toMatchObject({
      outcome: 'matched',
      product: 'iphone',
      cycle: '15-pro-max',
    });
    expect(outline('openai-api-models', 'GPT-5.1-Codex-Max')).toMatchObject({
      outcome: 'matched',
      cycle: 'gpt-5.1-codex-max',
    });
    expect(outline('Python 3.8.12 (built with gcc >= 7)')).toMatchObject({
      outcome: 'matched',
      product: 'python',
      cycle: '3.8',
      installed: '3.8.12',
    });
  });

  it('reads prose-wrapped bounded ranges and rejects unparsed wrappers or foreign min keys', () => {
    for (const [product, version] of [
      ['python', 'Supports Python 3.8 through 3.11'],
      ['Supports Python 3.8 through 3.11', undefined],
    ] as const) {
      expect(outline(product, version)).toEqual({
        outcome: 'ambiguous_cycle',
        product: 'python',
        cycles: ['3.11', '3.10', '3.9', '3.8'],
      });
    }
    for (const version of [
      'Only tested in CI with Python 3.8 or later',
      'Our widget wants Python 3.8 or better',
      'Legacy harness requires Python >= 3.8',
      'Python 3.8 or later (recommended)',
      'min_node_version: 18',
    ]) {
      expect(resolveText('python', version), version).toMatchObject({
        outcome: 'cycle_not_found',
        unreadableRequirement: true,
      });
    }
  });

  it.each([
    ['Python 3.8', '3.8.14 or later', '3.8'],
    ['Python 3.8.14 or later', '3.8', '3.8'],
    ['Python 3.8', '3.8.14 minimum', '3.8'],
    ['Python 3.8.14 minimum', '3.8', '3.8'],
    ['Python minimum 3.8.14', '3.8', '3.8'],
  ])(
    'preserves the exact field as installed beside a spoken range: %s | %s',
    (product, version, installed) => {
      expect(outline(product, version)).toMatchObject({
        outcome: 'matched',
        product: 'python',
        cycle: '3.8',
        installed,
      });
    },
  );
});

/**
 * @fileoverview Ownership of pasted output, dependency requirements and inventory records.
 * @module tests/services/resolver/inventory.test
 */

import { describe, expect, it } from 'vitest';
import { outline } from '../../helpers/resolution.js';

describe('versions beside other numbers', () => {
  it.each([
    ['python', '3.8.10+local', '3.8.10'],
    ['python', '3.8.10 (requires gcc 7 or later)', '3.8.10'],
    ['nodejs', 'user@host:/srv$ node -v\nv18.16.0', '18.16.0'],
    ['python', 'python@3.9.2', '3.9.2'],
    ['nodejs', 'v12.0.0\n-> v20.1.0\ndefault -> 12 (-> v12.0.0)', '20.1.0'],
    ['react', '"node_modules/react":{"version":"18.2.0","resolved":"file:abc"}', '18.2.0'],
  ])('preserves the exact version of %s in %s', (product, version, installed) => {
    expect(outline(product, version).installed).toBe(installed);
  });

  it('keeps a Debian alternative beginning with a digit open', () => {
    expect(outline('python', 'python3 | 7zip').outcome).toBe('version_needed');
  });
});

describe('requirements beside prose', () => {
  it.each(['3.10 or less required', '3.10 or fewer', 'less than or equal to 3.10'])(
    'keeps the upper bound of %s',
    (version) => {
      expect(outline('python', version).cycles?.[0]).toBe('3.10');
    },
  );

  it.each([
    ['greater than 3.10', '3.11'],
    ['less than 3.10', '3.9'],
  ])('excludes the strict endpoint of %s', (version, expected) => {
    const cycles = outline('python', version).cycles;
    expect(cycles).toContain(expected);
    expect(cycles).not.toContain('3.10');
  });

  it.each([
    ['python', '3.10 or greater required', '3.10'],
    ['python', 'greater than or equal to 3.10', '3.10'],
    ['PHP 7.4 or greater', '', '7.4'],
    ['MySQL 5.7 or greater required', '', '5.7'],
    ['python', 'Python 3.8 or later required', '3.8'],
    ['python', 'Requires Python 3.13 or later', '3.13'],
    ['python', 'Requires python3 >= 3.13', '3.13'],
    ['Requires python3 >= 3.13', '', '3.13'],
    ['Requires Python 3.13 or later', '', '3.13'],
    ['python', 'Requires python3 3.13 or later', '3.13'],
    ['nodejs', '18+ required', '18'],
    ['postgresql', 'at least 13 is required', '13'],
    ['PHP 8.4 or higher is required', '', '8.4'],
    ['MySQL 8.0 or newer needed', '', '8.0'],
    ['PostgreSQL at least 13 is required', '', '13'],
  ])('retains the lower bound of %s %s', (product, version, bound) => {
    const hit = outline(product, version);
    expect(hit.outcome).toBe('ambiguous_cycle');
    expect(hit.cycles?.at(-1)).toBe(bound);
  });

  it('recognizes an upper bound without treating it as installed', () => {
    expect(outline('python', '3.8 or earlier required').cycles?.[0]).toBe('3.8');
    expect(outline('Python 3.8 or later required', '3.12.1').installed).toBe('3.12.1');
    expect(outline('python', '3.8 or later required by a project').outcome).not.toBe('matched');
  });
});

describe('Maven coordinates', () => {
  const log = '<groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId>';
  const foreign =
    '<dependency><groupId>commons-io</groupId><artifactId>commons-io</artifactId><version>2.11.0</version></dependency>';
  const own = `<dependency>${log}<version>2.17.1</version></dependency>`;

  it.each([
    `<dependency>${log}</dependency>${foreign}`,
    `<dependency>${log}<!-- <version>2.11.0</version> --></dependency>`,
    `<dependency>${log}<exclusions><exclusion><version>2.11.0</version></exclusion></exclusions></dependency>`,
    own + own.replace('2.17.1', '2.11.0'),
    own.replace('2.17.1', '<nested>3</nested>2.17.1'),
  ])('does not borrow an unrelated version from %s', (xml) => {
    expect(outline('log4j', xml).outcome).toBe('cycle_not_found');
  });

  it.each(['<!-- split -->', '<?split?>', '<empty/>', '<extra>value</extra>'])(
    'does not accept a coordinate suffix after %s',
    (markup) => {
      for (const field of ['groupId', 'artifactId', 'version']) {
        const opening = `<${field}>`;
        const xml = own.replace(opening, `${opening}wrong${markup}`);
        expect(outline('log4j', xml).outcome, field).toBe('cycle_not_found');
      }
    },
  );

  it('ignores a comment between complete coordinate fields', () => {
    const xml = own.replace('<version>', '<!-- pinned --><version>');
    expect(outline('log4j', xml).installed).toBe('2.17.1');
  });

  it.each([own + foreign, foreign + own])('uses the exact patch from %s', (xml) => {
    expect(outline('log4j', xml).installed).toBe('2.17.1');
  });
});

describe('version labels and formulae', () => {
  it('keeps a formula separate from the installed patch and a lock path separate from Node', () => {
    expect(outline('mysql', 'mysql-client@5.7').installed).toBeUndefined();
    expect(
      outline('react', '"node_modules/other": {"version":"17.0.2"}').elsewhere,
    ).toBeUndefined();
  });
  it.each([
    ['postgresql', '"EngineVersion": "13.4"', '13'],
    ['kubernetes', '"gitVersion": "v1.25.9"', '1.25'],
    ['react', '"node_modules/react": { "version": "17.0.2" }', '17'],
    [
      'react',
      '{"packages":{"node_modules/other":{"version":"18.2.0"},"node_modules/react":{"version":"17.0.2"}}}',
      '17',
    ],
    ['nginx', 'tag: "1.18.0"', '1.18'],
    ['ubuntu', '"ansible_distribution_version": "20.04"', '20.04'],
    ['eclipse-temurin', 'installedVersion: 17.0.2', '17'],
    ['mongodb', 'mongodb-community@4.4', '4.4'],
    ['mysql', 'mysql-client@5.7', '5.7'],
  ])('reads the release of %s in %s', (product, version, cycle) => {
    expect(outline(product, version).cycle).toBe(cycle);
  });

  it.each([
    ['react', '"node_modules/other": { "version": "17.0.2" }'],
    ['react', '"node_modules/other": {"dependencies": {"react": "17.0.2"}}'],
    ['react', '"node_modules/react": {"name": "another", "version":"17.0.2"}'],
    ['react', '"not_node_modules/react": {"version":"17.0.2"}'],
    ['nginx', '"dependencies": {"tag": "1.18.0"}'],
    ['mongodb', 'mongodb@7.3.0'],
    ['redis', 'redis@5.0.1'],
    ['mongodb', 'mongodb-community@4.4.1'],
    ['django', '"django-extensions": "3.2.1"'],
  ])('rejects another package for %s in %s', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });
});

describe('command output and inventory records', () => {
  it.each([
    ['mysql', 'test> db.version()\n8.0.21'],
    ['nginx', 'mydb=> SHOW server_version;\n1.22.1'],
    ['nginx', 'mysql> select @@version;\n1.22.1'],
    ['python', 'user@host:~$ node -v\nv3.10.0'],
    ['nodejs', 'user@host:~$ python3 --version\n3.10.0'],
    ['nodejs', 'v14.1.0\n-> v18.1.0\n-> v22.1.0'],
    ['nodejs', 'v14.1.0\n-> system\ndefault -> v14.1.0'],
    ['python', 'v3.8.1\n-> v3.10.0'],
  ])('does not invent an installation of %s in %s', (product, version) => {
    expect(outline(product, version).outcome).not.toBe('matched');
  });

  it.each([
    ['nodejs', 'system\n-> v18.12.0', '18.12.0'],
    ['nodejs', 'default -> 14 (-> v14.0.0)\n-> v18.12.0', '18.12.0'],
    ['nodejs', '$ nvm ls\nsystem\n-> v18.12.0\nlts/* -> lts/krypton', '18.12.0'],
    ['nodejs', 'user@mac ~ % node -v\nv18.16.0', '18.16.0'],
    ['nodejs', 'user@host:~$ node -v\nv18.16.0', '18.16.0'],
    ['nodejs', 'user@10.0.0.1:~$ node -v\nv18.16.0', '18.16.0'],
    ['nodejs', '[ec2-user@ip-10-0-0-1 ~]$ node -v\nv18.16.0', '18.16.0'],
    ['python', 'root@host:~# python3 --version\nPython 3.8.10', '3.8.10'],
    ['mongodb', 'test> db.version()\n4.4.6', '4.4.6'],
    ['postgresql', 'mydb=> SHOW server_version;\n 13.4', '13.4'],
    [
      'postgresql',
      'mydb=> SHOW server_version;\n server_version\n----------------\n 13.4\n(1 row)',
      '13.4',
    ],
    [
      'mysql',
      'mysql> select @@version;\n+-------+\n| @@version |\n+-------+\n| 8.0.34 |\n+-------+',
      '8.0.34',
    ],
    ['nodejs', '->     v18.16.0', '18.16.0'],
    ['nodejs', ' v14.0.0\n-> v18.16.0\n v22.4', '18.16.0'],
    ['python', 'Name: Python\nVersion: 3.8.10', '3.8.10'],
    ['python', 'Host Name: web01\nVersion: 3.8.10', '3.8.10'],
    ['airflow', 'Name: Apache Airflow\nVersion: 2.7.0', '2.7.0'],
    ['nginx', 'Name: nginx\nVersion: 1.18.0\n\nName: redis\nVersion: 6.2.6', '1.18.0'],
    ['django', 'Name: Flask\nVersion: 2.0.1\n---\nName: Django\nVersion: 3.2.25', '3.2.25'],
  ])('selects the patch of %s in %s', (product, version, installed) => {
    expect(outline(product, version).installed).toBe(installed);
  });

  it('ignores unrelated numbers', () => {
    expect(outline('python', 'Metadata-Version: 2.1\nName: Python\nVersion: 3.8.10').outcome).toBe(
      'cycle_not_found',
    );
    expect(outline('nginx', 'Name: redis\nVersion: 1.18.0').outcome).toBe('cycle_not_found');
    expect(outline('nodejs', 'user@10.0.0.1:~$ node -v').installed).toBeUndefined();
    expect(outline('nodejs', '~ % node -v\n>=18.16.0').installed).toBeUndefined();
    expect(outline('nginx', 'Name: nginx\nVersion: 1.18.0\nVersion: 1.24.0').outcome).toBe(
      'cycle_not_found',
    );
  });
  it('keeps a second repository row from changing the first release', () => {
    const rows =
      'python3 | 3.8.2 | http://archive.com focal amd64 Packages\npython3 | 3.10 | http://archive.com jammy amd64 Packages';
    expect(outline('python', rows).cycle).toBe('3.8');
  });

  it.each([
    ['python', 'python3', '3.8.2-0ubuntu2', '3.8'],
    ['go', 'golang-go', '2:1.18~0ubuntu2', '1.18'],
    ['redis', 'redis-server', '5:6.0.16-1ubuntu1', '6.0'],
    ['mariadb', 'mariadb-server', '1:10.6.12-0ubuntu0.22.04.1', '10.6'],
    ['mariadb', 'mariadb-client', '1:10.6.12-0ubuntu0.22.04.1', '10.6'],
    ['nginx', 'nginx', '1.18.0-0ubuntu1', '1.18'],
  ])('reads the available release of %s from %s', (product, name, version, cycle) => {
    const row = `${name} | ${version} | http://archive.ubuntu.com/ubuntu focal/main amd64 Packages`;
    const hit = outline(product, row);
    expect(hit.cycle).toBe(cycle);
    expect(hit.installed).toBeUndefined();
    expect(outline('django', row).outcome).not.toBe('matched');
  });
});

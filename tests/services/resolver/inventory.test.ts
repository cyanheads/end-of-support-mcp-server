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

  it('pins existing Maven dependency scope and lone version behavior', () => {
    const withScope = `<dependency>${log}<version>2.17.1</version><scope>compile</scope></dependency>`;
    expect(outline('log4j', withScope)).toMatchObject({
      outcome: 'matched',
      cycle: '2',
      installed: '2.17.1',
    });
    expect(outline('log4j', '<version>2.17.1</version>')).toMatchObject({
      outcome: 'matched',
      cycle: '2',
      installed: '2.17.1',
    });
  });

  it.each([
    [
      'log4j',
      '<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>',
      '2',
      '2.17.1',
    ],
    [
      'log4j',
      '<groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>2.17.1</version>',
      '2',
      '2.17.1',
    ],
    [
      'log4j',
      '<groupId>org.apache.logging.log4j</groupId>\n<!-- pinned -->\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>\n<scope>compile</scope>',
      '2',
      '2.17.1',
    ],
    [
      'log4j',
      '$ cat pom-snippet.xml\n<groupId>org.apache.logging.log4j</groupId>\n<artifactId>log4j-core</artifactId>\n<version>2.17.1</version>',
      '2',
      '2.17.1',
    ],
    [
      'spring-boot',
      '<groupId>org.springframework.boot</groupId>\n<artifactId>spring-boot-starter-web</artifactId>\n<version>2.7.18</version>',
      '2.7',
      '2.7.18',
    ],
    [
      'tomcat',
      '<groupId>org.apache.tomcat.embed</groupId>\n<artifactId>tomcat-embed-core</artifactId>\n<version>9.0.80</version>',
      '9.0',
      '9.0.80',
    ],
  ])('matches bare Maven coordinates for %s in %j', (product, xml, cycle, installed) => {
    expect(outline(product, xml)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    '<groupId>commons-io</groupId>\n<artifactId>commons-io</artifactId>\n<version>2.11.0</version>',
    `${log}<groupId>commons-io</groupId><artifactId>commons-io</artifactId><version>2.11.0</version>`,
    `${log}<version>[2.16.0,2.18.0)</version>`,
    `${log}<version>\${log4j.version}</version>`,
    `${log}<!-- <version>2.17.1</version> -->`,
    `${log}<exclusions><exclusion><version>2.11.0</version></exclusion></exclusions>`,
    `${log}<version><nested>3</nested>2.17.1</version>`,
    `${log}<version>wrong<!-- split -->2.17.1</version>`,
    `${log}<version>wrong<?split?>2.17.1</version>`,
    `${log}<version>wrong<empty/>2.17.1</version>`,
    `${log}<version>wrong<extra>value</extra>2.17.1</version>`,
    '<groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core<version>2.17.1</version>',
    '<groupId>org.apache.logging.log4j</artifactId><version>2.17.1</version>',
  ])('rejects invalid or foreign bare Maven snippet %s', (xml) => {
    expect(outline('log4j', xml).outcome).toBe('cycle_not_found');
  });
});

describe('version labels and formulae', () => {
  it('pins existing multi-key JSON object matching and kubectl client/server JSON behavior', () => {
    expect(
      outline('elasticsearch', '{"name": "es", "version": {"number": "7.17.9"}}'),
    ).toMatchObject({ outcome: 'matched', cycle: '7', installed: '7.17.9' });
    expect(outline('postgresql', '{"engine": "postgres", "engine_version": "13.4"}')).toMatchObject(
      { outcome: 'matched', cycle: '13', installed: '13.4' },
    );
    expect(
      outline(
        'postgresql',
        '{"DBInstanceIdentifier": "db1", "Engine": "postgres", "EngineVersion": "13.4"}',
      ),
    ).toMatchObject({ outcome: 'matched', cycle: '13', installed: '13.4' });
  });

  it.each([
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/react":{"version":"17.0.2"}}}',
      '17',
      '17.0.2',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","version":"","license":""},"node_modules/react":{"version":"17.0.2","dev":false,"optional":false,"os":["darwin","linux"],"funding":[{"type":"opencollective","url":"https://example.com"}],"dependencies":{}}}}',
      '17',
      '17.0.2',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/a/node_modules/react":{"version":"17.0.2"}}}',
      '17',
      '17.0.2',
    ],
    [
      'angular',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"@angular/core":"^15.0.0"}},"node_modules/@angular/core":{"version":"15.2.0","os":["darwin","linux"],"cpu":["x64"],"engines":{"node":">=14.20.0"},"peerDependenciesMeta":{"rxjs":{"optional":true}}}}}',
      '15',
      '15.2.0',
    ],
    [
      'react',
      '$ cat package-lock.json\n{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/react":{"version":"17.0.2"}}}',
      '17',
      '17.0.2',
    ],
  ])('reads npm lockfile with root entry for %s in %j', (product, version, cycle, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}}}}',
    ],
    ['react', '{"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}}}}'],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app","dependencies":{"react":"^17.0.2"}},"node_modules/other":{"version":"17.0.2"}}}',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app"},"node_modules/other":{"version":"18.2.0","dependencies":{"react":"17.0.2"}}}}',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app"},"node_modules/react":{"name":"another","version":"17.0.2"}}}',
    ],
    [
      'react',
      '{"lockfileVersion":3,"packages":{"":{"name":"app"},"node_modules/react":{"version":"17.0.2"},"node_modules/a/node_modules/react":{"version":"18.2.0"}}}',
    ],
    [
      'react',
      '{"a":{"b":{"c":{"d":{"e":{"f":{"g":{"h":{"i":{"j":{"k":{"node_modules/react":{"version":"17.0.2"}}}}}}}}}}}}}',
    ],
  ])('rejects root-only, foreign, or conflicting npm lockfile for %s in %j', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it.each([
    ['postgresql', '"EngineVersion": "13.4"', '13', '13.4'],
    ['postgresql', "'EngineVersion': '13.4'", '13', '13.4'],
    ['postgresql', 'EngineVersion: 13.4', '13', '13.4'],
    ['postgresql', '"engine_version": "13.4"', '13', '13.4'],
    ['postgresql', "'engine_version': '13.4'", '13', '13.4'],
    ['postgresql', 'engine_version: 13.4', '13', '13.4'],
    ['postgresql', '"appVersion": "13.4"', '13', '13.4'],
    ['postgresql', "'appVersion': '13.4'", '13', '13.4'],
    ['postgresql', 'appVersion: 13.4', '13', '13.4'],
    ['postgresql', '"server_version": "13.4"', '13', '13.4'],
    ['postgresql', "'server_version': '13.4'", '13', '13.4'],
    ['postgresql', 'server_version: 13.4', '13', '13.4'],
    ['postgresql', '"database_version": "13.4"', '13', '13.4'],
    ['nodejs', '"runtimeVersion": "18.16.0"', '18', '18.16.0'],
    ['macos', '"ProductVersion": "14.2.1"', '14', '14.2.1'],
    ['macos', "'ProductVersion': '14.2.1'", '14', '14.2.1'],
    ['kubernetes', '"kubeletVersion": "v1.27.3"', '1.27', '1.27.3'],
    ['kubernetes', "'kubeletVersion': 'v1.27.3'", '1.27', '1.27.3'],
    ['kubernetes', 'kubeletVersion: v1.27.3', '1.27', '1.27.3'],
    ['elasticsearch', '"number" : "7.17.9"', '7', '7.17.9'],
    ['elasticsearch', "'number': '7.17.9'", '7', '7.17.9'],
    ['elasticsearch', 'number: 7.17.9', '7', '7.17.9'],
    ['elasticsearch', '"version": { "number": "7.17.9" }', '7', '7.17.9'],
    [
      'elasticsearch',
      '{"name": "es-node-1", "version": {"number": "7.17.9", "lucene_version": "8.11.1", "build_snapshot": false}}',
      '7',
      '7.17.9',
    ],
    [
      'elasticsearch',
      '$ curl -s localhost:9200\n{"name": "es", "version": {"number": "7.17.9"}}',
      '7',
      '7.17.9',
    ],
    [
      'amazon-rds-postgresql',
      '{"DBInstanceIdentifier": "db1", "Engine": "postgres", "EngineVersion": "13.4"}',
      '13',
      '13.4',
    ],
  ])('matches quote-invariant version label for %s in %j', (product, version, cycle, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    ['kubernetes', '{"kubeletVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['amazon-eks', '{"kubeletVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['google-kubernetes-engine', '{"kubeletVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['azure-kubernetes-service', '{"kubeletVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['alibaba-ack', '{"kubeletVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['amazon-eks', '"kubeletVersion": "v1.34.2"', '1.34', '1.34.2'],
    ['google-kubernetes-engine', 'kubeletVersion: v1.34.2', '1.34', '1.34.2'],
    ['azure-kubernetes-service', '{"kube_proxy_version": "v1.34.2"}', '1.34', '1.34.2'],
    ['alibaba-ack', '{"kubeVersion": "v1.34.2"}', '1.34', '1.34.2'],
    ['amazon-eks', '{"clientVersion":{"gitVersion":"v1.34.2"}}', '1.34', '1.34.2'],
    ['google-kubernetes-engine', '{"clientVersion":{"gitVersion":"v1.34.2"}}', '1.34', '1.34.2'],
  ])(
    'matches Kubernetes key aliases for managed cluster %s in %j',
    (product, version, cycle, installed) => {
      expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
    },
  );

  it.each([
    ['nginx', '{"kubeletVersion": "v1.28.0"}'],
    ['rancher', '{"kubeletVersion": "v2.14.0"}'],
    ['red-hat-openshift', '{"kubeletVersion": "v4.18.0"}'],
    ['rancher', '{"kube_proxy_version": "v2.14.0"}'],
    ['nginx', '{"clientVersion":{"gitVersion":"v1.28.0"}}'],
    ['rancher', '{"clientVersion":{"gitVersion":"v2.14.0"}}'],
  ])('rejects Kubernetes key aliases for non-cluster product %s in %j', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

  it.each([
    ['nginx', '"kubeletVersion": "v1.27.3"'],
    ['nginx', 'kubeletVersion: v1.27.3'],
    ['redis', '{"ioredis": "5.0.0"}'],
    ['redis', '"ioredis": "5.0.0-beta.1"'],
    ['redis', '{"dependencies": {"ioredis": "5.0.0-beta.1"}}'],
    ['django', '{"django-extensions": "3.2.1"}'],
    ['django', '"django-extensions": "3.2.1-rc1"'],
    ['django', '"flask": "2.0.1"'],
    ['django', '{"flask": "2.0.1"}'],
    ['react', '"@types/react": "18.0.0"'],
    ['react', '"lodash": "4.17.21"'],
    ['nodejs', '"react": "17.0.2"'],
    ['nodejs', '"python": "3.11"'],
    ['kubernetes', '"goVersion": "1.21.5"'],
    ['kubernetes', '"kustomizeVersion": "5.4.2"'],
    ['nginx', '"opensslVersion": "1.1.1k"'],
    ['nginx', 'opensslVersion: 1.1.1'],
    ['mongodb', '"clientVersion": "7.3.0"'],
    ['mongodb', '{"clientVersion": "7.3.0"}'],
    ['nginx', '"buildVersion": "1.0.0"'],
    ['docker-engine', '"apiVersion": "1.43"'],
    ['react', '"lockfileVersion": "3"'],
    ['python', '"Metadata-Version": "2.1"'],
    ['nginx', '{"name": "redis", "version": "1.18.0"}'],
    ['redis', '{"name": "ioredis", "version": "5.0.0"}'],
    ['postgresql', '{"engine": "mysql", "engine_version": "13.4"}'],
    ['elasticsearch', '{"name": "redis", "version": {"number": "7.17.9"}}'],
    ['postgresql', '{"engine_version": "13.4", "server_version": "14.2"}'],
  ])('rejects foreign or non-version key for %s in %j', (product, version) => {
    expect(outline(product, version).outcome).toBe('cycle_not_found');
  });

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

  it('pins current PowerShell table, MariaDB elsewhere, and apt subpackage guards', () => {
    const psTable =
      'PS C:\\> $PSVersionTable\nName                           Value\n----                           -----\nPSVersion                      5.1.19041.3570\nPSEdition                      Desktop\nCLRVersion                     4.0.30319.42000';
    expect(outline('powershell', psTable)).toMatchObject({
      outcome: 'matched',
      product: 'windows-powershell',
      cycle: '5.1',
      installed: '5.1.19041.3570',
    });
    expect(
      outline('mysql', '$ mysql --version\nmysql  Ver 15.1 Distrib 10.6.16-MariaDB'),
    ).toMatchObject({ outcome: 'cycle_not_found', elsewhere: 'mariadb' });
    expect(outline('django', 'Name: Flask\nVersion: 3.2.25').outcome).toBe('cycle_not_found');
    expect(outline('nodejs', 'user@10.0.0.1:~$ node -v').outcome).toBe('version_needed');
    // Plausible versions matching each product's own cycle so subpackages are excluded by ownership, not version miss.
    for (const [product, pkg, ver] of [
      ['python', 'python3-pip', '3.10.12-1ubuntu1'],
      ['python', 'python3.10-venv', '3.10.12-1~22.04.3'],
      ['postgresql', 'postgresql-client-common', '13.4-1.pgdg20.04+1'],
      ['postgresql', 'postgresql-13-postgis-3', '13.4-1.pgdg20.04+1'],
      ['php', 'php-mysql', '7.4.3-4ubuntu2.19'],
      ['apache-http-server', 'apache2-utils', '2.4.41-4ubuntu3.14'],
    ] as const) {
      const row = `${pkg} | ${ver} | http://archive.ubuntu.com/ubuntu focal/main amd64 Packages`;
      expect(outline(product, row).outcome, `${product} ${pkg}`).toBe('cycle_not_found');
    }
  });

  it.each([
    [
      'openssl',
      'user@host:~$ openssl version\nOpenSSL 1.1.1k  25 Mar 2021',
      'openssl',
      '1.1.1',
      '1.1.1k',
    ],
    ['go', 'user@host:~$ go version\ngo version go1.21.5 linux/amd64', 'go', '1.21', '1.21.5'],
    [
      'ubuntu',
      'user@host:~$ cat /etc/os-release\nNAME="Ubuntu"\nVERSION_ID="20.04"',
      'ubuntu',
      '20.04',
      '20.4',
    ],
    [
      'java',
      '$ java --version\nopenjdk 17.0.9 2023-10-17\nOpenJDK Runtime Environment Temurin-17.0.9+9 (build 17.0.9+9)',
      'eclipse-temurin',
      '17',
      '17.0.9',
    ],
    [
      'java',
      'user@host:~$ java -version\nopenjdk version "17.0.9" 2023-10-17\nOpenJDK Runtime Environment Temurin-17.0.9+9 (build 17.0.9+9)',
      'eclipse-temurin',
      '17',
      '17.0.9',
    ],
    ['gradle', '$ gradle -v\n\n-----\nGradle 7.4.2\n-----', 'gradle', '7', '7.4.2'],
    [
      'mariadb',
      '$ mysql --version\nmysql  Ver 15.1 Distrib 10.6.16-MariaDB',
      'mariadb',
      '10.6',
      '10.6.16',
    ],
    [
      'mssqlserver',
      '1> select @@version\n2> go\nMicrosoft SQL Server 2019 (RTM-CU18) - 15.0.4261.1 (X64)',
      'mssqlserver',
      '15.0',
      '15.0.4261.1',
    ],
    ['Python 3', '$ python3 --version\nPython 3.8.10', 'python', '3.8', '3.8.10'],
    ['Node.js 18', '$ node -v\nv18.16.0', 'nodejs', '18', '18.16.0'],
    ['PostgreSQL 13', 'mydb=> SHOW server_version;\n 13.4', 'postgresql', '13', '13.4'],
    [
      'Windows PowerShell 5.1',
      'PS C:\\> $PSVersionTable\nName Value\n---- -----\nPSVersion 5.1.19041.3570\nPSEdition Desktop',
      'windows-powershell',
      '5.1',
      '5.1.19041.3570',
    ],
    [
      'macos',
      'user@mac ~ % sw_vers\nProductName:\t\tmacOS\nProductVersion:\t\t13.4\nBuildVersion:\t\t22F66',
      'macos',
      '13',
      '13.4',
    ],
    [
      'kubernetes',
      'user@host:~$ kubectl version\nClient Version: v1.31.0\nServer Version: v1.28.3',
      'kubernetes',
      '1.28',
      '1.28.3',
    ],
    [
      'amazon-eks',
      'user@host:~$ kubectl version\nClient Version: v1.31.0\nServer Version: v1.28.3-eks-3025e55',
      'amazon-eks',
      '1.28',
      '1.28.3',
    ],
    [
      'postgresql',
      'user@host:~$ psql -c "SELECT version();"\n                                                 version\n----------------------------------------------------------------------------------------------------------\n PostgreSQL 14.12 on x86_64-pc-linux-gnu, compiled by gcc (Debian 12.2.0-14) 12.2.0, 64-bit\n(1 row)',
      'postgresql',
      '14',
      '14.12',
    ],
    [
      'django',
      'user@host:~$ python -c "import django; print(django.get_version())"\n4.2.7',
      'django',
      '4.2',
      '4.2.7',
    ],
    ['nodejs', 'C:\\> node -v\nv18.16.0', 'nodejs', '18', '18.16.0'],
    ['dotnet', 'PS C:\\> dotnet --version\n8.0.100', 'dotnet', '8', '8.0.100'],
    [
      'ansible-core',
      '$ ansible --version\nansible [core 2.16.4]',
      'ansible-core',
      '2.16',
      '2.16.4',
    ],
    ['argo-workflows', '$ argo version\nargo: v3.5.4', 'argo-workflows', '3.5', '3.5.4'],
    [
      'liquibase-secure',
      '$ liquibase --version\nLiquibase Version: 5.0.3',
      'liquibase-secure',
      '5.0',
      '5.0.3',
    ],
    [
      'react',
      'user@host:~$ npm ls react\nshop@1.0.0 /srv/shop\n└── react@17.0.2',
      'react',
      '17',
      '17.0.2',
    ],
  ])(
    'reads full output under prompt for %s in %j',
    (product, version, expectedProduct, cycle, installed) => {
      expect(outline(product, version)).toMatchObject({
        outcome: 'matched',
        product: expectedProduct,
        cycle,
        installed,
      });
    },
  );

  it('keeps prompt-only lines open and ranges below prompts as ranges', () => {
    expect(outline('openssl', 'user@10.0.0.1:~$ openssl version')).toMatchObject({
      outcome: 'version_needed',
      product: 'openssl',
    });
    const req = outline('python', '$ cat req.txt\npython>=3.8');
    expect(req.outcome).toBe('ambiguous_cycle');
    expect(req.cycles?.at(-1)).toBe('3.8');
    expect(req.installed).toBeUndefined();
  });

  it.each([
    ['firefox', 'Name: Mozilla Firefox (x64 en-US)\nVersion: 115.0.2', '115', '115.0.2'],
    [
      'mssqlserver',
      'Name: Microsoft SQL Server 2019 (64-bit)\nVersion: 15.0.2000.5',
      '15.0',
      '15.0.2000.5',
    ],
    ['postgresql', 'Name: PostgreSQL 13\nVersion: 13.4', '13', '13.4'],
    ['tomcat', 'Name: tomcat9\nVersion: 9.0.31', '9.0', '9.0.31'],
    ['apache-http-server', 'Name: apache2\nVersion: 2.4.41', '2.4', '2.4.41'],
    ['dotnet', 'Name: Microsoft .NET Runtime - 8.0.1 (x64)\nVersion: 8.0.1', '8', '8.0.1'],
    [
      'eclipse-temurin',
      'Name: Eclipse Temurin JDK with Hotspot 17.0.9+9 (x64)\nVersion: 17.0.9+9',
      '17',
      '17.0.9',
    ],
    ['python', 'Name: Python 3.11.5 (64-bit)\nVersion: 3.11.5150.0', '3.11', '3.11.5150.0'],
    [
      'firefox',
      'Name: Mozilla Firefox (x64 en-US)\nVersion: 115.0.2\n\nName: Redis\nVersion: 7.0.12',
      '115',
      '115.0.2',
    ],
    [
      'postgresql',
      'Name: PostgreSQL 13\nVersion: 13.4\n---\nName: Redis\nVersion: 7.0.12',
      '13',
      '13.4',
    ],
    [
      'Python 3.8',
      'Name: Python 3.8.10 (64-bit)\nVersion: 3.8.10\n\nName: Redis\nVersion: 7.0.12',
      '3.8',
      '3.8.10',
    ],
    [
      'firefox',
      'PS C:\\> Get-Package Firefox\nName: Mozilla Firefox (x64 en-US)\nVersion: 115.0.2',
      '115',
      '115.0.2',
    ],
  ])(
    'matches display and package Name/Version rows for %s in %j',
    (product, version, cycle, installed) => {
      expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
    },
  );

  it.each([
    ['nginx', 'Name: nginx\nVersion: 1:1.24.0-1', '1.24', '1.24.0'],
    ['nginx', 'Name: nginx Version: 1:1.24.0-1', '1.24', '1.24.0'],
    ['mariadb', 'Name: mariadb-server\nVersion: 1:10.11.6-0+deb12u1', '10.11', '10.11.6'],
    ['postgresql', 'Name: PostgreSQL 13\nVersion: 1:13.4-1', '13', '13.4'],
    ['postgresql', 'Name: postgresql\nVersion: 1:14-1', '14', '14'],
    [
      'django',
      'Name: Django Version: 3.2.25 Home-page: https://djangoproject.com',
      '3.2',
      '3.2.25',
    ],
  ])(
    'reads owned Name/Version rows with Debian epochs or URLs for %s in %j',
    (product, version, cycle, installed) => {
      expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
    },
  );

  it.each([
    ['nginx', 'Name: redis\nVersion: 1:1.24.0-1'],
    ['nginx', 'Name: redis Version: 1:1.24.0-1'],
    ['django', 'Name: flask\nVersion: 1:5.2.1-1'],
    ['postgresql', 'Name: PostgreSQL 14\nVersion: 1:13.4-1'],
    ['python', 'Metadata-Version: 2.1\nName: Python\nVersion: 1:3.11.4'],
    ['python', 'Metadata-Version: 2.1\nName: Python\nVersion:'],
    ['python', 'Metadata-Version: 2.1\nName: Python'],
    ['django', 'Metadata-Version: 2.1\nName: Django\nVersion:'],
    ['nginx', 'Name: redis\nVersion:'],
  ])(
    'rejects foreign, conflicting, or non-PyPI Name/Version rows with epochs or missing values for %s in %j',
    (product, version) => {
      expect(outline(product, version).outcome).toBe('cycle_not_found');
    },
  );

  it.each([
    ['nodejs', 'root@srv-01:~ # node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
    [
      'postgresql',
      'root@db01:~ # psql --version\npsql (PostgreSQL) 16.4',
      'postgresql',
      '16',
      '16.4',
    ],
    ['nodejs', 'alice@mac ~/proj (main) % node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
    ['nodejs', 'alice@mac:~/proj (main)$ node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
    ['nodejs', '~/proj (main) % node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
    ['nodejs', 'root@srv-01:~/proj (main) # node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
    ['nodejs', '(venv) alice@mac ~/proj (feat/1) % node -v\nv20.11.1', 'nodejs', '20', '20.11.1'],
  ])(
    'strips spaced root and git-branch shell prompts for %s in %j',
    (product, version, expectedProduct, cycle, installed) => {
      expect(outline(product, version)).toMatchObject({
        outcome: 'matched',
        product: expectedProduct,
        cycle,
        installed,
      });
    },
  );

  it('keeps prompt-only spaced/branch lines and ranges untouched', () => {
    expect(outline('nodejs', 'root@srv-01:~ # node -v')).toMatchObject({
      outcome: 'version_needed',
      product: 'nodejs',
    });
    expect(outline('nodejs', 'alice@mac ~/proj (main) % node -v')).toMatchObject({
      outcome: 'version_needed',
      product: 'nodejs',
    });
    expect(outline('nodejs', '~18.16.0')).toMatchObject({ outcome: 'matched', cycle: '18' });
    expect(outline('nodejs', '^18.16.0')).toMatchObject({ outcome: 'matched', cycle: '18' });
    expect(outline('mysql', 'mysql>8.0.34').outcome).toBe('ambiguous_cycle');
  });

  it.each([
    [
      'mysql',
      'mysql> SELECT VERSION();\n+--------+\n| VERSION() |\n+--------+\n| 8.0.34 |\n+--------+',
      '8.0',
      '8.0.34',
    ],
    [
      'mariadb',
      'MariaDB [test]> SELECT VERSION();\n+------------------+\n| VERSION()        |\n+------------------+\n| 10.11.9-MariaDB  |\n+------------------+',
      '10.11',
      '10.11.9',
    ],
    [
      'amazon-rds-mariadb',
      'MariaDB [prod]> SELECT VERSION();\n10.11.9-MariaDB',
      '10.11',
      '10.11.9',
    ],
    ['amazon-rds-mysql', 'mysql> SELECT VERSION();\n8.4.8', '8.4.8', '8.4.8'],
    ['azure-database-for-mysql', 'mysql> SELECT VERSION();\n8.0.34', '8.0', '8.0.34'],
    ['postgresql', 'mydb=> SELECT version();\nPostgreSQL 16.4', '16', '16.4'],
    ['postgresql', 'postgres=# SELECT version();\n16.4', '16', '16.4'],
    ['amazon-rds-postgresql', 'mydb=> SELECT version();\n16.4', '16', '16.4'],
    ['amazon-aurora-postgresql', 'postgres=# SELECT version();\n16.4', '16', '16.4'],
    ['azure-database-for-postgresql', 'mydb=> SELECT version();\n16.4', '16', '16.4'],
    ['heroku-postgres', 'mydb=> SELECT version();\n16.4', '16', '16.4'],
    [
      'cockroachdb',
      'root@:26257/defaultdb> SELECT version();\nCockroachDB CCL v25.4.1',
      '25.4',
      '25.4.1',
    ],
    ['clickhouse', '> SELECT version();\n26.11.1', '26.11', '26.11.1'],
    ['duckdb', '> SELECT version();\nv1.5.0', '1.5', '1.5.0'],
    ['vitess', 'mysql> SELECT VERSION();\n24.0.0', '24', '24.0.0'],
    [
      'oracle-database',
      'SQL> SELECT BANNER_FULL FROM V$VERSION;\nBANNER_FULL\n-----------\nOracle Database 19c Enterprise Edition Release 19.0.0.0.0',
      '19',
      '19.0.0.0.0',
    ],
    [
      'oracle-database',
      'SQL> SELECT BANNER FROM V$VERSION;\nBANNER\n------\nOracle Database 19c Enterprise Edition Release 19.0.0.0.0',
      '19',
      '19.0.0.0.0',
    ],
    ['sqlite', 'sqlite> SELECT sqlite_version();\n3.45.1', '3', '3.45.1'],
    [
      'mysql',
      "mysql> SHOW VARIABLES LIKE 'version';\n+---------------+--------+\n| Variable_name | Value  |\n+---------------+--------+\n| version       | 8.0.34 |\n+---------------+--------+",
      '8.0',
      '8.0.34',
    ],
  ])('matches owned SQL version queries for %s in %j', (product, version, cycle, installed) => {
    expect(outline(product, version)).toMatchObject({ outcome: 'matched', cycle, installed });
  });

  it.each([
    [
      'nginx',
      'mysql> SELECT VERSION();\n+--------+\n| VERSION() |\n+--------+\n| 1.24.0 |\n+--------+',
    ],
    ['nginx', 'mydb=> SELECT version();\n1.24.0'],
    ['nginx', 'postgres=# SELECT version();\n1.24.0'],
    ['nginx', 'MariaDB [test]> SELECT VERSION();\n1.24.0'],
    ['nginx', '> SELECT VERSION();\n1.24.0'],
    ['postgresql', 'mysql> SELECT VERSION();\n16.4'],
    ['mysql', 'mydb=> SELECT version();\n8.0.34'],
    ['mysql', 'MariaDB [test]> SELECT VERSION();\n8.0.34'],
    ['nginx', 'SQL> SELECT BANNER_FULL FROM V$VERSION;\n1.24.0'],
    ['nginx', 'SQL> SELECT BANNER FROM V$VERSION;\n1.24.0'],
    ['nginx', 'sqlite> SELECT sqlite_version();\n1.24.0'],
    ['nginx', "mysql> SHOW VARIABLES LIKE 'version';\n1.24.0"],
    ['postgresql', "mysql> SHOW VARIABLES LIKE 'version';\n16.4"],
  ])('rejects foreign SQL version queries for %s in %j', (product, version) => {
    expect(outline(product, version).outcome).not.toBe('matched');
  });

  it('does not silently match when Name: conflicts with Version: or Version: is invalid', () => {
    expect(outline('postgresql', 'Name: PostgreSQL 14\nVersion: 13.4').outcome).toBe(
      'cycle_not_found',
    );
    expect(
      outline('mssqlserver', 'Name: Microsoft SQL Server 2019 (64-bit)\nVersion: 16.0.1000.6')
        .outcome,
    ).toBe('cycle_not_found');
    expect(outline('tomcat', 'Name: tomcat9\nVersion: 10.1.0').outcome).toBe('cycle_not_found');
    expect(outline('postgresql', 'Name: PostgreSQL 14\nVersion: bogus').outcome).toBe(
      'cycle_not_found',
    );
  });

  it.each([
    [
      'postgresql',
      'postgresql-13',
      '13.4-1.pgdg20.04+1',
      'http://apt.postgresql.org/pub/repos/apt focal-pgdg/main amd64 Packages',
      '13',
    ],
    [
      'php',
      'php7.4',
      '7.4.3-4ubuntu2.19',
      'http://archive.ubuntu.com/ubuntu focal-updates/main amd64 Packages',
      '7.4',
    ],
    [
      'apache-http-server',
      'apache2',
      '2.4.41-4ubuntu3.14',
      'http://archive.ubuntu.com/ubuntu focal-updates/main amd64 Packages',
      '2.4',
    ],
    [
      'tomcat',
      'tomcat9',
      '9.0.31-1ubuntu0.4',
      'http://archive.ubuntu.com/ubuntu focal-updates/main amd64 Packages',
      '9.0',
    ],
    [
      'mariadb',
      'mariadb-server-10.6',
      '1:10.6.12-0ubuntu0.22.04.1',
      'http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages',
      '10.6',
    ],
    [
      'mariadb',
      'mariadb-client-10.6',
      '1:10.6.12-0ubuntu0.22.04.1',
      'http://archive.ubuntu.com/ubuntu jammy-updates/universe amd64 Packages',
      '10.6',
    ],
    [
      'ruby',
      'ruby3.0',
      '3.0.2-7ubuntu2.5',
      'http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages',
      '3.0',
    ],
  ])(
    'reads versioned Debian package %s (%s) from apt-cache madison without installed patch',
    (product, pkg, ver, repo, cycle) => {
      const row = `${pkg} | ${ver} | ${repo}`;
      for (const version of [row, `user@host:~$ apt-cache madison ${pkg}\n${row}`]) {
        const hit = outline(product, version);
        expect(hit, version).toMatchObject({ outcome: 'matched', product, cycle });
        expect(hit.installed, version).toBeUndefined();
      }
      expect(outline('django', row).outcome).toBe('cycle_not_found');
    },
  );
});

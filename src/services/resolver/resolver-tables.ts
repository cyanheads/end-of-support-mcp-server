/**
 * @fileoverview Names, identifiers, and word lists the source does not carry. An entry is added only
 * when the mapping is certain, since a wrong match is worse than a miss.
 * @module services/resolver/resolver-tables
 */

/** Names people use that the source lacks, by product. A name the source has always wins. */
export const PRODUCT_ALIASES: ReadonlyMap<string, readonly string[]> = new Map([
  ['amazon-linux', ['amzn', 'aws linux']],
  ['amazon-aurora-mysql', ['aurora mysql']],
  ['amazon-aurora-postgresql', ['aurora postgresql', 'aurora postgres']],
  ['amazon-elasticache-redis', ['elasticache redis', 'elasticache redis oss']],
  ['amazon-glue', ['aws glue']],
  ['amazon-rds-mariadb', ['rds mariadb']],
  ['amazon-rds-mysql', ['rds mysql']],
  ['amazon-rds-postgresql', ['rds postgresql', 'rds postgres']],
  ['artifactory', ['jfrog artifactory']],
  ['aws-lambda', ['lambda']],
  ['big-ip', ['f5 big ip']],
  ['bind-9', ['bind', 'isc bind', 'isc bind 9']],
  ['dependency-track', ['owasp dependency track']],
  ['docker-engine', ['docker', 'docker ce']],
  ['dotnet', ['.net core', 'asp.net core', 'dot net']],
  ['eclipse-temurin', ['adoptium temurin']],
  ['erlang', ['erlang/otp']],
  ['fortios', ['fortigate fortios']],
  ['ibm-db2', ['db2']],
  // Packages of the kernel, whose name goes on with its version: `linux-image-5.15.0-91-generic`.
  [
    'linux',
    [
      'kernel',
      'linux headers',
      'linux image',
      'linux image unsigned',
      'linux modules',
      'linux modules extra',
      'vmlinuz',
    ],
  ],
  ['macos', ['os x', 'mac os', 'mac os x']],
  ['mssqlserver', ['sql server', 'ms sql', 'ms sql server']],
  ['mulesoft-runtime', ['mule', 'mule esb']],
  [
    'nexus',
    [
      'nexus repository manager',
      'sonatype nexus',
      'sonatype nexus repository',
      'sonatype nexus repository manager',
    ],
  ],
  [
    'nvidia',
    [
      'nvidia display driver',
      'nvidia gpu display driver',
      'nvidia gpu driver',
      'nvidia graphics driver',
    ],
  ],
  ['openai-api-models', ['openai']],
  ['opensuse', ['opensuse leap']],
  ['oracle-database', ['oracle db']],
  ['oracle-jdk', ['oracle java se']],
  ['pangp', ['globalprotect']],
  ['panos', ['pan os']],
  ['proxmox-ve', ['proxmox virtual environment']],
  ['red-hat-openshift', ['openshift container platform', 'red hat openshift container platform']],
  ['rhel', ['ubi', 'universal base image', 'red hat universal base image']],
  // MikroTik's switch system has a name of its own, SwOS.
  ['routeros', ['mikrotik']],
  ['rust', ['rustc']],
  ['sles', ['suse linux enterprise']],
  ['suse-linux-micro', ['sle micro', 'suse linux enterprise micro']],
  ['truenas', ['truenas scale']],
  ['ubuntu', ['canonical ubuntu']],
  ['windows', ['win']],
  ['windows-server', ['windows nt server']],
]);

/**
 * Installed-program display names that map to a product only as a full phrase. Kept out of
 * `terms.nameWords` so words like `windows` or `runtime` do not pull `.NET` into a Windows search.
 */
export const PROGRAM_ALIASES: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'dotnet',
    [
      '.net core runtime',
      '.net core sdk',
      '.net host',
      '.net host fx resolver',
      '.net runtime',
      '.net sdk',
      'asp.net core runtime',
      'windows desktop runtime',
    ],
  ],
  [
    'eclipse-temurin',
    [
      'eclipse temurin jdk with hotspot',
      'eclipse temurin jre with hotspot',
      'temurin jdk',
      'temurin jdk with hotspot',
      'temurin jre',
      'temurin jre with hotspot',
    ],
  ],
]);

/** Words that name a Microsoft product only beside a year it has: `SQL 2019`, `Server 2022`. */
export const YEAR_NAMES: ReadonlyMap<string, string> = new Map([
  ['microsoft server', 'windows-server'],
  ['microsoft sql', 'mssqlserver'],
  ['server', 'windows-server'],
  ['sql', 'mssqlserver'],
]);

/** Short names of cycles, by product. `Exchange SE` is the Subscription Edition. */
export const CYCLE_ALIASES: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map([
  ['msexchange', new Map([['se', 'subscription']])],
  ['sharepoint', new Map([['se', 'subscription']])],
]);

/** Names of the Java group. The group is every product tagged {@link JAVA_TAG}. */
export const JAVA_GROUP_NAMES: readonly string[] = [
  'java',
  'jdk',
  'jre',
  'openjdk',
  'java se',
  'java jdk',
  'java jre',
  'openjdk jdk',
  'openjdk jre',
];

/** Tag the source puts on every Java distribution. */
export const JAVA_TAG = 'java-distribution';

/** Tag the source puts on every Linux distribution. */
export const LINUX_TAG = 'linux-distribution';

/** Other names that cover several products. */
export const PRODUCT_GROUPS: ReadonlyMap<string, readonly string[]> = new Map([
  ['vsphere', ['esxi', 'vcenter']],
  ['vmware vsphere', ['esxi', 'vcenter']],
]);

/** Words that follow a Java name without naming a vendor. */
export const JAVA_WORDS: ReadonlySet<string> = new Set([
  'development',
  'environment',
  'kit',
  'runtime',
  'se',
]);

/** What each vendor's `java -version` output prints in the runtime line. */
export const JAVA_VENDOR_MARKERS: readonly (readonly [pattern: RegExp, product: string])[] = [
  [/\btemurin\b/i, 'eclipse-temurin'],
  [/\bcorretto\b/i, 'amazon-corretto'],
  [/\bzulu/i, 'azul-zulu'],
  [/\bmicrosoft-\d/i, 'microsoft-build-of-openjdk'],
  [/\bred_hat-\d/i, 'redhat-build-of-openjdk'],
  [/\bsapmachine\b/i, 'sapmachine'],
  [/\bsemeru\b/i, 'ibm-semeru-runtime'],
  [/\bdragonwell\b/i, 'alibaba-dragonwell'],
  [/\bliberica\b/i, 'bellsoft-liberica'],
  [/\bmandrel\b/i, 'mandrel'],
  [/\bgraalvm ce\b/i, 'graalvm-ce'],
  [/\boracle graalvm\b/i, 'oracle-graalvm'],
];

/**
 * Oracle JDK's runtime line, which carries no vendor name. IBM's SDK prints the same words with a
 * build of its own (`8.0.8.0 - pxa6480sr8`), so the build has to be a Java version.
 */
export const ORACLE_JDK_RUNTIME =
  /\bjava\(tm\) se runtime environment \(build (?:1\.[5-8]|9|[1-9]\d)[\d._]*[-+]/i;

/**
 * A release of Oracle Database under the vendor's name alone: `oracle 19c`, `oracle 11g r2`. Nothing
 * else of Oracle's in the source puts a letter behind the number, but Application Server 10g and
 * WebLogic 12c do, so every other word has to be the database's. Expects contracted text.
 */
export const ORACLE_DATABASE =
  /^oracle \d{1,2}(?:ai|c|g|i)(?: (?:database|db|edition|ee|enterprise|express|r\d|se2?|standard|xe|\d+(?:\.\d+)+))*$/;

/** Spellings of a vendor tag. A tag without an entry is spelled with spaces for hyphens. */
export const VENDOR_SPELLINGS: ReadonlyMap<string, readonly string[]> = new Map([
  ['amazon', ['amazon', 'aws']],
  ['palo-alto-networks', ['palo alto networks', 'palo alto']],
  ['red-hat', ['red hat', 'redhat']],
]);

/**
 * What is left of some labels without the vendor (`Veeam ONE`, `Apple Watch`, `NVIDIA Driver`). On its
 * own each is a common noun that other products share, so it names nothing.
 */
export const GENERIC_NAMES: ReadonlySet<string> = new Set([
  'aos',
  'backup server',
  'database',
  'datacenter manager',
  'driver',
  'files',
  'firewall',
  'firmware',
  'glue',
  'gpus',
  'http server',
  'mail gateway',
  'management center',
  'mobility',
  'one',
  'runner',
  've',
  'watch',
]);

/**
 * Packages the source lacks whose versions are the product's own, by product. Listed one by one:
 * sibling packages often have a version line of their own, as `@angular/fire` does.
 */
export const PURL_PACKAGES: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'angular',
    [
      'pkg:npm/@angular/common',
      'pkg:npm/@angular/compiler',
      'pkg:npm/@angular/compiler-cli',
      'pkg:npm/@angular/forms',
      'pkg:npm/@angular/router',
      'pkg:npm/@angular/animations',
      'pkg:npm/@angular/platform-browser',
      'pkg:npm/@angular/platform-browser-dynamic',
    ],
  ],
  ['ansible-core', ['pkg:pypi/ansible-core']],
  ['apache-camel', ['pkg:maven/org.apache.camel/camel-core']],
  ['apache-cassandra', ['pkg:maven/org.apache.cassandra/cassandra-all']],
  ['apache-hadoop', ['pkg:maven/org.apache.hadoop/hadoop-common']],
  // The number behind the underscore is the release of Scala the package is built for.
  [
    'apache-kafka',
    [
      'pkg:maven/org.apache.kafka/kafka-clients',
      'pkg:maven/org.apache.kafka/kafka_2.12',
      'pkg:maven/org.apache.kafka/kafka_2.13',
    ],
  ],
  ['apache-lucene', ['pkg:maven/org.apache.lucene/lucene-core']],
  [
    'apache-spark',
    ['pkg:maven/org.apache.spark/spark-core_2.12', 'pkg:maven/org.apache.spark/spark-core_2.13'],
  ],
  [
    'dotnet',
    [
      'pkg:nuget/Microsoft.AspNetCore.App.Ref',
      'pkg:nuget/Microsoft.EntityFrameworkCore',
      'pkg:nuget/Microsoft.NETCore.App.Ref',
    ],
  ],
  ['electron', ['pkg:npm/electron']],
  ['go', ['pkg:golang/stdlib', 'pkg:deb/debian/golang-go']],
  ['jekyll', ['pkg:gem/jekyll']],
  ['laravel', ['pkg:composer/illuminate/support']],
  ['log4j', ['pkg:maven/org.apache.logging.log4j/log4j-api']],
  ['nodejs', ['pkg:npm/node']],
  ['plone', ['pkg:pypi/plone', 'pkg:pypi/Products.CMFPlone']],
  ['puppet', ['pkg:gem/puppet']],
  ['quarkus-framework', ['pkg:maven/io.quarkus/quarkus-core']],
  [
    'rails',
    [
      'pkg:gem/activerecord',
      'pkg:gem/actionpack',
      'pkg:gem/activesupport',
      'pkg:gem/railties',
      'pkg:gem/actionview',
      'pkg:gem/activemodel',
      'pkg:gem/activejob',
      'pkg:gem/actionmailer',
    ],
  ],
  ['react', ['pkg:npm/react-dom']],
  ['shopware', ['pkg:composer/shopware/core']],
  ['solr', ['pkg:maven/org.apache.solr/solr-core']],
  ['spring-framework', ['pkg:maven/org.springframework/spring-webflux']],
  [
    'symfony',
    [
      'pkg:composer/symfony/symfony',
      'pkg:composer/symfony/http-kernel',
      'pkg:composer/symfony/framework-bundle',
      'pkg:composer/symfony/console',
      'pkg:composer/symfony/http-foundation',
      'pkg:composer/symfony/routing',
      'pkg:composer/symfony/dependency-injection',
    ],
  ],
  [
    'tomcat',
    [
      'pkg:maven/org.apache.tomcat.embed/tomcat-embed-core',
      'pkg:maven/org.apache.tomcat.embed/tomcat-embed-websocket',
      'pkg:maven/org.apache.tomcat.embed/tomcat-embed-el',
      'pkg:maven/org.apache.tomcat/tomcat-catalina',
      'pkg:maven/org.apache.tomcat/tomcat-coyote',
    ],
  ],
]);

/**
 * Names in NVD that the source lacks, for the products it means there, as `vendor:product`. Editions
 * with a support term of their own, such as `enterprise_linux_eus`, are not listed.
 */
export const CPE_PRODUCTS: ReadonlyMap<string, string> = new Map([
  ['apple:mac_os_x', 'macos'],
  ['apple:watchos', 'watchos'],
  ['cisco:ios_xe', 'cisco-ios-xe'],
  ['isc:bind', 'bind-9'],
  ['microsoft:.net_core', 'dotnet'],
  ['microsoft:.net_framework', 'dotnetfx'],
  ['microsoft:internet_explorer', 'internet-explorer'],
  ['microsoft:sharepoint_enterprise_server', 'sharepoint'],
  ['microsoft:sharepoint_server', 'sharepoint'],
  ['nginx:nginx', 'nginx'],
  ['paloaltonetworks:pan-os', 'panos'],
  ['pivotal_software:spring_framework', 'spring-framework'],
  ['redhat:enterprise_linux_desktop', 'rhel'],
  ['redhat:enterprise_linux_server', 'rhel'],
  ['redhat:enterprise_linux_workstation', 'rhel'],
  ['suse:linux_enterprise_server', 'sles'],
  ['vmware:spring_boot', 'spring-boot'],
  ['vmware:spring_framework', 'spring-framework'],
]);

/** Purl types of system package managers, where a package carries the software's own name. */
export const SYSTEM_PURL_TYPES: ReadonlySet<string> = new Set(['alpm', 'apk', 'deb', 'rpm']);

/** Purl types whose package names are indexed for lookups from {@link SYSTEM_PURL_TYPES}. */
export const NAMED_PURL_TYPES: ReadonlySet<string> = new Set([
  ...SYSTEM_PURL_TYPES,
  'brew',
  'chocolatey',
  'generic',
  'scoop',
  'winget',
]);

/** Image repositories whose last path segment does not name the product. */
export const IMAGE_REPOSITORIES: ReadonlyMap<string, string> = new Map([
  ['calico/node', 'calico'],
  ['dependencytrack/apiserver', 'dependency-track'],
  ['longhornio/longhorn-engine', 'longhorn'],
  ['longhornio/longhorn-manager', 'longhorn'],
  ['mysql/mysql-server', 'mysql'],
  ['opensuse/leap', 'opensuse'],
  ['quay.io/jetstack/cert-manager-acmesolver', 'cert-manager'],
  ['quay.io/jetstack/cert-manager-cainjector', 'cert-manager'],
  ['quay.io/jetstack/cert-manager-controller', 'cert-manager'],
  ['quay.io/jetstack/cert-manager-webhook', 'cert-manager'],
  ['quay.io/metallb/controller', 'metallb'],
  ['quay.io/metallb/speaker', 'metallb'],
  ['sonatype/nexus3', 'nexus'],
  ['gitlab/gitlab-ce', 'gitlab'],
  ['gitlab/gitlab-ee', 'gitlab'],
  ['grafana/grafana-enterprise', 'grafana'],
  ['grafana/grafana-oss', 'grafana'],
  ['kindest/node', 'kubernetes'],
  ['mcr.microsoft.com/dotnet/aspnet', 'dotnet'],
  ['mcr.microsoft.com/dotnet/framework/aspnet', 'dotnetfx'],
  ['mcr.microsoft.com/dotnet/framework/runtime', 'dotnetfx'],
  ['mcr.microsoft.com/dotnet/framework/sdk', 'dotnetfx'],
  ['mcr.microsoft.com/dotnet/framework/wcf', 'dotnetfx'],
  ['mcr.microsoft.com/dotnet/runtime', 'dotnet'],
  ['mcr.microsoft.com/dotnet/runtime-deps', 'dotnet'],
  ['mcr.microsoft.com/dotnet/sdk', 'dotnet'],
  ['mcr.microsoft.com/mssql/server', 'mssqlserver'],
  ['mcr.microsoft.com/windows/nanoserver', 'windows-nano-server'],
  ['mcr.microsoft.com/windows/server', 'windows-server'],
  ['mcr.microsoft.com/windows/servercore', 'windows-server-core'],
  ['nginxinc/nginx-unprivileged', 'nginx'],
  ['registry.k8s.io/kube-apiserver', 'kubernetes'],
  ['registry.k8s.io/kube-controller-manager', 'kubernetes'],
  ['registry.k8s.io/kube-proxy', 'kubernetes'],
  ['registry.k8s.io/kube-scheduler', 'kubernetes'],
]);

/** Hosts that serve Docker Hub, whose images are named without a host. */
export const DOCKER_HUB_HOSTS: ReadonlySet<string> = new Set([
  'docker.io',
  'hub.docker.com',
  'index.docker.io',
  'mirror.gcr.io',
  'registry-1.docker.io',
]);

/** Namespaces that rebuild or mirror other projects' images under the original name. */
export const NEUTRAL_NAMESPACES: ReadonlySet<string> = new Set([
  'amd64',
  'arm32v7',
  'arm64v8',
  'base',
  'bitnami',
  'bitnamilegacy',
  'bitnamisecure',
  'cache',
  'chainguard',
  'cimg',
  'circleci',
  'docker',
  'docker-library',
  'dockerhub',
  'hub',
  'i386',
  'library',
  'linuxserver',
  'mirror',
  'mirrors',
  'ppc64le',
  'proxy',
  'rapidfort',
  's390x',
  'ubuntu',
]);

/** Words that can stand between any product's name and its version. */
export const QUALIFIERS: ReadonlySet<string> = new Set([
  '32-bit',
  '64-bit',
  'build',
  'community',
  'distrib',
  'edition',
  'esr',
  'gnu',
  'is',
  'linux',
  'lts',
  'rel',
  'release',
  'server',
  'software',
  'update',
  'v',
  'ver',
  'version',
  'x64',
  'x86',
]);

/** Tags and words that ask for whatever is newest instead of naming a version. */
export const FLOATING_WORDS: ReadonlySet<string> = new Set([
  'alpine',
  'current',
  'edge',
  'latest',
  'lts',
  'main',
  'mainline',
  'master',
  'newest',
  'nightly',
  'rolling',
  'slim',
  'stable',
]);

const PAID_EDITIONS = ['developer', 'enterprise', 'express', 'professional', 'standard'];
const DATA_CENTER = ['center', 'data'];

/**
 * Edition words that keep the product's own release dates. `enterprise`, `standard`, and `cli` are
 * not general qualifiers, because they often name another product with its own versions, such as
 * Terraform Enterprise or .NET Standard.
 */
export const EDITION_WORDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  (
    [
      ['bamboo', DATA_CENTER],
      ['bitbucket', DATA_CENTER],
      ['confluence', DATA_CENTER],
      ['consul', PAID_EDITIONS],
      ['fedora', ['workstation']],
      ['gitlab', PAID_EDITIONS],
      ['grafana', PAID_EDITIONS],
      ['hashicorp-vault', PAID_EDITIONS],
      ['jira-service-management', DATA_CENTER],
      ['jira-software', DATA_CENTER],
      ['mariadb', PAID_EDITIONS],
      ['mongodb', PAID_EDITIONS],
      ['msexchange', ['enterprise', 'standard']],
      ['mssqlserver', PAID_EDITIONS],
      ['mysql', PAID_EDITIONS],
      ['neo4j', PAID_EDITIONS],
      ['nomad', PAID_EDITIONS],
      ['office', ['and', 'business', 'home', 'plus', 'pro', 'professional', 'standard', 'student']],
      ['oracle-database', PAID_EDITIONS],
      ['rhel', ['workstation']],
      ['sharepoint', PAID_EDITIONS],
      ['sonarqube-server', PAID_EDITIONS],
      ['splunk', PAID_EDITIONS],
      ['ubuntu', ['desktop']],
      ['visual-studio', PAID_EDITIONS],
      [
        'windows',
        [
          'basic',
          'center',
          'education',
          'enterprise',
          'for',
          'home',
          'iot',
          'language',
          'ltsb',
          'ltsc',
          'media',
          'multi-session',
          'n',
          'premium',
          'pro',
          'professional',
          's',
          'se',
          'single',
          'starter',
          'ultimate',
          'workstation',
          'workstations',
        ],
      ],
      [
        'windows-server',
        [
          'azure',
          'core',
          'datacenter',
          'enterprise',
          'essentials',
          'foundation',
          'hyper-v',
          'ltsc',
          'sac',
          'standard',
          'web',
        ],
      ],
    ] satisfies [string, string[]][]
  ).map(([product, editions]) => [product, new Set(editions)]),
);

/**
 * Editions of the products named by a year, with the first and last year of the releases that had
 * them. Beside a short name such as `Windows 2008` a word counts only for a release it was sold for.
 */
export const YEAR_EDITIONS: ReadonlyMap<
  string,
  ReadonlyMap<string, readonly [first: number, last: number]>
> = new Map([
  [
    'windows-server',
    new Map([
      ['advanced', [2000, 2000]],
      ['azure', [2022, Infinity]],
      ['core', [2008, Infinity]],
      ['datacenter', [2000, Infinity]],
      ['dc', [2000, Infinity]],
      ['enterprise', [2003, 2008]],
      ['essentials', [2012, Infinity]],
      ['evaluation', [2008, Infinity]],
      ['foundation', [2008, 2012]],
      // `Hyper-V Server`, split at its hyphen.
      ['hyper', [2008, 2019]],
      ['standard', [2003, Infinity]],
      ['std', [2003, Infinity]],
      ['web', [2003, 2008]],
    ]),
  ],
  [
    'mssqlserver',
    new Map([
      ['business', [2012, 2014]],
      ['datacenter', [2008, 2008]],
      ['developer', [2000, Infinity]],
      ['enterprise', [2000, Infinity]],
      ['evaluation', [2000, Infinity]],
      ['express', [2005, Infinity]],
      ['intelligence', [2012, 2014]],
      ['standard', [2000, Infinity]],
      ['std', [2000, Infinity]],
      ['web', [2008, 2022]],
      ['workgroup', [2000, 2008]],
    ]),
  ],
]);

/** Words that turn a product's name into that of a different product, wherever they stand. */
export const SEPARATE_PRODUCT_WORDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['macos', new Set(['server'])],
  ['windows', new Set(['mobile', 'phone', 'rt'])],
]);

/**
 * Multi-word components named after one product whose support lifecycle follows another product.
 * Matched as consecutive folded words across `phrase` and `version` so single words like `tools`
 * do not reject valid parts such as `Visual Studio 2019 Build Tools`.
 */
export const SEPARATE_LIFECYCLE_COMPONENTS: ReadonlyMap<
  string,
  readonly (readonly [phrase: string, follows: string])[]
> = new Map([['visual-studio', [['tools for office runtime', 'Microsoft Office']]]]);

/**
 * Parenthesized architecture-and-locale suffix used by Windows Installed Programs: `(x64 en-US)`,
 * `(x86 de)`, `(arm64 fr-FR)`. Requiring an architecture token beside the locale avoids dropping
 * bare two-letter words (`(go)`, `(se)`) or hyphenated product terms (`(wi-fi)`).
 */
export const ARCH_LOCALE_GROUP =
  /\((?:x64|x86(?:_64)?|amd64|arm64|aarch64|64-bit|32-bit)[ ,;-]{1,2}(?:[a-z]{2}(?:-[a-z]{4})?-(?:[a-z]{2}|\d{3})|[a-z]{2})\)/gi;

/** Products whose Mac edition is a separate release line. */
export const SEPARATE_MAC_EDITIONS: ReadonlySet<string> = new Set(['office', 'visual-studio']);

/** Products whose cycles are looked up by build number, with the build of each cycle in `latest`. */
export const BUILD_NUMBERED: ReadonlySet<string> = new Set([
  'msexchange',
  'mssqlserver',
  'sharepoint',
]);

/**
 * Where the builds of a release begin, from Microsoft's own lists. The source records only the newest
 * build of each release, so one it has not caught up with would read as the release behind it.
 */
export const FIRST_BUILDS: ReadonlyMap<string, ReadonlyMap<string, readonly number[]>> = new Map([
  ['msexchange', new Map([['subscription', [15, 2, 2562]]])],
  ['mssqlserver', new Map([['13.0-sp3-acp', [13, 0, 7000]]])],
  [
    'sharepoint',
    new Map([
      ['2019', [16, 0, 10337]],
      ['subscription', [16, 0, 14326]],
    ]),
  ],
]);

/** Products whose versions for Windows count on from the number of their branch: `582.99` is R580. */
export const BRANCH_NUMBERED: ReadonlySet<string> = new Set(['nvidia']);

/** Products read by the Windows rules. */
export const WINDOWS_FAMILY: ReadonlySet<string> = new Set([
  'windows',
  'windows-nano-server',
  'windows-server',
  'windows-server-core',
]);

/** Text before the number in some products' cycle names, which people often leave out. */
export const CYCLE_PREFIXES: ReadonlyMap<string, string> = new Map([
  ['cos', 'cos-'],
  ['nutanix-prism', 'pc.'],
  ['nvidia', 'r'],
]);

/** Windows release behind each long-term servicing year. */
export const LTSC_RELEASES: ReadonlyMap<string, string> = new Map([
  ['2015', '1507'],
  ['2016', '1607'],
  ['2019', '1809'],
  ['2021', '21h2'],
  ['2024', '24h2'],
]);

/** Release each Windows Server year is built on, which people add in parentheses. */
export const SERVER_RELEASES: ReadonlyMap<string, string> = new Map([
  ['2016', '1607'],
  ['2019', '1809'],
  ['2022', '21h2'],
  ['2025', '24h2'],
]);

/** Words in a device name that never tell one model from another. */
export const MODEL_NOISE: ReadonlySet<string> = new Set([
  'cell',
  'cellphone',
  'dual',
  'edition',
  'gen',
  'generation',
  'handset',
  'inch',
  'mobile',
  'model',
  'phone',
  'release',
  'sim',
  'smartphone',
  'tablet',
  'unlocked',
  'version',
]);

/** Network words, which people leave out and which only break ties between models. */
export const NETWORK_WORDS: ReadonlySet<string> = new Set(['4g', '5g', 'lte', 'wifi']);

/**
 * Device color, finish, case-material, and connection attributes ignored for `category === 'device'`
 * products when the word does not appear in that product's own cycle vocabulary.
 */
export const DEVICE_ATTRIBUTES: ReadonlySet<string> = new Set([
  'alpine',
  'aluminium',
  'aluminum',
  'beige',
  'black',
  'blue',
  'bronze',
  'brown',
  'burgundy',
  'cellular',
  'ceramic',
  'champagne',
  'charcoal',
  'cobalt',
  'copper',
  'coral',
  'cream',
  'crimson',
  'cyan',
  'desert',
  'emerald',
  'fi',
  'gold',
  'gps',
  'graphite',
  'gray',
  'green',
  'grey',
  'hazel',
  'indigo',
  'ivory',
  'jade',
  'jet',
  'lavender',
  'lemongrass',
  'lilac',
  'lime',
  'magenta',
  'maroon',
  'matte',
  'midnight',
  'mint',
  'natural',
  'navy',
  'obsidian',
  'olive',
  'orange',
  'pacific',
  'peach',
  'peony',
  'phantom',
  'pink',
  'platinum',
  'plum',
  'porcelain',
  'purple',
  'red',
  'rose',
  'sage',
  'sand',
  'sapphire',
  'scarlet',
  'sierra',
  'silver',
  'sky',
  'slate',
  'snow',
  'space',
  'stainless',
  'starlight',
  'steel',
  'tan',
  'teal',
  'titanium',
  'turquoise',
  'ultramarine',
  'violet',
  'white',
  'wi',
  'wifi',
  'wintergreen',
  'yellow',
]);

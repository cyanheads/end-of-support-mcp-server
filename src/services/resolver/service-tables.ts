/**
 * @fileoverview Managed services, by the names people use for them. A provider supports the software
 * it runs on dates of its own, so a service has to be told from the project whose software it is.
 * @module services/resolver/service-tables
 */

import type { Product } from '@/services/snapshot/snapshot-types.js';
import { compact } from './normalize.js';

/** What a service runs for its customers. Anything else on it is the customer's own install. */
type ServiceKind = 'analytics' | 'cluster' | 'database' | 'functions' | 'messaging';

/** One managed service. */
export interface ManagedService {
  readonly kind: ServiceKind;
  /** Names besides those of its products. A leading provider is optional. */
  readonly names: readonly string[];
  /**
   * The source's product for each software, by product name. Software of the service's kind that is
   * not listed has no release there that the source records.
   */
  readonly products: ReadonlyMap<string, string>;
}

/** Stands for the group of Java distributions, when the text names none of them. */
export const JAVA_SOFTWARE = 'java';

/** The language each runtime of AWS Lambda is named after, by software. */
export const RUNTIME_LANGUAGES: ReadonlyMap<string, string> = new Map([
  ['amazon-corretto', 'java'],
  ['dotnet', 'dotnet'],
  ['go', 'go'],
  [JAVA_SOFTWARE, 'java'],
  ['nodejs', 'nodejs'],
  ['python', 'python'],
  ['ruby', 'ruby'],
]);

export const MANAGED_SERVICES: readonly ManagedService[] = (
  [
    [
      'cluster',
      ['eks', 'elastic kubernetes service', 'eks fargate', 'eks on fargate', 'eks with fargate'],
      [['kubernetes', 'amazon-eks']],
    ],
    ['cluster', ['aks', 'azure kubernetes service'], [['kubernetes', 'azure-kubernetes-service']]],
    [
      'cluster',
      ['gke', 'kubernetes engine', 'gke autopilot'],
      [['kubernetes', 'google-kubernetes-engine']],
    ],
    ['cluster', ['ack'], [['kubernetes', 'alibaba-ack']]],
    // Run by the customer, on dates that are not those of EKS.
    ['cluster', ['eks anywhere', 'eks distro'], []],
    ['cluster', ['oke', 'oracle kubernetes engine'], []],
    ['cluster', ['doks', 'digitalocean kubernetes'], []],
    [
      'database',
      ['rds', 'relational database service'],
      [
        ['mariadb', 'amazon-rds-mariadb'],
        ['mysql', 'amazon-rds-mysql'],
        ['postgresql', 'amazon-rds-postgresql'],
      ],
    ],
    [
      'database',
      [
        ...['aurora', 'rds aurora', 'aurora rds'],
        ...['aurora serverless', 'aurora serverless v1', 'aurora serverless v2'],
      ],
      [
        ['mysql', 'amazon-aurora-mysql'],
        ['postgresql', 'amazon-aurora-postgresql'],
      ],
    ],
    ['database', ['elasticache'], [['redis', 'amazon-elasticache-redis']]],
    ['database', ['documentdb'], [['mongodb', 'amazon-documentdb']]],
    [
      'database',
      ['opensearch service'],
      [
        ['elasticsearch', 'amazon-elasticsearch'],
        ['opensearch', 'amazon-opensearch'],
      ],
    ],
    [
      'database',
      ['azure database'],
      [
        ['mysql', 'azure-database-for-mysql'],
        ['postgresql', 'azure-database-for-postgresql'],
      ],
    ],
    ['database', ['heroku postgres'], [['postgresql', 'heroku-postgres']]],
    ['database', ['azure cache', 'azure cache for redis', 'azure managed redis'], []],
    ['database', ['azure sql', 'azure sql database', 'azure sql managed instance'], []],
    ['database', ['cloud sql'], []],
    ['database', ['memorydb'], []],
    ['database', ['memorystore'], []],
    [
      'functions',
      ['lambda', 'lambda@edge'],
      [...RUNTIME_LANGUAGES.keys()].map((software) => [software, 'aws-lambda']),
    ],
    ['functions', ['app engine'], []],
    ['functions', ['azure app service'], []],
    ['functions', ['azure functions'], []],
    ['functions', ['cloud functions', 'cloud run functions'], []],
    ['functions', ['elastic beanstalk'], []],
    ['messaging', ['msk'], [['apache-kafka', 'amazon-msk']]],
    [
      'messaging',
      ['amazon mq', 'aws mq'],
      [
        ['apache-activemq', 'amazon-mq-activemq'],
        ['rabbitmq', 'amazon-mq-rabbitmq'],
      ],
    ],
    ['analytics', ['aws glue', 'amazon glue'], []],
    ['analytics', ['emr'], []],
  ] satisfies [ServiceKind, string[], [string, string][]][]
).map(([kind, names, products]) => ({ kind, names, products: new Map(products) }));

/** Services by compact name. */
export const SERVICE_NAMES: ReadonlyMap<string, ManagedService> = new Map(
  MANAGED_SERVICES.flatMap((service) => service.names.map((name) => [compact(name), service])),
);

/** Services by the source's products for them. */
export const SERVICE_PRODUCTS: ReadonlyMap<string, ManagedService> = new Map(
  MANAGED_SERVICES.flatMap((service) =>
    [...service.products.values()].map((product) => [product, service]),
  ),
);

/** How services write the version of their own build, with the software when only one has the form. */
export const SERVICE_BUILDS: readonly {
  readonly pattern: RegExp;
  readonly service: string;
  readonly software?: string;
}[] = [
  // Not `1.29.3-eks-1-29-14`: that is EKS Distro, which anyone can run.
  {
    pattern: /(?<![\w.])v?\d+\.\d+\.\d+-eks-[0-9a-f]{4,}(?![\w-])/i,
    service: 'eks',
    software: 'kubernetes',
  },
  {
    pattern: /(?<![\w.])v?\d+\.\d+\.\d+-gke\.\d+/i,
    service: 'gke',
    software: 'kubernetes',
  },
  {
    pattern: /(?<![\w.])v?\d+\.\d+\.\d+-aliyun\.\d+/i,
    service: 'ack',
    software: 'kubernetes',
  },
  { pattern: /(?<![\w.])\d+\.\d+\.mysql_aurora\.\d[\d.]*/i, service: 'aurora', software: 'mysql' },
  { pattern: /(?<![\w.])\d+\.\d[\d.]*-rds\.\d+/i, service: 'rds' },
];

/** Software of each kind that the source files under another category. */
const SOFTWARE: Readonly<Record<ServiceKind, readonly string[]>> = {
  analytics: ['apache-hadoop', 'apache-spark'],
  cluster: ['kubernetes'],
  database: [],
  functions: ['dotnet', 'nodejs'],
  messaging: ['apache-activemq', 'apache-kafka', 'rabbitmq'],
};

/**
 * Whether the service itself runs the software. `nginx on EKS` is the customer's own install, with the
 * support dates of nginx.
 */
export function isRunBy({ kind }: ManagedService, software: Product): boolean {
  return (
    SOFTWARE[kind].includes(software.name) ||
    (kind === 'database' && software.category === 'database') ||
    (kind === 'functions' && software.category === 'lang')
  );
}

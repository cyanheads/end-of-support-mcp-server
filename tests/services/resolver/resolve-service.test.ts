/**
 * @fileoverview Tests for software that a managed service runs. The provider supports its own releases
 * on its own dates, so the community project's dates are a wrong answer there.
 * @module tests/services/resolver/resolve-service.test
 */

import { describe, expect, it } from 'vitest';
import { MANAGED_SERVICES, SERVICE_NAMES } from '@/services/resolver/service-tables.js';
import { catalogIndex } from '../../helpers/catalog.js';
import { outline } from '../../helpers/resolution.js';

describe('a managed service named after the version', () => {
  it.each([
    ['kubernetes 1.29 on EKS', 'amazon-eks', '1.29'],
    ['kubernetes 1.33 eks', 'amazon-eks', '1.33'],
    ['Kubernetes 1.33 (EKS)', 'amazon-eks', '1.33'],
    ['k8s 1.29 cluster running on AWS EKS', 'amazon-eks', '1.29'],
    ['kubernetes 1.29.3 on Amazon Elastic Kubernetes Service', 'amazon-eks', '1.29'],
    ['kubernetes 1.30 aks', 'azure-kubernetes-service', '1.30'],
    ['kubernetes 1.30 on Azure Kubernetes Service', 'azure-kubernetes-service', '1.30'],
    ['kubernetes 1.30 in GKE', 'google-kubernetes-engine', '1.30'],
    ['kubernetes 1.30 on Alibaba ACK', 'alibaba-ack', '1.30'],
    ['PostgreSQL 14 on RDS', 'amazon-rds-postgresql', '14'],
    ['postgresql 14 rds', 'amazon-rds-postgresql', '14'],
    ['postgres 14.12 db.r5.large on Amazon RDS', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 on Amazon RDS for PostgreSQL', 'amazon-rds-postgresql', '14'],
    ['MariaDB 10.6 on AWS RDS', 'amazon-rds-mariadb', '10.6'],
    ['mysql 5.7 rds', 'amazon-rds-mysql', '5.7'],
    ['mysql 8.0 aurora', 'amazon-aurora-mysql', '3'],
    ['MySQL 5.7.12 on RDS Aurora', 'amazon-aurora-mysql', '2'],
    ['postgres 15 on aurora', 'amazon-aurora-postgresql', '15'],
    ['redis 6 elasticache', 'amazon-elasticache-redis', '6'],
    ['Redis 5.0.6 on ElastiCache', 'amazon-elasticache-redis', '5'],
    ['kafka 3.5 on MSK', 'amazon-msk', '3.5'],
    ['RabbitMQ 3.13 on Amazon MQ', 'amazon-mq-rabbitmq', '3.13'],
    ['MongoDB 5.0 on DocumentDB', 'amazon-documentdb', '5.0'],
    ['OpenSearch 2.11 on Amazon OpenSearch Service', 'amazon-opensearch', '2.11'],
    ['Elasticsearch 7.10 on Amazon OpenSearch Service', 'amazon-elasticsearch', '7.10'],
    ['mysql 8.0 on Azure Database for MySQL', 'azure-database-for-mysql', '8.0'],
    ['postgres 14 on Heroku Postgres', 'heroku-postgres', '14'],
    ['PostgreSQL 14 @ RDS', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14@RDS', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 database, hosted in AWS RDS', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 is managed by Amazon RDS', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 on RDS production', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 production on RDS', 'amazon-rds-postgresql', '14'],
    ['kubernetes 1.29 on EKS prod cluster', 'amazon-eks', '1.29'],
    ['PostgreSQL 14 on RDS in us-east-1', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 14 on RDS (Multi-AZ, db.m6g.2xlarge)', 'amazon-rds-postgresql', '14'],
    ['PostgreSQL 15 on Aurora Serverless v2', 'amazon-aurora-postgresql', '15'],
    ['PostgreSQL 14 on RDS 14.9', 'amazon-rds-postgresql', '14'],
    ['MySQL 8.0 on Aurora 3', 'amazon-aurora-mysql', '3'],
    ['kubernetes 1.30 on GKE Autopilot', 'google-kubernetes-engine', '1.30'],
    ['kubernetes 1.29 on EKS with Fargate', 'amazon-eks', '1.29'],
  ])('%s is %s %s', (text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['python 3.9 lambda', 'python3.9'],
    ['Python 3.9.18 on AWS Lambda', 'python3.9'],
    ['nodejs 18 on Lambda', 'nodejs18.x'],
    ['Node.js v18.19.0 (AWS Lambda)', 'nodejs18.x'],
    ['Java 17 on Lambda', 'java17'],
    ['ruby 2.7 lambda', 'ruby2.7'],
    ['.NET Core 3.1 on lambda', 'dotnetcore3.1'],
    ['.NET 6.0 on Lambda', 'dotnet6'],
  ])('%s is the Lambda runtime %s', (text, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product: 'aws-lambda', cycle });
  });

  it('keeps the installed version, and the other runtimes of that version', () => {
    expect(outline('postgresql 14.12 on RDS')).toMatchObject({ cycle: '14', installed: '14.12' });
    expect(outline('Java 11 on Lambda').alternatives).toEqual(['java11.al2023']);
  });

  it.each([
    ['java 8 on lambda', undefined],
    ['Java 1.8.0_392 on AWS Lambda', undefined],
    ['Corretto 8 on Lambda', undefined],
    ['AWS Lambda Java 8', undefined],
    ['aws-lambda', 'java 8'],
    ['lambda', 'Java 1.8'],
  ])('%s %s is each of the three runtimes for Java 8', (text, version) => {
    const { cycles, ...found } = outline(text, version);
    expect(found).toEqual({ outcome: 'ambiguous_cycle', product: 'aws-lambda' });
    expect(cycles?.toSorted()).toEqual(['java8', 'java8.al2', 'java8.al2023']);
  });

  it.each([
    ['java8 on lambda', undefined, 'java8'],
    ['Lambda java8', undefined, 'java8'],
    ['aws-lambda', 'java8', 'java8'],
    ['aws-lambda', 'java8 arm64', 'java8'],
    ['aws-lambda', 'Java 8 (AL1)', 'java8'],
    ['java8.al2 on lambda', undefined, 'java8.al2'],
    ['Java 8 (AL2) on Lambda', undefined, 'java8.al2'],
    ['aws-lambda', 'java8.al2', 'java8.al2'],
    ['aws-lambda', 'Java 8 on Amazon Linux AL2023', 'java8.al2023'],
    ['public.ecr.aws/lambda/java', '8', 'java8'],
  ])('%s %s names one of them: %s', (text, version, cycle) => {
    expect(outline(text, version)).toMatchObject({
      outcome: 'matched',
      product: 'aws-lambda',
      cycle,
    });
  });
});

describe('a managed service in another place', () => {
  it.each([
    ['eks kubernetes 1.33', undefined, 'amazon-eks', '1.33'],
    ['AWS EKS Kubernetes 1.33', undefined, 'amazon-eks', '1.33'],
    ['kubernetes eks 1.33', undefined, 'amazon-eks', '1.33'],
    ['kubernetes on EKS 1.33', undefined, 'amazon-eks', '1.33'],
    ['kubernetes (EKS) version 1.33', undefined, 'amazon-eks', '1.33'],
    ['EKS cluster running Kubernetes 1.33', undefined, 'amazon-eks', '1.33'],
    ['Amazon ElastiCache for Redis 6', undefined, 'amazon-elasticache-redis', '6'],
    ['AWS Lambda Python 3.9', undefined, 'aws-lambda', 'python3.9'],
    ['kubernetes', '1.29 on EKS', 'amazon-eks', '1.29'],
    ['kubernetes', 'eks 1.29', 'amazon-eks', '1.29'],
    ['kubernetes on EKS', '1.29', 'amazon-eks', '1.29'],
    ['kubernetes eks', '1.29', 'amazon-eks', '1.29'],
    ['kubernetes 1.29', 'EKS', 'amazon-eks', '1.29'],
    ['eks', 'kubernetes 1.33', 'amazon-eks', '1.33'],
    ['PostgreSQL', '14 on RDS', 'amazon-rds-postgresql', '14'],
    ['python on lambda', '3.9', 'aws-lambda', 'python3.9'],
    ['python 3.9', 'lambda', 'aws-lambda', 'python3.9'],
    ['python 3.9 on lambda', '3.9.18', 'aws-lambda', 'python3.9'],
    ['aws-lambda', 'nodejs 18', 'aws-lambda', 'nodejs18.x'],
    ['aws-lambda', 'Python 3.9.18', 'aws-lambda', 'python3.9'],
    ['nodejs lambda', '18', 'aws-lambda', 'nodejs18.x'],
    ['ACK', 'kubernetes 1.30', 'alibaba-ack', '1.30'],
    ['DocumentDB', 'mongodb 5.0', 'amazon-documentdb', '5.0'],
    ['Amazon MSK', 'Apache Kafka 3.5', 'amazon-msk', '3.5'],
    ['Amazon OpenSearch Service', 'Elasticsearch 7.10', 'amazon-elasticsearch', '7.10'],
    ['Lambda functions in Python 3.9', undefined, 'aws-lambda', 'python3.9'],
    [
      'python on lambda',
      'Python 3.9.18 (main, Sep 11 2023) [GCC 11.2.0]',
      'aws-lambda',
      'python3.9',
    ],
  ])('%s | %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it.each([
    ['kubernetes on EKS', 'amazon-eks'],
    ['postgres on RDS', 'amazon-rds-postgresql'],
    ['Node.js on Lambda', 'aws-lambda'],
    ['python lambda', 'aws-lambda'],
  ])('%s needs the version', (text, product) => {
    expect(outline(text)).toEqual({ outcome: 'version_needed', product });
  });

  it('and only a language is every runtime of that language', () => {
    const { cycles, outcome } = outline('aws-lambda', 'java');
    expect(outcome).toBe('ambiguous_cycle');
    expect(cycles).toHaveLength(9);
    expect(cycles?.every((cycle) => cycle.startsWith('java'))).toBe(true);
  });

  it('is found behind the system of its nodes, too', () => {
    expect(outline('kubernetes 1.29 on EKS on Amazon Linux 2')).toMatchObject({
      product: 'amazon-eks',
      cycle: '1.29',
      host: 'amazon-linux 2',
    });
    expect(outline('kubernetes 1.29 on Amazon Linux 2 EKS')).toMatchObject({
      product: 'amazon-eks',
      cycle: '1.29',
    });
  });
});

describe('a version in the form a service prints it', () => {
  it.each([
    ['kubernetes', 'v1.29.3-eks-adc7111', 'amazon-eks', '1.29'],
    ['kubernetes v1.29.3-eks-adc7111', undefined, 'amazon-eks', '1.29'],
    ['kubernetes', '1.33.4-gke.1350000', 'google-kubernetes-engine', '1.33'],
    ['kubernetes 1.33.4-gke.1350000', undefined, 'google-kubernetes-engine', '1.33'],
    ['kubernetes', 'v1.30.1-aliyun.1', 'alibaba-ack', '1.30'],
    ['EKS', 'v1.29.3-eks-adc7111', 'amazon-eks', '1.29'],
    ['mysql', '8.0.mysql_aurora.3.04.0', 'amazon-aurora-mysql', '3'],
    ['mysql', '5.7.mysql_aurora.2.11.2', 'amazon-aurora-mysql', '2'],
    ['mysql', '5.7.44-rds.20240408', 'amazon-rds-mysql', '5.7'],
  ])('%s %s is %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });

  it('without a mark of its own is still the version of the cluster', () => {
    const output = 'Client Version: v1.31.0\nKustomize Version: v5.4.2\nServer Version: v1.29.3';
    expect(outline('kubernetes', output)).toMatchObject({ product: 'kubernetes', cycle: '1.29' });
  });

  it('is the version of the cluster, not of the client printed before it', () => {
    const output =
      'Client Version: v1.31.0 Kustomize Version: v5.4.2 Server Version: v1.29.3-eks-adc7111';
    expect(outline('kubernetes', output)).toMatchObject({ product: 'amazon-eks', cycle: '1.29' });
    const yaml =
      'clientVersion:\n  gitVersion: v1.31.0\nserverVersion:\n  gitVersion: v1.29.3-eks-adc7111';
    expect(outline('kubectl', yaml)).toMatchObject({ product: 'amazon-eks', cycle: '1.29' });
  });

  it('is no version of a cluster when only the client printed it', () => {
    const client = 'v1.29.3-eks-ae9a62a';
    expect(outline('kubernetes', `Client Version: ${client}`)).toMatchObject({
      product: 'kubernetes',
      cycle: '1.29',
    });
    expect(outline('kubectl', client).outcome).toBe('product_not_found');
    expect(outline(`kubectl ${client}`).outcome).toBe('product_not_found');
    for (const [text, version] of [
      ['EKS', `Client Version: ${client}`],
      ['EKS', `kubectl ${client}`],
      ['kubectl 1.29 for EKS', undefined],
    ] as const) {
      expect(outline(text, version)).toEqual({
        outcome: 'product_not_found',
        closest: ['kubernetes', 'amazon-eks'],
      });
    }
  });

  it.each([
    ['linux', '5.15.0-1051-gke', 'linux', '5.15'],
    ['linux', '5.15.0-1051-aws', 'linux', '5.15'],
  ])('is not the kernel of a cloud image: %s %s', (text, version, product, cycle) => {
    expect(outline(text, version)).toMatchObject({ outcome: 'matched', product, cycle });
  });
});

describe('a service without a release of its own for the software', () => {
  it.each([
    ['SQL Server 2019 on RDS', ['amazon-rds-mariadb', 'amazon-rds-mysql', 'amazon-rds-postgresql']],
    ['MariaDB 10.6 on Aurora', ['amazon-aurora-mysql', 'amazon-aurora-postgresql']],
    ['Memcached 1.6 on ElastiCache', ['amazon-elasticache-redis']],
    ['PHP 8.2 on Lambda', ['aws-lambda']],
    ['kubernetes 1.29 on EKS and GKE', ['amazon-eks', 'google-kubernetes-engine']],
  ])('%s is a miss that names what the service has', (text, closest) => {
    const found = outline(text);
    expect(found.outcome).toBe('product_not_found');
    expect(found.closest?.toSorted()).toEqual(closest);
  });

  it('a version of one service sent for another is a miss that names both', () => {
    expect(outline('amazon-eks', '1.33.4-gke.1350000')).toEqual({
      outcome: 'product_not_found',
      closest: ['amazon-eks', 'google-kubernetes-engine'],
    });
  });

  it.each([
    ['PostgreSQL 14 on Cloud SQL', 'postgresql'],
    ['Redis 6 on Memorystore', 'redis'],
    ['SQL Server 2019 on Azure SQL', 'mssqlserver'],
    ['Python 3.9 on Azure Functions', 'python'],
    ['Node.js 18 on App Engine', 'nodejs'],
  ])('%s is a miss, since the catalog lacks the service', (text, closest) => {
    expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: [closest] });
  });

  it.each([
    ['RDS 14 PostgreSQL', undefined, 'amazon-rds-postgresql'],
    ['aurora 15 postgres', undefined, 'amazon-aurora-postgresql'],
    ['Aurora 3 MySQL 8.0', undefined, 'amazon-aurora-mysql'],
    ['OpenSearch Service', '2.11', 'amazon-opensearch'],
    ['RDS backup of PostgreSQL 14', undefined, 'amazon-rds-postgresql'],
  ])(
    '%s %s begins with the service, so the miss names its product first',
    (text, version, closest) => {
      const found = outline(text, version);
      expect(found.outcome).toBe('product_not_found');
      expect(found.closest?.[0]).toBe(closest);
    },
  );

  it('a runtime the service never had is no release of it', () => {
    expect(outline('Python 3.5 on Lambda')).toEqual({
      outcome: 'cycle_not_found',
      product: 'aws-lambda',
      nearest: ['python3.6', 'python2.7'],
    });
    // Go left its own runtime for the custom one, so a Go version names neither.
    expect(outline('Go 1.21 on Lambda').outcome).toBe('cycle_not_found');
  });
});

describe('a managed service that is only mentioned', () => {
  const RDS = ['postgresql', 'amazon-rds-postgresql'];
  const EKS = ['kubernetes', 'amazon-eks'];

  it.each([
    ['PostgreSQL 14, no longer on RDS', RDS],
    ['PostgreSQL 14 never on RDS', RDS],
    ["PostgreSQL 14 isn't on RDS", RDS],
    ['PostgreSQL 14 used to be on RDS', RDS],
    ['PostgreSQL 14 instead of RDS', RDS],
    ['PostgreSQL 14, formerly RDS', RDS],
    ['PostgreSQL 14 off RDS', RDS],
    ['PostgreSQL 14 outside RDS', RDS],
    ['PostgreSQL 14 (not RDS)', RDS],
    ['PostgreSQL 14 and RDS', RDS],
    ['PostgreSQL 14 & RDS', RDS],
    ['PostgreSQL 14 -> RDS', RDS],
    ['PostgreSQL 14 → RDS', RDS],
    ['PostgreSQL 14 backup from RDS', RDS],
    ['PostgreSQL 14 on EC2 with RDS as replica', RDS],
    ['PostgreSQL 14 on RDS as replica', RDS],
    ['PostgreSQL 14 compatible with RDS', RDS],
    ['PostgreSQL 14 with RDS', RDS],
    ['PostgreSQL 14 on EKS with RDS', RDS],
    ['PostgreSQL 14 on RDS for MySQL', RDS],
    ['mysql 5.7 migrating to Aurora', ['mysql', 'amazon-aurora-mysql']],
    ['MySQL 8.0 client for RDS', ['mysql', 'amazon-rds-mysql']],
    ['kubernetes 1.29 not on EKS', EKS],
    ['kubernetes 1.29 non EKS', EKS],
    ['kubernetes 1.29 except EKS', EKS],
    ['kubernetes 1.29 instead of GKE', ['kubernetes', 'google-kubernetes-engine']],
    ['kubernetes 1.29 on Ubuntu 22.04 with EKS as backup', EKS],
    ['Python 3.9 with lambda expressions', ['python', 'aws-lambda']],
    ['python 3.12 that invokes a lambda', ['python', 'aws-lambda']],
    ['.NET 6 lambda expressions', ['dotnet', 'aws-lambda']],
    ['Java 8 lambda expressions', ['amazon-corretto', 'aws-lambda']],
    ['PHP 8.2 called from a Lambda', ['php', 'aws-lambda']],
    ['PostgreSQL 14 backup from Cloud SQL', ['postgresql']],
  ])('%s is a miss that names the software and the service', (text, closest) => {
    expect(outline(text)).toMatchObject({ outcome: 'product_not_found', closest });
  });

  it.each([
    ['PostgreSQL 14', 'RDS backup', RDS],
    ['PostgreSQL 14 backup', 'RDS', RDS],
    ['PostgreSQL', '14, not on RDS', RDS],
    ['Java 8', 'lambda expressions', ['amazon-corretto', 'aws-lambda']],
  ])('%s | %s is one as well', (text, version, closest) => {
    expect(outline(text, version)).toEqual({ outcome: 'product_not_found', closest });
  });
});

describe('a version of the service beside another of the software', () => {
  it.each([
    ['kubernetes 1.29 on EKS 1.30', undefined, 'amazon-eks', ['1.29', '1.30']],
    ['kubernetes 1.29', 'EKS 1.30', 'amazon-eks', ['1.29', '1.30']],
    ['EKS 1.30 running kubernetes 1.29', undefined, 'amazon-eks', ['1.29', '1.30']],
    ['ACK 1.30', 'kubernetes 1.28', 'alibaba-ack', ['1.28', '1.30']],
    ['MySQL 5.7 on Aurora 3', undefined, 'amazon-aurora-mysql', ['2', '3']],
    ['Python 3.9 on Lambda', '3.12', 'aws-lambda', ['python3.12', 'python3.9']],
    ['PostgreSQL 14 on RDS 14', '15', 'amazon-rds-postgresql', ['14', '15']],
  ])('%s %s leaves both open', (text, version, product, cycles) => {
    const found = outline(text, version);
    expect(found).toMatchObject({ outcome: 'ambiguous_cycle', product });
    expect(found.cycles?.toSorted()).toEqual(cycles);
  });
});

describe('what names no managed service for the software', () => {
  it.each(['kubernetes 1.29 on EKS Anywhere', 'kubernetes 1.29 EKS Distro'])(
    '%s is run by the customer, so it is not a release of EKS',
    (text) => {
      expect(outline(text)).toEqual({ outcome: 'product_not_found', closest: ['kubernetes'] });
    },
  );

  it.each([
    ['rds 14', ['amazon-rds-mariadb', 'amazon-rds-mysql', 'amazon-rds-postgresql']],
    ['Oracle 19c on RDS', ['amazon-rds-mariadb', 'amazon-rds-mysql', 'amazon-rds-postgresql']],
    ['aurora 3.04.0', ['amazon-aurora-mysql', 'amazon-aurora-postgresql']],
  ])(
    '%s names no software the catalog knows, so the miss names what the service has',
    (text, closest) => {
      expect(outline(text)).toEqual({ outcome: 'product_not_found', closest });
    },
  );

  it.each([
    ['a cloud', 'kubernetes 1.29 on AWS', 'kubernetes', '1.29'],
    ['a cloud', 'kubernetes 1.29 on Azure', 'kubernetes', '1.29'],
    ['a cloud', 'PostgreSQL 14 on Google Cloud', 'postgresql', '14'],
    ['another word', 'ubuntu 22.04 banana', 'ubuntu', '22.04'],
    ['a platform the software only runs on', 'nginx 1.24 on EKS', 'nginx', '1.24'],
    ['a platform the software only runs on', 'Redis 7.2 on EKS', 'redis', '7.2'],
    ['a platform the software only runs on', 'PostgreSQL 14 on Lambda', 'postgresql', '14'],
    ['a platform the software only runs on', 'Django 3.2 on AWS Lambda', 'django', '3.2'],
    ['a role of Windows Server', 'Windows Server 2019 RDS', 'windows-server', '2019'],
    ['a machine called like one', 'postgresql 14 on rds-replica-3', 'postgresql', '14'],
    [
      'a product with the service in its name',
      'Cloud SQL Auth Proxy 2.8',
      'cloud-sql-auth-proxy',
      '2',
    ],
  ])('%s: %s', (_, text, product, cycle) => {
    expect(outline(text)).toMatchObject({ outcome: 'matched', product, cycle });
  });
});

describe('the table of services', () => {
  it('names only products of the catalog', () => {
    const { byName } = catalogIndex();
    const named = MANAGED_SERVICES.flatMap(({ products }) => [...products].flat());
    expect([...new Set(named)].filter((name) => !byName.has(name))).toEqual(['java']);
  });

  it('has no name that is a product of another kind', () => {
    const { names } = catalogIndex();
    const taken = [...SERVICE_NAMES.keys()].filter((key) =>
      names.get(key)?.some(({ category }) => category !== 'service'),
    );
    expect(taken).toEqual([]);
  });

  it('every pair leads from the software to the service', () => {
    const lost = MANAGED_SERVICES.flatMap(({ names: [name], products }) =>
      [...products]
        .filter(([software]) => software !== 'java')
        .map(([software, product]) => ({ text: `${software} on ${name}`, product }))
        .filter(({ product, text }) => outline(text).product !== product),
    );
    expect(lost).toEqual([]);
  });
});

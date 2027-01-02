/**
 * @fileoverview Finds the product a container image holds. An image name proves little on its own,
 * since internal images are often called `vault` or `gateway`, so its namespace has to be known.
 * @module services/resolver/find-image
 */

import type { Product, SnapshotIndex } from '@/services/snapshot/snapshot-types.js';
import { compact, looksLikeVersion } from './normalize.js';
import { toIdentifierHit } from './product-hit.js';
import { DOCKER_HUB_HOSTS, IMAGE_REPOSITORIES, NEUTRAL_NAMESPACES } from './resolver-tables.js';
import type { ProductHit } from './resolver-types.js';
import { readVendorImage } from './vendor-image.js';

const REFERENCE =
  /^(?<path>[a-z0-9][a-z0-9._-]*(?::\d+(?=\/))?(?:\/[a-z0-9._-]+)*)(?::(?<tag>\w[\w.-]*))?(?<digest>@sha256:[0-9a-f]+)?$/;

/** A tag, digest or path distinguishes a labeled image from a build-stage name. */
export function isImageReference(value: string): boolean {
  if (!/[:/]/.test(value)) return false;
  const path = REFERENCE.exec(value.toLowerCase())?.groups?.path;
  return !!path && !looksLikeVersion(path.slice(path.lastIndexOf('/') + 1));
}

/**
 * Finds the product of an image reference. Returns undefined when the text is not one: a bare word
 * could be any name, and `nginx/1.22.1` is a server banner. `isCertain` skips those checks for text
 * that is known to be an image, such as a docker purl.
 */
export function findImage(
  index: SnapshotIndex,
  reference: string,
  version: string,
  isCertain = false,
): ProductHit | undefined {
  const parsed = REFERENCE.exec(reference.toLowerCase())?.groups;
  if (!parsed?.path) return;
  const { digest, path, tag } = parsed;
  if (!isCertain && !tag && !digest && !path.includes('/')) return;

  const segments = path.split('/');
  const host = segments.length > 1 && /[.:]/.test(segments[0] ?? '') ? segments.shift() : undefined;
  const name = segments.at(-1) ?? '';
  if (!isCertain && looksLikeVersion(name)) return;

  const repository = segments.join('/');
  const fullPath = host && !DOCKER_HUB_HOSTS.has(host) ? `${host}/${repository}` : repository;
  const source = { kind: 'image', ...(tag && { tag }) } as const;
  const identify = (products: readonly Product[]) => {
    if (tag && products.some((p) => p.name === 'centos')) {
      const stream = /^(?:centos[-_]?)?(?:stream[-_]?(\d*)|(\d+)[-_]?stream)(?:[._-]|$)/.exec(tag);
      if (stream) {
        const product = index.byName.get('centos-stream');
        return toIdentifierHit(index, product ? [product] : [], {
          phrase: stream[1] ?? stream[2] ?? '',
          source,
          version,
        });
      }
    }
    return toIdentifierHit(index, products, {
      phrase: readTag(tag ?? '', products),
      source,
      version,
    });
  };

  const base = readVendorImage(fullPath, tag ?? '', version);
  const product = base && index.byName.get(base.product);
  if (product) {
    return toIdentifierHit(index, [product], {
      phrase: base.phrase,
      source,
      version: base.version,
    });
  }

  const registered = findRepository(index, fullPath) ?? findRepository(index, repository);
  if (registered) return identify(registered);

  const namespaces = segments.slice(0, -1);
  const named = index.names.get(compact(name));
  if (!named) return namespaces.length > 0 || isCertain ? { kind: 'none', closest: [] } : undefined;
  const isKnownNamespace = (namespace: string) =>
    NEUTRAL_NAMESPACES.has(namespace) ||
    named.some(
      ({ tags, terms }) => terms.names.includes(compact(namespace)) || tags.includes(namespace),
    );
  return namespaces.every(isKnownNamespace)
    ? identify(named)
    : { kind: 'none', closest: named.length === 1 ? named : [] };
}

/** Looks a path up in the server's table and in the source's image identifiers. */
function findRepository(index: SnapshotIndex, path: string): readonly Product[] | undefined {
  const listed = index.byName.get(IMAGE_REPOSITORIES.get(path) ?? '');
  if (listed) return [listed];
  return (
    index.image.get(path) ?? (path.includes('/') ? undefined : index.image.get(`library/${path}`))
  );
}

/**
 * The version in a tag is its first part, and only if that is a number. One further along belongs to
 * something else, as the system's does in `alpine3.18` and `14-22.04_beta`. An operating system's own
 * image keeps the whole tag, which may be a codename.
 */
function readTag(tag: string, products: readonly Product[]): string {
  const text = tag.replace(/^(?:windowsservercore|nanoserver)-/, '').replace(/ltsc(?=\d)/, '');
  if (looksLikeVersion(text)) return text.split('-')[0] ?? '';
  return products.every((product) => product.category === 'os') ? text : '';
}

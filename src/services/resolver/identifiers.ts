/**
 * @fileoverview Parsing of CPE names and package URLs, shared by the index and the product rules so
 * both sides produce the same keys.
 * @module services/resolver/identifiers
 */

/** The parts of a CPE that name a product and a version. Wildcards come back as empty strings. */
export interface CpeName {
  readonly product: string;
  /** The system the software is built for: `macos`. */
  readonly targetSoftware: string;
  readonly update: string;
  readonly vendor: string;
  readonly version: string;
}

/**
 * A package URL, with everything but the version in lowercase. PyPI reads `ansible_core`,
 * `ansible.core`, and `ansible-core` as one name (PEP 503), so its names carry hyphens here.
 */
export interface PackageUrl {
  /** `pkg:type/namespace/name`, decoded, without version, qualifiers, or subpath. */
  readonly base: string;
  readonly distro?: string;
  /** Last segment of the path. */
  readonly name: string;
  /** Namespace and name. */
  readonly path: string;
  /** `repository_url` without its scheme. */
  readonly repository?: string;
  /** Tag of an `oci` image, whose version is its digest. */
  readonly tag?: string;
  readonly type: string;
  readonly version: string;
}

/** Whether the text is a CPE 2.2 or 2.3 name. */
export function isCpe(text: string): boolean {
  return /^cpe:/i.test(text);
}

/** Whether the text is a package URL. */
export function isPurl(text: string): boolean {
  return /^pkg:/i.test(text);
}

/** Whether the text is an identifier a scanner writes, and not a name: a CPE or a package URL. */
export function isIdentifier(text: string): boolean {
  return isCpe(text) || isPurl(text);
}

/** The identifiers of a pasted list. Neither kind holds a space, or the start of another one. */
export function splitIdentifiers(text: string): string[] {
  return text.split(/[\s,;]+(?=cpe:|pkg:)/i);
}

/** Reads a CPE 2.2 URI or 2.3 formatted string. The part (`a`, `o`, `h`) is ignored. */
export function parseCpe(text: string): CpeName {
  const fields = text
    .toLowerCase()
    .replace(/^cpe:(?:2\.3:|\/)/, '')
    .split(/(?<!\\):/)
    .map((field) => decode(field.replace(/\\/g, '')));
  const value = (position: number) => {
    const field = fields[position] ?? '';
    return field === '*' || field === '-' ? '' : field;
  };
  return {
    vendor: value(1),
    product: value(2),
    version: value(3),
    update: value(4),
    targetSoftware: value(8),
  };
}

/** The key products are indexed under for a CPE. */
export function cpeKey(cpe: CpeName): string {
  return `${cpe.vendor}:${cpe.product}`;
}

/** Reads a package URL. The version follows the last `@` after the last `/`, so scopes survive. */
export function parsePurl(text: string): PackageUrl {
  const [locator = ''] = text.slice('pkg:'.length).split('#');
  const queryStart = locator.indexOf('?');
  const packagePath = queryStart < 0 ? locator : locator.slice(0, queryStart);
  const qualifiers = new URLSearchParams(queryStart < 0 ? '' : locator.slice(queryStart + 1));

  const versionMark = packagePath.lastIndexOf('@');
  const hasVersion = versionMark > 0 && versionMark > packagePath.lastIndexOf('/');
  const identity = decode(hasVersion ? packagePath.slice(0, versionMark) : packagePath);
  const [type = '', ...segments] = identity
    .toLowerCase()
    .split('/')
    .filter((segment) => segment !== '');
  const joined = segments.join('/');
  const path = type === 'pypi' ? joined.replace(/[-_.]+/g, '-') : joined;

  const distro = qualifiers.get('distro')?.toLowerCase();
  const repository = qualifiers
    .get('repository_url')
    ?.toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  const tag = qualifiers.get('tag');
  return {
    type,
    path,
    name: path.slice(path.lastIndexOf('/') + 1),
    base: `pkg:${type}/${path}`,
    version: hasVersion ? decode(packagePath.slice(versionMark + 1)) : '',
    ...(distro && { distro }),
    ...(repository && { repository }),
    ...(tag && { tag }),
  };
}

/** The image path an `oci` purl points to. `repository_url` may or may not repeat the name. */
export function ociImagePath(purl: PackageUrl): string {
  const { name, repository } = purl;
  if (!repository) return name;
  const location = repository.replace(/^quay\.io\/repository\//, 'quay.io/');
  return location.endsWith(`/${name}`) ? location : `${location}/${name}`;
}

/** Percent-decodes, and returns malformed input as it came. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch (error) {
    if (error instanceof URIError) return text;
    throw error;
  }
}

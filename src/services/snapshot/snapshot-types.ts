/**
 * @fileoverview The catalog as the server holds it in memory: products, their release cycles, and the
 * indexes built over them.
 * @module services/snapshot/snapshot-types
 */

/**
 * One upstream milestone: whether it had been reached when the catalog was built, and its date. The
 * date is the last supported day, or the day sales ended for `discontinued`. Both are null when the
 * milestone does not apply to the cycle.
 */
export interface Milestone {
  /** `YYYY-MM-DD`. */
  readonly date: string | null;
  readonly reached: boolean | null;
}

/** The newest patch of a cycle. */
export interface LatestRelease {
  readonly date: string | null;
  readonly link: string | null;
  readonly name: string;
}

/** Search keys of a cycle, derived from its name, label, and codename when the index is built. */
export interface CycleKeys {
  /** Compact spellings the source lists as other names of the cycle, such as dated model snapshots. */
  readonly aliases: readonly string[];
  /** Compact label without its parenthesized and quoted parts. */
  readonly baseLabel: string;
  readonly label: string;
  readonly labelTokens: readonly string[];
  /** Words of the label, with patch levels in their short form. */
  readonly labelWords: readonly string[];
  readonly name: string;
  readonly nameTokens: readonly string[];
  /** Words of the name, split at its hyphens: `10`, `22h2`, and `w` for `10-22h2-w`. */
  readonly nameWords: readonly string[];
  /** Numeric components of the name, `[13, 0]` for `13.0-sp3`. Null when the name is not a number. */
  readonly numbers: readonly number[] | null;
  /** The version of the software it runs, from a label such as `3 (MySQL 8.0)`. */
  readonly softwareNumbers: readonly number[] | null;
  /** Words after the number in the name: `sp3` and `acp` for `13.0-sp3-acp`. */
  readonly suffix: readonly string[];
  /** Every number among the words, in components: `6000.0` and `6.0` for Unity. */
  readonly wordNumbers: readonly (readonly number[])[];
  /** Every word of the name, label, and codename. */
  readonly words: ReadonlySet<string>;
  /** The years it is named by: `2019` for SQL Server 15.0. */
  readonly years: readonly string[];
}

/** A codename, or a short name of the server's own, with the cycle it stands for. */
export interface Codename {
  readonly cycle: Cycle;
  /** Never empty. */
  readonly words: readonly string[];
}

/** One release cycle of a product, or one model of a device or AI product. */
export interface Cycle {
  readonly codename: string | null;
  readonly custom: Readonly<Record<string, string | null>> | null;
  /** Present only for products the source tracks sales for. */
  readonly discontinued?: Milestone;
  /** Present only when the product has the phase. */
  readonly eoas?: Milestone;
  /** Present only when the product has the phase. */
  readonly eoes?: Milestone;
  readonly eol: Milestone;
  readonly isLts: boolean;
  readonly keys: CycleKeys;
  readonly label: string;
  readonly latest: LatestRelease | null;
  readonly ltsFrom: string | null;
  readonly name: string;
  /** `YYYY-MM-DD`. */
  readonly releaseDate: string;
}

/** Search terms of a product, derived when the index is built. */
export interface ProductTerms {
  readonly codenames: readonly Codename[];
  /** Words that name the brand or family instead of one model. Only used for model products. */
  readonly family: ReadonlySet<string>;
  /**
   * The models by each run of words in their name or label, joined: `zflip5`. Two numbers are never
   * joined. Empty for products without models.
   */
  readonly modelRuns: ReadonlyMap<string, readonly Cycle[]>;
  /** Compact spellings of the product's own names, longest first. */
  readonly names: readonly string[];
  /** Whether some cycle has a year in its name, so a year in the input is part of a name. */
  readonly namesYears: boolean;
  /** Single words of the product's own names. */
  readonly nameWords: ReadonlySet<string>;
  /** Lowercased npm package names (without `pkg:npm/`) from upstream purls and `PURL_PACKAGES`. */
  readonly npmPackages: readonly string[];
  /** PEP 503 normalized distribution names from PyPI purls. */
  readonly pypiPackages: readonly string[];
  /** Every word of every cycle's name, label, and codename. */
  readonly vocabulary: ReadonlySet<string>;
}

/** A package URL, CPE, or Repology name the source records for a product. */
export interface ProductIdentifier {
  readonly id: string;
  readonly type: string;
}

/** One tracked product. */
export interface Product {
  readonly aliases: readonly string[];
  readonly category: string;
  /** Upstream order: newest release date first. */
  readonly cycles: readonly Cycle[];
  /** Whether the cycles are device or AI models, which are matched by words instead of numbers. */
  readonly hasModels: boolean;
  readonly identifiers: readonly ProductIdentifier[];
  readonly label: string;
  /** The product's own words for each milestone, null when it has no such phase. */
  readonly labels: {
    readonly discontinued: string | null;
    readonly eoas: string | null;
    readonly eoes: string | null;
    readonly eol: string;
  };
  readonly links: { readonly html: string; readonly releasePolicy: string | null };
  readonly name: string;
  readonly tags: readonly string[];
  readonly terms: ProductTerms;
  readonly versionCommand: string | null;
}

/** Products under one key. Several products can share an identifier or a group name. */
export type ProductIndex = ReadonlyMap<string, readonly Product[]>;

/** Vendor spellings share a membership list and the catalog tag callers can filter by. */
export interface Vendor {
  readonly products: readonly Product[];
  readonly tag: string;
}

/** One immutable copy of the catalog with its indexes. */
export interface SnapshotIndex {
  readonly byName: ReadonlyMap<string, Product>;
  /** Keyed by compact tag, and by every spelling of a tag that names a vendor. */
  readonly byTag: ProductIndex;
  /** Keyed by each beginning of a codename, in words of three letters or more: `big`, `big sur`. */
  readonly codenameOwners: ProductIndex;
  /** Keyed `vendor:product`. */
  readonly cpe: ProductIndex;
  /** Upstream build time, ISO 8601. */
  readonly generatedAt: string;
  /** Keyed by repository path, with the registry host unless it is Docker Hub. */
  readonly image: ProductIndex;
  /** Length of the longest key in `names` behind the longest one in `byTag`. */
  readonly longestName: number;
  /** The keys of `names` by what is left of them without one letter, and by themselves. */
  readonly misspellings: ReadonlyMap<string, readonly string[]>;
  /**
   * Every beginning of a product, service, or year name, compact. Words that join to none of them
   * begin no name, however the text goes on.
   */
  readonly nameStarts: ReadonlySet<string>;
  /** Keyed by compact name, alias, label, or group name. */
  readonly names: ProductIndex;
  /** Keyed by package name, from the package managers that name packages after the software. */
  readonly packages: ProductIndex;
  readonly products: readonly Product[];
  /** Keyed by lowercase decoded purl without version, qualifiers, or subpath. */
  readonly purl: ProductIndex;
  /** Keyed by lowercase `prefix:name` Repology identifier (only those containing `:`). */
  readonly repology: ProductIndex;
  /** Keyed by compact vendor name. */
  readonly vendors: ReadonlyMap<string, Vendor>;
}

/**
 * @fileoverview What the resolver returns: the product and cycle a text names, how they were found,
 * and what is known when no single answer fits.
 * @module services/resolver/resolver-types
 */

import type { Cycle, Product } from '@/services/snapshot/snapshot-types.js';

/** What in the text identified the cycle. */
export type MatchedBy =
  'build' | 'build_range' | 'codename' | 'edition' | 'model' | 'name' | 'version';

/** Apple hardware identifier family, used to tailor miss guidance for tokens like `Mac14,2`. */
export type AppleHardwareFamily =
  'appletv' | 'audioaccessory' | 'ipad' | 'iphone' | 'ipod' | 'mac' | 'realitydevice' | 'watch';

/** An Apple hardware identifier (`iPhone11,2`, `Mac14,2`) that cannot be mapped to one model. */
export interface HardwareIdentifier {
  readonly family: AppleHardwareFamily;
  readonly token: string;
}

/** A component whose support lifecycle follows another product (e.g. VSTO Runtime -> Microsoft Office). */
export interface SeparateLifecycle {
  readonly follows: string;
}

/** A vendor too large to offer as individual choices. */
export interface VendorHint {
  readonly count: number;
  readonly tag: string;
}

/** A version number as read from the text, on the product's own scale. */
export interface VersionToken {
  /** Numeric components, `[8, 0]` for Java's `1.8.0_392`. Zero padding is dropped. */
  readonly numbers: readonly number[];
  /** Letters and digits joined to the number: `k` in `1.1.1k`, `esr` in `115.6.0esr`. */
  readonly suffix: string;
  /** The dotted number as written. */
  readonly text: string;
}

/** The cycle a text means within one product. */
export type CycleHit =
  | {
      readonly kind: 'matched';
      /** Other cycles the same words fit. */
      readonly alternatives: readonly Cycle[];
      readonly by: MatchedBy;
      readonly cycle: Cycle;
      /** The number that decided, when the text holds more than one. */
      readonly installed?: VersionToken;
      /** Only this field supplied an exact version. Other numbers are constraints or metadata. */
      readonly exactText?: string;
      /** Set for a range or a list, which is no installed version. */
      readonly isRange?: true;
    }
  | {
      readonly kind: 'ambiguous';
      readonly cycles: readonly Cycle[];
      /** Set for a range or a list, which is no installed version. */
      readonly isRange?: true;
    }
  | { readonly kind: 'version_needed' }
  | {
      readonly kind: 'none';
      /** A requirement whose bounds cannot be applied to this product. */
      readonly unreadableRequirement?: true;
      /** Another product the text names. */
      readonly elsewhere?: Product;
      /** Set when the version text is an Apple hardware identifier such as `iPhone11,2`. */
      readonly hardwareId?: HardwareIdentifier;
      /** The closest cycle above and below the number, when the text holds one. */
      readonly nearest: readonly Cycle[];
      /** Releases a multi-install inventory could not place in the catalog. */
      readonly unmatchedVersions?: readonly string[];
    };

/** The form a product was named in. Image tags and purl qualifiers can name the system beneath. */
export type InputForm =
  | { readonly kind: 'text' }
  | { readonly kind: 'cpe' }
  | { readonly kind: 'image'; readonly tag?: string }
  | {
      readonly kind: 'purl';
      /** The purl without version and qualifiers, lowercase. */
      readonly base: string;
      readonly distro?: string;
      readonly type: string;
    };

/** The product a text names, with the version text that is left over. */
export type ProductHit =
  | {
      readonly kind: 'product';
      /** Version text found beside the product's name. */
      readonly phrase: string;
      readonly product: Product;
      readonly source: InputForm;
      /** Version text the caller sent separately. */
      readonly version: string;
    }
  | {
      readonly kind: 'products';
      readonly phrase: string;
      readonly products: readonly Product[];
      readonly version: string;
    }
  | {
      readonly kind: 'none';
      /** Products the text may have meant, for the message only. */
      readonly closest: readonly Product[];
      /** Set when the text is an Apple hardware identifier such as `Mac14,2`. */
      readonly hardwareId?: HardwareIdentifier;
      /** Set when a managed service runs the software and the source records no dates for that. */
      readonly isUnlistedService?: true;
      /** Set when a component follows a different product's lifecycle than its name suggests. */
      readonly separateLifecycle?: SeparateLifecycle;
      readonly vendor?: VendorHint;
    };

/** The operating system a text says the software runs on. */
export interface HostSystem {
  /** Absent when the text gives no version, or one that fits several cycles. */
  readonly cycle?: Cycle;
  readonly product: Product;
}

interface ResolutionBase {
  readonly host?: HostSystem;
  /** Inline OS text cut from a device name but unsafe to report as installed. */
  readonly uncheckedSystem?: string;
}

interface ProductResolution extends ResolutionBase {
  readonly product: Product;
  readonly source: InputForm;
  /** The version text that was read, from both fields. Empty when there was none. */
  readonly version: string;
}

/** The answer for one input. */
export type Resolution =
  | (ProductResolution & {
      readonly outcome: 'matched';
      readonly alternatives: readonly Cycle[];
      readonly by: MatchedBy;
      readonly cycle: Cycle;
      /** The version number in the text, absent when it holds none. */
      readonly installed?: VersionToken;
    })
  | (ProductResolution & {
      readonly outcome: 'ambiguous_cycle';
      readonly cycles: readonly Cycle[];
      /** Set when the version text is a range or a list. */
      readonly isRange?: true;
    })
  | (ProductResolution & { readonly outcome: 'version_needed' })
  | (ProductResolution & {
      readonly outcome: 'cycle_not_found';
      readonly unreadableRequirement?: true;
      readonly unmatchedVersions?: readonly string[];
      readonly elsewhere?: Product;
      /** Set when the version text is an Apple hardware identifier such as `iPhone11,2`. */
      readonly hardwareId?: HardwareIdentifier;
      readonly nearest: readonly Cycle[];
    })
  | (ResolutionBase & {
      readonly outcome: 'ambiguous_product';
      /** Each product with the cycle the version text means there. */
      readonly candidates: readonly { readonly hit: CycleHit; readonly product: Product }[];
      readonly version: string;
    })
  | (ResolutionBase & {
      readonly outcome: 'product_not_found';
      readonly closest: readonly Product[];
      /** Set when the text is an Apple hardware identifier such as `Mac14,2`. */
      readonly hardwareId?: HardwareIdentifier;
      /** Set when the text names a managed service whose dates the source does not record. */
      readonly isUnlistedService?: true;
      /** Set when a component follows a different product's lifecycle than its name suggests. */
      readonly separateLifecycle?: SeparateLifecycle;
      readonly vendor?: VendorHint;
    });

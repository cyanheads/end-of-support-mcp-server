/**
 * @fileoverview Vendor images whose repository and tag jointly identify a product or release line.
 * @module services/resolver/vendor-image
 */

import { joinText, looksLikeVersion } from './normalize.js';

/** Universal Base Image and its variants. An image of other software built on it is not among them. */
const RED_HAT =
  /^(?:registry\.access\.redhat\.com|registry\.redhat\.io|redhat)\/(?:rhel|ubi)(?<major>\d{1,2})(?:-(?:init|micro|minimal)|\/(?:rhel|ubi)(?:-(?:init|micro|minimal))?)?$/;

const LAMBDA =
  /^(?:public\.ecr\.aws\/lambda\/|amazon\/aws-lambda-)(?<runtime>dotnet|go|java|nodejs|provided|python|ruby)$/;

/** The product of a base image with the version text for it. */
export interface VendorImage {
  readonly phrase: string;
  readonly product: string;
  readonly version: string;
}

/** Reads a path and tag, both lowercase. `version` is the caller's own field. */
export function readVendorImage(
  path: string,
  tag: string,
  version: string,
): VendorImage | undefined {
  const [number = ''] = tag.split('-');
  if (path === 'mcr.microsoft.com/openjdk/jdk') {
    const phrase = looksLikeVersion(number) ? number : '';
    const temurin = /^v?8(?:[.-]|$)/i.test(phrase || version);
    return { product: temurin ? 'eclipse-temurin' : 'microsoft-build-of-openjdk', phrase, version };
  }
  if (path === 'dependencytrack/frontend') {
    // Only the major and minor track the API server, starting at 4.2.
    const line = /^v?(\d+)\.(\d+)(?:\.|$)/i.exec(number || version);
    if (!line || Number(line[1]) < 4 || (Number(line[1]) === 4 && Number(line[2]) < 2)) return;
    return {
      product: 'dependency-track',
      phrase: `${line[1]}.${line[2]}`,
      version: number ? version.replace(/^v?(\d+\.\d+)\.\d+$/i, '$1') : '',
    };
  }
  const major = RED_HAT.exec(path)?.groups?.major;
  if (major) {
    const isOfMajor = number === major || number.startsWith(`${major}.`);
    return { product: 'rhel', phrase: isOfMajor ? number : major, version };
  }

  const runtime = LAMBDA.exec(path)?.groups?.runtime;
  if (!runtime) return;
  // `provided` goes on with a system instead of a version, and .NET Core with a word: `core3.1`.
  const isRelease = looksLikeVersion(number) || /^(?:al|core)\d/.test(number);
  const separator = runtime === 'provided' ? '.' : '';
  return {
    product: 'aws-lambda',
    phrase: isRelease ? `${runtime}${separator}${number}` : '',
    // Sent on its own, a tag still names the runtime: `java` with `8` is `java8`.
    version: looksLikeVersion(version) ? runtime + version : version && joinText(runtime, version),
  };
}

/**
 * @fileoverview Reads a single inventory line without changing how pasted blocks are parsed.
 * @module services/resolver/product-line
 */
import { isImageReference } from './find-image.js';

const FROM = /^from\s+(?:--platform=\S+\s+)?(\S+)(?:\s+as\s+[\w.-]+)?$/i;
const IMAGE = /^(?:-\s+)?(["']?)image\1\s*:\s*(["']?)([\w./:@-]+)\2,?$/i;
const HEADER = /^(?:server|x-powered-by):\s*(?=[a-z])/i;

/** Leave numeric Server labels to Windows Server and bare FROM operands to build stages. */
export function productLine(text: string): string {
  const line = text.trim();
  if (/[\r\n]/.test(line)) return text;
  const value = FROM.exec(line)?.[1] ?? IMAGE.exec(line)?.[3];
  if (value) return isImageReference(value) ? value : text;
  return line.replace(HEADER, '');
}

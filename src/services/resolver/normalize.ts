/**
 * @fileoverview Text normalization shared by the index and the matching rules. Both sides of every
 * comparison go through the same functions. All patterns run in linear time.
 * @module services/resolver/normalize
 */

/** Folds case, compatibility forms, diacritics, and trademark signs: `Café™` becomes `cafe`. */
export function fold(text: string): string {
  return text
    .replace(/[™®©]|\((?:tm|r)\)/gi, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

/**
 * Splits into folded words. Dots and plus signs inside a word survive, since they carry meaning in
 * versions and names (`.net`, `s21+`), and a sentence-ending dot does not.
 */
export function words(text: string): string[] {
  const found = fold(text).match(/[\p{L}\p{N}.+]+/gu) ?? [];
  return found.map(withoutTrailingDots).filter((word) => word !== '');
}

/**
 * Joins the words into one key, with `plus` and `+` as the same thing: `S21 Plus` and `s21+` agree,
 * and so do `Note 20` and `note20`, but `1.1` and `11` do not.
 */
export function compact(text: string): string {
  return words(text.replace(/\bplus\b/gi, '+')).join('');
}

/**
 * Folds the text and shortens spelled-out patch levels to the form release names use: `service pack
 * 3` and `sp 3` to `sp3`, `12c release 2` to `12c r2`, `2012R2` to `2012 r2`, `2008R2SP1` to `2008 r2
 * sp1`. A release followed by a dotted number is a version, as in `release 8.9`, and stays.
 */
export function contract(text: string): string {
  return fold(text)
    .replace(/\bservice pack (\d)/g, 'sp$1')
    .replace(/\bcumulative update (\d)/g, 'cu$1')
    .replace(/\b(cu|sp) (?=\d)/g, '$1')
    .replace(/\b(20\d\d)[ -]?(r\d)(?=[a-z])/g, '$1 $2 ')
    .replace(/\b(20\d\d)(?=(?:r|sp)\d(?!\d))/g, '$1 ')
    .replace(/\b(\d\w{0,7}) release (\d)\b(?!\.)/g, '$1 r$2')
    .replace(/\bupdate (\d)/g, 'u$1')
    .replace(/\btechnology level (\d)/g, 'tl$1');
}

/**
 * Splits a device or AI model name into tokens: ordinals become numbers and a plus sign its own
 * token, so `2nd generation` gives `2` and `generation`, and `S21+` gives `s21` and `plus`.
 */
export function modelTokens(text: string): string[] {
  const spelled = fold(text)
    .replace(/(?<=\d)(?:st|nd|rd|th)\b/g, '')
    .replace(/(?<=[a-z0-9])\+/g, ' plus ');
  const found = spelled.match(/[\p{L}\p{N}.]+/gu) ?? [];
  return found
    .map((token) => withoutTrailingDots(token).replace(/^\.+/, ''))
    .filter((token) => token !== '');
}

/** A label without its parenthesized and quoted parts: `2022 'Dallas' (LTS)` becomes `2022`. */
export function baseLabel(label: string): string {
  return label
    .replace(/\([^()]*\)|'[^']*'/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Joins the parts that hold text, separated by one space. */
export function joinText(...parts: readonly (string | undefined)[]): string {
  return parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
}

/** Whether a word is a number and nothing else: `8`, `17.9`. */
export function isDottedNumber(word: string): boolean {
  return /^\d+(?:\.\d+)*$/.test(word);
}

/** Splits a dotted number into components. Zero padding is dropped, so `17.09` equals `17.9`. */
export function numericParts(dotted: string): number[] {
  return dotted.split('.').map(Number);
}

/** Compares two versions component by component, with missing components as zero. */
export function compareNumbers(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Whether `version` begins with every component of `prefix`. */
export function startsWithNumbers(version: readonly number[], prefix: readonly number[]): boolean {
  return prefix.length <= version.length && prefix.every((part, i) => part === version[i]);
}

/** Whether a word begins like a version: `14`, `v1.2`, `22h2`. */
export function looksLikeVersion(word: string): boolean {
  return /^v?\d/.test(word);
}

function withoutTrailingDots(word: string): string {
  let end = word.length;
  while (end > 0 && word[end - 1] === '.') end--;
  return word.slice(0, end);
}

/**
 * @fileoverview A version text in the spellings the rules compare it in. A vendor's name or a shared
 * identifier has the same text read for many products, so each spelling is worked out once.
 * @module services/resolver/spelled-text
 */

import { codenameWords, compact, contract, nameWords, words } from './normalize.js';

/** A text with its words and its key, each worked out when a rule first asks for it. */
export class SpelledText {
  readonly text: string;
  #codenameWords: readonly string[] | undefined;
  #codenameWordSet: ReadonlySet<string> | undefined;
  #compact: string | undefined;
  #nameWords: readonly string[] | undefined;
  #nameWordSet: ReadonlySet<string> | undefined;
  #words: readonly string[] | undefined;

  constructor(text: string) {
    this.text = text;
  }

  /** The words, split from the numbers joined to them as well. The text has to be folded. */
  get codenameWords(): readonly string[] {
    this.#codenameWords ??= codenameWords(this.text);
    return this.#codenameWords;
  }

  get codenameWordSet(): ReadonlySet<string> {
    this.#codenameWordSet ??= new Set(this.codenameWords);
    return this.#codenameWordSet;
  }

  get compact(): string {
    this.#compact ??= compact(this.text);
    return this.#compact;
  }

  /** The words, split at hyphens and underscores as well. */
  get nameWords(): readonly string[] {
    this.#nameWords ??= nameWords(this.text);
    return this.#nameWords;
  }

  get nameWordSet(): ReadonlySet<string> {
    this.#nameWordSet ??= new Set(this.nameWords);
    return this.#nameWordSet;
  }

  get words(): readonly string[] {
    this.#words ??= words(this.text);
    return this.#words;
  }
}

/** A version as the caller wrote it, and as most rules read it. */
export class VersionText extends SpelledText {
  #readable: SpelledText | undefined;

  /** Folded and contracted, with single spaces and without quotes. */
  get readable(): SpelledText {
    this.#readable ??= new SpelledText(
      contract(this.text).replace(/["']/g, ' ').replace(/\s+/g, ' ').trim(),
    );
    return this.#readable;
  }
}

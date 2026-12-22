/**
 * @fileoverview Works through the texts of one call without keeping other callers waiting. One process
 * serves them all, so a long list gives the event loop a turn after each text it works out.
 * @module mcp-server/tools/shared/answer-each
 */

/** An input with its answer, which equal inputs share. */
export interface Answered<Input, Answer> {
  readonly answer: Answer;
  readonly input: Input;
}

/**
 * Answers each input, in order, and inputs with the same key only once. After each answer it works
 * out the event loop gets a turn, in which other calls are served and an abort arrives. Rejects with
 * the signal's reason once it is aborted.
 */
export async function answerEach<Input, Answer extends object>(
  inputs: readonly Input[],
  keyOf: (input: Input) => string,
  toAnswer: (input: Input) => Answer,
  signal: AbortSignal,
): Promise<Answered<Input, Answer>[]> {
  const known = new Map<string, Answer>();
  const answered: Answered<Input, Answer>[] = [];
  for (const input of inputs) {
    const key = keyOf(input);
    const shared = known.get(key);
    if (shared) {
      answered.push({ answer: shared, input });
      continue;
    }
    signal.throwIfAborted();
    const answer = toAnswer(input);
    known.set(key, answer);
    answered.push({ answer, input });
    await nextTurn();
  }
  signal.throwIfAborted();
  return answered;
}

/** Resolves on the next turn of the event loop. A resolved promise alone would not let one pass. */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

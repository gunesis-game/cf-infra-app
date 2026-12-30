/**
 * For testing only.
 * Lets actions with the same key happen one after the other, in the order that they were asked for.
 */
export class TestTurns {
  readonly #last = new Map<string, Promise<unknown>>();

  /** Runs the action once all earlier ones with this key are done, whether or not they failed. */
  async take<Result>(key: string, action: () => Promise<Result>): Promise<Result> {
    const turn = (this.#last.get(key) ?? Promise.resolve()).then(action, action);
    this.#last.set(key, turn);
    try {
      return await turn;
    } finally {
      if (this.#last.get(key) === turn) this.#last.delete(key);
    }
  }
}

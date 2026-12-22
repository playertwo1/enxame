/**
 * Read state.json and board.jsonl consistently without modifying the swarm directory.
 * Reads state -> board -> state again; if state changed during the read, retries up to `tries`.
 *
 * @param {() => Promise<string | null | undefined> | string | null | undefined} readState
 * @param {() => Promise<string | null | undefined> | string | null | undefined} readBoard
 * @param {{ tries?: number }} [options]
 * @returns {Promise<{ stateText: string, boardText: string, partial: boolean, tries: number }>}
 */
export async function stableRead(readState, readBoard, options = {}) {
  const maxTries = Math.max(1, Number.isFinite(options?.tries) ? Math.trunc(options.tries) : 3);
  let lastState = '';
  let lastBoard = '';

  for (let attempt = 1; attempt <= maxTries; attempt++) {
    const before = String((await readState()) ?? '');
    const boardText = String((await readBoard()) ?? '');
    const after = String((await readState()) ?? '');

    lastState = after;
    lastBoard = boardText;

    if (before === after) {
      return {
        stateText: after,
        boardText,
        partial: false,
        tries: attempt,
      };
    }
  }

  return {
    stateText: lastState,
    boardText: lastBoard,
    partial: true,
    tries: maxTries,
  };
}

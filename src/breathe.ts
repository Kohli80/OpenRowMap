/** Work without a pause that a finger does not notice, ms. */
const PIECE_MS = 40;

/** How long stopped work waits for the page to be left; then it goes on, because the user has stayed. */
const STOP_MS = 10_000;

let stoppedAt = -Infinity;

/** The page is about to be left: work that breathes waits, so that the next page does not wait for it. */
export function stopWork(): void {
  stoppedAt = performance.now();
}

/** Lets the browser handle taps and draw between two pieces of long work. */
export async function breathe(): Promise<void> {
  const { scheduler } = globalThis as { scheduler?: { yield?(): Promise<void> } };
  if (scheduler?.yield) await scheduler.yield();
  else await new Promise((resolve) => setTimeout(resolve));
  while (performance.now() - stoppedAt < STOP_MS) await new Promise((resolve) => setTimeout(resolve, 250));
}

/** Long work that yields wherever it may be interrupted. */
export type Steps<T> = Generator<void, T, void>;

/** Does the work in pieces of about PIECE_MS. */
export async function inPieces<T>(steps: Steps<T>): Promise<T> {
  let since = performance.now();
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    if (performance.now() - since < PIECE_MS) continue;
    await breathe();
    since = performance.now();
  }
}

/** Does all the work at once, for tests. */
export function atOnce<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

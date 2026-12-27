/** Wait before a failed download is tried again: doubled with every failure, up to LONGEST_MS. */
const FIRST_MS = 2000;
const LONGEST_MS = 60_000;

/** Remembers failed downloads, so they are not requested again in every frame and do not hold up the others. */
export class RetryDelay {
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Whether the file may be requested now. */
  ready(key: string): boolean {
    return this.now() >= (this.failures.get(key)?.until ?? -Infinity);
  }

  failed(key: string): void {
    const count = (this.failures.get(key)?.count ?? 0) + 1;
    this.failures.set(key, { count, until: this.now() + Math.min(LONGEST_MS, FIRST_MS * 2 ** (count - 1)) });
  }

  loaded(key: string): void {
    this.failures.delete(key);
  }
}

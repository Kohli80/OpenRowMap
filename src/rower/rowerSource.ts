import type { RowerMetrics } from './types';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

/**
 * A source of rowing data: the real rower over Web Bluetooth, or the simulator.
 * Sources emit partial metrics exactly as they arrive (one notification each);
 * merging them into a current view is the job of MetricsStore.
 */
export interface RowerSource {
  readonly kind: 'ble' | 'sim';
  readonly state: ConnectionState;
  connect(): Promise<void>;
  disconnect(): void;
  /** Called once per notification with the fields it carried. Returns an unsubscribe function. */
  onMetrics(listener: (metrics: RowerMetrics) => void): () => void;
  onStateChange(listener: (state: ConnectionState) => void): () => void;
}

/** Minimal typed event emitter for sources. */
export class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>();

  on(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(value: T): void {
    for (const listener of this.listeners) listener(value);
  }
}

/**
 * Merges partial notifications into the current metrics.
 * A field keeps its last reported value until a newer one arrives;
 * a field never reported stays undefined (unavailable, not zero).
 */
export class MetricsStore {
  private current: Readonly<RowerMetrics> = {};

  merge(partial: RowerMetrics): Readonly<RowerMetrics> {
    const next: RowerMetrics = { ...this.current };
    for (const [key, value] of Object.entries(partial) as Array<[keyof RowerMetrics, number | undefined]>) {
      if (value !== undefined) next[key] = value;
    }
    this.current = Object.freeze(next);
    return this.current;
  }

  get metrics(): Readonly<RowerMetrics> {
    return this.current;
  }

  /** Makes a field unavailable again, until it is reported anew. */
  forget(field: keyof RowerMetrics): void {
    const next = { ...this.current };
    delete next[field];
    this.current = Object.freeze(next);
  }

  isAvailable(field: keyof RowerMetrics): boolean {
    return this.current[field] !== undefined;
  }

  reset(): void {
    this.current = {};
  }
}

type Obligation<K, E, F> =
  { key: K; ordinal: number; event: E } | { key: K; ordinal: number; factor: F };

/** An ordered demand ledger contains native events and factored incidences.
 * A cohort fixes an admitted daughter and a prefix of an append-only
 * posting. Widening retrieves only newly requested typed dependency keys.
 * Interleaved events keep their original admission order across keys. */
export class NativeDemandLedger<K, E, F> {
  private readonly pending = new Map<K, Obligation<K, E, F>[]>();
  private ordinal = 0;

  private append(row: Obligation<K, E, F>): void {
    const list = this.pending.get(row.key);
    if (list) list.push(row); else this.pending.set(row.key, [row]);
  }
  event(key: K, event: E): void { this.append({ key, event, ordinal: this.ordinal++ }); }
  factor(key: K, factor: F): void { this.append({ key, factor, ordinal: this.ordinal++ }); }

  drain(keys: Iterable<K> | undefined, visitEvent: (event: E) => void,
    visitFactor: (key: K, factor: F) => void): void {
    const ready: Obligation<K, E, F>[] = [];
    for (const key of keys ?? this.pending.keys()) {
      const list = this.pending.get(key);
      if (!list) continue;
      this.pending.delete(key);
      for (const row of list) ready.push(row);
    }
    ready.sort((a, b) => a.ordinal - b.ordinal);
    for (const entry of ready) {
      if ("event" in entry) visitEvent(entry.event);
      else visitFactor(entry.key, entry.factor);
    }
  }
}

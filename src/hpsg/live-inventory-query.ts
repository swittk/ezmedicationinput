export interface LiveInventoryQuery {
  readonly value: boolean;
}

export type LiveInventoryIndex<Entry> = readonly (readonly Entry[] | undefined)[];
export type LiveInventoryPredicate<Sign> = (sign: Sign) => boolean;

interface QueryState<Sign> extends LiveInventoryQuery {
  value: boolean;
  matches: number;
  readonly predicate: LiveInventoryPredicate<Sign>;
}
interface QueryChange {
  readonly query: LiveInventoryQuery;
  readonly before: boolean;
  readonly after: boolean;
}

/** Boolean queries over the chart's original boundary rows. Predicates read
 * the actual Sign and immutable parameters. The chart calls the two publication
 * methods after its original writes; reading value never visits that history. */
export class LiveInventoryQueries<Sign, Entry extends { readonly sign?: Sign }> {
  private readonly indexes = new WeakMap<LiveInventoryIndex<Entry>,
    Map<number, Map<LiveInventoryPredicate<Sign>, QueryState<Sign>>>>();
  private readonly entries = new WeakMap<Entry, Map<QueryState<Sign>, boolean>>();

  constructor(private readonly changed?: (query: LiveInventoryQuery, before: boolean, after: boolean) => void) {}

  query(index: LiveInventoryIndex<Entry>, at: number, predicate: LiveInventoryPredicate<Sign>): LiveInventoryQuery {
    let boundaries = this.indexes.get(index);
    if (!boundaries) this.indexes.set(index, boundaries = new Map());
    let queries = boundaries.get(at);
    if (!queries) boundaries.set(at, queries = new Map());
    const known = queries.get(predicate);
    if (known) return known;

    const query: QueryState<Sign> = { value: false, matches: 0, predicate };
    queries.set(predicate, query);
    const row = index[at];
    if (row) for (let i = 0; i < row.length; i++) {
      const entry = row[i], memberships = this.memberships(entry);
      if (memberships.has(query)) continue;
      const sign = entry.sign, matches = sign !== undefined && predicate(sign);
      memberships.set(query, matches);
      if (matches) query.matches++;
    }
    // The first fold initializes the answer before it has any reader.
    query.value = query.matches > 0;
    return query;
  }

  publishRow(index: LiveInventoryIndex<Entry>, at: number, entry: Entry): void {
    const queries = this.indexes.get(index)?.get(at);
    if (!queries) return;
    const memberships = this.memberships(entry), changes: QueryChange[] = [];
    let read = false, sign: Sign | undefined;
    for (const query of queries.values()) {
      if (memberships.has(query)) continue;
      if (!read) { sign = entry.sign; read = true; }
      const matches = sign !== undefined && query.predicate(sign);
      memberships.set(query, matches);
      if (matches) this.adjust(query, 1, changes);
    }
    this.notify(changes);
  }

  publishSign(entry: Entry, nextSign: Sign | undefined): void {
    const memberships = this.entries.get(entry);
    if (!memberships) return;
    const changes: QueryChange[] = [];
    for (const [query, previous] of memberships) {
      const matches = nextSign !== undefined && query.predicate(nextSign);
      if (matches === previous) continue;
      memberships.set(query, matches);
      this.adjust(query, matches ? 1 : -1, changes);
    }
    this.notify(changes);
  }

  private memberships(entry: Entry): Map<QueryState<Sign>, boolean> {
    let memberships = this.entries.get(entry);
    if (!memberships) this.entries.set(entry, memberships = new Map());
    return memberships;
  }

  private adjust(query: QueryState<Sign>, difference: number, changes: QueryChange[]): void {
    query.matches += difference;
    const before = query.value, after = query.matches > 0;
    if (before === after) return;
    query.value = after;
    changes.push({ query, before, after });
  }

  private notify(changes: readonly QueryChange[]): void {
    // Every affected answer is current before the chart's Signal is notified.
    if (this.changed) for (const change of changes)
      this.changed(change.query, change.before, change.after);
  }
}

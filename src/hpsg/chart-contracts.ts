// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { Token } from "../parser-state";
import type { LiveInventoryIndex, LiveInventoryPredicate } from "./live-inventory-query";
import type { HpsgSign, HpsgMotherAcceptance } from "./signature";
export interface HpsgChartContext {
  tokens: Token[];
  /** Original live slot publication, installed only while this chart runs. */
  writeLiveProperty?(target: object, key: unknown, before: unknown, after: unknown): void;
  /** A Boolean witness over the original live chart row, maintained at publication. */
  hasLiveSign?(index: LiveInventoryIndex<{ readonly sign?: HpsgSign }>, at: number,
    predicate: LiveInventoryPredicate<HpsgSign>, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
}

// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { AdviceRelation, TextRange } from "../types";
import type { HpsgScheduleFeature } from "./signature";
export interface NativeElapsedPoint {
  readonly relation: AdviceRelation.After | AdviceRelation.In;
  readonly measure: NonNullable<HpsgScheduleFeature["relativeAdministrationInterval"]>;
  readonly range: TextRange;
  readonly timingReference?: "previous";
}

// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { HpsgActiveConstraint, HpsgInstructionDirective, HpsgType } from "./signature";
import type { AdviceRelation } from "../types";
import type { IndependentActionTechnique, ProcedureSequenceTechnique } from "./administration-technique";
import type { ProcedureMethodInterface } from "./procedure-method-interface";
export interface ProcedureSequenceConstraint extends HpsgActiveConstraint {
  /** The same closed, unmeasured member can receive Need without losing its sequence ports. */
  readonly localNeed?: import("./guarded-directive-domains-contracts").ScalarUnificationConstraint;
  /** The closed preparation also owns one independently nominated local Activity. */
  readonly localPreparationActivity?: import("./guarded-directive-domains-contracts").ScalarUnificationConstraint;
  /** A complete procedure Object can keep its own local Event without opening Need. */
  readonly localObjectActivity?: import("./guarded-directive-domains-contracts").ScalarUnificationConstraint;
  readonly kind: "procedure-sequence";
  readonly type: HpsgType;
  readonly traits: number;
  readonly members: number;
  readonly directives: number;
  readonly rows: number;
  readonly events: number;
  readonly relations: number;
  readonly features: number;
  readonly owned: number;
  readonly method: ProcedureMethodInterface;
  readonly ownerClosedSite?: true;
  readonly siteMembers?: true;
  /** Exact observable Site classes: 0, 1, 2, odd-many or even-many.
   * Undefined keeps interacting techniques or links open. */
  readonly siteArity?: SiteArity;
  readonly beginsWithSite?: true;
  readonly endsWithSite?: true;
  readonly technique: ProcedureSequenceTechnique;
  /** A positive preparation head may open an independent scope. */
  readonly preparationOnly?: true;
  /** The one selected duration Action retains its alternative role. */
  readonly singleDuration?: true;
  /** The native body is an associative list of independent positive Actions.
   * An exterior marker is not part of this proof until its join. */
  readonly serial?: true;
  /** Every internal edge has an associative Method and no technique effect. */
  readonly neutral?: true;
  /** Complete token support, including an attached exterior marker. */
  readonly spanStart: number;
  readonly spanEnd: number;
  /** Closed body source support, excluding an exterior marker. */
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly first: ProcedureSequenceBoundary;
  readonly last: ProcedureSequenceBoundary;
  readonly markerSide?: "leading" | "trailing";
  readonly marker?: ProcedureSequenceMarkerConstraint;
}
export interface ProcedureSequenceMarkerConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-sequence-marker";
  readonly type: "connector-sign";
  readonly traits: number;
  readonly members: 0;
  readonly rows: 0;
  readonly features: 0;
  readonly owned: 0;
  readonly relation: AdviceRelation.Before | AdviceRelation.After | AdviceRelation.Then;
  readonly implicit?: true;
  /** The same marker also marks an original action conjunct. */
  readonly coordinates?: true;
  readonly spanStart: number;
  readonly spanEnd: number;
  readonly sourceStart: number;
  readonly sourceEnd: number;
}
export interface ProcedureSequenceBoundary {
  readonly actionStart: number;
  readonly actionEnd: number;
  readonly originStart: number;
  readonly originEnd: number;
  readonly headStart: number;
  readonly headEnd: number;
  readonly activityForm: HpsgInstructionDirective["activityForm"];
  readonly nonfinite: boolean;
  readonly cleansing: boolean;
  readonly terminalRinse?: boolean;
  readonly localNominalAdvice?: true;
  /** Original singleton boundary observation. The selected path and its
   * positions are carried separately by the whole producing interface. */
  readonly technique: IndependentActionTechnique;
}
export type SiteArity = 0 | 1 | 2 | 3 | 4;

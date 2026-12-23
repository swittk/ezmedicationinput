// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { EventOffsetQuantity } from "./selected-position-offsets";
import type { HpsgScheduleFeature, HpsgSiteFeature, HpsgSynsem, HpsgInstructionFeature, HpsgConditionFeature } from "./signature";
import type { AdviceRelation, AdviceArgument, CanonicalActivityTimingExpr, TextRange, AdviceFrame, EventTiming, CanonicalAdditionalInstructionExpr, CanonicalEvidence } from "../types";
import type { EventTimingExpression } from "../event-timing-expression";
export interface HpsgEventComplement extends HpsgEventHead {
  /** This daughter is authored without its own event governor. */
  bare?: true;
  nominal: HpsgEventNominal;
  /** Exact Immediate modifier daughter, distinct from an authored numeric zero. */
  immediateSource?: TextRange;
  /** Relation selection can specialize a bare daypart into its corresponding meal. */
  timing?: EventTiming;
  connector: string;
  /** Actual neutral source boundary retained by a completed local Time list. */
  positionBoundary?: true;
}
export interface HpsgEventHead {
  start: number;
  end: number;
  relation?: EventRelation;
  quantity?: EventOffsetQuantity;
  /** A calendar determiner requires an Event or meal as its complement. */
  recurring?: true | "calendar";
  /** Intrinsic counted/alternate cadence, completed by this head's actual nominal. */
  cadence?: Pick<HpsgScheduleFeature, "period" | "periodUnit" | "frequency" | "frequencyMax" | "timingCode">;
  /** An authored connector supplies no executable temporal relation. */
  unresolved?: true;
  /** A non-temporal nominal governor selected by the advice lexicon. */
  nominalRelation?: AdviceRelation;
  /** Explicit non-offset governor retained for the selected action argument. */
  argumentRelation?: AdviceRelation;
}
export type EventRelation = "before" | "after" | "with" | "without";
export interface HpsgEventNominal {
  /** The Event expression itself supplies the position without a configured noun. */
  lexicalPosition?: true;
  /** The noun is a MealState, but the complete modified phrase has no registered meaning. */
  modifiedMealState?: true;
  /** The selected meal qualifies a shorter lexical Event at the same head. */
  qualifiedEventHead?: true;
  start: number;
  end: number;
  kind: "qualified-meal" | "event" | "substance" | "material" | "activity" | "opaque";
  event?: EventTimingExpression;
  /** The lexical lead is retained for the registered sleep/wake relation entries. */
  lead: string;
  argument?: AdviceArgument;
  /** A registered activity or complete phase nominal selected by the lexical daughter. */
  temporalActivity?: CanonicalActivityTimingExpr["activity"];
  /** The nominal can anchor a measure. A predicate remains a clause. */
  eventPhase?: "nominal" | "verbal";
  /** Registered compounds are more specific lexical entries than their event prefix. */
  specificity: number;
  /** Selected nominal-internal material adjuncts retain their complete daughter scope. */
  adjuncts?: readonly HpsgEventComplement[];
  /** A selected procedural location remains inside this activity nominal. */
  locations?: readonly { site: HpsgSiteFeature; source: TextRange }[];
  /** A complete selected action retains its actual constituent under the event. */
  action?: AdviceFrame;
  actionSynsem?: HpsgSynsem;
  /** An actual unheaded administration retains its selected Amount endpoint. */
  administrationRange?: TextRange;
  /** A recipient belongs to the actual administration Action or to the
   * open Activity noun awaiting its own direct Site. */
  siteValence?: "action" | "nominal";
}
export interface HpsgEventSelection {
  kind: "complement" | "coordination" | "relation-coordination" | "daypart-relation";
  start: number;
  end: number;
  source: TextRange;
  /** The selected Activity or Event time begins an instruction, before its head. */
  initialActivity?: true;
  /** Authored text of this actual Event daughter, independent of diagnostic evidence. */
  sourceText: string;
  daughters: readonly HpsgEventComplement[];
  /** Actual unqualified Event daughter selected before an Immediate modifier. */
  immediateBase?: HpsgEventSelection;
  /** Each alternative head selects the whole conjunctive nominal daughter. */
  alternativeDaughters?: readonly (readonly HpsgEventComplement[])[];
  coordination?: "conjunction" | "disjunction";
  /** Complete non-schedule arguments selected by this phrase for its actual action governor. */
  arguments?: readonly AdviceArgument[];
  /** Exact alternatives retained until the actual governing action selects scope. */
  timing?: {
    schedule: HpsgScheduleFeature;
    arguments: readonly AdviceArgument[];
    instruction: CanonicalAdditionalInstructionExpr;
    anchors?: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["eventAnchors"]>;
  };
  /** The selected local row travels with this actual event daughter. */
  instruction?: HpsgInstructionFeature;
  /** Typed evidence for a local row and its complete Action at selected publication. */
  materialPublication?: { owner: AdviceFrame; complement: AdviceFrame; ownerText: string; evidence: CanonicalEvidence };
  owner?: AdviceFrame;
  condition?: HpsgConditionFeature;
  /** An unregistered temporal noun remains open until it selects a directive. */
  representation?: "schedule" | "instruction" | "condition";
  /** Selected administration identity shared with the closed temporal anchors. */
  administration?: { head: TextRange; refines?: TextRange };
  /** Selected local reference advice after the actual Amount already owns
   * its administration positions. This exact source cannot add a position. */
  positionedReference?: {
    readonly previousDose: NonNullable<HpsgSynsem["head"]["dose"]>;
    readonly previousMethod: NonNullable<HpsgSynsem["head"]["method"]>;
    readonly reference: AdviceFrame;
    readonly source: TextRange;
  };
  /** Proved regimen-governor inheritance survives later phrase composition. */
  inheritedAdministration?: true;
}
export type HpsgEventSyntax =
  | { kind: "nominal"; nominal: HpsgEventNominal }
  | { kind: "head"; heads: readonly HpsgEventHead[]; coordination?: "conjunction" | "disjunction" }
  | { kind: "modifier"; text: string; article: boolean }
  | { kind: "measure"; quantity: EventOffsetQuantity; start: number }
  | { kind: "measure-choice"; quantity: EventOffsetQuantity; tail: Extract<HpsgEventSyntax, { kind: "tail" }>; start: number }
  | { kind: "connector"; connector: string; coordination: "conjunction" | "disjunction" }
  | { kind: "tail"; connector: string; coordination: "conjunction" | "disjunction"; daughter: HpsgEventSyntax;
      positionOnly?: true }
  | { kind: "clock-reference"; head: HpsgEventHead; nominal: HpsgEventNominal;
      argument: AdviceArgument; components: NonNullable<AdviceArgument["components"]>;
      link?: { connector: string; range: TextRange } }
  | { kind: "positions"; modifiers: readonly HpsgSynsem[]; shared: HpsgSynsem; links: readonly TextRange[];
      /** A selected postfix cadence governs the whole local position vector. */
      cadence?: HpsgSynsem }
  | { kind: "phrase"; selection: HpsgEventSelection };

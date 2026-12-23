// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { RouteCode, ParseOptions, TextRange, AdviceFrame } from "../types";
import type { HpsgSign, HpsgActiveConstraint, HpsgMotherTraits, HpsgSynsem, HpsgSiteFeature } from "./signature";
import type { SourceVector, JoinedCoverage } from "./source-history";
import type { evidenceHistory, EvidenceHistory } from "./evidence-history";
import type { HpsgEventSelection } from "./event-constituents-contracts";
import type { IndependentActionTechnique } from "./administration-technique";
import type { ProcedureSequenceConstraint } from "./procedure-sequence-domains-contracts";
import type { ProcedureSequenceSource } from "./procedure-sequence-source";
import type { HpsgConditionInput } from "./condition-input";
import type { PreparedTransferConstraint, ScalarUnificationConstraint, GuardedScalarConstraint, ScopePredicateConstraint } from "./guarded-directive-domains-contracts";
import type { ProcedureAtomConstraint } from "./procedure-method-domains-contracts";
import type { ProcedureMethodSource } from "./procedure-method-source";
export const enum BoundaryRole {
  Open = 0, Administration = 1, Schedule = 2, Recurring = 4,
  Command = 8, WarningList = 16,
  Timing = Administration | Schedule | Recurring,
  Commands = Command | WarningList
}
export interface HpsgUnificationContext {

  normalizeSiteText(text: string): string;
  isCompatibleRouteRefinement(current: RouteCode | undefined, next: RouteCode): boolean;
  sourceTokens?: HpsgSign["tokens"];
  sourceText?(start: number, end: number): string;
  sourceLocale?: string;
  options?: ParseOptions;
  /** Selected Immediate and Repeat source for a local Need with an independently measured OR peer. */
  measuredRepeatNeedChoice?: {
    readonly byEnd: ReadonlyMap<number, { readonly unit: string; readonly repeatStart: number }>;
    readonly starts: ReadonlySet<number>;
  };
  /** A terminal named Event completes the original measured Need's own Repeat. */
  measuredRepeatNeedPosition?: ReadonlyMap<number, {
    readonly unit: string; readonly repeatStart: number; readonly event: TextRange; readonly amount: HpsgSign;
  }>;
}
export interface IndependentActionSource extends NativePayloadSource {
  readonly head: HpsgSynsem["head"];
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly actions: SourceVector<AdviceFrame>;
  readonly instructions: SourceVector<IndependentInstruction>;
  readonly events: SourceVector<HpsgEventSelection>;
  readonly directives: SourceVector<IndependentDirective>;
  readonly coordinations: SourceVector<IndependentCoordination>;
  readonly firstAction: AdviceFrame;
  readonly lastAction: AdviceFrame;
  readonly firstDirective: IndependentDirective;
  readonly lastDirective: IndependentDirective;
  readonly incoming: HpsgSynsem["cont"]["coordinationMarker"];
  readonly terminal: HpsgSynsem["cont"]["instructionRelationMarkers"];
  readonly site: HpsgSiteFeature | undefined;
  readonly siteIndices: SourceVector<number> | undefined;
  readonly technique: IndependentActionTechnique;
  readonly path: HpsgSynsem["cont"]["administrationTechnique"];
  readonly selected?: () => HpsgSynsem;
}
export interface NativePayloadSource {
  readonly producing: HpsgActiveConstraint;
  readonly nativeSign?: HpsgSign;
  readonly type: HpsgSign["type"];
  readonly span: HpsgSign["span"];
  readonly tokens: SourceVector<HpsgSign["tokens"][number]>;
  readonly firstToken: HpsgSign["tokens"][number];
  readonly lastToken: HpsgSign["tokens"][number];
  readonly coverage: number[] | JoinedCoverage;
  readonly fs: HpsgSign["fs"];
  readonly history: ReturnType<typeof evidenceHistory>;
  readonly score: number;
  readonly traits: HpsgMotherTraits;
  readonly selection?: SelectedConstruction;
  readonly siteIndices?: SourceVector<number>;
  sign?: HpsgSign;
}
export type SelectedConstruction = import("./constructions-contracts").HpsgConstructionSelection;
export type IndependentInstruction = NonNullable<HpsgSynsem["valence"]["instructions"]>[number];
export type IndependentDirective = NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>[number];
export type IndependentCoordination = NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number];
export interface NativeProcedureSequenceSource extends NativePayloadSource {
  readonly kind: "procedure-sequence";
  readonly producing: ProcedureSequenceConstraint;
  readonly procedure: ProcedureSequenceSource;
  readonly incoming: HpsgSynsem["cont"]["coordinationMarker"];
  readonly terminal: HpsgSynsem["cont"]["instructionRelationMarkers"];
  readonly selected: () => HpsgSynsem;
}
export type NativeUnificationSource = IndependentActionSource | NativeMarkerSource |
  NativeConditionScopeSource | PreparedTransferSource | ProcedureEventInputSource |
  BoundProcedureEventSource | NativeScalarOperandSource | ProcedureMethodInputSource | BoundProcedureMethodSource |
  NativeProcedureSequenceSource;
export interface NativeMarkerSource extends NativePayloadSource {
  readonly kind: "marker";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}
export interface NativeConditionScopeSource<TProducing extends HpsgActiveConstraint = HpsgActiveConstraint>
  extends NativePayloadSource {
  readonly producing: TProducing;
  readonly history: EvidenceHistory;
  readonly recordSchedule: boolean;
  readonly operation: "scope";
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly conditionPredicate: HpsgSign;
  readonly selectedScheduleDaughters?: HpsgSign["selectedScheduleDaughters"];
  readonly siteIndices?: SourceVector<number>;
}
export type HpsgFinalizationInput = HpsgSign | (HpsgConditionInput & {
  readonly history: ReturnType<typeof evidenceHistory>;
});
export type PreparedTransferSource = NativePreparedTransferSource |
  MarkedPreparedTransferSource | PreparedAdministrationSource;
export interface NativePreparedTransferSource extends PreparedTransferFields {
  readonly stage: "preparation" | "recipient";
  readonly nativeSign: HpsgSign;
}
export interface PreparedTransferFields extends NativePayloadSource {
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly kind: "prepared-transfer";
  readonly producing: PreparedTransferConstraint;
  readonly semantic: HpsgSynsem;
  readonly actions: SourceVector<AdviceFrame>;
  readonly directives: NonNullable<HpsgSynsem["valence"]["instructionDirectives"]>;
  readonly coordinations: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>;
}
export interface MarkedPreparedTransferSource extends PreparedTransferFields {
  readonly stage: "marked";
}
export interface PreparedAdministrationSource extends PreparedTransferFields {
  readonly stage: "administration";
}
export interface ProcedureEventInputSource extends NativePayloadSource {
  readonly kind: "procedure-action" | "procedure-event";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}
export interface BoundProcedureEventSource extends IndependentActionSource {
  readonly type: "head-adjunct-phrase";
  readonly kind: "bound-procedure-event";
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
}
export type NativeScalarOperandSource = NativeScalarInputSource<NativeScalarInputConstraint> |
  NativeScalarUnificationSource<NativeScalarResultConstraint>;
export interface NativeScalarInputSource<TProducing extends NativeScalarInputConstraint = ScalarUnificationConstraint>
  extends NativeScalarSourceBase<TProducing> {
  readonly kind: "scalar-input";
  readonly nativeSign: HpsgSign;
}
export type NativeScalarInputConstraint = NativeScalarResultConstraint;
export type NativeScalarResultConstraint = ScalarUnificationConstraint | GuardedScalarConstraint | ScopePredicateConstraint;
export interface NativeScalarSourceBase<TProducing extends NativeScalarInputConstraint> extends NativePayloadSource {
  readonly producing: TProducing;
  readonly semantic: HpsgSynsem;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly selectedScheduleDaughters?: HpsgSign["selectedScheduleDaughters"];
}
export interface NativeScalarUnificationSource<TProducing extends NativeScalarResultConstraint = ScalarUnificationConstraint>
  extends NativeScalarSourceBase<TProducing> {
  readonly kind: "scalar-unification";
  readonly conditionPredicate?: HpsgSign;
  readonly history: EvidenceHistory;
  /** The original factory records this only after its live native acceptance. */
  readonly recordSchedule: boolean;
}
export interface ProcedureMethodInputSource extends NativePayloadSource {
  readonly kind: "procedure-method" | "procedure-material";
  readonly nativeSign: HpsgSign;
  readonly semantic: HpsgSynsem;
}
export interface BoundProcedureMethodSource extends NativePayloadSource {
  readonly kind: "bound-procedure-method";
  readonly producing: ProcedureAtomConstraint;
  readonly history: EvidenceHistory;
  readonly conditionInput: HpsgFinalizationInput & Pick<HpsgSign, "construction" | "warnings">;
  readonly type: "head-adjunct-phrase";
  readonly semantic: HpsgSynsem;
  /** Present only for the separately declared growing sequence extension. */
  readonly method?: ProcedureMethodSource;
}

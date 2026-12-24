import type { NominalSiteWording } from "../body-site-nominal-wording";
import type { NativeUnificationSource } from "./unification-contracts";
import type { HpsgFeatureValue } from "./type-system";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { HpsgUtterance } from "./utterance-model";
import { ActionArgumentIndex, intrinsicActionDirective } from "./action-binding";
import { isFirstAdministrationReference } from "../instruction-concept-terminology";
import type { HpsgSigSegment } from "./segmenter";
import type { HpsgEventSyntax, HpsgEventSelection } from "./event-constituents-contracts";
import { recordAscendingCoverage } from "./source-history";
import { hasRecurringSchedule } from "./schedule-recurrence";
import type { CanonicalEvidence, CanonicalSigClause, CanonicalScheduleExpr, ParseOptions } from "../types";
import type { MedicationDateListMatch } from "../date-interpretation";
import {
  AdviceArgument,
  CanonicalInstructionCondition,
  AdviceFrame,
  AdviceRelation,
  CanonicalDoseRange,
  CanonicalClinicalAdjuncts,
  CanonicalAdditionalInstructionExpr,
  CanonicalActivityTimingExpr,
  CanonicalCalendarEventExpr,
  CanonicalCycleDayConstraint,
  CanonicalDosePeriodMaximumExpr,
  CanonicalOccurrenceCapExpr,
  AdministrationTargetCoordinationKind,
  CanonicalScheduleSemanticField,
  CanonicalLexicalCategory,
  BodySiteRestriction,
  BodySiteRestrictionPredicate,
  BodySiteSpatialRelation,
  EventTiming,
  FhirCoding,
  FhirDayOfWeek,
  FhirPeriodUnit,
  FhirPrimitiveElement,
  FhirQuantity,
  MedicationCondition,
  MedicationInstructionActionDefinition,
  RouteCode,
  PrnReasonLookupRequest,
  SiteCodeLookupRequest,
  TextRange
} from "../types";
import { Token, type ParserState } from "../parser-state";
import { signFeatureStructure } from "./feature-structure";
import type { HpsgFeatureNode } from "./type-system";

/** Occupied valences of the same signed measured head. A Count or Clock
 * does not occupy its independent Course slot. */
export const enum ProhibitionSlot { Head = 1, Time = 2, Need = 4, Course = 8, Cadence = 16, Day = 32, Route = 64 }

export type HpsgType =
  | "sign"
  | "word-sign"
  | "choice-header-sign"
  | "event-nominal-sign"
  | "event-modifier-sign"
  | "event-nominal-phrase"
  | "event-head-sign"
  | "event-measure-sign"
  | "event-coordinator-sign"
  | "event-head-phrase"
  | "event-complement-phrase"
  | "event-coordination-phrase"
  | "event-coordination-tail"
  | "utterance-adjunct-phrase"
  | "utterance-phrase"
  | "utterance-coordination-tail"
  | "phrase-sign"
  | "headed-phrase"
  | "head-complement-phrase"
  | "head-adjunct-phrase"
  | "head-marker-phrase"
  | "procedure-sequence-phrase"
  | "conditional-instruction-phrase"
  | "coordination-phrase"
  | "site-coordination-phrase"
  | "clause-sign"
  | "administration-clause"
  | "method-sign"
  | "route-sign"
  | "site-sign"
  | "site-relative-marker-sign"
  | "site-predicate-sign"
  | "site-relative-clause"
  | "restricted-site-phrase"
  | "recurring-course-phrase"
  | "dose-sign"
  | "schedule-sign"
  | "prn-sign"
  | "procedure-duration-sign"
  | "instruction-sign"
  | "conditional-sign"
  | "clinical-adjunct-sign"
  | "guard-predicate-sign"
  | "guard-operator-sign"
  | "guard-marker-sign"
  | "guard-predicate-phrase"
  | "guard-coordination-tail"
  | "guard-negation-phrase"
  | "medication-guard-phrase"
  | "adjustment-sign"
  | "connector-sign";

export interface HpsgEvidence {
  rule: string;
  /** Canonical provenance comes from the typed lexical sign, not its rule ID. */
  lexicalCategory?: CanonicalLexicalCategory;
  /** Selected connective retained for canonical graph projection. */
  coordination?: HpsgCoordinationMarkerFeature["coordination"];
  tokenIndices: number[];
  /** Route lexical evidence identifies a registered constituent at a chart split. */
  routeLexeme?: RouteCode;
  configuredRoute?: true;
  /** Lexical evidence that a schedule field is an inferred, construction-local default. */
  scheduleDefault?: "daily-frequency" | "weekday-recurrence";
  /** Exact typed schedule fields contributed by this lexical evidence. */
  scheduleFields?: CanonicalScheduleSemanticField[];
}

export type HpsgConstructionKind =
  | "utterance"
  | "head-complement"
  | "head-adjunct"
  | "head-marker"
  | "procedure-sequence"
  | "conditional-instruction"
  | "coordination"
  | "administration-clause"
  | "generic";

export type HpsgConstructionOperation =
  | "compose-utterance"
  | "unify"
  | "scope"
  | "form-site-relative"
  | "restrict-site"
  | "locate-site"
  | "coordinate-actions"
  | "repeat-course";

export interface HpsgConstruction {
  kind: HpsgConstructionKind;
  operation?: HpsgConstructionOperation;
  headSide?: "left" | "right";
  leftType: HpsgType;
  rightType: HpsgType;
}


export type HpsgAdministrationDurationValence = Pick<MedicationInstructionActionDefinition,
  "administrationDurationIntroducers" | "administrationDurationUnitsByIntroducer">;

/** The selected temporal daughter retains grammatical attachment, never a second quantity. */
export interface HpsgDurationComplement {
  kind: "duration" | "relative-interval";
  selectedScope?: "administration";
  sourceRange: TextRange;
  introducer?: string;
  relation?: AdviceRelation;
  pairedRange?: true;
  treatmentOrigin?: true;
  /** A posterior interval selects the preceding occurrence. If that origin is
   * contingent, the interval remains reviewable until that dose is observed. */
  timingReference?: "previous" | "actual-previous";
  /** A civil interval keeps its unresolved origin until an actual phase sequence selects it. */
  phaseOrigin?: "treatment-start" | "unresolved";
  /** This selected duration starts after the preceding authored course. */
  followsCourse?: true;
}

/** Selected source order for duration valence; these facts are consumed before canonical projection. */
/** A clock daughter retains its own values and source through phrase composition. */
export interface HpsgClockDaughter {
  sourceRange: TextRange;
  values: readonly string[];
  /** Exact lexical Time nominals, separate from a governor/list's full range. */
  arguments?: readonly AdviceArgument[];
  /** Actual lexical clock governor, distinct from an exact dosing point. */
  relation?: AdviceRelation;
  owner?: AdviceFrame;
  selectedScope?: "administration" | "procedure";
}

/** A measured Activity keeps its exact lexical timing contribution through composition. */
/** A selected bound/calendar daughter retains its existing schedule value. */
export interface HpsgScheduleConstraintDaughter {
  /** Original token interval and effective point of one selected clock operand. Its lexical daughters can include a corroborating daypart. */
  coordinatedClock?:{readonly start:number;readonly end:number;readonly clock:string};
  /** A medication occurrence noun binds a dose ceiling, even next to a procedure. */
  occurrenceScope?: "medication" | "generic";
  /** Actual Amount daughter of an unheaded prescription; not an inferred instruction Action. */
  nominalOwner?: AdviceArgument;
  sourceRange: TextRange;
  /** The complete authored count nominal can attach to a selected local action. */
  argument?: AdviceArgument;
  value: HpsgScheduleFeature;
  owner?: AdviceFrame;
  selectedScope?: "administration" | "procedure";
}

export interface HpsgTemporalValence {
  constraints?: HpsgScheduleConstraintDaughter[];
  clocks?: HpsgClockDaughter[];
  weeklySelectorFrequency?: true;
  independentFrequency?: true;
  /** The uncounted daily cadence licenses a later explicit cardinal frequency. */
  dailyFrequencyDefault?: true;
  /** Authored cadence, including a period-only daughter, independent of a weekday selector. */
  independentCadence?: true;
  /** Uncounted cadence daughters that admit a preceding cardinal frequency. */
  countCadences?: TextRange[];
  /** A discharged temporal marker retains its connective and whether
   * punctuation alone supplied the link. */
  coordinationRanges?: Array<TextRange & Pick<HpsgCoordinationMarkerFeature, "coordination" | "implicit">>;
  /** Exact event values selected by lexical or phrase daughters, with their source owner. */
  eventAnchors?: Array<{
    event: EventTiming;
    sourceRange: TextRange;
    /** Actual registered Time argument retained by this lexical anchor. */
    lexicalArgument?: AdviceArgument;
    owner?: AdviceFrame;
    selectedScope?: "administration" | "procedure";
    phraseRange?: TextRange;
    onset?: true;
    /** Only an ungoverned selected lexical event can inherit a shared relation. */
    bare?: true;
    relation?: "before" | "after" | "with";
    nominalEvent?: EventTiming;
    nominalEllipsis?: Readonly<Partial<Record<EventTiming, EventTiming>>>;
    /** Selected action ownership, kept as source identity rather than reparsed wording. */
    administration?: { head: TextRange; refines?: TextRange };
  }>;
  /** Selected civil onset; later clock refinement never reparses its source. */
  dayOnset?: { event?: EventTiming; sourceRange: TextRange };
  durations?: HpsgDurationComplement[];
  doseRanges?: TextRange[];
  recurrenceRanges?: TextRange[];
  continuingOnset?: true;
  singleDayOnset?: true;
  /** Allowance supplied by single-day closure, not an authored count or course. */
  singleDayDefault?: "count" | "duration";
  independentPhaseOrigin?: true;
  /** A labelled period is a prospective phase, not a duration in isolation. */
  periodHeader?: { unit: FhirPeriodUnit.Day | FhirPeriodUnit.Week; ordinal: number; openEnded: boolean; sourceRange: TextRange };
}

export interface HpsgMethodFeature {
  /** Selected lexical default licenses; context and explicit daughters take precedence. */
  defaultRoute?: RouteCode;
  usesSiteRoute?: true;
  verb: string;
  /** The registered product specializes an otherwise generic support head. */
  productFormKey?: string;
  /** Actual Action selected by this complete lexical Method construction. */
  actionOwner?: AdviceFrame;
  /** Token extent of a complete registered compound head, independent of display. */
  lexicalHeadLength?: number;
  sourceRange?: TextRange;
  /** Source heads unified as the same administration method. Procedure heads stay separate. */
  sourceRanges?: TextRange[];
  /** The short material complement requires a measured preparation daughter. */
  requiresPreparation?: true;
  /** Selected medication nominal explicitly referring to an existing amount. */
  doseReference?: { frame: AdviceFrame; argument: AdviceFrame["args"][number]; unit?: string };
  durationValence?: HpsgAdministrationDurationValence;
  /** An unqualified registered support head admits a more specific method. */
  supportVerb?: true;
  /** The registered head can consume a selected preparation treatment target. */
  applicationVerb?: true;
  /** Intrinsic procedure license; actual daughters select its scope. */
  procedureHead?: true;
  headClass?: "administration" | "procedure";
  text?: string;
  textElement?: FhirPrimitiveElement;
  coding?: FhirCoding;
}

export interface HpsgRouteFeature {
  /** A bare stock alias that also introduces a Site cannot displace an existing route by itself. */
  ambiguousAnchor?: "closed" | "open";
  code: RouteCode;
  /** Source of the actual lexical route daughter, including a method/site entailment. */
  sourceRange?: TextRange;
  /** Actual same-route daughters retained when lexical sources compose. */
  sourceRanges?: TextRange[];
  productFormKey?: string;
  attachmentClass?: "administration" | "procedure";
  text?: string;
}

export interface HpsgAdministrationTargetFeature {
  nominalWording?: NominalSiteWording;
  /** Route compatibility selected with this anatomical lexical definition. */
  routeHint?: RouteCode;
  /** This lexical anatomy explicitly licenses treatment-target continuation. */
  treatmentLocus?: true;
  /** The selected nominal itself requests a separate amount at each target. */
  distributive?: true;
  attachmentClass?: "administration" | "procedure";
  text?: string;
  i18n?: Record<string, string>;
  source?: "abbreviation" | "text" | "selection" | "resolver";
  coding?: FhirCoding;
  spatialRelation?: BodySiteSpatialRelation;
  restrictions?: BodySiteRestriction[];
  lookupRequest?: SiteCodeLookupRequest;
  administrationTargetCount?: number;
  range?: TextRange;
}

export type HpsgSiteCoordinationWording =
  | { kind: "site"; text?: string; i18n?: Record<string, string>; nominalWording?: NominalSiteWording; grouped: boolean;
      restrictions?: BodySiteRestriction[]; canRenderRestriction: boolean; spatialRelation?: BodySiteSpatialRelation }
  | { kind: "coordination"; connector: "and" | "or"; left: HpsgSiteCoordinationWording; right: HpsgSiteCoordinationWording };

export interface HpsgSiteCoordinationFeature {
  coordination: AdministrationTargetCoordinationKind;
  sourceText: string;
  range: TextRange;
  targets: HpsgAdministrationTargetFeature[];
  wording?: HpsgSiteCoordinationWording;
  /** This view already owns one recipient, while retaining the authored group. */
  selectedTargetIndex?: number;
}

export interface HpsgSiteFeature extends HpsgAdministrationTargetFeature {
  /** Original shorthand reaffirming this positively selected anatomical address. */
  restatedAt?:TextRange;
  /** Complete anatomical nominal selected by an actual article daughter. */
  nominalRange?: TextRange;
  /** Registered side available to the anatomical head of its selected conjunction. */
  lateralComplement?: string;
  /** A bare side cannot close as a Site without that selected anatomical head. */
  lateralComplementRequired?: true;
  /** Registered locative governor of this anatomical lexical daughter. */
  locativeGovernor?: AdviceRelation;
  /** An intrinsic locative daughter has no selected anatomical nominal head. */
  locationOnly?: true;
  /** Selected transfer argument. Its provisional lexical Site supplies a
   * terminology request, without supplying an administration target. */
  destination?: AdviceArgument;
  /** A selected recipient belongs to its authored action head. */
  actionOwner?: AdviceFrame;
  /** Actual application daughter sharing a licensed preparation target. */
  administrationOwner?: AdviceFrame;
  /** Cleansing daughters that explicitly continue this preparation target. */
  preparationHeads?: readonly AdviceFrame[];
  coordination?: HpsgSiteCoordinationFeature;
}

/** A selected event endpoint, carried by an actual action or dose daughter. */
export interface HpsgInstructionRelationEndpoint {
  sourceRange: TextRange;
  /** Actual authored Amount of a headless administration, never an invented Action. */
  nominal?: AdviceArgument;
  action?: AdviceFrame;
  administration?: true;
}

/** A connective daughter awaiting its two selected event daughters. */
export interface HpsgInstructionRelationMarker {
  kind: AdviceRelation;
  sourceRange: TextRange;
  implicit?: true;
}

/** A completed main-chart relation. The graph compiler only indexes its endpoints. */
export interface HpsgInstructionRelation {
  kind: AdviceRelation;
  from: HpsgInstructionRelationEndpoint;
  to: HpsgInstructionRelationEndpoint;
  sourceRange: TextRange;
  implicit?: true;
}

export interface HpsgInstructionDirective {
  /** This selected calendar disjunction filled this frame’s Time, not its executable exclusion. */
  alternativeTime?: { readonly argument: AdviceArgument; readonly marker: TextRange };
  /** Independently authored Event needed to close this Action at its exact source. */
  pendingEvent?: TextRange;
  /** A competing short reading leaves this Time to a separate governor. */
  pendingCalendar?: TextRange;
  frame: AdviceFrame;
  head: TextRange;
  explicit?: true;
  /** Selected conjunction after this independent directive and before
   * the separately measured administration it precedes. */
  independentRightBoundary?: HpsgCoordinationMarkerFeature;
  /** Direct Site of an undosed procedural Method before a local indication. */
  indicatedSite?: AdviceArgument;
  /** This lexical prefix requires an already established coordinated directive. */
  dependent?: true;
  /** The selected lexical head owns guarded safety advice. */
  safetyScopeTarget?: true;
  /** Intrinsic registered verbal form; its scope is selected by a mother. */
  activityForm?: "nonfinite" | "dual-use";
  /** A complete registered head supplies its own complement. */
  implicitComplement?: true;
  /** Declared direct nominal role of this actual intrinsic lexical head. */
  directObjectRole?: import("../types").AdviceArgumentRole.Object;
  /** Selection declared by the actual lexical head, independent of its surface alias. */
  directObjectCategory?: "recipient";
  /** Two separate licensed daughters of this original measured Action. */
  readonly directDoseNominal?: { readonly object: AdviceArgument; readonly amount: AdviceArgument };
  /** Intrinsic nominal operands retained beside their provisional whole Object.
   * The selected argument discharge determines whether this obligation is still active. */
  directObjectCoordinations?: readonly {
    argument: AdviceArgument; left: AdviceArgument; right: AdviceArgument;
    /** This provisional whole Object competes with a separated, explicitly signed right operand. */
    signedPeer?: true;
    coordination: "conjunction" | "disjunction"; sourceRange: TextRange;
  }[];
  /** A registered coordinator and complete uncoded nominal remain beside the
   * bare head. Only their actual phrase construction closes this opaque tail. */
  unresolvedCoordinationTail?: {
    argument: AdviceArgument; coordination: "conjunction" | "disjunction";
    sourceRange: TextRange; closed?: true;
    /** Marked elapsed complement inside this opaque row. Preserve the
     * complete row until a scoped owner actually selects its arguments. */
    duration?: AdviceArgument;
    /** Source of the governing directive for the opaque row's renderer.
     * Its extent is independent of the understood Action and later adjuncts. */
    wordingScope?: Pick<AdviceFrame, "span" | "sourceText">;
    /** This unresolved body already contains its own prohibitive prefix. */
    explicitProhibition?: true;
    /** The exact opaque row produced by this completed constituent. */
    instruction?: CanonicalAdditionalInstructionExpr;
  };
  /** Actual terminal complement of the longer Method reading when a
   * preposed modifier competes for the same Manner daughter. */
  terminalMethodManner?: AdviceArgument;
  /** Measured medium governed across a cadence by this preparation head. */
  preparedMedium?: AdviceArgument;
  /** A measured constituent inside an otherwise unidentified direct
   * Object. It can leave supply open but never licenses an administration. */
  possibleRepeatAmount?: AdviceArgument;
  /** Own preposed Manner explicitly licensed by this Method. */
  prefixMethodManner?: AdviceArgument;
  /** Intrinsic Amount alternatives of a measured accompaniment. The selected
   * administration mother closes one; the procedural nominal remains intact. */
  accompanimentAmounts?: readonly {
    amount: AdviceArgument; nominal: AdviceArgument; sourceRange: TextRange;
  }[];
  complementRelation?: import("../types").AdviceRelation.Without;
  /** Exact source owned by the actual complement selected by this directive. */
  complementSource?: TextRange;
  requiredPolarity?: import("../types").AdvicePolarity;
}

/** Two actual head daughters selected by one overt coordination marker. */
export interface HpsgInstructionCoordination {
  left: AdviceFrame;
  right: AdviceFrame;
  coordination: "conjunction" | "disjunction";
  sourceRange: TextRange;
  implicit?: true;
}

export interface HpsgCoordinationMarkerFeature {
  coordination: Exclude<AdministrationTargetCoordinationKind, "mixed">;
  sourceRange?: TextRange;
  implicit?: true;
}

export interface HpsgSiteRelativeMarkerFeature {
  relation: BodySiteRestriction["relation"];
  range: TextRange;
}

export interface HpsgSitePredicateFeature extends BodySiteRestrictionPredicate {
  range: TextRange;
}

export interface HpsgPrnFeature {
  enabled: true;
  /** A registered need operator was authored separately from its indication. */
  authoredNeed?: TextRange;
  /** A count and its period measuring the indication itself. */
  observedFrequency?: TextRange;
  /** Explicit PRN manners retain their source and constituent coding for local scope. */
  instructionArguments?: readonly AdviceArgument[];
  /** Intrinsic authored lead/predicate range, used only by the selected head mother. */
  sourceRange?: TextRange;
  conditional?: true;
  reasonText?: string;
  triggerPhase?: "onset";
  lookupRequest?: PrnReasonLookupRequest;
  reasons?: Array<{
    text: string;
    triggerPhase?: "onset";
    lookupRequest?: PrnReasonLookupRequest;
    /** A complete state lead resolves to one unqualified nominal finding. */
    nominalState?: true;
    /** This operand owns an observed count, even in a list of alternatives. */
    observed?: true;
    /** Predicate contributed by this original, quantified IF reason only. */
    selectedPredicate?: import("../types").AdviceArgument;
    /** The selected symptoms are jointly required by one indication. */
    conjuncts?: PrnReasonLookupRequest[];
    /** Actual original coordinated finding, independent of any resolved display wording. */
    selectedConjunction?: import("../types").CanonicalPrnReasonExpr["conjunction"];
  }>;
  lookupRequests?: PrnReasonLookupRequest[];
}

export interface HpsgInstructionFeature extends CanonicalAdditionalInstructionExpr {
  /** Generate display wording for the selected singleton only after the chart closes. */
  wordingIntent?: "selected-action" | "selected-action-or-source" | "selected-advice-or-source"
    | "apply-selected-modality" | "source-with-selected-advice-initial" | "localized-source-with-selected-advice-initial" | "selected-action-with-locales" | "selected-action-without-advice"
    | { kind: "selected-meal-qualification"; events: readonly EventTiming[] }
    | { kind: "append-selected-clock"; sourceLocale: string; sourceClock: string; event?: EventTiming; clock?: string }
    | { kind: "selected-advice-argument-label"; label: string }
    | { kind: "default-accompaniment-if-stock"; source: AdviceFrame;
        prior?: { mode: "selected-action-or-source" | "selected-advice-or-source"; frame: AdviceFrame } };
}

/** A support method is an actual selected head awaiting its condition daughter.
 * A bound administration records the selected antecedent of that support head. */
export interface HpsgInstructionSupport {
  frame: AdviceFrame;
  sourceRange: TextRange;
  condition?: { predicate: MedicationCondition; sourceRange: TextRange };
  administration?: AdviceFrame;
}

/** The nominal and its optional administration wording share one selected argument. */
export interface HpsgInstructionManner {
  frame: AdviceFrame;
  argument: AdviceArgument;
  instruction: HpsgInstructionFeature;
}

export interface HpsgPatientInstructionFeature {
  text: string;
  /** Actual selected authored program extent; text is its unchanged source slice. */
  sourceRange?: TextRange;
  /** Original Action that selected this authored wording as its Manner. */
  selectedBy?: TextRange;
}

/** A selected predicate daughter has no action target until its mother closes scope. */
export interface HpsgInstructionConditionDaughter {
  relation: AdviceRelation;
  text: string;
  sourceStart: number;
  sourceEnd: number;
  predicate?: CanonicalInstructionCondition;
  predicateTiming?: AdviceArgument;
  /** Original consequent linker closes the grammatical scope, not the clinical predicate. */
  consequentMarker?: HpsgInstructionRelationMarker;
  /** The selected guard marker restricts this predicate to the stated circumstances. */
  restrictive?: true;
  /** The same selected Boolean predicate can license a clinical guard or withholding. */
  clinicalCondition?: MedicationCondition;
  calendarDayCondition?: MedicationCondition;
  clinicalGuard?: true;
  /** This exact temporal predicate is also a registered onset expression. */
  symptomOnset?: true;
  /** Intrinsic PRN lookup reading; the actual target mother licenses execution. */
  prnReading?: HpsgPrnFeature;
  /** An unresolved atom can also contain a need and a complete
   * Duration. A timed Repeat before a procedural consequent selects it. */
  needCourseCandidate?: TextRange;
  /** A complete duration outside this need predicate, pending an actual course owner. */
  followingCourse?: TextRange;
  /** Lexical form of the selected indication, including coordinated nominal ellipsis. */
  prnExpression?: HpsgGuardExpression;
  /** An authored alternative marker awaits one already closed antecedent daughter. */
  alternative?: true;
  antecedent?: HpsgClosedInstructionCondition;
}

export type HpsgClosedInstructionCondition = HpsgInstructionConditionDaughter &
  Pick<HpsgConditionFeature, "targetStart" | "targetEnd" | "frames">;

/** A complete selected withholding head owns this exact medication-target nominal. */
export interface HpsgInstructionWithholdingDaughter {
  frame: AdviceFrame;
  target: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;
  /** A complete directional weekday licenses local calendar advice, not a conditional dose target. */
  calendarAdviceOnly?: true;
  /** Retain the actual medication Action/Time without licensing any executable target. */
  adviceOnly?: true;
  /** A positive lexical head supplies only a possible medication target. */
  requiresNegation?: true;
  /** Selected interval argument remains a position after recipient binding. */
  clockWindowRange?: TextRange;
  /** Exact intrinsic target tokens must be selected at the governing mother. */
  targetSource?: readonly TextRange[];
  targetComplete?: true;
}

export interface HpsgConditionFeature {
  /** The selected predicate retains its clinical extent inside the full grammatical scope. */
  predicateDaughter?: HpsgInstructionConditionDaughter;
  relation: AdviceRelation;
  text: string;
  fullText: string;
  predicate?: CanonicalInstructionCondition;
  predicateTiming?: AdviceArgument;
  sourceStart: number;
  sourceEnd: number;
  targetStart: number;
  targetEnd: number;
  /** Independently selected targets of one coordinated withholding program. */
  targetRanges?: TextRange[];
  safety: boolean;
  frames: AdviceFrame[];
  /** Actual withholding targets whose complete nominal was selected at scope closure. */
  boundWithholdingActions?: readonly AdviceFrame[];
}

/**
 * A medication-level guard or calendar omission contributed by a lexical
 * sign. This is distinct from HpsgConditionFeature, which scopes procedural
 * instruction programs such as "if irritation occurs, stop use".
 */
/** Selected procedural meaning travels with its lexical predicate daughter. */
export interface HpsgInstructionPredicateSelection {
  condition: Extract<CanonicalInstructionCondition, { text: string }>;
  /** A bare nominal may share the following source-final aspect. */
  bareNominal?: boolean;
  closingAspect?: Extract<CanonicalInstructionCondition, { text: string }>["aspect"];
  /** Authored suffix licensed by a complete predicate-final aspect. */
  closingAspectSuffix?: string;
}

/** A predicate daughter can require a measurement head from an adjacent
 * coordinate. Only the HPSG coordination construction may discharge it. */
export type HpsgGuardExpression =
  | { kind: "predicate"; value: MedicationCondition; dayInvariant?: true;
      /** Authored finite morphology without a selected clinical concept. */
      finiteWording?: true; instruction?: HpsgInstructionPredicateSelection }
  | { kind: "measurement-complement"; operation: "gt" | "ge" | "lt" | "le" | "eq";
      value: number; unit?: string; text: string }
  | { kind: "coordination"; operator: "all" | "any"; parts: HpsgGuardExpression[] }
  | { kind: "negation"; operand: HpsgGuardExpression };

/** Actual lexical operands of a finite administration complement cannot
 * satisfy a measurement's nominal selection. No clause/program is inferred. */
export interface HpsgGuardNominalComplement {
  category: "finite-administration";
  head: {
    lexeme: { definition: MedicationInstructionActionDefinition; length: number };
    tokens: readonly Token[];
  };
  amount: {
    lexeme: { end: number; unit?: string; range?: CanonicalDoseRange; rangeConnectorIndex?: number };
    tokens: readonly Token[];
  };
  marker: TextRange;
}

/** Internal conditional constituent features, never a second FHIR schema. */
export interface HpsgGuardFeature {
  expression?: HpsgGuardExpression;
  nominalComplements?: readonly HpsgGuardNominalComplement[];
  /** Actual selected complement before this guard head applies its eligibility negation. */
  instructionExpression?: HpsgGuardExpression;
  operator?: "all" | "any" | "not";
  marker?: "if" | "only-if" | "unless";
  intervalEligibility?: true;
  /** An explicit window qualifies the observation on this predicate. */
  observationDuration?: true;
  licensesBareIf?: true;
}

export interface HpsgClinicalAdjunctFeature {
  courseStart?: CanonicalClinicalAdjuncts["courseStart"];
  courseEnd?: CanonicalClinicalAdjuncts["courseEnd"];
  treatmentPause?: CanonicalClinicalAdjuncts["treatmentPause"];
  condition?: MedicationCondition;
  /** Parse-only proof of the antecedent and selected actions before withholding inversion. */
  withholding?: { antecedent: MedicationCondition; frames: readonly AdviceFrame[] };
  /** Day-domain meaning retained separately for typed anaphoric complements. */
  calendarDayCondition?: MedicationCondition;
  conditionTarget?: CanonicalClinicalAdjuncts["conditionTarget"];
  /** A local exception selects one position inside this administration. */
  excludedPosition?: {
    range: TextRange;
    text: string;
    when: readonly EventTiming[];
    /** A complete named clock selects that exact authored position. */
    timeOfDay?: string;
    clock?: { startHour: number; endHour: number };
  };
  excludedDates?: string[];
  excludedWeekdays?: FhirDayOfWeek[];
  /** Actual connector daughter between adjacent authored instruction programs. */
  programBoundary?: HpsgInstructionRelationMarker;
  /** Recognized adjunct boundary whose payload remains intentionally editable. */
  unresolved?: true;
  localRanges: TextRange[];
  /** Lexical provenance and typed clinical role are distinct. */
  evidence: Array<{
    rule: string;
    kind: NonNullable<CanonicalEvidence["clinicalKind"]>;
    /** Typed source inside an otherwise wider proof. Opaque operands remain in ranges for rendering. */
    ownedRanges?: TextRange[];
    /** First range is the clinical daughter; subsequent ranges retain ancillary source. */
    ranges: TextRange[];
  }>;
}

export interface HpsgScopedAdministrationFeature {
  condition: HpsgConditionFeature;
  head: HpsgSynsem["head"];
  /** Clinical operation governed by this actual condition, not the outer course. */
  clinicalAdjunct?: HpsgClinicalAdjunctFeature;
  site?: HpsgSiteFeature;
  prn?: HpsgPrnFeature;
  instructions?: HpsgInstructionFeature[];
  patientInstruction?: HpsgPatientInstructionFeature;
}

/** A complete selected Time complement referring to another administration. */
export interface HpsgInstructionReference {
  frame: AdviceFrame;
  argument: AdviceArgument;
  sourceRange: TextRange;
}

/** Actual selected Amount daughter and the head that licensed it. */
export interface HpsgInstructionAmount {
  dose: HpsgDoseFeature;
  method?: HpsgMethodFeature;
}

export interface HpsgDoseFeature {
  /** An unresolved Amount keeps its available lexical facts and Time for review. */
  unresolvedAmount?: "invalid-fraction" | "unknown-unit" | "missing-unit";
  /** This exact comparative nominal also fills a medication occurrence maximum. */
  occurrenceMaximum?: true;
  /** Distribution selected by an actual per-target amount modifier. */
  allocation?: "total" | "per-target";
  /** Explicit clause-context default, retained by canonical projection. */
  defaulted?: true;
  defaultedUnit?: string;
  /** The exact selected action argument supplying this dose, when present. */
  actionBinding?: {
    frame: AdviceFrame;
    argument: AdviceFrame["args"][number];
    /** Complete measured direct nominal formed from this Amount and its lexical noun. */
    nominal?: AdviceArgument;
    /** Intrinsic consumable complement of a preparation/technique head. */
    preparation?: "amount" | "theme";
    /** The actual administering head when explicitly selected: it may be the
     * direct amount owner or the distinct receiver of a preparation. */
    administration?: AdviceFrame;
  };
  attachmentClass?: "administration" | "procedure";
  value?: number;
  range?: CanonicalDoseRange;
  unit?: string;
  comparator?: FhirQuantity["comparator"] | "~";
  /**
   * Dimensionally typed clinical quantity contributed by the grammar.  This
   * remains distinct from `value`/`unit`: an infusion rate must never be
   * projected through the ordinary doseQuantity path.
   */
  clinicalQuantity?: HpsgClinicalQuantityFeature;
  /** Number of administrations dividing a stated period-total quantity. */
  divisionCount?: number;
  /** Authored complement retained when no compatible period total selects its count. */
  divisionInstruction?: HpsgInstructionFeature;
}

export type HpsgClinicalQuantityDimension =
  | "mass"
  | "volume"
  | "biologic-activity"
  | "administration-unit"
  | "patient-mass"
  | "time";

/** Authored quantity label plus any FHIR unit coding that cannot be regenerated from it. */
export interface HpsgCodedQuantityTerm {
  value: number;
  unit: string;
  /** Qualifier on this amount only; active drug and carrier can differ. */
  comparator?: FhirQuantity["comparator"] | "~";
  system?: string;
  code?: string;
}

export interface HpsgDimensionalQuantityTerm extends HpsgCodedQuantityTerm {
  dimension: HpsgClinicalQuantityDimension;
}

export interface HpsgClinicalQuantityFeature {
  representation: "dose" | "rate-quantity" | "dose-with-rate-ratio";
  status: "resolved" | "incomplete" | "unsupported";
  numerator: HpsgDimensionalQuantityTerm | (Omit<HpsgDimensionalQuantityTerm, "value"> & {
    range: CanonicalDoseRange;
  });
  denominators: HpsgDimensionalQuantityTerm[];
  /** Per-administration value after an explicit daily total is divided. */
  projectedDose?: HpsgCodedQuantityTerm;
  /** Carrier amount used for an administration rate when it differs from the active drug dose. */
  rateNumerator?: HpsgCodedQuantityTerm;
  /** Authored vehicle volume when no point runtime denominator is supplied. */
  carrierVolume?: HpsgCodedQuantityTerm;
  /** Source-backed vehicle NP scoped to the carrier volume, not the active drug.
   * It is descriptive and uncoded unless terminology separately confirms it. */
  carrierMaterial?: { text: string; range?: TextRange };
  /** Positive license for explicit period-total division; the legacy name is not limited to days. */
  dailyTotal?: boolean;
  dividedDoseCount?: number;
  administrationDuration?: { value: number; unit: FhirPeriodUnit;
    comparator?: FhirQuantity["comparator"] | "~" };
  requiresPatientWeight?: true;
  reviewReason?:
    | "incomplete-weight-based-dose"
    | "unsupported-weight-based-rate";
}

/**
 * The public canonical schema predates rate parsing.  Declaration merging
 * exposes the typed grammar contribution without forcing it into the scalar
 * CanonicalDoseExpr shape.  FHIR lowering can therefore distinguish a dose,
 * a rateQuantity, and a dose/rateRatio without reparsing source text.
 */
declare module "../types" {
  interface CanonicalSigClause {
    clinicalQuantity?: HpsgClinicalQuantityFeature;
  }
  interface CanonicalScheduleExpr {
    /** Grammar-owned continuing onset, distinct from one dated occurrence. */
    openEndedStart?: true;
    /** The selected Time contains an independently stated, conflicting cadence. */
    independentCadenceConflict?: string;
    /** One selected recurrence generated both the stock numeric cadence and its code. */
    cadenceCodeDerived?: true;
  }
}

export interface HpsgScheduleFeature {
  eventNouns?: CanonicalScheduleExpr["eventNouns"];
  eventAlternatives?: Array<NonNullable<CanonicalScheduleExpr["eventAlternatives"]>[number] & { sourceRanges?: TextRange[] }>;
  cycleDayConstraint?: CanonicalCycleDayConstraint;
  /** Typed whole-course interval for a recurring active/rest construction. */
  repeatCycle?: FhirQuantity;
  /** Explicit finite number of whole-course repetitions; absent means unbounded. */
  repeatCount?: number;
  /** A governed lexical clock whose fields do not denote a valid time. */
  /** The registered construction can retain its original source evidence
   * when one or both civil endpoints of a clock interval are unresolved. */
  unresolvedClock?: TextRange & {readonly intervalProof?:string};
  /** A selected calendar restriction lacking a usable date or unique bound. */
  unresolvedCalendar?: TextRange;
  /** The selected sequence depends on an unresolved predecessor; its own clock is still exact. */
  unresolvedPhaseStart?: TextRange;
  /** A calendar occurrence constrained to an intraday window, but with no stated position or cadence inside it. */
  unplacedWindowVisit?: { readonly represented: readonly TextRange[] };
  /** Explicit local-clock interval window; not a list of endpoint doses. */
  clockWindow?: { start: string; end: string; endInclusive: boolean };
  /** Weekday occurrence in each month; -1 denotes the last occurrence. */
  weekdayOrdinal?: -1 | 1 | 2 | 3 | 4 | 5;
  timingReference?: "previous" | "previous-weekday-complement";
  /** Source-relative phase onset; the reference distinguishes civil days. */
  treatmentStartOffsetDays?: number;
  /** Local civil-day origin or completion of the preceding phase. */
  phaseStartReference?: "treatment-day-start" | "previous-phase-next-day" | "previous-phase-end";
  attachmentClass?: "administration" | "procedure";
  /** Exact source owned by this schedule construction, retained for generic attachment arbitration. */
  sourceRanges?: TextRange[];
  timingCode?: string;
  count?: number;
  countMax?: number;
  duration?: number;
  durationMax?: number;
  durationUnit?: FhirPeriodUnit;
  durationMaxUnit?: FhirPeriodUnit;
  durationComparator?: CanonicalScheduleExpr["durationComparator"];
  /** Runtime selected by an explicit local method, independent of course bounds. */
  administrationDuration?: number;
  administrationDurationMax?: number;
  administrationDurationComparator?: CanonicalScheduleExpr["administrationDurationComparator"];
  administrationDurationRange?: CanonicalScheduleExpr["administrationDurationRange"];
  administrationDurationUnit?: FhirPeriodUnit;
  /** Elapsed delay before one administration, not a course duration. */
  administrationOffsetMinutes?: number;
  /** Selected lexical interval retained until the regimen construction owns its scope. */
  relativeAdministrationInterval?: { value: number; unit: FhirPeriodUnit };
  boundsStart?: string;
  /** The selected start construction explicitly continues beyond its date. */
  openEndedStart?: true;
  boundsEnd?: string;
  frequency?: number;
  /** All divided administrations occur on the first day of each whole civil-day interval. */
  frequencyWithinDay?: true;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: FhirPeriodUnit;
  offset?: number;
  offsetMin?: number;
  offsetMax?: number;
  when?: EventTiming[];
  dayOfWeek?: FhirDayOfWeek[];
  /** Recurring calendar dates of each month; e.g. days 1–14. */
  dayOfMonth?: number[];
  timeOfDay?: string[];
  calendarEvents?: CanonicalCalendarEventExpr[];
  activityTiming?: CanonicalActivityTimingExpr[];
  eventWindow?: { start: EventTiming; end: EventTiming };
  occurrenceCap?: CanonicalOccurrenceCapExpr;
  maxDosePerPeriod?: CanonicalDosePeriodMaximumExpr[];
  maxDosePerAdministration?: CanonicalScheduleExpr["maxDosePerAdministration"];
}

/** An authored negative Site complement whose omitted action must be supplied
 * by the same selected affirmative governor and its positive Site daughter. */
export interface HpsgInstructionSiteEllipsis {
  /** Only the selected affirmative Site and method can supply the shared head. */
  governor?: AdviceFrame;
  argument: AdviceArgument;
  span: TextRange;
  text: string;
}

/** One selected action construction and its still-open or completed disposition. */
export interface HpsgAdministrationTechnique {
  kind: import("../types").CanonicalAdministrationTechnique |
    "oral-rinse-pending" | "oral-rinse-conflict" |
    "oral-rinse-tail-spit" | "oral-rinse-tail-swallow" | "oral-rinse-tail-conflict";
  head: AdviceFrame;
  complement: AdviceFrame;
  /** A selected Hold/Wait following the disposition keeps its path endpoint. */
  continuation?: AdviceFrame;
}

export interface HpsgSynsem {
  head: {
    method?: HpsgMethodFeature;
    route?: HpsgRouteFeature;
    dose?: HpsgDoseFeature;
    schedule?: HpsgScheduleFeature;
  };
  valence: {
    site?: HpsgSiteFeature;
    prn?: HpsgPrnFeature;
    temporal?: HpsgTemporalValence;
    /** A lexical nominal daughter consumed by an actual head-complement construction. */
    nominalArgument?: AdviceArgument;
    /** The selected opaque head waits for its own complete authored qualifier. */
    opaqueInstruction?: { sourceRange: TextRange; instruction: HpsgInstructionFeature };
    /** A maximum head awaiting its actual measured quantity and duration daughter. */
    maximumBound?: { sourceRange: TextRange };
    /** Action constituents selected by this sign, distinct from their display/coding rows. */
    /** Entire selected constituent is explicitly finite quantity-free care, not an incomplete medication. */
    instructionOnlyActions?: readonly AdviceFrame[];
    /** Outstanding obligations from the selected interpretation, never inferred by a serializer. */
    unresolvedFollowUpAmount?: AdviceFrame;
    unresolvedAdministrationTime?: HpsgEventSelection;
    /** A retained modifier lacks a licensed clinical relationship. */
    unresolvedAdministrationScope?: "adjacent"|"comma";
    instructionActions?: AdviceFrame[];
    instructionDirectives?: readonly HpsgInstructionDirective[];
    instructionCoordinations?: readonly HpsgInstructionCoordination[];
    /** Selected bound Amount daughters remain available until reference valence closes. */
    instructionAmounts?: readonly HpsgInstructionAmount[];
    instructionReferences?: readonly HpsgInstructionReference[];
    instructionCondition?: HpsgInstructionConditionDaughter;
    /** Actual closed predicate/target proofs available to an adjacent alternative marker. */
    instructionConditionAntecedents?: readonly HpsgClosedInstructionCondition[];
    instructionWithholding?: readonly HpsgInstructionWithholdingDaughter[];
    /** Selected head and adjunct dependencies, resolved by their mother construction. */
    instructionSupports?: readonly HpsgInstructionSupport[];
    instructionManners?: readonly HpsgInstructionManner[];
    relativeInterval?: HpsgDurationComplement;
    instructionSiteEllipsis?: HpsgInstructionSiteEllipsis;
    instructions?: HpsgInstructionFeature[];
    patientInstruction?: HpsgPatientInstructionFeature;
  };
  cont: {
    /** Complete selected clause daughters and their typed connective scope. */
    utterance?: HpsgUtterance;
    /** Event valence remains open until the main chart selects a complete phrase. */
    eventSyntax?: HpsgEventSyntax;
    /** Complete lexical daughters and their selected relation survive clause composition. */
    eventSelections?: readonly HpsgEventSelection[];
    /** Source operation on the preceding regimen, resolved before projection. */
    regimenAdjustment?: "replace" | "add" | "replace-target";
    clauseKind?: "administration";
    condition?: HpsgConditionFeature;
    clinicalAdjunct?: HpsgClinicalAdjunctFeature;
    guard?: HpsgGuardFeature;
    scopedAdministrations?: HpsgScopedAdministrationFeature[];
    scopeClosed?: true;
    /** Overt affirmative prefix with an actual licensed Action head. */
    affirmativeDirective?: HpsgInstructionDirective;
    coordinationMarker?: HpsgCoordinationMarkerFeature;
    instructionRelationMarkers?: readonly HpsgInstructionRelationMarker[];
    instructionRelations?: readonly HpsgInstructionRelation[];
    administrationTechnique?: HpsgAdministrationTechnique;
    siteRelativeMarker?: HpsgSiteRelativeMarkerFeature;
    sitePredicate?: HpsgSitePredicateFeature;
    siteRestriction?: BodySiteRestriction;
  };
  nonlocal?: {
    scopeRequirements?: HpsgConditionFeature[];
  };
}

/** A complete administration schedule already selected inside an instruction. */
export interface HpsgSelectedScheduleDaughter {
  role: "administration-schedule";
  /** Half-open clause-local token interval of the omitted daughter. */
  span: { start: number; end: number };
  /** Authored source extent of the omitted tokens. */
  sourceRange: { start: number; end: number };
  tokenIndices: readonly number[];
}

export type HpsgWarning = string | { kind: "unresolved-cycle"; reason: string };

export interface HpsgSign {
  /** Original wholly uncoded components of the selected program, never executable owners. */
  uncodedSourceRanges?: TextRange[];
  type: HpsgType;
  span: { start: number; end: number };
  tokens: Token[];
  synsem: HpsgSynsem;
  /** Formal typed feature graph used by the HPSG constraint substrate. */
  fs: HpsgFeatureNode;
  /** Immediate phrase-construction provenance for non-lexical signs. */
  construction?: HpsgConstruction;
  /** The original direct-nominal construction has already consumed this argument. */
  selectedNominalDaughter?: AdviceArgument;
  /** Clause-local start of an exact schedule daughter selected by this sign. */
  ownedScheduleDaughterStart?: number;
  /** During postposed condition attachment, a clock choice owns
   * all its abbreviation stops. Each member keeps its own schedule. */
  choiceClockStops?: readonly HpsgClockDaughter[];
  /** Lexically governed disjunct inside a complete opaque prohibition.
   * Its own positive lexical form cannot stand alone as a fragment. */
  readonly prohibitedAlternative?: AdviceFrame;
  /** Exact lexical extent of a closed, unsigned non-executable administration adjunct. */
  administrationNote?: TextRange;
  /** The lexical recipient consumed a separator for its registered Activity daughter. */
  delimitedActivityRecipient?: { readonly frame: AdviceFrame; readonly end: number };
  /** The complete measured position series licensed this original sentence delimiter. */
  readonly positionSeriesOwner?: HpsgSign;
  /** Selected original counted Amount which licensed this timed wording. */
  measuredNoteOwner?: TextRange;
  selectedScheduleDaughters?: readonly HpsgSelectedScheduleDaughter[];
  consumedTokenIndices: number[];
  siteTokenIndices?: number[];
  warnings?: HpsgWarning[];
  evidence: HpsgEvidence[];
  score: number;
}

export interface HpsgLexicalRule<TContext> {
  id: string;
  type: HpsgType;
  match(context: TContext, start: number): HpsgSign[];
}

/** Source information needed for competition before the graph exists.
 * A plain contiguous mother has no extra obligations. */
export type HpsgMotherSource = Pick<HpsgSign,
  "consumedTokenIndices" | "selectedScheduleDaughters" | "ownedScheduleDaughterStart">;

/** Daughter observations available before constructing a proposed graph. */
export type HpsgMotherTraits = Pick<HpsgSign,
  "construction" | "warnings" | "siteTokenIndices" | "prohibitedAlternative">;

/** Existing chart packing for a completed mother, before its derivation is
 * materialized. The accepting rule returns that same meaning and rank.
 * Supply the construction, warnings, site indices and prohibited frame
 * in traits, or an empty object when none applies. If omitted, admission
 * waits for the actual sign so a rival cannot erase an eligible reading. */
export type HpsgMotherAcceptance = ((
  type: HpsgType, start: number, end: number, synsem: HpsgSynsem,
  consumedTokenCount: number, score: number, evidenceCount: number,
  nativeRelations?: HpsgInstructionRelationView, source?: HpsgMotherSource, traits?: HpsgMotherTraits
) => boolean) & {
  /** During overlapping signed grants, identify an exact live input.
   * The reader must be pure and return a stable identity or scalar.
   * Never rebuild a sign, invoke a provider or run admission here.
   * An actual mutable slot may declare its original object/key. Its
   * writer then publishes that slot through context.writeLiveProperty;
   * the pure getter still decides whether the observed value changed. */
  readonly observeLive?: (current: () => unknown, target?: object, key?: unknown) => void;
  /** The same mother competition over an actual certified native source. */
  readonly native?: (payload: NativeUnificationSource) => boolean;
  /** Register the lifetime of this exact result with its original consumer.
   * A semantic source is not a reusable witness until Work publishes it. */
  readonly retainResultWitness?: (source: HpsgSign | NativeUnificationSource) => {
    current(observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  };
  /** Only these consumers compare deferred native relation fields exactly. */
  readonly nativeInstructionRelations?: true;
  /** Compare a licensed constituent against a previously admitted realization. */
  readonly improvesKnown?: (type: HpsgType, synsem: HpsgSynsem, consumed: number, score: number,
    evidenceCount: number, existing: HpsgSign | NativeUnificationSource) => boolean;
  readonly resolvesLocalJoins?: true;
  /** Sibling forest alternatives may request the same local scope operation. */
  readonly sharedDaughterDemand?: true;
  /** After a declined offer, retain only the completed semantic proposal.
   * A new competition supplies its own admission function. */
  readonly deferMother?: (resume: (accept: HpsgMotherAcceptance) => HpsgSign | undefined) => void;
};

/** Active filtering state of a grammar-owned terminal constraint family.
 * Constructive values remain attached to correlated daughter edges. */
export interface HpsgActiveConstraint {
  key: string;
  /** Equivalent for all subsequent compositions, selections and rank
   * bounds when the family has no external member-count constraint. */
  countFreeKey?: string;
}

/** A family source bound observes both appended leaves and any
 * replacement inside the prefix already measured by this reader. */
export interface HpsgSourceBoundProof {
  /** Current upper bound over the complete original source support. */
  readonly bound: number | undefined;
  /** Consume one actual source publication; retirement cannot widen support. */
  publish(next: HpsgSign): void;
  sameInput(prior: HpsgSign, next: HpsgSign): boolean;
}
/** Premises of this exact original producing incidence for one bound
 * current relation. Omitted current fields mean no inherited obligation;
 * null means required but unproved, never an uncomputed plain support. */
export interface HpsgDaughterProjectionInputs {
  readonly left: HpsgActiveConstraint;
  readonly right: HpsgActiveConstraint;
  readonly leftCurrent?: HpsgActiveConstraint | null;
  readonly rightCurrent?: HpsgActiveConstraint | null;
}

/** The original inventory's authoritative native rank reduction. This
 * provider certifies that publication changes preserve existing open
 * interfaces and exact per-node bounds. Classification keeps its original
 * input parameters; bound is the current ranking eligibility, not that
 * invariant input representation. Each actual member-view publication is
 * consumed once, including an original excluded member when its source
 * admits it. Gates retain the inventory and publish no rank change. */
export interface HpsgNativeRankSource {
  readonly bound: number | undefined;
  publish(previous: HpsgSign | undefined, next: HpsgSign | undefined): void;
}

/** The original native operation on one certified source family. The
 * graph retains the actual producing edge and correlated daughter proofs.
 * Payloads retain their original source, feature and evidence identities;
 * only an actual native consumer requests the final sign. */
export interface HpsgNativePayload<TPayload extends object = NativeUnificationSource> {
  /** Absence means this native source has no transport certificate. It is
   * not a negative grammatical fact or permission to discard the source. */
  native(sign: HpsgSign): TPayload | undefined;
  /** The certified producing interface must imply this actual native
   * construction, including its original rule constraints and source facts. */
  compose(producing: HpsgActiveConstraint, left: TPayload, right: TPayload,
    start: number, split: number, end: number, accept?: HpsgMotherAcceptance): TPayload | undefined;
  materialize(payload: TPayload): HpsgSign;
  /** Original bound daughter equations and port observations on this source.
   * Constructor-only qualification may omit these. An executing caller must
   * bind the complete observation set before admitting a payload value. */
  term?(payload: TPayload, relation: HpsgDaughterRelation, left: boolean): object | number | undefined;
}

/** A construction may publish the result of another registered production.
 * The original producing edge retains both daughters and their joint support;
 * this port exposes the already established output and its current observation. */
export interface HpsgResultPort<TContext> {
  readonly production: HpsgRestrictedProduction<TContext>;
  state(context: TContext, original: HpsgActiveConstraint, start: number, end: number): HpsgActiveConstraint | undefined;
  readonly currentOperation: object;
  current(context: TContext, original: HpsgActiveConstraint): object | undefined;
}

export interface HpsgRestrictedProduction<TContext> {
  readonly resultPort?: HpsgResultPort<TContext>;
  /** Bind the same native operation for this certified pure family once.
   * This does not replace currentQuery or relax ordinary rule admission. */
  nativePayload?(context: TContext, ports: HpsgDaughterPorts | undefined,
    equations: readonly HpsgDaughterRelation[]): HpsgNativePayload;
  /** Native compose is a pure relation on the classified daughter nodes.
   * Its compiled edges may supply obligations between all live values. */
  nativeConstraintEdges?(context: TContext): boolean;
  /** Guard observed on the current chart, including before replay. */
  liveAdmits?(context: TContext, left: HpsgSign, right: HpsgSign): boolean;
  /** Snapshot the sources of this guard for closed-query extensions.
   * Without this proof, recheck every observation at each extension. */
  unchangedAdmission?(context: TContext): (() => boolean) | undefined;
  /** Once admitted by the live guard the staged production depends only
   * on the signs and fixed context, apart from mother competition. */
  stableDaughters?(left: HpsgSign, right: HpsgSign): boolean;
  /** A signed independent-scope witness separates this complete operand
   * from its terminal input. Return false only for a source-owned port
   * that this family's postposed scope cannot discharge; unknown is open. */
  admitsSealedRight?(context: TContext, adjunct: HpsgSign): boolean;
  /** Each possible binary construction has a role bit. Native daughters
   * must share a possible construction in the indicated direction. */
  daughterRoles?(active: HpsgActiveConstraint): { left: number; right: number };
  /** Necessary receiving roles of every constructed result from this
   * bound producer. Native seed results remain separately classified leaves.
   * This proof covers the fixed lexical context and every continuation;
   * undefined leaves both roles unknown, while zero proves exclusion.
   * A supplied original state may narrow the union only if all of its
   * receiving projections preserve the indicated roles. */
  constructedRoles?(context: TContext, producer: object, state?: HpsgActiveConstraint, end?: number): { left: number; right: number } | undefined;
  /** Optional necessary selection properties of complete, correlated inputs.
   * Zero leaves an obligation open. All derivations of a packed daughter
   * must agree before its property can constrain another daughter. */
  selection?: {
    leaf(active: HpsgActiveConstraint): number;
    mother(active: HpsgActiveConstraint, left: number, right: number): number;
    incompatibleRight(left: number): number;
  };
  /** This constructed right operand can still combine with original
   * daughters but has no production accepting a constructed left operand. */
  needsNativeLeft?(right: HpsgSign): boolean;
  /** A complete native proof may discharge a local obligation before its
   * narrower alternatives cross other constituents. The original leaves
   * remain available to the full forest and partial-parse consumers. */
  closedDependencies?(context: TContext, complete: HpsgSign, demanded: Iterable<HpsgSign>):
    ((alternative: HpsgSign) => boolean) | undefined;
  /** Compile a necessary condition for complete readings from the native leaf inventory.
   * Partial/diagnostic enumeration resumes every deferred deduction; undefined keeps the original path. */
  prepareContinuation?(context: TContext, signs: readonly HpsgSign[], memberFeatures?: number):
    ((synsem: HpsgSynsem) => boolean) | undefined;
  /** Optional proven bound for exact selective unpacking of this typed family. */
  ranking?: {
    /** An original inventory advances its proof from the first unread slot.
     * A failed check identifies a changed rank bound for the original provider
     * to update; it never licenses a source-prefix replay or graph rebuild. */
    memberFeatures(context: TContext, signs: readonly HpsgSign[],
      retain?: (unchanged: (from: number) => boolean, source?: HpsgNativeRankSource) => void): number | undefined;
    /** A retained suffix proof may outlive a blocked replacement only
     * when its previous member contribution is unchanged. */
    sameMemberRankInput?(prior: HpsgSign, next: HpsgSign, context: TContext, bound: number | undefined): boolean;
    /** A distributed argument may project onto several leaf spans. Such a
     * domain can require every edge of each demanded source/feature tier. */
    sharedSources?(signs: readonly HpsgSign[], memberFeatures?: number): readonly TextRange[] | undefined;
    memberCount(active: HpsgActiveConstraint): number;
    featureBound?(active: HpsgActiveConstraint): number;
    /** Optional per-node sound upper bound on ownedClinicalSourceLength. */
    ownedSourceBound?(active: HpsgActiveConstraint): number | undefined;
    /** Optional source bound for every construction in this certified family. */
    familyOwnedSourceBound?(context: TContext, signs: readonly HpsgSign[],
      rankFeatureLimit: number | undefined,
      retain?: (proof: HpsgSourceBoundProof) => void): number | undefined;
    /** Whether this active constraint represents a pending/open utterance that cannot win complete selection. */
    isPending?(active: HpsgActiveConstraint): boolean;
    scoreIncrement: number;
    evidenceIncrement: number;
  };
  classify(context: TContext, sign: HpsgSign, identity: number, rankFeatureLimit?: number,
    sharedSources?: readonly TextRange[]): HpsgActiveConstraint | undefined;
  /** Packed admission may omit a proved equivalent association before
   * creating the mother; an explicit native deduction keeps every choice. */
  compose(context: TContext, left: HpsgActiveConstraint, right: HpsgActiveConstraint,
    start: number, split: number, end: number, packed?: true): HpsgActiveConstraint | undefined;
  /** Derive this consumer's open interface from a foreign production's
   * already factored interface. Undefined proves it cannot be consumed.
   * Null or a missing projection leaves this receiver interface unproved;
   * neither supplies a license to inspect or reconstruct concrete payloads. */
  project?(context: TContext, producer: object, active: HpsgActiveConstraint,
    start: number, end: number, inputs?: HpsgDaughterProjectionInputs): HpsgActiveConstraint | undefined | null;
  /** Non-terminal results of this rule remain in the ordinary typed agenda. */
  seed?(context: TContext, left: HpsgSign, right: HpsgSign,
    acceptMother?: HpsgMotherAcceptance): HpsgSign | undefined;
}

/** Necessary local daughter facts declared by the construction itself.
 * Alternatives are a union; an omitted side accepts every typed daughter.
 * Retrieval never substitutes these keys for the full constructive constraints. */
export type HpsgDaughterKeyValue = string | number | boolean;

/** A necessary, pure projection of the current sign. Reuse the same
 * getter for distinct expected values of one grammatical feature. */
export interface HpsgDaughterValueKey {
  readonly read: (sign: HpsgSign) => HpsgDaughterKeyValue | undefined;
  readonly equals: HpsgDaughterKeyValue;
}

export interface HpsgPhraseDaughterKeys {
  /** The same whole alternative, including any value key, on a certified source. */
  source?(payload: object, left: boolean): boolean;
  readonly leftValue?: HpsgDaughterValueKey;
  readonly rightValue?: HpsgDaughterValueKey;
  left?(sign: HpsgSign): boolean;
  right?(sign: HpsgSign): boolean;
}

/** A refinement of a native join. A missing value omits only this
 * equation. It cannot supply the positive witness of the construction.
 * All compatible observed pairs share a key if keys are declared. */
export interface HpsgDaughterRelation {
  /** Exact projection of the producer-certified native source through this
   * same equation and its existing interned term namespace. */
  sourceTerm?(payload: object, left: boolean): object | number | undefined;
  /** The same equation's exact port for every constructed alternative
   * in this original producer cell (including count-free packing).
   * Undefined is unknown. Native seeds still use their actual signs. */
  constructedTerm?(producer: object, active: HpsgActiveConstraint, left: boolean): object | number | undefined;
  keys?(term: object | number, left: boolean, emit: (key: object | number) => void): void;
  left(sign: HpsgSign): object | number | undefined;
  right(sign: HpsgSign): object | number | undefined;
  admits(left: object | number, right: object | number): boolean;
}

/** The primary equation is total on both typed operands. The same
 * interned terms drive posting lookup and verification of a bound pair.
 * Open dependencies require their own terms until the consumer can
 * inspect them. Equal terms permit shared lookup, never sign replacement.
 * Source, phase, branch, evidence, rank and provider-visible values stay
 * on the actual sign unless explicitly read by this equation. */
export interface HpsgDaughterJoin extends HpsgDaughterRelation {
  left(sign: HpsgSign): object | number;
  right(sign: HpsgSign): object | number;
}

type DaughterEquations = HpsgDaughterJoin | readonly [HpsgDaughterJoin, ...HpsgDaughterRelation[]];
type Nominations = readonly { start: number; end: number }[];

export interface HpsgDaughterDeduction {
  readonly meaning?: object;
}

/** Per-production congruence on each input. Equal ports must be
 * interchangeable for every partner under the caller's observations,
 * including source aliases, provider bindings and competing rank.
 * A compatibility projection alone does not establish that property.
 * The supporting derivations themselves stay on the input edge. */
export interface HpsgDaughterPorts {
  /** Only a producer that re-evaluates rank and live witness selection
   * after semantic composition can share this smaller deduction. */
  meaning?(port: object): object;
  /** The same observed native port, with its source retained explicitly. */
  source?(payload: object, left: boolean): object;
  left(sign: HpsgSign): object;
  right(sign: HpsgSign): object;
}

/** One current-stage relation on the original source expression.
 * Query interfaces describe every observation needed by later query
 * composition. Closed current values retain original native parameters
 * and unchanged prefixes by reference. Their joint source restrictions
 * stay on the original receiving incidences, not independent axis masks. */
export interface HpsgCurrentDaughterQuery<TCurrent extends object = object> {
  /** Identity of the existing native operation at this precise stage. */
  readonly operation: object;
  native(sign: HpsgSign): TCurrent | null;
  /** A complete query interface for this actual current value. Known
   * negative premises remain explicit states; null is still unproved. */
  classify(current: TCurrent): HpsgActiveConstraint | null;
  /** Pure interface equation, evaluated before any closed-value product.
   * Producer is the original descriptor used by the receiving projection.
   * Undefined proves an empty query domain, not rejection of this source
   * for every other receiver. Null leaves this transfer unproved. A declined
   * primary interface is absent; keep unknown unless the query inputs suffice. */
  compose(producer: object, active: HpsgActiveConstraint | undefined,
    left: HpsgActiveConstraint, right: HpsgActiveConstraint,
    start: number, split: number, end: number): HpsgActiveConstraint | undefined | null;
  /** Late local native transfer on one selected, jointly supported reading.
   * Retain unchanged closed prefixes; do not replay whole source histories.
   * Undefined is an actual native absence and null is an unproved transfer.
   * Actual current scope identities stay in the declared interface/support;
   * operation identity alone does not certify a retained scope. */
  transfer(producer: object, active: HpsgActiveConstraint | undefined,
    left: TCurrent, right: TCurrent, start: number, split: number, end: number): TCurrent | undefined | null;
  /** Project the query interface, never a concrete representative.
   * Undefined proves receiving exclusion; null remains unproved.
   * The caller retains every supporting joint source restriction. */
  project(producer: object, active: HpsgActiveConstraint, query: HpsgActiveConstraint,
    start: number, end: number, premises?: HpsgDaughterProjectionInputs): HpsgActiveConstraint | undefined | null;
}

/** The original outside closure may observe a closed native source without
 * constructing a dense Sign. Missing source observations are not admission. */
export interface HpsgOutsideDaughters {
  (left: HpsgSign, right: HpsgSign, accept?: HpsgMotherAcceptance): boolean;
  native?(left: NativeUnificationSource, right: NativeUnificationSource,
    accept?: HpsgMotherAcceptance): boolean;
}
interface PhraseBody<TContext> {
  daughterPorts?(context: TContext): HpsgDaughterPorts;
  /** Bind this rule's native current observation once in its fixed context.
   * The same contract is available to ordinary and restricted receivers. */
  currentQuery?(context: TContext): HpsgCurrentDaughterQuery | undefined;
  /** The producer reads only its inputs and fixed lexical context.
   * An admission decision is never a negative grammatical proof. */
  readonly immutableDaughters?: true;
  id: string;
  left?: HpsgType;
  right?: HpsgType;
  restricted?: HpsgRestrictedProduction<TContext>;
  /** An admitted equivalent derivation can discharge the request
   * only when the current consumer still prefers its full rank. */
  dominated?: {
    (context: TContext, left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance): boolean;
    native?(context: TContext, left: NativeUnificationSource, right: NativeUnificationSource,
      accept: HpsgMotherAcceptance): boolean;
  };
  /** Local postings restrict the inputs of the shared equation. */
  daughterKeys?: readonly HpsgPhraseDaughterKeys[];
  /** Necessary outside constraints on this rule for a closed root.
   * Partial parses still see the complete set of actual operands. */
  outside?(context: TContext, byStart: readonly (readonly { readonly sign?: HpsgSign }[] | undefined)[]):
    HpsgOutsideDaughters | undefined;
  /** Closed fragments may coexist around tokens lacking any lexical analysis. */
  acrossUnparsed?: true;
  /** Only the immediate caller can supply the guard it just evaluated
   * for these two operands. It cannot authorize a nested deduction. */
  combine(context: TContext, left: HpsgSign, right: HpsgSign, acceptMother?: HpsgMotherAcceptance,
    deduction?: HpsgDaughterDeduction,
    checkedGuard?: HpsgRestrictedProduction<TContext>["liveAdmits"]): HpsgSign | undefined;
}

/** A direct construction already has both actual operands. It is
 * intentionally not a chart rule and cannot retrieve a posting. */
export type HpsgNominatedRule<TContext> = Pick<PhraseBody<TContext>, "id" | "combine"> & {
  admission: "nominated";
};

type RelationalPhrase<TContext> = PhraseBody<TContext> & {
  daughterRelation(context: TContext, gaps?: ReadonlyMap<number, number>): DaughterEquations;
} & ({ admission: "join"; selectedDaughters?: never } |
     { admission: "selected"; selectedDaughters(context: TContext, owner: HpsgSign): Nominations });

/** Production grammar builders must specify the observations used by
 * each rule. A retrieval equation alone cannot establish equivalence. */
export type HpsgNativePhraseRule<TContext> = RelationalPhrase<TContext> & {
  daughterPorts(context: TContext): HpsgDaughterPorts;
};

/** Synthetic grammars can explicitly request enumeration of their own
 * output. Native grammar builders accept only HpsgNativePhraseRule. */
export type HpsgPhraseRule<TContext> = HpsgNativePhraseRule<TContext> | (PhraseBody<TContext> & {
  admission: "exhaustive";
  selectedDaughters?(context: TContext, owner: HpsgSign): Nominations;
  daughterRelation?(context: TContext, gaps?: ReadonlyMap<number, number>):
    HpsgDaughterRelation | readonly HpsgDaughterRelation[] | undefined;
});

export interface HpsgGrammar<TContext> {
  lexicalRules: HpsgLexicalRule<TContext>[];
  phraseRules: HpsgPhraseRule<TContext>[];
  /** Declare the formal feature projection later rules can observe beyond
   * SYNSEM. The chart preserves its values and sharing before ranking. */
  observedFeatureStructure?: (sign: HpsgSign) => HpsgFeatureValue | undefined;
}

export function emptySynsem(): HpsgSynsem {
  return {
    head: {},
    valence: {},
    cont: {},
    nonlocal: {}
  };
}

export function lexicalSign(args: {
  type: HpsgType;
  rule: string;
  lexicalCategory?: CanonicalLexicalCategory;
  tokens: Token[];
  synsem: HpsgSynsem;
  consumedTokenIndices?: number[];
  /** The actual rejected Action from the original opaque negative coordination. */
  prohibitedAlternative?: AdviceFrame;
  selectedScheduleDaughters?: readonly HpsgSelectedScheduleDaughter[];
  siteTokenIndices?: number[];
  warnings?: HpsgWarning[];
  score?: number;
  scheduleFields?: CanonicalScheduleSemanticField[];
}): HpsgSign {
  const tokenIndices: number[] = [];
  let consecutive = true;
  let start = Infinity;
  let last = -Infinity;
  const scheduleContribution = args.synsem.head.schedule;
  // A real weekday producer declares its inferred frequency before the generic
  // constructor records any other lexical frequency contribution.
  const weekdayCadenceDefault = args.synsem.valence.temporal?.weeklySelectorFrequency;
  // A weekday producer's declared default cannot certify an authored
  // interval. An explicit recurrence for those same days can.
  const independentRecurrence = scheduleContribution &&
    hasRecurringSchedule(scheduleContribution, false) &&
    (!scheduleContribution.dayOfWeek?.length || (!weekdayCadenceDefault &&
      (scheduleContribution.frequency !== undefined || scheduleContribution.frequencyMax !== undefined ||
        scheduleContribution.period !== undefined || scheduleContribution.periodMax !== undefined)));
  const methodSource = args.type === "method-sign" && args.synsem.head.method;
  const doseSource = args.type === "dose-sign";
  const needsSource = methodSource || doseSource || Boolean(args.synsem.head.route) || Boolean(scheduleContribution);
  let sourceStart = Infinity, sourceEnd = -Infinity;
  for (const token of args.tokens) {
    const index = token.index;
    if (!Number.isFinite(index)) continue;
    if (tokenIndices.length && index !== last + 1) consecutive = false;
    tokenIndices.push(index);
    if (index < start) start = index;
    if (index > last) last = index;
    if (needsSource) {
      if (token.sourceStart < sourceStart) sourceStart = token.sourceStart;
      if (token.sourceEnd > sourceEnd) sourceEnd = token.sourceEnd;
    }
  }
  if (!tokenIndices.length) {
    throw new Error("Cannot build lexical sign for " + args.rule + " without token indices.");
  }
  // Publish only the indices this lexical proof actually contributed.
  // Selected coverage may differ, even for a complete schedule.
  if (scheduleContribution && tokenIndices.length > 1 && consecutive && start >= 0 &&
      Number.isSafeInteger(start) && Number.isSafeInteger(last) && !Object.is(start, -0))
    recordAscendingCoverage(tokenIndices);
  if (needsSource) {
    const sourceRange = { start: sourceStart, end: sourceEnd };
    if (methodSource) methodSource.sourceRange = sourceRange;
    if (args.synsem.head.route) args.synsem.head.route.sourceRange ??= sourceRange;
    if (scheduleContribution) scheduleContribution.sourceRanges ??= [sourceRange];
    if (scheduleContribution && (scheduleContribution.dayOfWeek?.length ||
        scheduleContribution.count !== undefined || scheduleContribution.countMax !== undefined ||
        scheduleContribution.occurrenceCap || scheduleContribution.maxDosePerPeriod) &&
        !args.synsem.valence.temporal?.constraints?.length) {
      args.synsem.valence.temporal = { ...args.synsem.valence.temporal,
        constraints: [{ sourceRange, value: scheduleContribution }] };
    }
    if (scheduleContribution?.timeOfDay?.length && !args.synsem.valence.temporal?.clocks?.length) {
      args.synsem.valence.temporal = { ...args.synsem.valence.temporal, clocks: [{
        sourceRange, values: scheduleContribution.timeOfDay
      }] };
      scheduleContribution.sourceRanges ??= [sourceRange];
    }
    // A weekday selector's local default cadence and a clock alone do not
    // independently bound a course. Selected source order stays grammatical.
    if (doseSource || independentRecurrence) {
      args.synsem.valence.temporal = {
        ...args.synsem.valence.temporal,
        ...(doseSource ? { doseRanges: [sourceRange] } : {}),
        ...(independentRecurrence ? { recurrenceRanges: [sourceRange] } : {})
      };
    }
  }
  if (args.synsem.head.dose?.actionBinding && !args.synsem.valence.instructionAmounts)
    args.synsem.valence.instructionAmounts = [{ dose: args.synsem.head.dose }];
  // An independently selected instruction row declares its command carrier.
  // Administration adjunct frames are deliberately excluded from this valence.
  const valence = args.synsem.valence;
  let actions: AdviceFrame[] | undefined, knownActions: Set<AdviceFrame> | undefined;
  for (const instruction of valence.instructions ?? []) {
    if (instruction.attachment !== "independent") continue;
    for (const frame of instruction.frames ?? []) {
      knownActions ??= new Set(valence.instructionActions);
      if (knownActions.has(frame)) continue;
      knownActions.add(frame);
      (actions ??= valence.instructionActions?.slice() ?? []).push(frame);
    }
  }
  if (actions) valence.instructionActions = actions;
  let directives: HpsgInstructionDirective[] | undefined, knownDirectives: Set<HpsgInstructionDirective> | undefined;
  let references: HpsgInstructionReference[] | undefined, selected: ActionArgumentIndex | undefined;
  for (const frame of valence.instructionActions ?? []) {
    const directive = intrinsicActionDirective(frame);
    if (directive && args.tokens[0].sourceStart <= directive.head.start &&
        directive.head.end <= args.tokens[args.tokens.length - 1].sourceEnd) {
      knownDirectives ??= new Set(valence.instructionDirectives);
      if (!knownDirectives.has(directive)) {
        knownDirectives.add(directive);
        (directives ??= valence.instructionDirectives?.slice() ?? []).push(directive);
      }
    }
    // A head cannot activate a future Time. Preserve the exact selected
    // frame and argument here. Origin equivalence starts at unification.
    for (const argument of frame.args) {
      const span = argument.span;
      if (!span || !isFirstAdministrationReference(argument) ||
          args.tokens[0].sourceStart > span.start || span.end > args.tokens[args.tokens.length - 1].sourceEnd) continue;
      if (!selected) {
        selected = new ActionArgumentIndex();
        for (const prior of valence.instructionReferences ?? []) selected.add(prior.frame, prior.argument);
      }
      if (selected.add(frame, argument) === undefined)
        (references ??= valence.instructionReferences?.slice() ?? []).push({ frame, argument, sourceRange: span });
    }
  }
  if (directives) valence.instructionDirectives = directives;
  if (references) valence.instructionReferences = references;
  if (scheduleContribution?.treatmentStartOffsetDays !== undefined &&
      !args.synsem.valence.temporal?.singleDayOnset && !args.synsem.valence.temporal?.continuingOnset)
    args.synsem.valence.temporal = { ...args.synsem.valence.temporal, independentPhaseOrigin: true };
  // Frequency provenance is a selected grammatical fact. The clause
  // default never reads diagnostic evidence to count weekday occurrences.
  const frequencyContribution = scheduleContribution?.frequency !== undefined &&
    (!args.scheduleFields || args.scheduleFields.indexOf("frequency") >= 0);
  const cadenceContribution = args.scheduleFields?.length
    ? args.scheduleFields.some(field => field === "frequency" || field === "frequencyMax" ||
        field === "period" || field === "periodMax" || field === "periodUnit" || field === "timingCode")
    : Boolean(scheduleContribution && (scheduleContribution.frequency !== undefined ||
        scheduleContribution.frequencyMax !== undefined || scheduleContribution.period !== undefined ||
        scheduleContribution.periodMax !== undefined || scheduleContribution.periodUnit !== undefined ||
        scheduleContribution.timingCode !== undefined));
  if (frequencyContribution || cadenceContribution && !weekdayCadenceDefault) {
    const weekdayContribution = args.scheduleFields
      ? args.scheduleFields.indexOf("dayOfWeek") >= 0 : scheduleContribution?.dayOfWeek !== undefined;
    args.synsem.valence.temporal = {
      ...args.synsem.valence.temporal,
      ...(frequencyContribution ? weekdayContribution
        ? { weeklySelectorFrequency: true as const } : { independentFrequency: true as const } : {}),
      ...(cadenceContribution && !weekdayCadenceDefault ? { independentCadence: true as const } : {})
    };
  }
  const evidence: HpsgEvidence = {
    rule: args.rule,
    tokenIndices,
    lexicalCategory: args.lexicalCategory,
    scheduleDefault: args.synsem.valence.temporal?.dailyFrequencyDefault ? "daily-frequency"
      : weekdayCadenceDefault ? "weekday-recurrence" : undefined
  };
  switch (args.type) {
    case "dose-sign": evidence.lexicalCategory = "dose"; break;
    case "method-sign": evidence.lexicalCategory = "method"; break;
    case "route-sign": evidence.lexicalCategory = "route"; break;
    case "site-sign": evidence.lexicalCategory = "site"; break;
    case "prn-sign": evidence.lexicalCategory = "prn"; break;
    case "connector-sign":
      evidence.lexicalCategory = "connector";
      if (args.synsem.cont.coordinationMarker)
        evidence.coordination = args.synsem.cont.coordinationMarker.coordination;
      break;
  }
  // The producer has already selected these event values. Bind their lexical
  // source once so composed clock refinements can select the correct daughter.
  if (args.synsem.head.schedule?.when?.length && !args.synsem.valence.temporal?.eventAnchors?.length &&
      args.tokens.length) {
    const sourceRange = { start: args.tokens[0].sourceStart, end: args.tokens[args.tokens.length - 1].sourceEnd };
    const temporal = args.synsem.valence.temporal;
    args.synsem.valence.temporal = { ...temporal,
      eventAnchors: args.synsem.head.schedule.when.map(event => ({ event, sourceRange,
        ...(temporal?.dayOnset ? { onset: true as const } : {}) }))
    };
  }
  // Each lexical schedule sign declares the typed features it contributes.
  // Coordination must NEVER guess those features from the production name.
  const schedule = args.synsem.head.schedule;
  if (args.scheduleFields?.length) {
    evidence.scheduleFields = [...args.scheduleFields];
  } else if (schedule) {
    const fields: CanonicalScheduleSemanticField[] = [];
    for (const key of Object.keys(schedule)) {
      if (key === "attachmentClass" || key === "sourceRanges" || key === "openEndedStart" ||
          key === "relativeAdministrationInterval") continue;
      const field = key as keyof HpsgScheduleFeature;
      // Optional undefined values contribute no feature to the lexical sign.
      if (schedule[field] !== undefined) fields.push(key as CanonicalScheduleSemanticField);
    }
    if (fields.length) evidence.scheduleFields = fields;
  }
  const sign: HpsgSign = {
    type: args.type,
    span: { start, end: last + 1 },
    tokens: args.tokens,
    synsem: args.synsem,
    fs: signFeatureStructure(args.type, args.synsem),
    consumedTokenIndices:
      args.consumedTokenIndices ?? tokenIndices,
    selectedScheduleDaughters: args.selectedScheduleDaughters,
    siteTokenIndices: args.siteTokenIndices,
    warnings: args.warnings,
    evidence: [evidence],
    score: args.score ?? 1
  };
  return args.prohibitedAlternative ? { ...sign, prohibitedAlternative: args.prohibitedAlternative } : sign;
}

/** Cross-clause HPSG construction facts and source-boundary plans. */
export interface Range { start: number; end: number }
export type StructureKind = 'cycle-schedule' | 'target-list' | 'calendar-date-list' | 'clock-list' | 'weekday-list' | 'numeric-quantity' | 'parenthesized' | 'calendar-exclusion' | 'fronted-conditional-clause' | 'procedural-argument' | 'clinical-condition' | 'event-timing-list';
export interface StructuralClaim extends Range {
  id: string;
  kind: StructureKind;
  policy: 'no-external-split';
  producer: string;
  resolved: boolean;
}
export type BoundaryKind = 'coordination' | 'alternative' | 'sequence' | 'comma' | 'hard' | 'slash' | 'adjacent-dose' | 'punctuation';
export type CoordinationConnectorKind = 'conjunction' | 'disjunction' | 'unknown';
export type RegimenRelation = 'sequence' | 'coordination' | 'alternative' | 'shared-duration' | 'independent';
export interface BoundarySite extends Range {
  tokenIndex: number;
  lastTokenIndex: number;
  rightIndex: number;
  kind: BoundaryKind;
  /** Selected lexical relation; surface remains the authored source. */
  connectorKind?: CoordinationConnectorKind;
  /** Typed antecedent complement selected by an explicit alternative marker. */
  complementCondition?: MedicationCondition;
  /** The selected antecedent is invariant within its calendar day. */
  complementDayConstant?: boolean;
  surface: string;
}
export interface Evidence {
  feature: string;
  value: string | number | boolean | readonly string[];
  range?: Range;
}
export interface Proposal {
  action: 'keep' | 'split';
  rule: string;
  priority: number;
  relation?: RegimenRelation;
  /** Typed boundary license to inherit a following sibling's course duration. */
  inheritFollowingDuration?: boolean;
  /** Typed construction license, never inferred from its display rule id. */
  semanticLicense?: "dose-continuation" | "target-transition" | "delayed-target" | "event-timing-ellipsis" | "additive-timing" | "interval-origin" | "withholding-target";
  evidence: Evidence[];
}
export interface BoundaryDecision {
  site: BoundarySite;
  selected: Proposal;
  alternatives: Proposal[];
  conflict: boolean;
  rejectedRules?: Array<{ rule: string; failedConstraints: string[] }>;
}
export interface ProbeSummary extends Range {
  complete: boolean;
  hasHead: boolean;
  hasDose: boolean;
  hasSchedule: boolean;
  hasRecurringCadence: boolean;
  hasDates: boolean;
  hasClocks: boolean;
  hasOffset: boolean;
  method: boolean;
  methodVerb?: string;
  productFormKey?: string;
  prn: boolean;
  clocks: readonly string[];
  conditionStarts: readonly number[];
  selectedConditions?: ParserState["selectedInstructionConditions"];
  /** Actual chart event constituents, retained by reference for bounded probes. */
  selectedEventConstituents?: ParserState["selectedEventConstituents"];
  targets: readonly string[];
  hasTargets: boolean;
  siteCoordinations: Array<Range & {
    type: 'site-coordination-phrase';
    coordination: 'conjunction' | 'disjunction' | 'mixed';
  }>;
  clause: CanonicalSigClause;
  relativeAdministrationInterval?: ParserState["relativeAdministrationInterval"];
  temporalValence?: ParserState["temporalValence"];
}
export interface PlannerMetrics {
  lexicalPasses: number;
  dateScans: number;
  actionScans: number;
  clauseProbes: number;
  siteCoordinationProbes: number;
  probeCacheHits: number;
  probedTokens: number;
  candidates: number;
  claimedCandidates: number;
}
export interface BoundaryPlan {
  experimental: true;
  /** Actual whole-input chart mother; no boundary proposal chooses its meaning. */
  selectedHpsgSign?: HpsgSign;
  segments: HpsgSigSegment[];
  claims: StructuralClaim[];
  decisions: BoundaryDecision[];
  relations: BoundaryRelation[];
  metrics: PlannerMetrics;
}
export interface PlannerOptions {
  trace?: boolean;
  ownership?: boolean;
  cache?: boolean;
}
export interface PlanningInput {
  input: string;
  options?: ParseOptions;
  tokens: Token[];
  dateSpans?: MedicationDateListMatch[];
}

/** A licensed relation connects segment identities, never reconstructed from display text. */
export interface BoundaryRelation {
  from: number;
  to: number;
  kind: RegimenRelation;
  connectorKind: CoordinationConnectorKind;
  rule: string;
  semanticLicense?: Proposal["semanticLicense"];
  complementCondition?: MedicationCondition;
  /** The selected antecedent is invariant within its calendar day. */
  complementDayConstant?: boolean;
  range: Range;
}

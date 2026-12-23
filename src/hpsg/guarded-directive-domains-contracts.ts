// Source evidence contracts still consumed by registered lexical primitives. No chart/planner implementation.
import type { HpsgActiveConstraint, HpsgSynsem, HpsgSign, ProhibitionSlot } from "./signature";
import type { TextRange, AdviceArgument, AdviceArgumentRole, AdviceFrame, RouteCode, AdviceRelation } from "../types";
import type { HpsgEventSelection } from "./event-constituents";
import type { MaterialValencePort } from "./procedure-method-domains-contracts";
import type { ProcedureSequenceMarkerConstraint, ProcedureSequenceBoundary, ProcedureSequenceConstraint } from "./procedure-sequence-domains-contracts";
import type { ExplicitProcedureNominalRoute } from "./action-binding";
import type { HpsgConstructionSelection } from "./constructions";
import type { measuredRepeatEventContinuation } from "./rules/prn-rules";
import type { NativeElapsedPoint } from "./duration-valence";
import type { IndependentActionTechnique } from "./administration-technique";
import type { BoundaryRole } from "./unification";
export interface ScalarUnificationConstraint extends HpsgActiveConstraint {
  /** The original warning's procedural Repeat order, not an affirmative antecedent. */
  readonly signedBareRepeat?: "marked" | "cadence-open" | "closed";
  /** The plain target can receive a new marker; a leading one still needs its left operand. */
  readonly scopeCoordination?: "target" | "leading";
  /** The scheduled Repeat reaches the exact pending Need of a measured choice. */
  readonly pendingMeasuredNeedChoice?: true;
  /** A measured, headless original Need continues to its own Course. */
  readonly measuredNeedCourse?: { stage: "need" | "body" | "headed"; course?: TextRange };
  readonly proceduralRepeatObject?: true;
  readonly proceduralRepeatAmount?: "selected" | "timed" | "marked" | "attached";
  readonly proceduralElapsedComplement?: true;
  /** A closed signed local Need still accepts its own selected elapsed daughter. */
  readonly signedNeedTime?: true;
  /** A sourced medication limit may have an indication but no selected Amount. */
  readonly unmeasuredLimit?: true;
  /** Original PRN scope closed on this medication limit without an administration Amount. */
  readonly independentLimit?: true;
  readonly closedInstructionAdjunct?: "event" | "purpose" | "note" | "prohibition" | DetachedInstructionRole;
  readonly closedAdministrationStyle?: true;
  readonly attachedInstructionAdjunct?: ScalarUnificationConstraint["closedInstructionAdjunct"];
  readonly measuredNoteOwner?: TextRange;
  readonly requiredMeasuredNote?: { readonly amount: TextRange; readonly note: TextRange };
  readonly eventTail?: EventTail;
  /** The complete nominal procedure’s original, locally selected Object. */
  readonly closedProcedureObject?: TextRange;
  readonly nestedAdministration?: {
    readonly selectedManner?: true;
    readonly nominal?: TextRange;
    readonly siteEnd?: number;
    readonly relation?: HpsgEventSelection["daughters"][number]["relation"];
    readonly bound?: true;
    readonly measured: boolean;
    readonly source: TextRange;
    readonly actions: number;
    readonly schedule: boolean;
  };
  readonly governedOpaque?: TextRange;
  readonly governedActivity?: { readonly stage: "operand" | "selected"; readonly actions: number };
  readonly measuredHandlingAdvice?: true;
  /** The existing coordination still needs the actual liquid Swallow owner. */
  readonly leadingSwish?: true;
  readonly localArgument?: LocalArgumentPort;
  readonly productNominal?: { readonly range: TextRange; readonly concept: string };
  readonly productActivityIdentity?: string;
  readonly materialValence?: MaterialValencePort & { readonly amount?: TextRange };
  readonly materialAttachment?: { readonly role: AdviceArgumentRole; readonly amount: TextRange };
  readonly pendingActionOperator?: ActionOperator;
  /** The registered source still owes this exact authored coordinator. */
  readonly originalCoordinationMarker?: HpsgSynsem["cont"]["coordinationMarker"];
  readonly signedAlternative?: "governor" | "connector" | "list-connector" | "marked" | "right-marked" | "action" | "peer" | "explicit-peer" | "closed-action";
  readonly boundedEventMeasure?: BoundedEventMeasure;
  /** A bare cadence just selected by this measured Action permits only
   * the adjacent original unresolved bounded Event, not another owner. */
  readonly localBoundedCadence?: BoundedEventMeasure;
  readonly localProcedureActivity?: "open" | "bound" | "marked";
  readonly localPreparationMeal?: {
    role: "owner" | "operand" | "vehicle-owner" | "vehicle-operand";
    identity: string;
    vehicle?: { identity: string; end: number };
    eventOnly?: true;
  };
  /** true is a procedure-local receipt; only the original Event can also publish an independent predicate. */
  readonly frontedLocalActivity?: true | ScopePredicateConstraint;
  readonly localMaterialNeed?: "open" | "closed";
  readonly postposedMedicationAdvice?: "activity" | "duration" | "bound";
  readonly briefPhysicalRetention?: true;
  readonly preparationActivity?: "owner" | "operand";
  readonly lexicalMaterialActivity?: "owner" | "open-nominal";
  readonly measuredRelativeActivity?: true;
  readonly localProcedureScopeTarget?: true;
  /** The already bound cadence refines a target to its left. */
  readonly postposedLocalProcedureScopeTarget?: true;
  readonly bareModalAdvice?: true;
  readonly warningPredicateTarget?: true;
  readonly localNominalWarning?: true;
  readonly closedAvoidanceWarning?: TextRange;
  readonly localMeasuredAdviceTarget?: true;
  /** One selected unsigned peer may discharge its own Time, then receive the shared directive. */
  readonly measuredPeerTime?: true;
  readonly calendarExclusion?: true | "position";
  /** A resolved weekday-only restriction can carry its own local comma. */
  readonly weekdayExclusion?: "bare" | "marked";
  readonly courseQualifier?: true;
  readonly authoredDateBoundary?: true;
  readonly boundedRecurrence?: true;
  /** Direction of the registered sequence marker on the selected Amount-free Action. */
  readonly locatedMeasuredMedium?: TextRange;
  readonly sequencedDirective?: "explicit" | "terminal-cessation" | "guarded" | "guarded-coordination" | "leading-procedure" | "trailing";
  readonly selectedProcedureEventCadence?: true;
  readonly authoredProcedureWindow?: true;
  /** Source of the original independently coded qualitative Amount, never a procedure's measured medium. */
  readonly qualitativeDoseInstruction?: AdviceFrame["span"];
  readonly administrationMeasure?: "local" | "marked" | "trailing-marker" | "unheaded-amount";
  readonly positionedTime?: true;
  readonly frontedDoseDelimiter?: true;
  /** A complete registered clock interval, including an explicitly unresolved one. */
  readonly clockIntervalOperand?: true;
  readonly localUnresolvedPoint?: { role: "required" | "operand"; source: TextRange };
  /** The original disjunctive Time is either waiting for its other Clock or closed. */
  readonly clockChoiceOperand?: "open" | "closed";
  /** The registered disjunctive Clock edge, carried unchanged through a delimiter. */
  readonly clockChoiceLink?: TextRange;
  readonly clockArgumentGroup?: true;
  readonly directionalClockLinkSide?: "left" | "right";
  readonly objectClockRecipient?: "open" | "closed" | "marked";
  /** On a daughter: the source-complete original adjunct. On its signed
   * recipient: the local slots already consumed, never a positive PRN. */
  readonly localAdjunctSlots?: ProhibitionSlot;
  readonly repeatIndication?: "open" | "named";
  readonly localRepeatCourseEnd?: number;
  readonly localRepeatEventEnd?: number;
  /** Ends the selected Site+cadence Repeat before an independently authored peer. */
  readonly localSiteRepeatEnd?: number;
  readonly antecedentElapsedRepeatEnd?: number;
  readonly cappedElapsedRepeat?: { readonly end: number; readonly kind: RepeatFields.Count | RepeatFields.PeriodLimit };
  readonly independentSignedPeer?: true;
  /** Registered route of an open signed receiver or its source-complete daughter. */
  readonly signedRouteCode?: RouteCode;
  /** An original governed weekday joined to an individually sourced Clock. */
  readonly datedClockOperand?: "schedule" | "displaced";
  /** Orthogonal local Time facet still selectable on this measured prohibition. */
  readonly nextMeasuredQualifier?: "weekday" | "interval";
  readonly displacedClock?: "point" | "argument" | "link" | "open-point" | "open-argument" | "prefixed-argument" | "delimited" | "delimited-point" | "signed-recipient" | "signed-argument" | "selected";
  readonly clockRecipientScope?: "administration";
  /** Original implicit coordinator on a fronted Clock, still awaiting its left Action. */
  readonly prefixedClockBoundary?: ProcedureSequenceMarkerConstraint;
  readonly localProcedureAnchor?: true;
  readonly preparedContinuation?: "marked" | "joined";
  readonly pendingProcedureDuration?: AdviceArgument;
  readonly pendingProcedureAdjunctEnd?: number;
  /** Original Time valence: source, relation and selected value must match the receiving constituent. */
  readonly localTimeIdentity?: string;
  readonly localClockStop?: true;
  /** Original preparation Amount, scoped to its actual Destination boundary. */
  readonly preparedDestination?: { readonly stage: "head" | "nominal"; readonly owner: TextRange; readonly amount: TextRange };
  readonly pendingSiteHead?: AdviceFrame;
  /** The original positive, undosed Action selected both outstanding daughters. */
  readonly pendingSiteTime?: { readonly site: AdviceArgument; readonly time: AdviceArgument;
    readonly positions?: { readonly source: TextRange; readonly identity: string } };
  readonly amountOwner?: TextRange & {
    readonly siteHead?: AdviceFrame;
    readonly site: boolean; readonly measuredNominal?: true; readonly qualifiedWording?: TextRange; readonly indicatedAmount?: true; readonly priorComplement?: true; readonly argument: TextRange;
  };
  readonly expectsOwnAmount?: true;
  readonly measuredRepeatMethod?: true;
  readonly singleMeasuredActivity?: true;
  readonly selectedUnmeasuredEvent?: true;
  readonly openAmount?: TextRange;
  readonly selectedMethodNominal?: true;
  readonly explicitProcedureNominalRoute?: ExplicitProcedureNominalRoute;
  readonly applicationProduct?: { readonly object: TextRange } & (
    { readonly state: "owner" } | { readonly state: "product" | "bound"; readonly route: TextRange; readonly code: string });
  readonly localProcedureScope?: true;
  readonly scopedProcedureLink?: true;
  readonly outgoingScopedProcedureLink?: TextRange;
  /** Overt conjunction available to the registered scalar Site rule. */
  readonly siteCoordinator?: NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>["coordination"];
  /** Non-default construction bound by this deduction, not its daughters. */
  readonly sourceOperation?: Exclude<HpsgConstructionSelection["construction"]["operation"],
    "compose-utterance" | "repeat-course" | "scope" | "unify">;
  /** The compatible source-backed relative must cover the complete selected Site. */
  readonly restrictedSiteDemand?: true;
  readonly restrictedSiteStart?: number;
  readonly immediate?: true;
  readonly markedImmediate?: true;
  readonly repeatAlternative?: true;
  readonly repeatModifier?: number;
  readonly repeatOrdinalDuration?: TextRange;
  /** Actual selected quantified Event can exactly close a Repeat's remaining Time. */
  /** A whole unmeasured conventional advice Action with its own postfix predicate. */
  readonly closedPostposedAdvice?: true;
  readonly measuredRepeatEvent?: {
    range: TextRange;
    continuation: NonNullable<ReturnType<typeof measuredRepeatEventContinuation>>;
  };
  readonly pendingRepeatEvent?: true;
  readonly measuredRepeatPosition?: "cadence" | "counted-cadence" | "position" | "related-position" |
    "meal-position" | "clock-position" | "positioned-cadence" | "positioned-amount" | "open-position-amount";
  /** Original nominal selected by a governor or supplied by a measured, scheduled daughter. */
  readonly repeatNominal?: TextRange;
  /** An actual provider-bound Amount and its original pending lexical extent. */
  readonly providerRepeatPosition?: { readonly end: number; readonly selected?: true };
  readonly competingRepeatPosition?: true;
  readonly elapsedPoint?: NativeElapsedPoint;
  readonly frontedElapsed?: NativeElapsedPoint;
  readonly elapsedDemand?: AdviceFrame["args"][number];
  readonly elapsedClosed?: true;
  readonly procedurePeriod?: "open" | "bound";
  readonly repeatSlots?: number;
  readonly wholeModalRepeatObject?: true;
  readonly courseResult?: TextRange;
  readonly pendingSignedResult?: TextRange;
  readonly pendingCourseResult?: TextRange;
  readonly directCourseResult?: true | "selected" | "pending-start" | "marked-start";
  readonly pendingMeasuredEndOwner?: number;
  readonly directiveScope?: DirectiveScope;
  readonly signedNegative?: true;
  /** Intrinsic Hold owns a named measured target without syntactic negation. */
  readonly measuredWithholdTarget?: true;
  readonly positionedWithholdTarget?: true;
  readonly positionedWithholdAlias?: true;
  readonly pendingWithholdClock?: true;
  readonly unboundWithholdTarget?: true;
  readonly withholdingFollowUpConjunction?: true;
  readonly activityDay?: "operand" | "selected";
  readonly treatmentInterruption?: { state: "local" | "condition-only" | "marked" | "coordinated" | "bound"; range: TextRange; withholding?: true };
  readonly localCalendarSlots?: number;
  readonly procedureCadence?: "owner" | "operand" | "bound" | "manner" | "count" | "indicated";
  readonly calendarHold?: "direct-target" | "direct-attached" | "open" | "closed" | "targeted" | "dated" | "fronted" | "unmarked" | "conditioned" | "marked" | "selected" | "attached";
  /** The original measured negative owns a resolved Clock or Window plus an open Calendar. */
  readonly signedCalendarPosition?: "window" | "clock";
  readonly calendarSequence?: true;
  readonly calendarSiteReference?: true;
  readonly calendarNominalStart?: number;
  readonly calendarDay?: "nominal" | "governed" | "delimited";
  readonly measuredProhibition?: ProhibitionSlot;
  readonly relativeTime?: true;
  readonly lexicalSiteTarget?: string;
  /** An authored side still requires its anatomical head from the original
   * coordination. This local operand carries only its own explicit Amount. */
  readonly lateralSite?: { readonly source: TextRange; readonly side: string; readonly measured: boolean };
  readonly siteSuppliesRoute?: true;
  readonly selectedProcedureSite?: "pending" | "closed";
  readonly scheduledLocalSite?: true;
  readonly localSiteCoordination?: "closed" | "marked-conjunct" | "marked-program-conjunct" | "marked-successor";
  /** Each member independently closed its local procedural Activity. The
   * conjunction's marker does not reopen any of those internal arguments. */
  readonly ownsProcedureActivities?: true;
  /** One measured owner with a local Activity can receive a closed step
   * or its final located application. An operand supplies no Dose. */
  readonly measuredProcedureStep?: "activity" | "site" | "operand" | "follow-up";
  readonly measuredSupportVolume?: true;
  readonly selectedTransferDestination?: true;
  /** The selected Time and independent advice retain their original
   * host role; local Actions do not themselves create another Amount. */
  readonly scheduledWithAdvice?: "administration" | "modifier";
  /** A closed prohibition followed by its own affirmative Action. Both
   * polarities stay on the original daughters; neither owns a medication. */
  readonly signedSequence?: true;
  readonly localSiteGovernor?: { readonly relation: AdviceRelation; readonly system?: string; readonly code: string };
  readonly siteBoundary?: ProcedureSequenceBoundary;
  readonly procedureSequence?: ProcedureSequenceConstraint;
  /** One measured administration preceded by a closed, unmeasured Action program. */
  readonly precedingProcedure?: true;
  readonly priorDurationCadence?: "local" | "marked";
  readonly measuredClinicalScope?: true;
  readonly declaredSafetyScope?: true;
  /** The original condition has already selected this authored finite pause. */
  readonly ownedBoundedWithholding?: TextRange;
  /** Terminal scope of this independently selected warning, never a Dose. */
  readonly terminalStandaloneWarning?: TextRange;
  readonly terminalCessation?: TextRange;
  readonly directiveCoordination?: "ancillary" | "marked-ancillary" | "marked-target" | "coordinated";
  readonly kind: "scalar-unification";
  readonly type: HpsgSign["type"];
  readonly traits: number;
  readonly route: boolean;
  readonly schedule: boolean;
  readonly prn: boolean;
  readonly cycle: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly members: number;
  /** The retained actual Action, if present, is neither Warning nor Caution. */
  readonly scopeOwner: boolean;
  /** The selected Dose retains an actual preparation owner distinct from its recipient. */
  readonly preparationBinding: boolean;
  /** Actual contiguous token count; invariant under source partition/materialization. */
  readonly sourceWidth: number;
  readonly pendingStart?: number;
  readonly pendingEnd?: number;
  readonly features: number;
  readonly owned: number;
  readonly followUp?: true;
  readonly independentAdvice?: true;
  readonly indicatedConsequent?: true;
}
export type DetachedInstructionRole = "qualified-material" | "relation-advice";
export type EventTail = "required" | "whole" | "conjunction" | "left-of-conjunction" | "right-of-conjunction";
export interface LocalArgumentPort {
  /** The measured Method selects this Site before its following Manner. */
  readonly afterSite?: TextRange;
  readonly afterProduct?: { readonly range: TextRange; readonly concept: string };
  readonly governedObject?: TextRange;
  readonly followingProductActivity?: { readonly end: number; readonly identity: string };
  readonly activity?: AdviceArgument;
  readonly mode: "required" | "available" | "operand" | "attached";
  readonly role: AdviceArgumentRole;
  readonly owner: TextRange;
  readonly argument: TextRange;
}
export type ActionOperator = NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number]["coordination"];
export interface BoundedEventMeasure {
  readonly kind: "demand" | "supply";
  readonly start: number;
  readonly end: number;
  readonly value: number;
  readonly unit: string;
  readonly compoundEventEnd?: number;
  readonly openCompoundRecipient?: true;
  readonly activityDisplacement?: true;
}
export interface ScopePredicateConstraint extends HpsgActiveConstraint {
  readonly kind: "scope-predicate";
  readonly localPredicate: boolean;
  readonly conditionalIndication?: true;
  readonly explicitNeed?: true;
  readonly clinicalNeed?: true;
  /** A coded or composite condition on an Action, distinct from its competing PRN reading. */
  readonly structuredCondition?: "partial" | "complete";
  readonly clinical?: true;
  /** The existing lexical guard declares an executable clinical predicate. */
  readonly executable?: true;
  readonly occurrenceAdvice?: true;
  /** The provider's predicate domain stays visible even on a competing PRN reading. */
  readonly medicationOccurrence?: true;
  readonly marked?: true;
  readonly type: HpsgSign["type"];
  readonly traits: number;
  readonly sourceWidth: number;
  readonly members: 0;
  readonly features: 0;
  readonly owned: number;
  readonly leadingDelimiter?: true;
  readonly periodConsequent?: true;
  readonly indicationCoordination?: "marked" | "coordinated";
}
export const enum RepeatFields {
  Head = 1, Marked = 2, Need = 4, Attached = 8, OpenAmount = 16,
  SelectAmount = 32, Measured = 64, Scheduled = 128, Timing = 256,
  Sequence = 512, Antecedent = 1024, MeasuredObject = 2048, Cadence = 4096, Event = 8192, Course = 16384, Count = 32768, Day = 65536, Bare = 131072, Peer = 262144, Elapsed = 524288, PeriodLimit = 1048576, ClosedInterval = 2097152, ScalarNominal = 4194304, OpenNominal = 8388608, Origin = 16777216, SelectedObject = 33554432, LeadingChoice = 67108864, FollowingChoice = 134217728, ModalCadence = 268435456, Unscheduled = 536870912, ScopedTime = 1073741824
}
export type DirectiveScope = "target" | "fronted" | "postposed";
export interface IndependentActionConstraint extends HpsgActiveConstraint {
  readonly kind: "independent-actions";
  readonly members: number;
  readonly type: HpsgSign["type"];
  readonly amountFree: boolean;
  readonly preparation: boolean;
  readonly activityAnchor?: ScalarUnificationConstraint;
  readonly site: boolean;
  /** The Site is an original selected argument of its current Action. */
  readonly groundedSite?: true;
  readonly treatment: boolean;
  readonly technique: IndependentActionTechnique;
  readonly incoming: boolean;
  readonly terminal: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly features: number;
  readonly owned: number;
  readonly commandRole: BoundaryRole;
  readonly eventsInherited: boolean;
  /** Existing selected intrinsic Duration alternative permission. */
  readonly durationProcedure: boolean;
}
export type MarkedIndependentActionConstraint = Omit<IndependentActionConstraint, "kind"> & {
  readonly kind: "marked-independent-actions";
};
export interface PreparedTransferConstraint extends HpsgActiveConstraint {
  readonly kind: "prepared-transfer";
  readonly stage: "preparation" | "recipient" | "marked" | "administration";
  readonly type: HpsgSign["type"];
  readonly members: number;
  readonly features: number;
  readonly owned: number;
  readonly sourceWidth: number;
  readonly traits: number;
  readonly route: boolean;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly pendingStart?: number;
  readonly pendingEnd?: number;
  readonly continuable: boolean;
}
export type ProcedureEventInputConstraint = ProcedureActionConstraint | ProcedureEventConstraint;
export interface ProcedureActionConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-action";
  readonly scopeTraits: number;
  readonly sourceWidth: number;
  readonly members: 1;
  readonly features: 2;
  readonly owned: number;
  readonly preparation: boolean;
  readonly technique: IndependentActionTechnique;
  readonly commandRole: BoundaryRole;
  readonly durationProcedure: boolean;
}
export interface ProcedureEventConstraint extends HpsgActiveConstraint {
  readonly kind: "procedure-event";
  readonly members: 0;
  readonly features: 2;
  readonly owned: number;
}
export interface GuardedScalarConstraint extends Omit<ScalarUnificationConstraint, "kind"> {
  readonly kind: "guarded-scalar";
}

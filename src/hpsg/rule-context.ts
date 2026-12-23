import { mapIntervalUnit } from "../timing-period";
import type { HpsgChartContext } from "./chart";
import type { NativeUnificationSource } from "./unification";
import type { HpsgMotherAcceptance } from "./signature";
import { isPunctuation, clinicalDurationNumber, clinicalDurationAt, clinicalDurationRangeAfter, elapsedDurationInUnit, type ClinicalDurationMatch } from "./lexical-classes";
import { selectedActionValenceAt } from "./procedural-context";
import { intrinsicConditionCandidatesAt, intrinsicConditionMarkerAt, type IntrinsicConditionMarker } from "./constructions";
import {
  type QuantityLexicalContext, quantityTokenAvailable, plainClinicalNumberAt, dottedDoseUnitAt,
  doseUnitIndexAfter, directDoseUnitAfter, normalizeClinicalDoseUnit, hasPrecedingMedicationAmount
} from "./quantity-lexicon";
export {
  quantityTokenAvailable, doseNumberValue, plainClinicalNumberAt, doseUnitIndexAfter,
  compoundDoseUnitAt, compoundDoseUnitsForHead, directDoseUnitAfter, medicationAmountAt, hasPrecedingMedicationAmount
} from "./quantity-lexicon";
import { hasRegisteredConceptRolePrefix, listMedicationInstructionConcepts, medicationInstructionConceptCodings, normalizeConceptSurface, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { medicationConditionLexicalFeatures } from "../medication-condition";
import { EVENT_TIMING_TOKENS, normalizeBodySiteKey } from "../maps";
import { lookupBodySiteDefinition } from "../body-site-grammar";
import { licensesAdministrationDuration, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { Token, ParserState } from "../parser-state";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens } from "../locale-detection";
import { AdviceArgumentRole, type AdviceArgument, type AdviceFrame, type FhirCoding, AdviceRelation, EventTiming, FhirPeriodUnit, ParseOptions, type CanonicalScheduleExpr, type CanonicalSiteExpr, type CanonicalSigClause, type MedicationInstructionActionDefinition, type TextRange } from "../types";
import { LexKind, type LexToken } from "../lexer/token-types";
import { MAX_EVENT_TIMING_EXPRESSION_PARTS, eventTimingNominalFacts, resolveEventTimingExpression } from "../event-timing-expression";
import { normalizeUnit } from "../unit-lexicon";
import { FREQUENCY_NUMBER_WORDS, FREQUENCY_SIMPLE_WORDS, FREQUENCY_TIMES_WORDS, mapFrequencyAdverb } from "./timing-lexicon";
import type { MedicationDateListMatch } from "../date-interpretation";
import {
  ADMINISTRATION_WINDOW_INSTRUCTIONS,
  ACTIVITY_DAY_ADJUNCTS,
  ANTE_MERIDIEM_TOKENS,
  MERIDIEM_TOKENS,
  POST_MERIDIEM_TOKENS,
  normalizeTokenLower,
  attachedNumberUnitAt,
  RANGE_CONNECTORS, RANGE_HEAD_CONNECTORS, INSTRUCTION_DURATION_UNITS,
  ACTION_SEQUENCE_MARKERS,
  HARD_SEGMENT_BOUNDARY_TOKENS,
  INSTRUCTION_LEADING_SEPARATORS,
  INFUSION_DURATION_LEADS,
  coordinationConnectorKind,
  additiveDoseNumberAt,
  DOSE_NUMBER_WORDS,
  DOSE_FRACTION_WORDS,
  DOSE_FRACTION_DENOMINATOR_WORDS,
  DOSE_UNIT_CONNECTORS,
  DAYPART_INTERVAL_TOKENS,
  DOSE_FRACTION_ARTICLES,
  PRODUCT_PURPOSE_MODIFIERS,
  ACTIVITY_NOMINAL_RESTRICTORS,
  EVENT_ARTICLE_TOKENS,
  INSTRUCTION_NOMINAL_ARTICLES,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  MAXIMUM_COUNT_LEAD_TOKENS,
  DOSE_COMPARATOR_PREFIXES,
  MAXIMUM_COUNT_LEAD_SEQUENCES,
  MAXIMUM_PERIOD_PREPOSITIONS,
  MAXIMUM_PERIOD_MODIFIERS, OBSERVATION_PERIOD_LEAD, OBSERVATION_PERIOD_MODIFIERS, INSTRUCTION_QUANTITY_UNIT_LABELS,
  OCCURRENCE_CAP_PERIOD_PHRASES,
  OBSERVATION_EPISODE_WORDS, OCCURRENCE_COUNT_WORDS,
  parseClockAt, CLOCK_LEAD_TOKENS,
  RELATIVE_TIME_END_LEADS,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION,
  SLEEP_EVENT_ALIASES,
  NEXT_DAY_PHRASES,
  NEXT_DAY_MODIFIERS,
  NEXT_DAY_HEADS,
  NEXT_DAY_PREPOSITIONS,
  NEXT_DAY_START_LEADS,
  WORKFLOW_NOUNS,
  WORKFLOW_EVENT_PHASE_VERBS,
  WORKFLOW_EVENT_PHASE_CONNECTORS
} from "./lexical-classes";
export { normalizeTokenLower, parseClockToken } from "./lexical-classes";
import type { HpsgEventSelection } from "./event-constituents";
import { type HpsgDaughterRelation, type HpsgDoseFeature, type HpsgPatientInstructionFeature, type HpsgInstructionCoordination, type HpsgInstructionRelationMarker, HpsgLexicalRule, HpsgSign } from "./signature";
import type { HpsgProjectionDeps } from "./projection";
import { HpsgUnificationContext } from "./unification";

/** Lexical identities subscribed by a workflow. A nomination is not
 * evidence that its candidate has won the live Event competition. */
export interface ActivityNomination {
  head: HpsgSign;
  relation: "before" | "after";
  candidate?: HpsgSign;
}

/** An actual lexical pairing under a temporal governor. The boundary
 * retains live chart entries, so a replaced projection cannot prove it. */
export interface PendingActivity {
  start: number;
  relation: "before" | "after";
  candidate: HpsgSign;
  boundary: readonly { readonly sign?: HpsgSign }[];
  suffix?: HpsgSign;
}

/** Publish actual lexical/Event Sign membership in the original dependency
 * sets, including their creation, to the existing live observers. */
export function recordProcedureDependency(context: HpsgClauseContext,
  field: "leftDependentFragments" | "boundTemporalFragments" | "localProcedureSites",
  sign: HpsgSign): void {
  const cache = context.clinicalCache, prior = cache[field];
  const values = cache[field] ??= new Set<HpsgSign>();
  if (!prior) context.writeLiveProperty?.(cache, field, prior, values);
  const present = values.has(sign);
  values.add(sign);
  context.writeLiveProperty?.(values, sign, present, true);
}

export const UNRESOLVED_CALENDAR_WARNING = "Unresolved calendar restriction. Confirm the dates before scheduling.";

/** Only guards with known append-only chart rows can certify an unchanged
 * result. Replacing a cell retires its entry and appends in the same row. */
type ChartGuard<T = HpsgSign> = ((left: T, right: T,
  observe?: HpsgMotherAcceptance["observeLive"]) => boolean) & {
  readonly sources?: readonly (readonly { readonly sign?: HpsgSign }[])[];
  /** Same live guard on the original closed Action source representation. */
  native?(left: NativeUnificationSource, right: NativeUnificationSource,
    observe?: (current: () => unknown) => void): boolean;
};

export interface HpsgClauseContext extends HpsgChartContext {
  state: ParserState;
  tokens: Token[];
  /** Completed lexical tokens for the same clause, before semantic annotation. */
  rawTokens?: LexToken[];
  options?: ParseOptions;
  /** A selected regimen daughter may inherit a proved administration governor.
   * A sequence antecedent also supplies its established form to an authored Amount. */
  inheritedAdministration?: true | Readonly<CanonicalSigClause>;
  /** Selected left anatomy for a licensed coordinated lateral-site daughter. */
  inheritedSite?: CanonicalSiteExpr;
  dateSpans: MedicationDateListMatch[];
  limit: number;
  deps: HpsgProjectionDeps & HpsgUnificationContext;
  clinicalCache: {
    hasSiteEllipsis?: boolean;
    /** Whether source start and end offsets each increase monotonically. */
    orderedSourceTokens?: boolean;
    sourceWidths?: {
      sources: readonly TextRange[];
      measure(start: number, end: number, ranges: TextRange[]): number;
    };
    unorderedSourceRanges?: (start: number, end: number, emit: (position: number) => void) => void;
    /** Course source bounds and their selected nonfinal alternative. */
    internalAlternativeCourses?: Map<number, { owner: AdviceFrame; end: number }>;
    procedureIndication?: true;
    /** A sequence connector was proposed. The phase grammar checks its admitted sign. */
    explicitPhaseSequence?: true;
    /** An actual unitless Amount daughter selected an anaphoric Time on its Action. */
    scalarTimeReference?: true;
    /** A lexical previous-time sign was offered; it does not yet own an antecedent. */
    previousTimingDaughter?: true;
    weekdayComplementReference?: true;
    /** Source ends immediately preceding a lexical overt Then daughter. */
    beforeOvertSequence?: Set<number>;
    /** Original overt Then daughters indexed by the immediately following source position. */
    afterOvertSequence?: Map<number, HpsgSign>;
    explicitConjunction?: true;
    /** Actual distributive Site daughters indexed by the adjacent Amount position. */
    distributionSites?: Map<number, HpsgSign[]>;
    distributionMarkers?: Map<number, HpsgSign>;
    /** Lexical inventory gates; neither flag selects a source constituent. */
    eventLexiconEnabled?: boolean;
    eventPlans?: WeakMap<HpsgClauseContext, import("./event-constituents").EventPlan>;
    /** Exact Event words and their closed timing edges in this lexical inventory. */
    eventDaughters?: {
      words: (HpsgSign[] | undefined)[];
      nextCoordinator?: Int32Array;
      observations?: WeakMap<HpsgSign, ReadonlyMap<() => unknown, unknown>>;
      materials?: Map<AdviceArgument, { context: HpsgClauseContext; selection: HpsgEventSelection }>;
      complements?: Map<HpsgSign, { context: HpsgClauseContext; noun: HpsgSign; phrase: HpsgSign;
        alternatives?: Map<HpsgSign, HpsgSign> }>;
    };
    /** An open lexical noun and the actual recurrence starting inside it. */
    accompanimentCounts?: Map<import("./event-constituents").HpsgEventNominal, HpsgSign>;
    accompanimentEventLexemes?: boolean;
    boundedEventLexemes?: boolean;
    /** Existing lexical matches requested early by instruction body lookahead. */
    quantityLookahead?: Map<number, HpsgSign[]>;
    /** Actual lexical nominal complements, keyed by their selected Amount argument. */
    measuredAmountNominals?: WeakSet<AdviceArgument>;
    /** An actual rate daughter immediately followed by a lexical sequence. */
    continuedRateHeads?: Set<number>;
    /** Original localized heading names a following choice; it is not part of that choice body. */
    initialChoiceHeader?: HpsgSign;
    /** Original finite Action coordination, independently of the list-packing cut. */
    positiveProcedureProgram?: HpsgSign;
    /** Exact predicate and target bounds witnessed by the selected fronted-directive partition. */
    frontedDirectiveAt?: readonly ({ readonly start: number; readonly predicateBodyEnd: number;
      readonly body: number; readonly end: number } | undefined)[];
    /** PRN daughters after final conditional-owner admission. */
    prnLookahead?: { byStart: Map<number, HpsgSign[]>; owned: Map<number, number> };
    /** Nominal PRN daughters retained independently of final admission. */
    prnNominalLookahead?: Map<number, HpsgSign[]>;
    /** Route ownership is shared by chart admission and adjacent lexical consumers. */
    routeLookahead?: Map<number, HpsgSign[]>;
    /** Non-head positions of routes already observed, including compound aliases. */
    routeInterior?: Set<number>;
    dateByStart?: Map<number, MedicationDateListMatch>;
    /** Prefix inventory of this parse's caller-registered route aliases. */
    customRoutePrefixes?: Readonly<Record<string, true>>;
    /** Product signs requested early by a competing instruction head. */
    productLookahead?: Map<number, HpsgSign[]>;
    /** Complete administration schedules already admitted by the lexical chart.
     * Generic source-tail fallback cannot detach their internal words. */
    /** Exact timing daughters owned by a complete, admitted unguarded schedule. */
    /** Typed nominal signs requested before generic instruction fallback. */
    siteLookahead?: Map<number, HpsgSign[]>;
    /** Anchored Site daughters requested by an earlier measured action. */
    anchoredSiteLookahead?: Map<number, HpsgSign[]>;
    /** Actual admitted procedure chains within this chart only. */
    selectedProcedureRuns?: import("./procedure-spans").SelectedProcedureRuns;
    /** Current native join requests, keyed by actual measured daughter. */
    measuredJoins?: {
      evidence?: import("./evidence-history").ArgumentEvidenceIndex;
      accept: import("./signature").HpsgMotherAcceptance;
      byDose: Map<HpsgDoseFeature, { sign: HpsgSign; right: HpsgSign; projection?: HpsgSign }[]>;
    };
    procedureSpans?: import("./procedure-spans").ProcedureSpans;
    procedureInterior?: ChartGuard;
    scheduleConstituents?: import("./schedule-constituents").ScheduleConstituents;
    closedProcedureCover?: boolean;
    /** Original warning owners supplied only to their measured-Event fold. */
    groundedSignedObjects?: ReadonlySet<AdviceFrame>;
    /** Starts of closed warnings in the current measured recipient fold. */
    dependentWarningStarts?: ReadonlySet<number>;
    /** Bare Site daughters already discharged by their unique full Action. */
    localProcedureSites?: Set<HpsgSign>;
    /** A measured preparation still needs its own Destination as a Site. */
    preparationDestinations?: Map<HpsgSign, NonNullable<HpsgDoseFeature["actionBinding"]>>;
    /** Fallback daughters awaiting the actual native Activity construction. */
    temporalWorkflows?: HpsgSign[];
    activityNominees?: Map<number, ActivityNomination | null>;
    /** The same unambiguous registered temporal nomination, keyed by the nominated Action’s start. */
    activityNomineeAt?: Map<number, ActivityNomination | null>;
    /** Actual fallback rows with competing anatomical governors. */
    pendingTemporalFragments?: Map<HpsgPatientInstructionFeature, PendingActivity>;
    pendingActivities?: Map<HpsgSign, PendingActivity>;
    /** A workflow or relation already governed by a complete Event. */
    boundTemporalFragments?: Set<HpsgSign>;
    /** Unique intrinsic temporal noun for this actual unqualified support Method. */
    supportActivities?: Map<HpsgSign, HpsgSign | null>;
    /** Temporal noun of the complete support head and its selected object. */
    referenceActivities?: Map<AdviceFrame, HpsgSign>;
    /** Exact temporal heads whose Activity has a selected governed argument. */
    activityComplements?: Map<HpsgSign, HpsgSign>;
    /** Admitted coordination of the same locally governed temporal endpoint. */
    temporalEndpoints?: Map<AdviceFrame, {
      governor: AdviceFrame;
      start: number;
      kind: AdviceRelation;
      siblings?: Map<AdviceFrame, HpsgInstructionCoordination>;
    }>;
    /** Actual admitted links and obligatory Activity arguments, by occurrence. */
    localProcedureArguments?: Map<number, {
      governor: HpsgSign;
      selected: Set<HpsgInstructionRelationMarker | HpsgEventSelection>;
    }>;
    /** A unique measured Method whose complete timed argument extent
     * excludes a following independent governor. Null denotes competition. */
    measuredEntrance?: {
      /** A product form or overt Route whose Method agrees with the measured Action. */
      route?: HpsgSign;
      /** The actual preceding connector, procedural Site or timing qualifier. */
      previous: HpsgSign;
      owner: AdviceFrame;
      following: AdviceFrame;
      boundary: number;
    } | null;
    /** Overt measured owner following a single independent indication. */
    indicationSuccessor?: {
      owner: AdviceFrame;
      range: { start: number; end: number };
      start: number;
      procedure?: AdviceFrame;
    };
    /** Complete procedure projections at the current prepared boundary. */
    coveredTransfer?: ChartGuard;
    /** An argument fragment may still combine to its left with its owner. */
    leftDependentFragments?: Set<HpsgSign>;
    /** A directive with a shorter reading awaiting an external Time owner. */
    hasPendingCalendar?: true;
    /** A signed relation immediately after a parallel measured head. */
    openCalendar?: { owner: AdviceFrame; governor: HpsgSign };
    crossesSelectedTime?: ChartGuard<HpsgSign | NativeUnificationSource>;
    /** Only a unique selected Object constrains later Event closure. */
    dependentEventObjects?: Map<number, HpsgSign | PendingActivity | null>;
    /** Delimiters following a locally displaced Event can coordinate
     * further positions with a different offset. */
    displacedEventLinks?: Set<HpsgSign>;
    /** Adjacent positions can select different offsets without an overt link. */
    displacedEventGaps?: Set<number>;
    /** Local argument starts indexed by the end of each actual daughter. */
    calendarArguments?: Map<number, number>;
    /** Empty marking cannot govern a complement selected by the typed homograph. */
    governedMarkerRelation?: HpsgDaughterRelation;
    /** Live chart admission of the opening Action and all of its arguments. */
    measuredOpening?: ChartGuard<HpsgSign | NativeUnificationSource>;
    measuredInterval?: HpsgDaughterRelation;
    /** Live dose entries for a locative whose interior has no other governor. */
    measuredLocatives?: Map<number, {
      dose: HpsgSign;
      site: HpsgSign;
      entries: readonly { sign?: HpsgSign }[];
    }>;
    /** Interior starts that still owe an argument to an earlier selected head. */
    argumentSuccessors?: Map<number, { origin: AdviceFrame; extent?: ArgumentExtent; localEnd?: number }>;
    /** The actual local marker and predicate candidates reused by lexical consumers. */
    conditionMarkerLookahead?: Map<number, IntrinsicConditionMarker | undefined>;
    conditionLookahead?: Map<number, HpsgSign[]>;
    /** An actual original predicate candidate, not an empty indexed position. */
    authoredPredicateCandidate?: true;
    countedAdviceLeads?: Set<number>;
    /** Typed lexical constituents that cover a candidate uncoded note. */
    noteOwnerEnd?: Int32Array;
    hasMeasuredWording?: true;
    /** Source-selected Amounts whose provisional Object is exhausted by their own complete wording. */
    measuredWordingArguments?: WeakMap<AdviceArgument, TextRange | null>;
    /** Only a closed parenthesis can restate its previous amount and time.
     * Read the exact original lexical daughters, never their spellings. */
    restatedLexicalDaughter?(range: TextRange, type: "dose-sign" | "schedule-sign"): HpsgSign | undefined;
    /** Shared interior of the registered predicate alternatives starting at each lexical head. */
    lexicalPredicateEnd?: Int32Array;
    /** Endpoints of actual Immediate signs and their adjacent sequence links. */
    immediateSuccessors?: Set<number>;
    /** Source-local receipts for the original Repeat's outstanding daughters. */
    repeatDaughters?: {
      /** Original terminal Repeat recipient of the complete signed opening. */
      readonly closedSignedFiniteStart?: number;
      /** Bare lexical Repeat selected immediately after the completed warning’s own hard delimiter. */
      readonly closedSignedEarlyRepeatStart?: number;
      /** OR markers followed by their complete local procedure operand. */
      readonly procedureAlternatives?: ReadonlySet<number>;
      /** Typed relative-Time daughters ending at a complete procedural OR. */
      readonly elapsedAlternativeStarts?: ReadonlySet<number>;
      /** A registered modifier Course after Immediate may carry its actual outer marker. */
      readonly immediateRepeatCourseStarts?: ReadonlySet<number>;
      /** Exact original nominal extents after an authored Then and Immediate. */
      readonly explicitElapsedNominals?: ReadonlyMap<number, { nominal: TextRange; amountEnd: number; pointEnd: number } | false>;
      /** Route of the preceding single lexical Immediate Amount, by Repeat start. */
      readonly routes?: ReadonlyMap<number, string>;
      /** Terminal selected Sites, with conflicting routes kept unresolved. */
      readonly terminalSites?: ReadonlyMap<number, string | false>;
      /** Independently recurring terminal Time daughters adjacent to a selected Site. */
      readonly siteCadences?: ReadonlySet<number>;
      readonly siteChoiceEnds?: ReadonlySet<number>;
      readonly siteChoiceStarts?: ReadonlySet<number>;
      /** Positive follow-up after the exact independently closed Site/Interval boundary. */
      readonly siteFollowUpBoundaries?: ReadonlyMap<number, number>;
      readonly siteFollowUpStarts?: ReadonlySet<number>;
      /** Original terminal relative intervals available after a closed local recurrence. */
      readonly terminalReferenceElapsed?: ReadonlySet<number>;
    };
    /** Initial Repeat heads and those after PRN or a clause boundary. */
    localRepeatHeads?: Set<number>;
    /** A typed Need after a separate, positively closed procedure. */
    localProceduralRepeatNeeds?: ReadonlySet<number>;
    /** A registered open Site qualifier follows an explicit measured anatomy. */
    postposedMeasuredSite?: true;
    /** Smallest exact native Amount extent at each original source start. */
    lexicalAmountEnd?: Map<number, number>;
    /** Other extents produced at the same Amount start; the shorter opaque-noun probe is unchanged. */
    lexicalAmountAlternativeEnds?: ReadonlySet<number>;
    /** Actual time-only lexical spans, indexed by original start token. */
    lexicalCompanionTimeEnds?: Map<number, ReadonlySet<number>>;
    /** Starts admitted by a registered signed coordination and its authored
     * Action extent. A candidate port, not a polarity assignment. */
    signedCoordinationIncoming?: ReadonlySet<number>;
    /** The same lexical signed connector used for coarse incoming incidence, by its actual start. */
    signedCoordinationSources?: ReadonlyMap<number, HpsgSign | null>;
    /** Authored coordination after a signed source and its own local modifier.
     * Admission nominates; the registered compound still selects owners. */
    signedModifierLinks?: { governors: Map<number, Set<number>>; incoming: Set<number> };
    /** Open signed-compilation candidates; not a proof against independent scope. */
    compatibleSignedIncoming?: ReadonlySet<number>;
    scopedSignedRoots?: ReadonlySet<number>;
    positionedWithholdRenderings?: ReadonlyMap<number, readonly HpsgSign[]>;
    /** Largest original source start in the native lexical Amount index. */
    lastLexicalAmountStart?: number;
    /** One opening Method; when coordinated, every marker must belong to its selected Event. */
    singleApplication?: true | { start: number; end: number };
    interiorDelimiter?: boolean;
    /** Nearest preceding temporal governor at each visited token boundary. */
    conditionGovernors?: ({ index: number; relation: AdviceRelation } | undefined)[];
    /** Lexical extent facts share this operation's stable vocabulary and source. */
    conditionEndings?: WeakMap<import("../medication-condition").MedicationConditionLexicalFeatures,
      Map<number, Map<number, number[]>>>;
    /** Tokens owned by a complete medication range, dimensional quantity or cumulative limit.
     * Numeric, site and advice fallbacks must not detach its daughters. */
    quantityTokenIndices?: Set<number>;
    /** Only the daughters of a complete lexical range maximum exclude
     * overlapping cadence, date-list and duration fallbacks. */
    maximumRangeTokenIndices?: Set<number>;
    /** Original non-executable quantity constraints by their completed end. Null denotes competing starts. */
    unresolvedQuantityCeilings?: Map<number, HpsgSign | null>;
    periodSeries?: { starts: Set<number>; local?: boolean; kind?: "independent" | "measured";
      completePhases?: { open: Int32Array; close: Int32Array } };
    /** A recognized per-time expression still owns its numeral when no rate
     * head licenses it. Scalar-dose fallback must not detach that numeral. */
    unlicensedRateTokenIndices?: Set<number>;
  };
  project?: boolean;
}

/** Actual clinical predicate candidates own only their registered marker tokens.
 * This also recognizes IF inside a complete ONLY IF marker before chart visitation. */
function clinicalConditionMarkerOwners(context: HpsgClauseContext, start: number, end?: number): number[] {
  const token = context.tokens[start];
  if (!token || !medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input))
      .tokenCue.test(token.sourceText ?? token.original)) return [];
  const owners: number[] = [];
  for (let index = 0; index <= start; index++) {
    const marker = intrinsicConditionMarkerAt(context, index);
    if (!marker || token.sourceStart >= marker.markerEnd) continue;
    if (intrinsicConditionCandidatesAt(context, index).some(sign =>
        (end === undefined || sign.span.end === end) && sign.synsem.valence.instructionCondition?.clinicalGuard)) owners.push(index);
  }
  return owners;
}

export function isMedicationGuardMarker(context: HpsgClauseContext, start: number, end?: number): boolean {
  return clinicalConditionMarkerOwners(context, start, end).length > 0;
}

export function startsMedicationGuard(context: HpsgClauseContext, start: number): boolean {
  return clinicalConditionMarkerOwners(context, start)[0] === start;
}

/** The lexical and exclusion rules select the first reading at this
 * source position. Other dates at the same position remain in dateSpans. */
export function contextDateAt(context: HpsgClauseContext, start: number): MedicationDateListMatch | undefined {
  if (!context.dateSpans.length) return;
  let dates = context.clinicalCache.dateByStart;
  if (!dates) {
    dates = context.clinicalCache.dateByStart = new Map();
    for (const date of context.dateSpans) if (!dates.has(date.start)) dates.set(date.start, date);
  }
  return dates.get(start);
}

export function sourceRangeOverlapsContextDate(
  context: HpsgClauseContext,
  start: number,
  end: number
): boolean {
  // The date scanner emits maximal spans in source order, so both
  // boundaries increase. Only the first span ending after start can
  // establish an overlap before end.
  const dates = context.dateSpans;
  let lo = 0, hi = dates.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (dates[mid].end <= start) lo = mid + 1;
    else hi = mid;
  }
  return lo < dates.length && dates[lo].start < end;
}

export { isPunctuation } from "./lexical-classes";


/** Registered, immediate treatment origin following a temporal quantity. */
export function immediateTreatmentOriginAt(context: QuantityLexicalContext, start: number): boolean {
  const members = tokensAvailable(context, start, 2);
  return !!members && NEXT_DAY_START_LEADS.has(normalizeTokenLower(members[0])) &&
    EVENT_TIMING_TOKENS[normalizeTokenLower(members[1])] === EventTiming.Immediate;
}

/** An interval origin cannot displace an explicitly introduced runtime. */
export function treatmentStartOriginAt(context: HpsgClauseContext, start: number, durationStart: number): boolean {
  const introducer = context.tokens[durationStart - 1];
  return !(introducer && INFUSION_DURATION_LEADS.has(normalizeTokenLower(introducer))) &&
    immediateTreatmentOriginAt(context, start);
}

/** Infusion quantities and runtime lookahead share the same elapsed nominal. */
export function infusionDurationAt(context: HpsgClauseContext, start: number, allowRange = false) {
  const duration = clinicalDurationAt(context, start, allowRange);
  if (!duration || duration.unit !== FhirPeriodUnit.Hour && duration.unit !== FhirPeriodUnit.Minute &&
      duration.unit !== FhirPeriodUnit.Second ||
      treatmentStartOriginAt(context, duration.end, start)) return undefined;
  return { ...duration, unit: duration.unit };
}

/** The selected action valence owns its following temporal complement. */
export function precedingMedicationInstructionAction(context: HpsgClauseContext, start: number) {
  const token = context.tokens[start];
  return token ? selectedActionValenceAt(context, token.sourceStart)?.definition : undefined;
}

/** The selected method contributes the exact elapsed daughter it licenses. */
export function selectedMethodDurationAt(
  context: HpsgClauseContext,
  start: number,
  relation: string,
  definition: MedicationInstructionActionDefinition | undefined,
  recognized?: ClinicalDurationMatch
): ClinicalDurationMatch | undefined {
  if (!definition?.administrationDurationIntroducers?.length) return undefined;
  // An explicit onset head owns its IN/AFTER interval, including a range.
  const onset = context.tokens[start - 1];
  if (onset && NEXT_DAY_START_LEADS.has(normalizeTokenLower(onset))) return undefined;
  const duration = recognized ?? clinicalDurationAt(context, start + 1, true);
  if (!duration || !licensesAdministrationDuration(definition, relation, duration.unit)) return undefined;
  // An ambiguous IN interval remains onset when its next daughter supplies
  // a distinct runtime licensed by this same selected action.
  if (relation === AdviceRelation.In) {
    const runtimeLead = duration.end + (context.tokens[duration.end]?.original === "," ? 1 : 0);
    const following = context.tokens[runtimeLead];
    const next = following && normalizeTokenLower(following);
    const runtime = next && next !== relation && clinicalDurationAt(context, runtimeLead + 1, true);
    if (runtime && licensesAdministrationDuration(definition, next, runtime.unit)) return undefined;
  }
  return duration;
}

export function precedingMethodDurationAt(
  context: HpsgClauseContext, start: number, relation: string, recognized?: ClinicalDurationMatch
): ClinicalDurationMatch | undefined {
  return selectedMethodDurationAt(
    context, start, relation, precedingMedicationInstructionAction(context, start), recognized);
}

export function registeredSiteSpan(context: HpsgClauseContext, first: Token, end: number): boolean {
  const options = context.options;
  return !!(options?.siteCodeMap || options?.instructionConceptMap) &&
    registeredSiteText(context.state.input.slice(first.sourceStart, context.tokens[end - 1].sourceEnd), options);
}

function registeredSiteText(text: string, options?: ParseOptions): boolean {
  if (!options?.siteCodeMap && !options?.instructionConceptMap) return false;
  return !!lookupBodySiteDefinition(options.siteCodeMap, normalizeBodySiteKey(text)) ||
    resolveMedicationInstructionConcept(text, options)?.role === AdviceArgumentRole.Site;
}

/** A complete governed field can name an unresolved point, never a Clock
 * value. Both lexical time and Action arguments observe this same extent. */
export function unresolvedGovernedClockPoint(context: QuantityLexicalContext, start: number, source: string) {
  const { tokens, limit = tokens.length, options } = context;
  const lead = tokens[start], field = tokens[start + 1];
  if (!lead || !CLOCK_LEAD_TOKENS.has(normalizeTokenLower(lead)) || !clockFieldToken(field) ||
      parseClockAt(tokens, start + 1, limit, context.state?.consumed)) return;
  const end = start + 2 + (tokens[start + 2]?.clockSuffixLength ?? 0);
  if (end > limit || registeredSiteText(source.slice(field.sourceStart, tokens[end - 1].sourceEnd), options)) return;
  for (let i = start; i < end; i++) if (!quantityTokenAvailable(context, i)) return;
  return { start, end };
}

/** A field sequence under a clock governor. The clock parser alone
 * decides whether field widths and values denote an actual time. */
export function clockFieldToken(token: Token | undefined): boolean {
  return token?.kind === LexKind.TimeLike ||
    token?.kind === LexKind.Word && /^[0-9]{1,2}:[0-9]{2}(?::[0-9]+)+(?:\.[0-9]+)?$/.test(normalizeTokenLower(token));
}

export function isClockLikeLower(lower: string): boolean {
  return /^[0-9]{1,2}[:.][0-9]{2}$/.test(lower);
}

export function isAmPmLower(lower: string): boolean {
  return MERIDIEM_TOKENS.has(lower);
}

export function isAnteMeridiemLower(lower: string): boolean {
  return ANTE_MERIDIEM_TOKENS.has(lower);
}

export function isPostMeridiemLower(lower: string): boolean {
  return POST_MERIDIEM_TOKENS.has(lower);
}

export function tokensAvailable(
  context: QuantityLexicalContext,
  start: number,
  span: number
): Token[] | undefined {
  if (start + span > (context.limit ?? context.tokens.length)) {
    return undefined;
  }
  const tokens: Token[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const token = context.tokens[start + offset];
    if (!token || context.state?.consumed.has(token.index)) {
      return undefined;
    }
    tokens.push(token);
  }
  return tokens;
}

const ADMINISTRATION_WINDOWS_BY_FIRST = new Map<string, typeof ADMINISTRATION_WINDOW_INSTRUCTIONS>();
for (const definition of ADMINISTRATION_WINDOW_INSTRUCTIONS) {
  const first = definition.parts[0];
  if (!first) continue;
  const candidates = ADMINISTRATION_WINDOWS_BY_FIRST.get(first);
  if (candidates) candidates.push(definition);
  else ADMINISTRATION_WINDOWS_BY_FIRST.set(first, [definition]);
}

/** Select the longest eligible stock window before its construction takes the tokens. */
export function administrationWindowTemplateAt(
  context: QuantityLexicalContext, start: number, use: "instruction" | "activity" | "offset"
): typeof ADMINISTRATION_WINDOW_INSTRUCTIONS[number] | undefined {
  if (!quantityTokenAvailable(context, start)) return undefined;
  const candidates = ADMINISTRATION_WINDOWS_BY_FIRST.get(normalizeTokenLower(context.tokens[start]));
  if (!candidates) return undefined;
  const limit = context.limit ?? context.tokens.length;
  candidate: for (const definition of candidates) {
    if ((use !== "offset" && definition.offsetOnly) ||
        (use === "instruction" && definition.relation && definition.activity) ||
        (use !== "instruction" && (!definition.relation || !definition.activity)) ||
        start + definition.parts.length > limit) continue;
    for (let offset = 1; offset < definition.parts.length; offset++) {
      const token = context.tokens[start + offset];
      if (!token || context.state?.consumed.has(token.index) ||
          normalizeTokenLower(token) !== definition.parts[offset]) continue candidate;
    }
    return definition;
  }
  return undefined;
}

const ACTIVITY_NOUN_SURFACES: string[] = [];
for (const concept of listMedicationInstructionConcepts()) {
  if (concept.role !== AdviceArgumentRole.Activity) continue;
  const surfaces = [concept.code, concept.display, ...(concept.aliases ?? [])];
  for (const locale of Object.keys(concept.localeAliases ?? {})) {
    surfaces.push(...concept.localeAliases![locale]);
  }
  for (const surface of surfaces) {
    const normalized = normalizeConceptSurface(surface);
    if (normalized) ACTIVITY_NOUN_SURFACES.push(normalized);
  }
}

ACTIVITY_NOUN_SURFACES.sort();

// All spellings beginning with a prefix form one interval in UTF-16
// order. Only its first possible member is needed for this stock test.
function hasActivitySurfacePrefix(prefix: string): boolean {
  if (!prefix) return false;
  let low = 0;
  let high = ACTIVITY_NOUN_SURFACES.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (ACTIVITY_NOUN_SURFACES[middle] < prefix) low = middle + 1;
    else high = middle;
  }
  return low < ACTIVITY_NOUN_SURFACES.length && ACTIVITY_NOUN_SURFACES[low].startsWith(prefix);
}

/** Stop noun matching as soon as neither the built-in nor caller lexicon
 * can extend the observed source prefix.
 * @param surface Source-preserving or canonicalized candidate noun text.
 * @param context Clause containing the optional caller concept dictionary.
 */
function isRegisteredActivityPrefix(surface: string, context: QuantityLexicalContext): boolean {
  const prefix = normalizeConceptSurface(surface);
  return hasActivitySurfacePrefix(prefix) ||
    hasRegisteredConceptRolePrefix(prefix, AdviceArgumentRole.Activity, context.options);
}

/** Read the longest registered activity noun while retaining original tokens.
 * @param context Shared clause and caller vocabulary.
 * @param start First noun token, after any separate nominal modifier.
 * @param prefixLength Length of a source-attached lexical modifier already interpreted by its construction.
 */
export function activityConceptAt(
  context: QuantityLexicalContext,
  start: number,
  prefixLength = 0
): { length: number; display: string; i18n?: Record<string, string>; coding?: FhirCoding } | undefined {
  let match: { length: number; display: string; i18n?: Record<string, string>; coding?: FhirCoding } | undefined;
  for (let length = 1; start + length <= (context.limit ?? context.tokens.length); length += 1) {
    const tokens = tokensAvailable(context, start, length);
    if (!tokens || tokens[tokens.length - 1].kind === LexKind.Separator) break;
    // Registered nouns may span several Thai lexical tokens without spaces.
    // Reuse the source-aware join instead of translating each morpheme first.
    const sourceSurface = joinTokenText(tokens).slice(prefixLength);
    const canonicalSurface = tokens.map(normalizeTokenLower).join(" ").slice(prefixLength);
    if (!isRegisteredActivityPrefix(sourceSurface, context) &&
        !isRegisteredActivityPrefix(canonicalSurface, context)) break;
    const concept = resolveMedicationInstructionConcept(sourceSurface, context.options)
      ?? resolveMedicationInstructionConcept(canonicalSurface, context.options);
    if (concept?.role !== AdviceArgumentRole.Activity) continue;
    match = {
      length,
      display: concept.display,
      i18n: concept.i18n ? { ...concept.i18n } : undefined,
      // Activity timing carries one concept, so prefer its registered exact
      // external equivalent over the local registry identifier.
      coding: concept.coding ?? concept.externalCodings?.[0] ?? medicationInstructionConceptCodings(concept)[0]
    };
  }
  return match;
}


const ACTIVITY_DAY_FRAMES_BY_FIRST = new Map<string, typeof ACTIVITY_DAY_ADJUNCTS.frames>();
for (const frame of ACTIVITY_DAY_ADJUNCTS.frames) {
  const bucket = ACTIVITY_DAY_FRAMES_BY_FIRST.get(frame.parts[0]) ?? [];
  bucket.push(frame);
  bucket.sort((left, right) => right.parts.length - left.parts.length);
  ACTIVITY_DAY_FRAMES_BY_FIRST.set(frame.parts[0], bucket);
}
const ACTIVITY_DAY_HEADS = new Set(ACTIVITY_DAY_ADJUNCTS.dayTokens);
const ACTIVITY_DAY_NEGATORS = new Set(ACTIVITY_DAY_ADJUNCTS.negativeNounTokens);
const ACTIVITY_DAY_RELATIVE_TOKENS = new Set(ACTIVITY_DAY_ADJUNCTS.dayRelativeTokens);

/** The two lexical families consume the same bounded nominal
 * observation. Only the Calendar predicate rule publishes the sign. */
export function registeredActivityDayNominalAt(context: QuantityLexicalContext, start: number) {
  const first = context.tokens[start];
  if (!first) return undefined;
  const frames = ACTIVITY_DAY_FRAMES_BY_FIRST.get(normalizeTokenLower(first));
  if (!frames) return undefined;
  for (const frame of frames) {
    if (!frame.parts.every((part, offset) => context.tokens[start + offset] &&
        normalizeTokenLower(context.tokens[start + offset]) === part)) continue;
    let cursor = start + frame.parts.length;
    const subjectStart = cursor;
    if (context.tokens[cursor] && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
    const dayHead = frame.dayFirst ? context.tokens[cursor] : undefined;
    if (frame.dayFirst) {
      if (!dayHead || !ACTIVITY_DAY_HEADS.has(normalizeTokenLower(dayHead))) continue;
      cursor++;
      if (context.tokens[cursor] && ACTIVITY_DAY_RELATIVE_TOKENS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
    }
    const modifier = context.tokens[cursor];
    const modifierSurface = modifier ? normalizeTokenLower(modifier) : "";
    const negativePrefix = ACTIVITY_DAY_ADJUNCTS.negativeNounPrefixes.find(prefix => modifierSurface.startsWith(prefix));
    const negativeToken = ACTIVITY_DAY_NEGATORS.has(modifierSurface);
    if (negativeToken) cursor++;
    const activityStart = cursor;
    const prefixLength = negativePrefix?.length ?? 0;
    const activity = activityConceptAt(context, cursor, prefixLength);
    if (!activity) continue;
    cursor += activity.length;
    const activityEnd = cursor;
    const negativeNoun = Boolean(negativePrefix || negativeToken);
    if (!frame.dayFirst) {
      if (!context.tokens[cursor] || !ACTIVITY_DAY_HEADS.has(normalizeTokenLower(context.tokens[cursor]))) continue;
      cursor++;
    }
    const members = tokensAvailable(context, start, cursor - start);
    if (!members) continue;
    return { members, subjectStart, activityStart, activityEnd, prefixLength, dayHead,
      negativeNoun, exclude: frame.exclude };
  }
  return undefined;
}

/** The existing activity noun plus optional event phase is one temporal nominal.
 * Shared with opaque-source admission so a declared event does not lose its owner. */
export function activityEventNominalAt(context: QuantityLexicalContext, start: number) {
  if (quantityTokenAvailable(context, start) && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[start]))) start++;
  let activity = activityConceptAt(context, start);
  let nounStart = start;
  let phase: "nominal" | "verbal" | undefined;
  // A complete registered activity keeps lexical precedence. Otherwise a
  // prefixed phase owns the existing registered or declared workflow nominal.
  if (!activity && quantityTokenAvailable(context, start + 1) &&
      WORKFLOW_EVENT_PHASE_VERBS.has(normalizeTokenLower(context.tokens[start])) &&
      WORKFLOW_EVENT_PHASE_CONNECTORS.has(normalizeTokenLower(context.tokens[start + 1]))) {
    nounStart = start + 2;
    if (quantityTokenAvailable(context, nounStart) &&
        EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[nounStart]))) nounStart++;
    activity = activityConceptAt(context, nounStart);
    phase = "nominal";
  }
  let end = nounStart + (activity?.length ?? 0);
  if (!activity) {
    while (quantityTokenAvailable(context, end) && WORKFLOW_NOUNS.has(normalizeTokenLower(context.tokens[end]))) end++;
    if (end === nounStart) return undefined;
  }
  if (quantityTokenAvailable(context, end) && WORKFLOW_EVENT_PHASE_VERBS.has(normalizeTokenLower(context.tokens[end]))) {
    phase = "verbal";
    end++;
  }
  return { start, activity, phase, end };
}


/** An event, clock or product qualifier can modify a governed Activity
 * nominal. It does not introduce an administration time there. */
export function timedActivityNominalAt(context: QuantityLexicalContext, start: number) {
  const { tokens, limit, state } = context;
  const event = resolveEventTimingExpression(tokens, start, limit, state?.consumed);
  const temporal = event && eventTimingNominalFacts(event.timing).bare ? event.length
    : parseClockAt(tokens, start, limit, state?.consumed)?.tokens.length;
  const length = temporal ?? (quantityTokenAvailable(context, start) && quantityTokenAvailable(context, start + 1) &&
    PRODUCT_PURPOSE_MODIFIERS.get(normalizeTokenLower(tokens[start + 1]))?.has(normalizeTokenLower(tokens[start])) ? 1 : 0);
  if (!length || !tokensAvailable(context, start, length)) return;
  const noun = activityEventNominalAt(context, start + length);
  if (!noun?.activity || noun.phase) return;
  // Only the terminal postmodifier belongs to the nominal. The same
  // restrictor before a guard remains available to the whole condition.
  const end = quantityTokenAvailable(context, noun.end) &&
    ACTIVITY_NOMINAL_RESTRICTORS.has(normalizeTokenLower(tokens[noun.end])) &&
    (noun.end + 1 === (limit ?? tokens.length) || isPunctuation(normalizeTokenLower(tokens[noun.end + 1])) ||
      !temporal && quantityTokenAvailable(context, noun.end + 1) &&
      mapFrequencyAdverb(normalizeTokenLower(tokens[noun.end + 1])))
    ? noun.end + 1 : noun.end;
  return { start: noun.start, headEnd: noun.end, end };
}

export function rangeFromTokens(tokens: Token[]): { start: number; end: number } | undefined {
  if (!tokens.length) {
    return undefined;
  }
  return {
    start: tokens[0].sourceStart,
    end: tokens[tokens.length - 1].sourceEnd
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitByLexicalSeparators(text: string, separators: ReadonlySet<string>): string[] {
  const activeSeparators = Array.from(separators).filter((separator) => separator.length > 0);
  if (!activeSeparators.length) {
    return [text];
  }
  const separatorPattern = new RegExp(activeSeparators.map(escapeRegExp).join("|"), "g");
  return text.split(separatorPattern);
}

export function hasLexicalSeparator(text: string, separators: ReadonlySet<string>): boolean {
  return splitByLexicalSeparators(text, separators).length > 1;
}

export function joinTokenText(tokens: Token[]): string {
  let text = "";
  let previous: Token | undefined;
  for (const current of tokens) {
    if (previous) {
      const sourceAdjacent = previous.sourceEnd === current.sourceStart;
      const unspacedBoundary = shouldJoinAdjacentSourceTokens(previous.original, current.original);
      if (!(sourceAdjacent && unspacedBoundary)) {
        text += " ";
      }
    }
    text += current.original;
    previous = current;
  }
  return text.replace(/\s+/g, " ").trim();
}

export function lexicalRule(
  id: string,
  match: HpsgLexicalRule<HpsgClauseContext>["match"]
): HpsgLexicalRule<HpsgClauseContext> {
  return { id, type: "word-sign", match };
}


export { clinicalDurationNumber, clinicalDurationAt, clinicalDurationRangeAfter, elapsedDurationInUnit, type ClinicalDurationMatch } from "./lexical-classes";

function maximumTokensAvailable(context: QuantityLexicalContext, start: number, span: number): Token[] | undefined {
  if (start + span > (context.limit ?? context.tokens.length)) return undefined;
  const tokens: Token[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const token = context.tokens[start + offset];
    if (!quantityTokenAvailable(context, start + offset)) return undefined;
    tokens.push(token);
  }
  return tokens;
}

/** A maximum head owns its leading separators and coordinated attachment. */
export function maximumCountLeadAt(
  context: QuantityLexicalContext, start: number, firstLower?: string
): { tokens: Token[]; headStart: number; comparative: boolean } | undefined {
  let headStart = start;
  while (context.tokens[headStart]) {
    const token = context.tokens[headStart], following = context.tokens[headStart + 1];
    if (!INSTRUCTION_LEADING_SEPARATORS.has(token.original) && !(following &&
        MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(following)) &&
        coordinationConnectorKind(token.original) === "conjunction")) break;
    headStart++;
  }
  const first = context.tokens[headStart];
  const marker = first?.distributivePeriod && quantityTokenAvailable(context, headStart) ? headStart + 1 : headStart;
  const token = context.tokens[marker];
  const lower = marker === start && firstLower !== undefined ? firstLower : token && normalizeTokenLower(token);
  if (!lower || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower)) return undefined;
  for (const parts of MAXIMUM_COUNT_LEAD_SEQUENCES) {
    if (parts[0] !== lower) continue;
    const tokens = maximumTokensAvailable(context, marker, parts.length);
    if (!tokens) continue;
    if (tokens.every((candidate, offset) => offset === 0 || normalizeTokenLower(candidate) === parts[offset])) {
      const comparative = (DOSE_COMPARATOR_PREFIXES.get(lower) ?? []).some(candidate =>
        candidate.comparator === "<=" && candidate.words.length === tokens.length &&
        candidate.words.every((word, index) => normalizeTokenLower(tokens[index]) === word));
      if (marker !== headStart) tokens.unshift(first);
      return { tokens, headStart, comparative };
    }
  }
  return undefined;
}

/** Maximum abbreviations share one optional trailing punctuation token. */
export function maximumCountValueIndex(
  context: QuantityLexicalContext, lead: NonNullable<ReturnType<typeof maximumCountLeadAt>>
): number {
  const index = lead.headStart + lead.tokens.length;
  return context.tokens[index]?.original === "." && quantityTokenAvailable(context, index) ? index + 1 : index;
}

export function occurrenceCapPeriodAt(
  context: QuantityLexicalContext,
  start: number
): { tokens: Token[]; period: number; periodUnit: FhirPeriodUnit; unitDenominator?: boolean } | undefined {
  const adverb = maximumTokensAvailable(context, start, 1)?.[0];
  const lower = adverb ? normalizeTokenLower(adverb) : undefined;
  const adverbUnit = lower !== undefined ? mapFrequencyAdverb(lower) : undefined;
  if (adverb && adverbUnit) return { tokens: [adverb], period: 1, periodUnit: adverbUnit,
    ...(adverb.unitDenominator ? { unitDenominator: true } : {}) };
  for (const definition of OCCURRENCE_CAP_PERIOD_PHRASES) {
    if (definition.parts[0] !== lower) continue;
    const tokens = maximumTokensAvailable(context, start, definition.parts.length);
    if (!tokens) continue;
    if (!tokens.every((candidate, offset) => offset === 0 || normalizeTokenLower(candidate) === definition.parts[offset])) continue;
    const periodUnit = mapIntervalUnit(definition.periodUnit);
    if (!periodUnit) continue;
    return { tokens, period: definition.period, periodUnit,
      ...(definition.unitDenominator ? { unitDenominator: true } : {}) };
  }
  return undefined;
}

type MaximumDosePeriod = (
  | { tokens: Token[]; period: number; periodUnit: FhirPeriodUnit }
  | { tokens: Token[]; daypart: true }
  | { tokens: Token[]; administration: true }
) & { unitDenominator?: boolean; numericWindow?: true; rolling?: true; observation?: true };

/** The existing compact maximum denominator is shared by quantity and count nouns. */
export function compactMaximumPeriodAt(
  context: QuantityLexicalContext, unitIndex: number, unitSurface: string
): { unitSurface: string; period: MaximumDosePeriod } | undefined {
  const compactUnitPeriod = unitSurface.match(/^(.+?)\/([^/]+)$/u);
  if (compactUnitPeriod && OCCURRENCE_COUNT_WORDS.has(compactUnitPeriod[2]))
    return { unitSurface: compactUnitPeriod[1], period: { tokens: [], administration: true, unitDenominator: true } };
  const compactAmount = compactUnitPeriod ? attachedNumberUnitAt(compactUnitPeriod[2]) : undefined;
  const hybridValue = compactUnitPeriod && /^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(compactUnitPeriod[2])
    ? Number(compactUnitPeriod[2]) : undefined;
  const followingUnit = hybridValue !== undefined && hybridValue > 0 && quantityTokenAvailable(context, unitIndex + 1)
    ? context.tokens[unitIndex + 1] : undefined;
  const hybridUnit = followingUnit && !context.state?.consumed.has(followingUnit.index)
    ? mapIntervalUnit(normalizeTokenLower(followingUnit)) : undefined;
  const compactPeriodSurface = compactAmount?.rawUnit ?? (hybridUnit ? normalizeTokenLower(followingUnit!) : compactUnitPeriod?.[2]);
  const compactPeriodUnit = compactPeriodSurface ? mapIntervalUnit(compactPeriodSurface) : undefined;
  const compactPeriod: MaximumDosePeriod | undefined = compactPeriodUnit
    ? DAYPART_INTERVAL_TOKENS.has(compactPeriodSurface!)
      ? { tokens: hybridUnit ? [followingUnit!] : [], daypart: true, unitDenominator: true }
      : { tokens: hybridUnit ? [followingUnit!] : [], period: compactAmount?.value ?? (hybridUnit ? hybridValue! : 1), periodUnit: compactPeriodUnit, unitDenominator: true,
          ...(compactAmount || hybridUnit ? { numericWindow: true as const } : {}) }
    : undefined;
  return compactPeriod ? { unitSurface: compactUnitPeriod![1], period: compactPeriod } : undefined;
}

export function maximumDosePeriodAt(
  context: QuantityLexicalContext & { observation?: true },
  start: number
): MaximumDosePeriod | undefined {
  const defined = occurrenceCapPeriodAt(context, start);
  if (defined) return defined;

  const connector = context.tokens[start];
  const first = context.tokens[start + 1];
  if (!connector || !first || context.state?.consumed.has(connector.index) ||
      context.state?.consumed.has(first.index)) return undefined;
  const connectorLower = normalizeTokenLower(connector);
  // The action lexicon can give a period marker a different verbal
  // reading. Its declared preposition is licensed by this denominator.
  const connectorFeatures = MAXIMUM_PERIOD_PREPOSITIONS.get(connectorLower) ??
    MAXIMUM_PERIOD_PREPOSITIONS.get(connector.lower);
  if (!connectorFeatures && !(context.observation && OBSERVATION_PERIOD_LEAD.test(connector.lower))) return undefined;

  let cursor = start + 1;
  const articleLower = normalizeTokenLower(first);
  const article = DOSE_FRACTION_ARTICLES.has(articleLower) || EVENT_ARTICLE_TOKENS.has(articleLower) ||
    INSTRUCTION_NOMINAL_ARTICLES.has(articleLower);
  if (article) cursor++;
  // A retrospective adjunct can modify an observed count. A bare
  // course leader retains its ordinary treatment-duration reading.
  if (context.observation && !connectorFeatures?.unitDenominator) {
    for (const words of OBSERVATION_PERIOD_MODIFIERS) {
      let i = 0;
      while (i < words.length && quantityTokenAvailable(context, cursor + i) &&
          context.tokens[cursor + i].lower === words[i]) i++;
      if (i !== words.length) continue;
      const at = cursor + i;
      const duration = clinicalDurationAt(context, at);
      // A definite retrospective adjunct supplies one named period.
      // Unmarked duration phrases still require their own magnitude.
      if (!duration && article && quantityTokenAvailable(context, at)) {
        const surface = normalizeTokenLower(context.tokens[at]);
        const unit = mapIntervalUnit(surface);
        const labels = unit && INSTRUCTION_QUANTITY_UNIT_LABELS.get(unit)?.locales;
        if (unit && labels) for (const language in labels) {
          if (surface === labels[language].one)
            return { tokens: context.tokens.slice(start, at + 1), period: 1, periodUnit: unit, observation: true };
        }
      }
      if (!duration || duration.comparator || duration.value <= 0) return;
      return { tokens: context.tokens.slice(start, duration.end), period: duration.value, periodUnit: duration.unit,
        observation: true };
    }
  }
  if (!connectorFeatures) return;
  const modifier = context.tokens[cursor];
  const rollingModifier = modifier && !context.state?.consumed.has(modifier.index) &&
    MAXIMUM_PERIOD_MODIFIERS.has(normalizeTokenLower(modifier));
  if (rollingModifier) cursor++;
  // A nominal article can also own rolling scope in a maximum-period phrase.
  const rolling = connectorFeatures.rolling || rollingModifier ||
    article && MAXIMUM_PERIOD_MODIFIERS.has(articleLower);
  const value = context.tokens[cursor];
  if (!quantityTokenAvailable(context, cursor)) return undefined;
  const lower = normalizeTokenLower(value);
  const bareUnit = mapIntervalUnit(lower);
  const unitDenominator = Boolean(connectorFeatures.unitDenominator);
  if (unitDenominator && OCCURRENCE_COUNT_WORDS.has(lower))
    return { tokens: context.tokens.slice(start, cursor + 1), administration: true, unitDenominator };
  // An article supplies the same one-unit interval as PER, A or /.
  // Explicit numeric periods use the single number/unit reader below.
  if (bareUnit && (article || unitDenominator)) {
    const tokens = context.tokens.slice(start, cursor + 1);
    return DAYPART_INTERVAL_TOKENS.has(lower)
      ? { tokens, daypart: true, unitDenominator } : { tokens, period: 1, periodUnit: bareUnit, unitDenominator, ...(rolling ? { rolling: true as const } : {}) };
  }
  const duration = clinicalDurationAt(context, cursor);
  if (!duration || duration.value <= 0 || duration.comparator) return undefined;
  const tokens = context.tokens.slice(start, duration.end);
  return DAYPART_INTERVAL_TOKENS.has(duration.unitSurface!)
    ? { tokens, daypart: true, unitDenominator }
    : { tokens, period: duration.value, periodUnit: duration.unit, unitDenominator, numericWindow: true,
        ...(rolling ? { rolling: true as const } : {}) };

}

/** Counts are exact positive integers; unlike durations and frequencies they cannot be ranges. */
export function exactCountCardinalValue(token: Token | undefined): number | undefined {
  if (!token || token.kind === LexKind.NumberRange) return undefined;
  const value = token.kind === LexKind.Number
    ? token.value
    : FREQUENCY_NUMBER_WORDS[normalizeTokenLower(token)];
  return value !== undefined && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

/** The registered Maximum head selects one complete quantity or occurrence
 * complement. Scope consumers use this same constituent; they do not each
 * recognize its head, cardinal and period again. */
export type MaximumConstituent = {
  tokens: Token[]; headStart: number; comparative: boolean;
} & ({
  kind: "quantity"; amount: number; unit: string; period: MaximumDosePeriod;
  rateDenominator: boolean;
} | {
  kind: "occurrence"; count: number; occurrenceScope: "generic" | "medication";
  period?: MaximumDosePeriod;
});

export function maximumConstituentAt(
  context: QuantityLexicalContext & { observation?: true }, start: number, maximumHead = maximumCountLeadAt(context, start)
): MaximumConstituent | undefined {
  if (!maximumHead) return undefined;
  const { headStart, comparative } = maximumHead;
  let cursor = maximumCountValueIndex(context, maximumHead);
  const matched = context.tokens.slice(headStart, cursor);
  // A distributive period may precede the maximum head or intervene
  // between it and its count. Its tokens enter the constituent once.
  const before = maximumHead.tokens[0].distributivePeriod;
  const leadingPeriod = occurrenceCapPeriodAt(context, before ? headStart : cursor);
  const periodFirst = leadingPeriod?.tokens.length === 1 ? leadingPeriod : undefined;
  if (!before && periodFirst) {
    matched.push(...periodFirst.tokens);
    cursor += periodFirst.tokens.length;
    if (periodFirst.tokens[0].countedFrequency)
      return { kind: "occurrence", tokens: matched, headStart, count: 1, comparative,
        occurrenceScope: "generic", period: periodFirst };
  }
  // Fused cardinal/count words and explicit occurrence nouns select their
  // own category. Generic episode counts remain distinct from medication
  // occurrences even when their period is structurally identical.
  const valueToken = context.tokens[cursor], occurrenceToken = context.tokens[cursor + 1];
  const fusedCount = valueToken ? FREQUENCY_SIMPLE_WORDS[normalizeTokenLower(valueToken)] : undefined;
  const count = fusedCount ?? exactCountCardinalValue(valueToken);
  const occurrenceSurface = occurrenceToken && normalizeTokenLower(occurrenceToken);
  const countPeriod = occurrenceSurface ? compactMaximumPeriodAt(context, cursor + 1, occurrenceSurface) : undefined;
  // Episode nouns belong only to observation modifiers. They cannot
  // introduce a medication maximum in the ordinary schedule lexicon.
  const episode = context.observation && occurrenceSurface && OBSERVATION_EPISODE_WORDS.has(occurrenceSurface);
  const explicitOccurrence = occurrenceToken && quantityTokenAvailable(context, cursor + 1) &&
    (episode || OCCURRENCE_COUNT_WORDS.has(countPeriod?.unitSurface ?? occurrenceSurface!));
  // A bare count with its own prepositional denominator ("max 4 per day") is
  // the medication's occurrence cap; the omitted noun is the administration.
  const barePeriod = !explicitOccurrence && fusedCount === undefined && valueToken?.kind === LexKind.Number &&
    occurrenceToken && MAXIMUM_PERIOD_PREPOSITIONS.has(normalizeTokenLower(occurrenceToken))
    ? maximumDosePeriodAt(context, cursor + 1)
    : !explicitOccurrence && fusedCount === undefined && valueToken?.kind === LexKind.Number && occurrenceToken
      ? occurrenceCapPeriodAt(context, cursor + 1) : undefined;
  if (valueToken && quantityTokenAvailable(context, cursor) && count !== undefined &&
      (explicitOccurrence || fusedCount !== undefined || barePeriod)) {
    const countTokens = explicitOccurrence ? [valueToken, occurrenceToken] : [valueToken];
    const trailing = countPeriod?.period ?? maximumDosePeriodAt(context, cursor + countTokens.length);
    if (periodFirst && trailing) return;
    const period = periodFirst ?? trailing;
    return { kind: "occurrence", tokens: [...matched, ...countTokens, ...(trailing?.tokens ?? [])],
      headStart, count, comparative,
      occurrenceScope: episode || fusedCount !== undefined && !explicitOccurrence ||
        explicitOccurrence && FREQUENCY_TIMES_WORDS.has(countPeriod?.unitSurface ?? occurrenceSurface!)
        ? "generic" : "medication",
      ...(period ? { period } : {}) };
  }
  const initial = valueToken?.kind === LexKind.Number ? valueToken.value
    : valueToken ? FREQUENCY_NUMBER_WORDS[normalizeTokenLower(valueToken)] : undefined;
  const attached = valueToken && valueToken.kind !== LexKind.Number
    ? attachedNumberUnitAt((valueToken.canonical ?? valueToken.lower).replace(/[{};]+|\.+$/gu, "")) : undefined;
  const number = attached ? undefined : plainClinicalNumberAt(context, cursor, initial);
  const amount = attached?.value ?? number?.value;
  const unitIndex = attached ? cursor : number ? doseUnitIndexAfter(context, number.numericIndex + 1) : undefined;
  const unitToken = unitIndex === undefined ? undefined : context.tokens[unitIndex];
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0 ||
      unitIndex === undefined || !unitToken) return undefined;
  const unitSurface = attached?.rawUnit ?? normalizeTokenLower(unitToken);
  let compact = compactMaximumPeriodAt(context, unitIndex, unitSurface);
  const completeUnit = !attached && !compact ? directDoseUnitAfter(context, unitIndex,
    (index, surface) => compactMaximumPeriodAt(context, index, surface)?.unitSurface) : undefined;
  const unitEnd = completeUnit?.end ?? unitIndex + 1;
  if (completeUnit && unitEnd > unitIndex + 1) {
    // The declared complete unit owns the terminal word; the existing compact
    // period reader owns only its attached denominator.
    compact = compactMaximumPeriodAt(context, unitEnd - 1, normalizeTokenLower(context.tokens[unitEnd - 1]));
  }
  // The lexical period of a registered unit can sit between the Amount
  // and its denominator. Keep it with that unit only in a complete maximum.
  const dotted = !periodFirst && !compact && completeUnit && unitEnd === unitIndex + 1 &&
    dottedDoseUnitAt(context.tokens, unitIndex) === completeUnit.unit;
  const end = dotted ? unitEnd + 1 : unitEnd;
  const quantityTokens = maximumTokensAvailable(context, cursor, end - cursor);
  if (!quantityTokens) return undefined;
  // Occurrence nouns keep their own count and period constituent, including
  // daypart maxima that remain complete authored instructions.
  if (OCCURRENCE_COUNT_WORDS.has(compact?.unitSurface ?? unitSurface)) return undefined;
  const unit = completeUnit?.unit ?? normalizeClinicalDoseUnit(compact?.unitSurface ?? unitSurface, context.options);
  if (!unit) return undefined;
  matched.push(...quantityTokens);
  cursor = end;

  const period: MaximumDosePeriod | undefined = periodFirst ?? compact?.period ?? maximumDosePeriodAt(context, cursor);
  // A bare cadence can start an independent sentence after a full stop.
  if (!period || dotted && !period.unitDenominator &&
      !MAXIMUM_PERIOD_PREPOSITIONS.has(normalizeTokenLower(context.tokens[cursor]))) return undefined;
  // A comparative quantity followed by a bare cadence is an administered dose
  // ("at most 2 tablets daily"). A preceding medication amount makes that
  // same phrase a cumulative adjunct; a new administration head or sequence
  // stops that attachment. Explicit maxima/periods need no omitted head.
  if (comparative && !periodFirst && !period.unitDenominator && period.tokens.length <= 1 &&
      !hasPrecedingMedicationAmount(context, headStart)) return undefined;
  if (!periodFirst) matched.push(...period.tokens);
  // Explicit noncomparative numeric windows are cumulative maxima. A bare
  // unit denominator or comparative flow constraint retains rate admission.
  const rateDenominator = Boolean(!("administration" in period) && period.unitDenominator && (comparative || !period.numericWindow));
  return { kind: "quantity", tokens: matched, amount, unit, period, headStart, comparative, rateDenominator };
}

/** Category projections preserve the existing lexical consumer interfaces. */
export function maximumDosePerPeriodAt(
  context: QuantityLexicalContext, start: number, maximumHead = maximumCountLeadAt(context, start)
) {
  const selected = maximumConstituentAt(context, start, maximumHead);
  return selected?.kind === "quantity" ? selected : undefined;
}
export function maximumOccurrenceAt(
  context: QuantityLexicalContext, start: number, maximumHead = maximumCountLeadAt(context, start)
) {
  const selected = maximumConstituentAt(context, start, maximumHead);
  return selected?.kind === "occurrence" ? selected : undefined;
}

const occurrenceWindowEnds = new WeakMap<HpsgClauseContext, Map<number, number>>();

/** A duration consumed by a complete registered occurrence bound is not
 * an independent onset. Index only actual lexical matches, once per clause. */
export function occurrenceWindowOwns(context: HpsgClauseContext, range: TextRange): boolean {
  let windows = occurrenceWindowEnds.get(context);
  if (!windows) {
    windows = new Map();
    for (let start = 0; start < context.limit; start++) {
      const token = context.tokens[start], lower = normalizeTokenLower(token);
      if (!token.distributivePeriod && !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower)) continue;
      const count = maximumOccurrenceAt(context, start);
      const period = count?.period;
      if (!count || !period || !("periodUnit" in period) || !period.tokens.length) continue;
      const first = period.tokens[0].sourceStart, end = period.tokens[period.tokens.length - 1].sourceEnd;
      if (end === count.tokens[count.tokens.length - 1].sourceEnd)
        windows.set(first, Math.max(end, windows.get(first) ?? end));
    }
    occurrenceWindowEnds.set(context, windows);
  }
  return windows.get(range.start) === range.end;
}

/** Evidence from the selected final predicate, without reparsing its text.
 * An ordinary condition can still take an episode count; a measurement or
 * lexical PRN condition has already supplied its complete complement. */
export type MaximumPredicateScope = "unresolved" | "condition" | "measurement" | "prn";

/** A comparative maximum needs a complete preceding predicate and its own
 * complete daughter. A conjunction alone cannot detach a count prefix from
 * an opaque Boolean predicate. Explicit separators/maximum heads retain their
 * independent instruction license. */
export function isIndependentMaximum(
  context: Parameters<typeof maximumCountLeadAt>[0], start: number,
  maximum: Pick<MaximumConstituent, "tokens" | "headStart" | "comparative"> & {
    occurrenceScope?: "generic" | "medication"
  },
  predicateScope: MaximumPredicateScope = "unresolved", endSource?: number
): boolean {
  if (!maximum.comparative || MAXIMUM_COUNT_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[maximum.headStart])) ||
      context.tokens.slice(start, maximum.headStart).some(token =>
        INSTRUCTION_LEADING_SEPARATORS.has(token.original))) return true;
  // Generic occurrences can qualify a condition's episodes. A medication
  // noun, closed measurement or closed PRN predicate owns a separate limit.
  if (predicateScope === "unresolved" ||
      maximum.occurrenceScope === "generic" &&
      predicateScope === "condition") return false;
  const nextIndex = maximum.headStart + maximum.tokens.length;
  const next = nextIndex < (context.limit ?? context.tokens.length) ? context.tokens[nextIndex] : undefined;
  if (!next || endSource !== undefined && next.sourceStart >= endSource) return true;
  const nextSurface = normalizeTokenLower(next);
  // A selected indication and complete medication cap end before a sequence.
  return isPunctuation(nextSurface) || coordinationConnectorKind(next.original) !== "unknown" ||
    predicateScope === "prn" && ACTION_SEQUENCE_MARKERS.has(nextSurface);
}

/** Numeric and locale-licensed named clocks share one end complement owner. */
export function courseEndClockAt(tokens: readonly Token[], start: number, limit = tokens.length,
  endLead = tokens[start - 1]):
  { tokens: Token[]; value?: string; event?: EventTiming; relation?: ReturnType<typeof MEAL_RELATION_BY_TOKEN.get> } | undefined {
  const first = start < limit ? tokens[start] : undefined;
  if (!first) return undefined;
  const numeric = parseClockAt(tokens, start, limit);
  if (numeric) return numeric;
  const relation = MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(first));
  if (relation && endLead && RELATIVE_TIME_END_LEADS.has(normalizeTokenLower(endLead))) {
    const eventParts: string[] = [];
    for (let index = start + 1; index < limit && eventParts.length < MAX_EVENT_TIMING_EXPRESSION_PARTS; index++)
      eventParts.push(normalizeTokenLower(tokens[index]));
    const event = resolveEventTimingExpression(eventParts);
    const timing = event && MEAL_TIMING_BY_RELATION.get(relation)?.get(event.timing);
    if (event && timing) return { tokens: tokens.slice(start, start + 1 + event.length), event: timing, relation };
  }
  const parts: string[] = [];
  for (let index = start; index < limit && parts.length < MAX_EVENT_TIMING_EXPRESSION_PARTS; index++)
    parts.push(normalizeTokenLower(tokens[index]));
  const named = resolveEventTimingExpression(parts);
  const governor = tokens[start - 1];
  const mealRelation = governor && MEAL_RELATION_BY_TOKEN.get(normalizeTokenLower(governor));
  // A licensed event relation owns administration timing, including BEFORE
  // SLEEP. Its event is not an end-clock complement; the NEXT nominal remains
  // available to the onset construction.
  if (named && mealRelation && (MEAL_TIMING_BY_RELATION.get(mealRelation)?.has(named.timing) ||
      mealRelation === "before" && SLEEP_EVENT_ALIASES.has(normalizeTokenLower(first)))) return undefined;
  return named ? { tokens: tokens.slice(start, start + named.length), event: named.timing } : undefined;
}

function hasRelativeTimeEndGovernor(tokens: readonly Token[], start: number): boolean {
  let before = start - 1;
  let previous = tokens[before];
  if (previous && EVENT_ARTICLE_TOKENS.has(previous.canonical ?? previous.lower))
    previous = tokens[--before];
  if (previous && NEXT_DAY_PREPOSITIONS.has(previous.canonical ?? previous.lower))
    previous = tokens[--before];
  // The same complete clock complement belongs to the end construction,
  // whether it was authored numerically or as a licensed event name.
  const clockEnd = before + 1;
  for (let clockStart = Math.max(0, clockEnd - Math.max(2, 1 + MAX_EVENT_TIMING_EXPRESSION_PARTS)); clockStart < clockEnd; clockStart++) {
    const clock = courseEndClockAt(tokens, clockStart, clockEnd);
    if (clock && clockStart + clock.tokens.length === clockEnd) {
      before = clockStart - 1;
      break;
    }
  }
  const governor = tokens[before];
  return Boolean(governor && RELATIVE_TIME_END_LEADS.has(governor.canonical ?? governor.lower));
}
/** A daypart inside UNTIL + NEXT is an end complement, not a recurring event. */
export function isEndBoundDaypartAt(tokens: readonly Token[], head: number): boolean {
  const modifier = tokens[head - 1];
  return Boolean(modifier && NEXT_DAY_MODIFIERS.has(modifier.canonical ?? modifier.lower) &&
    hasRelativeTimeEndGovernor(tokens, head - 1));
}
/** Bounded NEXT + day/daypart nominal, with an optional locale article. */
export function nextDayOnsetAt(tokens: readonly Token[], start: number, limit: number):
  { headIndex: number; tokenEnd: number; explicitStart: boolean } | undefined {
  const first = tokens[start];
  if (!first || start >= limit) return undefined;
  // Keep postnominal modifiers inside the onset daughter. Other
  // consumers still need the original preposition and object boundaries.
  for (const phrase of NEXT_DAY_PHRASES) {
    if (phrase.parts[0] !== first.lower || start + phrase.parts.length > limit ||
        !phrase.parts.every((part, i) => tokens[start + i].lower === part)) continue;
    if (hasRelativeTimeEndGovernor(tokens, start)) return undefined;
    return { headIndex: start + phrase.headIndex, tokenEnd: start + phrase.parts.length, explicitStart: false };
  }
  const explicitStart = NEXT_DAY_START_LEADS.has(first.canonical ?? first.lower);
  let cursor = start + (explicitStart ? 1 : 0);
  const preposition = tokens[cursor];
  if (explicitStart && preposition && NEXT_DAY_PREPOSITIONS.has(preposition.canonical ?? preposition.lower)) cursor++;
  const article = tokens[cursor];
  if (article && EVENT_ARTICLE_TOKENS.has(article.canonical ?? article.lower)) cursor++;
  const modifier = tokens[cursor];
  if (!modifier || !NEXT_DAY_MODIFIERS.has(modifier.canonical ?? modifier.lower)) return undefined;
  const headIndex = cursor + 1;
  const head = headIndex < limit ? tokens[headIndex] : undefined;
  if (!head || !NEXT_DAY_HEADS.has(head.canonical ?? head.lower)) return undefined;
  // An end governor owns this nominal, including a cover starting at NEXT
  // rather than its article. Ordinary non-NEXT tokens never inspect it.
  if (hasRelativeTimeEndGovernor(tokens, start)) return undefined;
  return { headIndex, tokenEnd: headIndex + 1, explicitStart };
}

/** Earliest complete argument boundary and the measured head, if
 * any, selecting the independent cadence beyond that boundary. */
export interface ArgumentExtent {
  end: number;
  cadence?: { origin: AdviceFrame; start: number; end: number };
}

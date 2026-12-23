import { argumentPresentation, type PresentationArgument } from "./argument-presentation";
import { nativeSourceMeaning as actualMeaning, canonicalSource, completeCoverage, coversInterval, phasePrefixes, foldPhaseRow, phaseSequences, SourceCursor, JoinedVector, type PhaseList, type SourceVector } from "./source-history";
import { ArgumentEvidenceIndex, evidenceLength } from "./evidence-history";
import { ObligationAgenda } from "./obligation-agenda";
import type { HpsgDaughterPorts, HpsgMotherSource, HpsgMotherTraits, HpsgSign } from "./signature";
import { equalFeatureGraphs, type HpsgFeatureNode, type HpsgFeatureValue } from "./type-system";
import { selectedFeatureSource } from "./feature-structure";
import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import type {
  AdviceArgument,
  AdviceFrame,
  CanonicalAdditionalInstructionExpr,
  CanonicalDoseRange,
  CanonicalEvidence,
  CanonicalSourceSpan,
  FhirCoding,
  TextRange
} from "../types";
import type { HpsgEventComplement, HpsgEventNominal, HpsgEventSelection } from "./event-constituents-contracts";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { IndependentActionSource, NativePayloadSource, NativeProcedureSequenceSource, NativeUnificationSource } from "./unification-contracts";
import type { MethodMergeFields, ProcedureMethodSource } from "./procedure-method-source";
import type {
  HpsgAdministrationTargetFeature,
  HpsgAdministrationTechnique,
  HpsgClinicalAdjunctFeature,
  HpsgClosedInstructionCondition,
  HpsgClockDaughter,
  HpsgCoordinationMarkerFeature,
  HpsgDoseFeature,
  HpsgDurationComplement,
  HpsgInstructionAmount,
  HpsgInstructionCoordination,
  HpsgInstructionDirective,
  HpsgInstructionRelation,
  HpsgInstructionRelationEndpoint,
  HpsgInstructionRelationMarker,
  HpsgInstructionFeature,
  HpsgInstructionWithholdingDaughter,
  HpsgMethodFeature,
  HpsgRouteFeature,
  HpsgScheduleConstraintDaughter,
  HpsgScheduleFeature,
  HpsgSiteCoordinationFeature,
  HpsgSiteFeature,
  HpsgSynsem,
  HpsgTemporalValence
} from "./signature";
import type {
  HpsgUtterance,
  HpsgUtteranceAdjunct,
  HpsgUtteranceLink,
  HpsgUtteranceMember
} from "./utterance-model";

type ProjectedField = "instructionRelations" | "instructionRelationMarkers";
const CONTENT_FIELDS = [
  "utterance", "eventSyntax", "eventSelections", "regimenAdjustment", "clauseKind",
  "condition", "clinicalAdjunct", "guard", "scopedAdministrations", "scopeClosed",
  "coordinationMarker", "administrationTechnique", "siteRelativeMarker", "sitePredicate", "siteRestriction",
  "affirmativeDirective"
] as const;
// New grammar fields cannot silently escape this typed admission contract.
type AssertNoMissingFields<T extends never> = T;
type CompleteSynsemFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem, "head" | "valence" | "cont" | "nonlocal">
>;
type CompleteHeadFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["head"], "method" | "route" | "dose" | "schedule">
>;
type CompleteNonlocalFields = AssertNoMissingFields<
  Exclude<keyof NonNullable<HpsgSynsem["nonlocal"]>, "scopeRequirements">
>;
type CompleteValenceFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["valence"],
    "site" | "prn" | "temporal" | "nominalArgument" | "opaqueInstruction" | "maximumBound" |
    "unresolvedFollowUpAmount" | "unresolvedAdministrationTime" | "instructionOnlyActions" | "instructionActions" | "instructionDirectives" | "instructionCoordinations" | "instructionAmounts" |
    "instructionReferences" | "instructionCondition" | "instructionConditionAntecedents" |
    "instructionWithholding" | "instructionSupports" | "instructionManners" | "relativeInterval" |
    "instructionSiteEllipsis" | "instructions" | "patientInstruction">
>;
type CompleteContentFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["cont"], typeof CONTENT_FIELDS[number] | ProjectedField>
>;
type CompleteMarkerFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelationMarker, "kind" | "sourceRange" | "implicit">
>;
type CompleteEndpointFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelationEndpoint, "sourceRange" | "action" | "administration">
>;
type CompleteRelationFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelation, "kind" | "from" | "to" | "sourceRange" | "implicit">
>;
type CompleteAdviceFrameFields = AssertNoMissingFields<
  Exclude<keyof AdviceFrame,
    "authoredOccurrenceId" | "force" | "polarity" | "polaritySource" | "modality" | "predicate" |
    "relation" | "sourceRelationCoding" | "args" | "span" | "sourceText" | "sequenceIndex" |
    "origin" | "confidence" | "coding" | "sourceId" | "sourceExtensions">
>;
type CompleteRangeFields = AssertNoMissingFields<Exclude<keyof TextRange, "start" | "end">>;
type CompleteDirectiveFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionDirective,
    "frame" | "head" | "explicit" | "dependent" | "safetyScopeTarget" | "activityForm" | "implicitComplement" |
    "directObjectRole" | "directObjectCategory" | "directDoseNominal" | "directObjectCoordinations" | "indicatedSite" | "independentRightBoundary" |
    "alternativeTime" | "pendingCalendar" | "pendingEvent" | "unresolvedCoordinationTail" | "possibleRepeatAmount" | "terminalMethodManner" | "preparedMedium" | "prefixMethodManner" | "accompanimentAmounts" | "complementRelation" | "complementSource" | "requiredPolarity">
>;
type CompleteCoordinationFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionCoordination, "left" | "right" | "coordination" | "sourceRange" | "implicit">
>;
type CompleteTemporalFields = AssertNoMissingFields<
  Exclude<keyof HpsgTemporalValence,
    "constraints" | "clocks" | "weeklySelectorFrequency" | "independentFrequency" | "dailyFrequencyDefault" | "independentCadence" | "countCadences" | "coordinationRanges" |
    "eventAnchors" | "dayOnset" | "durations" | "doseRanges" | "recurrenceRanges" |
    "continuingOnset" | "singleDayOnset" | "singleDayDefault" | "independentPhaseOrigin" | "periodHeader">
>;
type CompleteEventSelectionFields = AssertNoMissingFields<
  Exclude<keyof HpsgEventSelection,
    "kind" | "start" | "end" | "source" | "sourceText" | "daughters" | "immediateBase" | "alternativeDaughters" | "coordination" |
    "arguments" | "timing" | "instruction" | "materialPublication" | "owner" | "condition" | "representation" |
    "administration" | "inheritedAdministration" | "initialActivity" | "positionedReference">
>;
type CompleteUtteranceFields = AssertNoMissingFields<
  Exclude<keyof HpsgUtterance, "mealPattern" | "kind" | "members" | "links" | "adjuncts" | "pending">
>;
type CompleteUtteranceMemberFields = AssertNoMissingFields<
  Exclude<keyof HpsgUtteranceMember,
    "synsem" | "sourceRange" | "phase" | "authored" | "administrationGroup" | "positionCadence" | "allowance" |
    "daughters" | "daughterLinks" | "choice">
>;
type CompleteUtteranceLinkFields = AssertNoMissingFields<
  Exclude<keyof HpsgUtteranceLink,
    "from" | "to" | "kind" | "sourceRange" | "implicit" | "phaseBoundary" | "replacedPosition" | "cadenceDonor" |
    "recipientDomain" | "condition" | "prnAmountEllipsis" | "repeatedAdministration" | "plannedElapsed">
>;
type CompleteUtteranceAdjunctFields = AssertNoMissingFields<
  Exclude<keyof HpsgUtteranceAdjunct,
    "synsem" | "sourceRange" | "from" | "to" | "alternativeGroup" | "boundaryPending" | "pendingPhaseQualifier" | "recipientBoundary">
>;
type CompleteFhirCodingFields = AssertNoMissingFields<
  Exclude<keyof FhirCoding,
    "id" | "system" | "_system" | "version" | "_version" | "code" | "_code" | "display" |
    "userSelected" | "_userSelected" | "extension" | "_display" | "i18n">
>;
type CompleteAdvicePredicateFields = AssertNoMissingFields<
  Exclude<keyof AdviceFrame["predicate"],
    "lemma" | "semanticClass" | "display" | "i18n" | "realizer" | "realizerConfig" | "codings" | "semanticComponents">
>;
type CompleteAdviceArgumentFields = AssertNoMissingFields<
  Exclude<keyof AdviceArgument,
    "role" | "text" | "asNeeded" | "authoredPhrase" | "medicationReferenceI18n" | "relation" | "relationAlternatives" | "clockAlternatives" |
    "sourceRelationCoding" | "normalized" | "conceptId" | "coding" | "codings" | "administrationSiteReference" | "conditionDomain" |
    "administrationTargetCount" | "components" | "i18n" | "sourceId" | "sourceExtensions" | "quantity" | "span">
>;
type CompleteAdviceArgQuantityFields = AssertNoMissingFields<
  Exclude<keyof NonNullable<AdviceArgument["quantity"]>,
    "id" | "value" | "range" | "unit" | "comparator" | "comparatorElement" | "comparatorExtensions" | "fieldMetadata">
>;
type CompleteDoseRangeFields = AssertNoMissingFields<Exclude<keyof CanonicalDoseRange, "low" | "high">>;
type CompleteSourceSpanFields = AssertNoMissingFields<
  Exclude<keyof CanonicalSourceSpan, "start" | "end" | "text" | "sourceId" | "sourceExtensions" | "coordination" | "tokenIndices">
>;
type CompleteCanonicalEvidenceFields = AssertNoMissingFields<
  Exclude<keyof CanonicalEvidence, "rule" | "lexicalCategory" | "clinicalKind" | "spans" | "scheduleFields" | "score" | "note">
>;
type CompleteInstructionExprFields = AssertNoMissingFields<
  Exclude<keyof CanonicalAdditionalInstructionExpr,
    "attachment" | "unresolvedMaximum" | "textualMaximum" | "text" | "i18n" | "coding" | "frames" | "evidence">
>;
type CompleteDurationComplementFields = AssertNoMissingFields<
  Exclude<keyof HpsgDurationComplement,
    "kind" | "selectedScope" | "sourceRange" | "introducer" | "relation" | "pairedRange" | "treatmentOrigin" | "timingReference" | "phaseOrigin" | "followsCourse">
>;
type CompleteClockDaughterFields = AssertNoMissingFields<
  Exclude<keyof HpsgClockDaughter, "sourceRange" | "values" | "arguments" | "relation" | "owner" | "selectedScope">
>;
type CompleteScheduleConstraintDaughterFields = AssertNoMissingFields<
  Exclude<keyof HpsgScheduleConstraintDaughter, "occurrenceScope" | "sourceRange" | "argument" | "value" | "owner" | "selectedScope">
>;
type HpsgEventAnchor = NonNullable<HpsgTemporalValence["eventAnchors"]>[number];
type CompleteEventAnchorFields = AssertNoMissingFields<
  Exclude<keyof HpsgEventAnchor,
    "event" | "sourceRange" | "owner" | "selectedScope" | "phraseRange" | "onset" | "bare" |
    "relation" | "nominalEvent" | "nominalEllipsis" | "administration" | "lexicalArgument">
>;
type CompleteMethodFeatureFields = AssertNoMissingFields<
  Exclude<keyof HpsgMethodFeature,
    "defaultRoute" | "usesSiteRoute" | "verb" | "productFormKey" | "actionOwner" | "lexicalHeadLength" |
    "sourceRange" | "sourceRanges" | "requiresPreparation" | "doseReference" | "durationValence" | "supportVerb" |
    "applicationVerb" | "procedureHead" | "headClass" | "text" | "textElement" | "coding">
>;
type CompleteRouteFeatureFields = AssertNoMissingFields<
  Exclude<keyof HpsgRouteFeature, "code" | "ambiguousAnchor" | "sourceRange" | "sourceRanges" | "productFormKey" | "attachmentClass" | "text">
>;
type CompleteDoseFeatureFields = AssertNoMissingFields<
  Exclude<keyof HpsgDoseFeature,
    "allocation" | "unresolvedAmount" | "occurrenceMaximum" | "defaulted" | "defaultedUnit" | "actionBinding" | "attachmentClass" |
    "value" | "range" | "unit" | "comparator" | "clinicalQuantity" | "divisionCount" | "divisionInstruction">
>;
type CompleteDoseActionBindingFields = AssertNoMissingFields<
  Exclude<keyof NonNullable<HpsgDoseFeature["actionBinding"]>,
    "frame" | "argument" | "nominal" | "preparation" | "administration">
>;
// Exact point-vs-other schedule features are exhaustively declared in schedule-recurrence.
type CompleteSiteTargetFields = AssertNoMissingFields<
  Exclude<keyof HpsgAdministrationTargetFeature,
    "routeHint" | "treatmentLocus" | "distributive" | "attachmentClass" | "text" | "i18n" | "source" | "coding" |
    "spatialRelation" | "restrictions" | "lookupRequest" | "administrationTargetCount" | "range" | "nominalWording">
>;
type CompleteSiteCoordinationFields = AssertNoMissingFields<
  Exclude<keyof HpsgSiteCoordinationFeature, "coordination" | "sourceText" | "range" | "targets" | "wording" | "selectedTargetIndex">
>;
type CompleteSiteFeatureFields = AssertNoMissingFields<
  Exclude<keyof HpsgSiteFeature,
    keyof HpsgAdministrationTargetFeature | "nominalRange" | "lateralComplement" | "lateralComplementRequired" |
    "locativeGovernor" | "locationOnly" | "destination" | "actionOwner" | "administrationOwner" | "preparationHeads" | "coordination">
>;
type CompleteClinicalAdjunctFields = AssertNoMissingFields<
  Exclude<keyof HpsgClinicalAdjunctFeature,
    "courseStart" | "courseEnd" | "treatmentPause" | "condition" | "withholding" |
    "calendarDayCondition" | "conditionTarget" | "excludedPosition" | "excludedDates" | "excludedWeekdays" |
    "programBoundary" | "unresolved" | "localRanges" | "evidence">
>;
type CompleteInstructionAmountFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionAmount, "dose" | "method">
>;
type CompleteInstructionWithholdingFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionWithholdingDaughter,
    "frame" | "target" | "calendarAdviceOnly" | "adviceOnly" | "requiresNegation" | "targetSource" | "targetComplete" | "clockWindowRange">
>;
type CompleteAdminTechniqueFields = AssertNoMissingFields<
  Exclude<keyof HpsgAdministrationTechnique, "kind" | "head" | "complement" | "continuation">
>;
type CompleteCoordMarkerFields = AssertNoMissingFields<
  Exclude<keyof HpsgCoordinationMarkerFeature, "coordination" | "sourceRange" | "implicit">
>;
type CompleteEventNominalFields = AssertNoMissingFields<
  Exclude<keyof HpsgEventNominal,
    "start" | "end" | "kind" | "event" | "lead" | "argument" | "temporalActivity" | "eventPhase" | "modifiedMealState" | "qualifiedEventHead" | "lexicalPosition" | "specificity" |
    "adjuncts" | "locations" | "action" | "actionSynsem" | "administrationRange" | "siteValence">
>;
type CompleteEventComplementFields = AssertNoMissingFields<
  Exclude<keyof HpsgEventComplement,
    "start" | "end" | "relation" | "quantity" | "recurring" | "cadence" | "unresolved" |
    "nominalRelation" | "argumentRelation" | "bare" | "nominal" | "immediateSource" | "timing" | "connector" | "positionBoundary">
>;
type CompleteEventSelectionTimingFields = AssertNoMissingFields<
  Exclude<keyof NonNullable<HpsgEventSelection["timing"]>, "schedule" | "arguments" | "instruction" | "anchors">
>;

function hashNumStr(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}
function hashNumber(n: number): number {
  // This cache shares the existing generic canonical hash domain.
  return hashStructuredValue(n);
}

function hashKey(text: string): number {
  let hash = 0x85ebca6b;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}
function hashStr(text: string): number {
  let hash = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}
function hashInt(n: number): number {
  return hashStructuredValue(n);
}
function hashBool(b: boolean): number {
  return b ? 0x2468ace1 : 0x2468ace0;
}
const K_START = hashKey("start"), K_END = hashKey("end");
function hashRange(range: TextRange): number {
  const h = (0x6a09e667 +
    Math.imul(K_START ^ hashInt(range.start), 0x01000193) +
    Math.imul(K_END ^ hashInt(range.end), 0x01000193)) >>> 0;
  return Math.imul(h ^ 2, 0x01000193) >>> 0;
}
const CONTENT_FIELD_HASHES = CONTENT_FIELDS.map(field => hashKey(field));
const HEAD_HASH = hashKey("head"), VALENCE_HASH = hashKey("valence");
const CONT_HASH = hashKey("cont"), NONLOCAL_HASH = hashKey("nonlocal");

const K_METHOD = hashKey("method"), K_ROUTE = hashKey("route"), K_DOSE = hashKey("dose"), K_SCHEDULE = hashKey("schedule");
const K_SCOPE_REQUIREMENTS = hashKey("scopeRequirements");
const K_SITE = hashKey("site"), K_PRN = hashKey("prn"), K_TEMPORAL = hashKey("temporal");
const K_NOMINAL_ARG = hashKey("nominalArgument"), K_OPAQUE_INST = hashKey("opaqueInstruction"), K_MAX_BOUND = hashKey("maximumBound");
const K_INST_ACTIONS = hashKey("instructionActions"), K_INST_DIRECTIVES = hashKey("instructionDirectives");
const K_INST_COORDS = hashKey("instructionCoordinations"), K_INST_AMOUNTS = hashKey("instructionAmounts");
const K_INST_REFS = hashKey("instructionReferences"), K_INST_COND = hashKey("instructionCondition");
const K_INST_COND_ANT = hashKey("instructionConditionAntecedents"), K_INST_WITHHOLD = hashKey("instructionWithholding");
const K_INST_SUPPORTS = hashKey("instructionSupports"), K_INST_MANNERS = hashKey("instructionManners");
const K_REL_INTERVAL = hashKey("relativeInterval"), K_SITE_ELLIPSIS = hashKey("instructionSiteEllipsis");
const K_INSTRUCTIONS = hashKey("instructions"), K_PATIENT_INST = hashKey("patientInstruction");
const K_OCCURRENCE_SCOPE = hashKey("occurrenceScope");
const K_CONSTRAINTS = hashKey("constraints"), K_CLOCKS = hashKey("clocks");
const K_WEEKLY_FREQ = hashKey("weeklySelectorFrequency"), K_INDEP_FREQ = hashKey("independentFrequency");
const K_DAILY_FREQ_DEFAULT = hashKey("dailyFrequencyDefault"), K_INDEP_CADENCE = hashKey("independentCadence");
const K_COUNT_CAD = hashKey("countCadences"), K_EVENT_ANCHORS = hashKey("eventAnchors");
const K_TEMPORAL_COORD = hashKey("coordinationRanges");
const K_DAY_ONSET = hashKey("dayOnset"), K_DURATIONS = hashKey("durations"), K_DOSE_RANGES = hashKey("doseRanges");
const K_REC_RANGES = hashKey("recurrenceRanges"), K_CONT_ONSET = hashKey("continuingOnset");
const K_PERIOD_HEADER = hashKey("periodHeader");
const K_SINGLE_ONSET = hashKey("singleDayOnset"), K_INDEP_PHASE = hashKey("independentPhaseOrigin");
const K_SINGLE_DAY_DEFAULT = hashKey("singleDayDefault");
const K_KIND = hashKey("kind"), K_FROM = hashKey("from"), K_TO = hashKey("to"), K_SOURCE_RANGE = hashKey("sourceRange");
const K_IMPLICIT = hashKey("implicit"), K_ACTION = hashKey("action"), K_ADMINISTRATION = hashKey("administration");
const K_INST_RELATIONS = hashKey("instructionRelations"), K_INST_MARKERS = hashKey("instructionRelationMarkers");
const K_MEAL_PATTERN = hashKey("mealPattern"), K_MEMBERS = hashKey("members"), K_LINKS = hashKey("links");
const K_ADJUNCTS = hashKey("adjuncts"), K_PENDING = hashKey("pending");
const K_SYNSEM = hashKey("synsem"), K_PHASE = hashKey("phase"), K_AUTHORED = hashKey("authored");
const K_ADMIN_GROUP = hashKey("administrationGroup"), K_ALLOWANCE = hashKey("allowance");
const K_POSITION_CADENCE = hashKey("positionCadence"), K_POSITION_BOUNDARY = hashKey("positionBoundary");
const K_DAUGHTERS = hashKey("daughters"), K_DAUGHTER_LINKS = hashKey("daughterLinks"), K_CHOICE = hashKey("choice");
const K_PLANNED_ELAPSED = hashKey("plannedElapsed");
const K_PHASE_BOUNDARY = hashKey("phaseBoundary"), K_CADENCE_DONOR = hashKey("cadenceDonor");
const K_REPLACED_POSITION = hashKey("replacedPosition");
const K_PRN_AMOUNT_ELLIPSIS = hashKey("prnAmountEllipsis");
const K_REPEATED_ADMINISTRATION = hashKey("repeatedAdministration");
const K_RECIPIENT_DOMAIN = hashKey("recipientDomain"), K_CONDITION = hashKey("condition");
const K_ALT_GROUP = hashKey("alternativeGroup"), K_BOUNDARY_PENDING = hashKey("boundaryPending");
const K_PENDING_PHASE_QUALIFIER = hashKey("pendingPhaseQualifier"), K_RECIPIENT_BOUNDARY = hashKey("recipientBoundary");
const K_FRAME = hashKey("frame"), K_HEAD = hashKey("head"), K_EXPLICIT = hashKey("explicit");
const K_DEPENDENT = hashKey("dependent"), K_ACTIVITY_FORM = hashKey("activityForm"), K_IMPLICIT_COMP = hashKey("implicitComplement");
const K_PENDING_CALENDAR = hashKey("pendingCalendar");
const K_PENDING_EVENT = hashKey("pendingEvent");
const K_DIR_SAFETY = hashKey("safetyScopeTarget");
const K_INDEPENDENT_RIGHT_BOUNDARY = hashKey("independentRightBoundary");
const K_DIR_OBJ_ROLE = hashKey("directObjectRole"), K_DIR_OBJ_CAT = hashKey("directObjectCategory");
const K_DIR_DOSE_NOMINAL = hashKey("directDoseNominal");
const K_DIR_OBJ_COORDS = hashKey("directObjectCoordinations"), K_UNRES_TAIL = hashKey("unresolvedCoordinationTail");
const K_POSSIBLE_REPEAT_AMOUNT = hashKey("possibleRepeatAmount");
const K_INDICATED_SITE = hashKey("indicatedSite");
const K_METHOD_MANNER = hashKey("terminalMethodManner");
const K_PREPARED_MEDIUM = hashKey("preparedMedium");
const K_PREFIX_METHOD_MANNER = hashKey("prefixMethodManner");
const K_ACCOMP_AMOUNTS = hashKey("accompanimentAmounts"), K_COMP_REL = hashKey("complementRelation"), K_COMP_SOURCE = hashKey("complementSource"), K_REQ_POL = hashKey("requiredPolarity");
const K_LEFT = hashKey("left"), K_RIGHT = hashKey("right"), K_COORDINATION = hashKey("coordination");
const K_AUTHORED_OCC = hashKey("authoredOccurrenceId"), K_FORCE = hashKey("force"), K_POLARITY = hashKey("polarity");
const K_POL_SOURCE = hashKey("polaritySource"), K_MODALITY = hashKey("modality"), K_PREDICATE = hashKey("predicate");
const K_RELATION = hashKey("relation"), K_SRC_REL_CODING = hashKey("sourceRelationCoding"), K_ARGS = hashKey("args");
const K_SPAN = hashKey("span"), K_SOURCE_TEXT = hashKey("sourceText"), K_SEQ_INDEX = hashKey("sequenceIndex");
const K_ORIGIN = hashKey("origin"), K_CONFIDENCE = hashKey("confidence"), K_CODING = hashKey("coding");
const K_SOURCE_ID = hashKey("sourceId"), K_SOURCE_EXT = hashKey("sourceExtensions");
const K_SOURCE = hashKey("source"), K_ALT_DAUGHTERS = hashKey("alternativeDaughters"), K_ARGUMENTS = hashKey("arguments");
const K_IMMEDIATE_BASE = hashKey("immediateBase");
const K_TIMING = hashKey("timing"), K_INSTRUCTION = hashKey("instruction"), K_OWNER = hashKey("owner");
const K_INITIAL_ACTIVITY = hashKey("initialActivity");
const K_REPRESENTATION = hashKey("representation"), K_INHERITED_ADMIN = hashKey("inheritedAdministration");
const K_ID = hashKey("id"), K_SYSTEM = hashKey("system"), K__SYSTEM = hashKey("_system");
const K_VERSION = hashKey("version"), K__VERSION = hashKey("_version"), K_CODE = hashKey("code"), K__CODE = hashKey("_code");
const K_DISPLAY = hashKey("display"), K_USER_SELECTED = hashKey("userSelected"), K__USER_SELECTED = hashKey("_userSelected");
const K_EXTENSION = hashKey("extension"), K__DISPLAY = hashKey("_display"), K_I18N = hashKey("i18n");
const K_LEMMA = hashKey("lemma"), K_SEMANTIC_CLASS = hashKey("semanticClass");
const K_REALIZER = hashKey("realizer"), K_REALIZER_CFG = hashKey("realizerConfig"), K_CODINGS = hashKey("codings");
const K_SEM_COMPS = hashKey("semanticComponents");
const K_AS_NEEDED = hashKey("asNeeded");
const K_ROLE = hashKey("role"), K_TEXT = hashKey("text"), K_AUTHORED_PHRASE = hashKey("authoredPhrase");
const K_CLOCK_ALTS = hashKey("clockAlternatives");
const K_MED_REF_I18N = hashKey("medicationReferenceI18n"), K_REL_ALTS = hashKey("relationAlternatives");
const K_NORMALIZED = hashKey("normalized"), K_CONCEPT_ID = hashKey("conceptId");
const K_NOMINAL_WORDING = hashKey("nominalWording");
const K_ADMIN_SITE_REF = hashKey("administrationSiteReference"), K_ADMIN_TARGET_COUNT = hashKey("administrationTargetCount");
const K_CONDITION_DOMAIN = hashKey("conditionDomain");
const K_COMPONENTS = hashKey("components"), K_QUANTITY = hashKey("quantity");
const K_VALUE = hashKey("value"), K_RANGE = hashKey("range"), K_UNIT = hashKey("unit"), K_COMPARATOR = hashKey("comparator");
const K_COMP_EL = hashKey("comparatorElement"), K_COMP_EXT = hashKey("comparatorExtensions"), K_FIELD_META = hashKey("fieldMetadata");
const K_LOW = hashKey("low"), K_HIGH = hashKey("high");
const K_RULE = hashKey("rule"), K_LEX_CAT = hashKey("lexicalCategory"), K_CLIN_KIND = hashKey("clinicalKind");
const K_SPANS = hashKey("spans"), K_SCHED_FIELDS = hashKey("scheduleFields"), K_SCORE = hashKey("score"), K_NOTE = hashKey("note");
const K_TEXT_MAX = hashKey("textualMaximum"), K_AS_TEXT = hashKey("valueAsText");
const K_ATTACHMENT = hashKey("attachment"), K_UNRES_MAX = hashKey("unresolvedMaximum"), K_FRAMES = hashKey("frames"), K_EVIDENCE = hashKey("evidence");
const K_SELECTED_SCOPE = hashKey("selectedScope"), K_INTRODUCER = hashKey("introducer"), K_PAIRED_RANGE = hashKey("pairedRange");
const K_TREATMENT_ORIGIN = hashKey("treatmentOrigin"), K_FOLLOWS_COURSE = hashKey("followsCourse");
const K_VALUES = hashKey("values"), K_ARGUMENT = hashKey("argument");
const K_EVENT = hashKey("event"), K_PHRASE_RANGE = hashKey("phraseRange"), K_ONSET = hashKey("onset"), K_BARE = hashKey("bare");
const K_NOMINAL_EVENT = hashKey("nominalEvent"), K_NOMINAL_ELLIPSIS = hashKey("nominalEllipsis");
const K_LEXICAL_ARGUMENT = hashKey("lexicalArgument");
const K_REFINES = hashKey("refines");
const K_AMBIGUOUS_ANCHOR = hashKey("ambiguousAnchor");
const K_DEFAULT_ROUTE = hashKey("defaultRoute"), K_USES_SITE_ROUTE = hashKey("usesSiteRoute"), K_VERB = hashKey("verb");
const K_PROD_FORM_KEY = hashKey("productFormKey"), K_LEX_HEAD_LEN = hashKey("lexicalHeadLength");
const K_REQUIRES_PREPARATION = hashKey("requiresPreparation");
const K_SOURCE_RANGES = hashKey("sourceRanges"), K_DOSE_REF = hashKey("doseReference"), K_DUR_VALENCE = hashKey("durationValence");
const K_SUPPORT_VERB = hashKey("supportVerb"), K_APP_VERB = hashKey("applicationVerb"), K_PROC_HEAD = hashKey("procedureHead");
const K_HEAD_CLASS = hashKey("headClass"), K_TEXT_EL = hashKey("textElement"), K_ATTACH_CLASS = hashKey("attachmentClass");
const K_OCCURRENCE_MAXIMUM = hashKey("occurrenceMaximum");
const K_UNRESOLVED_AMOUNT = hashKey("unresolvedAmount");
const K_ALLOCATION = hashKey("allocation"), K_DEFAULTED = hashKey("defaulted"), K_DEFAULTED_UNIT = hashKey("defaultedUnit");
const K_ACTION_BINDING = hashKey("actionBinding"), K_CLIN_QTY = hashKey("clinicalQuantity");
const K_DIV_COUNT = hashKey("divisionCount"), K_DIV_INST = hashKey("divisionInstruction");
const K_NOMINAL = hashKey("nominal"), K_PREPARATION = hashKey("preparation");
const K_EVENT_ALTS = hashKey("eventAlternatives"), K_CYCLE_DAY = hashKey("cycleDayConstraint");
const K_UNRESOLVED_CLOCK = hashKey("unresolvedClock");
const K_UNRESOLVED_CALENDAR = hashKey("unresolvedCalendar"), K_UNRESOLVED_PHASE_START = hashKey("unresolvedPhaseStart");
const K_REPEAT_CYCLE = hashKey("repeatCycle"), K_REPEAT_COUNT = hashKey("repeatCount"), K_CLOCK_WINDOW = hashKey("clockWindow");
const K_WEEKDAY_ORD = hashKey("weekdayOrdinal"), K_TIMING_REF = hashKey("timingReference");
const K_TREAT_OFFSET = hashKey("treatmentStartOffsetDays"), K_PHASE_START_REF = hashKey("phaseStartReference");
const K_PHASE_ORIGIN = hashKey("phaseOrigin");
const K_TIMING_CODE = hashKey("timingCode"), K_COUNT = hashKey("count"), K_COUNT_MAX = hashKey("countMax");
const K_DURATION = hashKey("duration"), K_DURATION_MAX = hashKey("durationMax"), K_DURATION_UNIT = hashKey("durationUnit");
const K_DURATION_MAX_UNIT = hashKey("durationMaxUnit"), K_DURATION_COMP = hashKey("durationComparator");
const K_ADMIN_DUR = hashKey("administrationDuration"), K_ADMIN_DUR_MAX = hashKey("administrationDurationMax");
const K_ADMIN_DUR_COMP = hashKey("administrationDurationComparator"), K_ADMIN_DUR_RANGE = hashKey("administrationDurationRange");
const K_ADMIN_DUR_UNIT = hashKey("administrationDurationUnit"), K_ADMIN_OFFSET_MIN = hashKey("administrationOffsetMinutes");
const K_REL_ADMIN_INT = hashKey("relativeAdministrationInterval"), K_BOUNDS_START = hashKey("boundsStart");
const K_OPEN_ENDED_START = hashKey("openEndedStart"), K_BOUNDS_END = hashKey("boundsEnd");
const K_FREQUENCY = hashKey("frequency"), K_FREQ_WITHIN_DAY = hashKey("frequencyWithinDay"), K_FREQUENCY_MAX = hashKey("frequencyMax");
const K_PERIOD = hashKey("period"), K_PERIOD_MAX = hashKey("periodMax"), K_PERIOD_UNIT = hashKey("periodUnit");
const K_OFFSET = hashKey("offset"), K_OFFSET_MIN = hashKey("offsetMin"), K_OFFSET_MAX = hashKey("offsetMax");
const K_WHEN = hashKey("when"), K_DAY_OF_WEEK = hashKey("dayOfWeek"), K_DAY_OF_MONTH = hashKey("dayOfMonth");
const K_TIME_OF_DAY = hashKey("timeOfDay"), K_CAL_EVENTS = hashKey("calendarEvents"), K_ACT_TIMING = hashKey("activityTiming");
const K_EVENT_WINDOW = hashKey("eventWindow"), K_OCC_CAP = hashKey("occurrenceCap");
const K_MAX_DOSE_PER_PERIOD = hashKey("maxDosePerPeriod"), K_MAX_DOSE_PER_ADMIN = hashKey("maxDosePerAdministration");
const K_ROUTE_HINT = hashKey("routeHint"), K_TREAT_LOCUS = hashKey("treatmentLocus");
const K_DISTRIBUTIVE = hashKey("distributive");
const K_SPATIAL_REL = hashKey("spatialRelation"), K_RESTRICTIONS = hashKey("restrictions"), K_LOOKUP_REQ = hashKey("lookupRequest");
const K_NOMINAL_RANGE = hashKey("nominalRange"), K_LAT_COMP = hashKey("lateralComplement"), K_LAT_COMP_REQ = hashKey("lateralComplementRequired");
const K_DESTINATION_ARG = hashKey("destination");
const K_LOC_GOV = hashKey("locativeGovernor"), K_LOC_ONLY = hashKey("locationOnly");
const K_ACTION_OWNER = hashKey("actionOwner"), K_ADMIN_OWNER = hashKey("administrationOwner"), K_PREP_HEADS = hashKey("preparationHeads");
const K_TARGETS = hashKey("targets");
const K_COURSE_START = hashKey("courseStart"), K_COURSE_END = hashKey("courseEnd"), K_TREAT_PAUSE = hashKey("treatmentPause");
const K_WITHHOLDING = hashKey("withholding"), K_CAL_DAY_COND = hashKey("calendarDayCondition"), K_COND_TARGET = hashKey("conditionTarget");
const K_EXCL_POSITION = hashKey("excludedPosition");
const K_EXCL_DATES = hashKey("excludedDates"), K_EXCL_WEEKDAYS = hashKey("excludedWeekdays");
const K_PROG_BOUNDARY = hashKey("programBoundary"), K_UNRESOLVED = hashKey("unresolved"), K_LOCAL_RANGES = hashKey("localRanges");
const K_RANGES = hashKey("ranges"), K_ANTECEDENT = hashKey("antecedent");
const K_TARGET = hashKey("target"), K_CAL_ADVICE_ONLY = hashKey("calendarAdviceOnly"), K_ADVICE_ONLY = hashKey("adviceOnly"), K_ALTERNATIVE_TIME = hashKey("alternativeTime");
const K_CLOCK_WINDOW_RANGE = hashKey("clockWindowRange");
const K_REQ_NEG = hashKey("requiresNegation"), K_TARGET_SOURCE = hashKey("targetSource"), K_TARGET_COMPLETE = hashKey("targetComplete");
const K_COMPLEMENT = hashKey("complement"), K_CONTINUATION = hashKey("continuation");
const K_LEAD = hashKey("lead"), K_TEMP_ACT = hashKey("temporalActivity"), K_SPECIFICITY = hashKey("specificity");
const K_EVENT_PHASE = hashKey("eventPhase");
const K_MODIFIED_MEAL_STATE = hashKey("modifiedMealState");
const K_QUALIFIED_EVENT_HEAD = hashKey("qualifiedEventHead");
const K_LEXICAL_POSITION = hashKey("lexicalPosition");
const K_LOCATIONS = hashKey("locations"), K_ACTION_SYNSEM = hashKey("actionSynsem"), K_SITE_VALENCE = hashKey("siteValence");
const K_ADMINISTRATION_RANGE = hashKey("administrationRange");
const K_RECURRING = hashKey("recurring"), K_CADENCE = hashKey("cadence");
const K_NOMINAL_REL = hashKey("nominalRelation"), K_ARG_REL = hashKey("argumentRelation");
const K_IMMEDIATE_SRC = hashKey("immediateSource"), K_CONNECTOR = hashKey("connector"), K_ANCHORS = hashKey("anchors");
const K_END_INCL = hashKey("endInclusive"), K_TOKEN_INDICES = hashKey("tokenIndices");

function equalStringList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function equalNumberList(a: readonly number[] | undefined, b: readonly number[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function equalStringRecord(a: Readonly<Record<string, string>> | undefined, b: Readonly<Record<string, string>> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  let ca = 0;
  for (const k in a) {
    const v = a[k];
    if (v === undefined) continue;
    if (b[k] !== v) return false;
    ca++;
  }
  let cb = 0;
  for (const k in b) {
    if (b[k] !== undefined && ++cb > ca) return false;
  }
  return ca === cb;
}

interface HashColumnRow {
  rawHash: number;
  power: number;
}
const EMPTY_HASH_COLUMN: HashColumnRow = { rawHash: 0x517cc1b7, power: 1 };

/** Keep this canonical array step identical to hashStructuredValue. */
function appendArrayHash(prior: number, itemHash: number): number {
  return (Math.imul(prior, 0x01000193) + itemHash) >>> 0;
}

function appendHashColumn(prior: HashColumnRow, itemHash: number): HashColumnRow {
  return { rawHash: appendArrayHash(prior.rawHash, itemHash),
    power: Math.imul(prior.power, 0x01000193) >>> 0 };
}

function joinHashColumns(left: HashColumnRow, right: HashColumnRow): HashColumnRow {
  return {
    rawHash: (Math.imul(left.rawHash, right.power) + right.rawHash -
      Math.imul(0x517cc1b7, right.power)) >>> 0,
    power: Math.imul(left.power, right.power) >>> 0
  };
}

function hashStringList(list: readonly string[]): number {
  let hash = 0x517cc1b7;
  for (let i = 0; i < list.length; i++) hash = appendArrayHash(hash, hashStr(list[i]));
  return Math.imul(hash ^ list.length, 0x01000193) >>> 0;
}

function hashNumberList(list: readonly number[]): number {
  let hash = 0x517cc1b7;
  for (let i = 0; i < list.length; i++) hash = appendArrayHash(hash, hashNumber(list[i]));
  return Math.imul(hash ^ list.length, 0x01000193) >>> 0;
}

function hashStringRecord(rec: Readonly<Record<string, string>>): number {
  let hash = 0x6a09e667, count = 0;
  for (const k in rec) {
    const v = rec[k];
    if (v === undefined) continue;
    hash = (hash + Math.imul(hashKey(k) ^ hashStr(v), 0x01000193)) >>> 0;
    count++;
  }
  return Math.imul(hash ^ count, 0x01000193) >>> 0;
}

function equalDoseRange(a: CanonicalDoseRange | undefined, b: CanonicalDoseRange | undefined): boolean {
  if (a === b) return true;
  return Boolean(a && b && a.low === b.low && a.high === b.high);
}

function hashDoseRange(r: CanonicalDoseRange): number {
  let hash = 0x6a09e667, count = 0;
  if (r.low !== undefined) { hash = (hash + Math.imul(K_LOW ^ hashNumber(r.low), 0x01000193)) >>> 0; count++; }
  if (r.high !== undefined) { hash = (hash + Math.imul(K_HIGH ^ hashNumber(r.high), 0x01000193)) >>> 0; count++; }
  return Math.imul(hash ^ count, 0x01000193) >>> 0;
}

function equalSourceSpan(a: CanonicalSourceSpan, b: CanonicalSourceSpan): boolean {
  if (a === b) return true;
  if (a.start !== b.start || a.end !== b.end || a.text !== b.text ||
      a.sourceId !== b.sourceId || a.coordination !== b.coordination) return false;
  if (!equalNumberList(a.tokenIndices, b.tokenIndices)) return false;
  return a.sourceExtensions === b.sourceExtensions || equalStructuredValues(a.sourceExtensions, b.sourceExtensions);
}

function hashSourceSpan(s: CanonicalSourceSpan, cache: WeakMap<object, number>): number {
  let hash = (0x6a09e667 + Math.imul(K_START ^ hashInt(s.start), 0x01000193) + Math.imul(K_END ^ hashInt(s.end), 0x01000193)) >>> 0;
  let count = 2;
  if (s.text !== undefined) { hash = (hash + Math.imul(K_TEXT ^ hashStr(s.text), 0x01000193)) >>> 0; count++; }
  if (s.sourceId !== undefined) { hash = (hash + Math.imul(K_SOURCE_ID ^ hashStr(s.sourceId), 0x01000193)) >>> 0; count++; }
  if (s.sourceExtensions !== undefined) { hash = (hash + Math.imul(K_SOURCE_EXT ^ hashStructuredValue(s.sourceExtensions, cache), 0x01000193)) >>> 0; count++; }
  if (s.coordination !== undefined) { hash = (hash + Math.imul(K_COORDINATION ^ hashStr(s.coordination), 0x01000193)) >>> 0; count++; }
  if (s.tokenIndices !== undefined) { hash = (hash + Math.imul(K_TOKEN_INDICES ^ hashNumberList(s.tokenIndices), 0x01000193)) >>> 0; count++; }
  return Math.imul(hash ^ count, 0x01000193) >>> 0;
}

function equalFhirCoding(a: FhirCoding | undefined, b: FhirCoding | undefined): boolean {
  // Caller-supplied terminology retains opaque Coding fields as plain data.
  return a === b || equalStructuredValues(a, b);
}

function equalFhirCodingList(a: readonly FhirCoding[] | undefined, b: readonly FhirCoding[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalFhirCoding(a[i], b[i])) return false;
  return true;
}

function equalAdvicePredicate(a: AdviceFrame["predicate"], b: AdviceFrame["predicate"]): boolean {
  if (a === b) return true;
  if (a.lemma !== b.lemma || a.semanticClass !== b.semanticClass || a.display !== b.display ||
      a.realizer !== b.realizer) return false;
  if (!equalStringRecord(a.i18n, b.i18n)) return false;
  if (!equalFhirCodingList(a.codings, b.codings)) return false;
  return (a.realizerConfig === b.realizerConfig || equalStructuredValues(a.realizerConfig, b.realizerConfig)) &&
    (a.semanticComponents === b.semanticComponents || equalStructuredValues(a.semanticComponents, b.semanticComponents));
}

function equalAdviceArgQuantity(a: AdviceArgument["quantity"], b: AdviceArgument["quantity"]): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.id !== b.id || a.value !== b.value || a.unit !== b.unit || a.comparator !== b.comparator) return false;
  if (!equalDoseRange(a.range, b.range)) return false;
  return (a.comparatorElement === b.comparatorElement || equalStructuredValues(a.comparatorElement, b.comparatorElement)) &&
    (a.comparatorExtensions === b.comparatorExtensions || equalStructuredValues(a.comparatorExtensions, b.comparatorExtensions)) &&
    (a.fieldMetadata === b.fieldMetadata || equalStructuredValues(a.fieldMetadata, b.fieldMetadata));
}

function equalAdviceArgument(a: AdviceArgument | undefined, b: AdviceArgument | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.role !== b.role || a.text !== b.text || a.relation !== b.relation ||
      a.conceptId !== b.conceptId || a.normalized !== b.normalized || a.conditionDomain !== b.conditionDomain ||
      a.asNeeded !== b.asNeeded || a.authoredPhrase !== b.authoredPhrase || a.administrationSiteReference !== b.administrationSiteReference ||
      a.administrationTargetCount !== b.administrationTargetCount || a.sourceId !== b.sourceId) return false;
  const aSite = (a as PresentationArgument)[argumentPresentation];
  const bSite = (b as PresentationArgument)[argumentPresentation];
  if (aSite !== bSite) {
    if (aSite?.kind === "coordinated-nominal" || bSite?.kind === "coordinated-nominal") {
      if (aSite?.kind !== "coordinated-nominal" || bSite?.kind !== "coordinated-nominal" ||
          aSite.daughters.length !== bSite.daughters.length) return false;
      for (let i = 0; i < aSite.daughters.length; i++) {
        const left = aSite.daughters[i], right = bSite.daughters[i];
        if (left.connector !== right.connector || !equalAdviceArgument(left.argument, right.argument)) return false;
      }
    } else if (aSite?.kind === "object-determiner" || bSite?.kind === "object-determiner") {
      if (aSite?.kind !== "object-determiner" || bSite?.kind !== "object-determiner" ||
          aSite.determiner !== bSite.determiner || aSite.normalize !== bSite.normalize ||
          !equalStringRecord(aSite.labels, bSite.labels) ||
          !equalStructuredValues(aSite.source, bSite.source) || !equalAdviceArgument(aSite.base, bSite.base)) return false;
    } else if (aSite?.kind === "localized-relative" || bSite?.kind === "localized-relative") {
      if (aSite?.kind !== "localized-relative" || bSite?.kind !== "localized-relative" ||
          aSite.sourceLocale !== bSite.sourceLocale || !equalAdviceArgument(aSite.base, bSite.base) ||
          !equalStructuredValues(aSite.restriction, bSite.restriction)) return false;
    } else if (!equalStructuredValues(aSite, bSite)) return false;
  }
  if (!equalRange(a.span, b.span)) return false;
  if (!equalStringList(a.relationAlternatives, b.relationAlternatives)) return false;
  if (!equalAdviceArgQuantity(a.quantity, b.quantity)) return false;
  if (!equalFhirCoding(a.coding, b.coding) || !equalFhirCodingList(a.codings, b.codings) ||
      !equalFhirCoding(a.sourceRelationCoding, b.sourceRelationCoding)) return false;
  if (!equalStringRecord(a.i18n, b.i18n) || !equalStringRecord(a.medicationReferenceI18n, b.medicationReferenceI18n)) return false;
  return (a.clockAlternatives === b.clockAlternatives || equalStructuredValues(a.clockAlternatives, b.clockAlternatives)) &&
    (a.components === b.components || equalStructuredValues(a.components, b.components)) &&
    (a.sourceExtensions === b.sourceExtensions || equalStructuredValues(a.sourceExtensions, b.sourceExtensions));
}

function equalAdviceArgumentList(a: readonly AdviceArgument[] | undefined, b: readonly AdviceArgument[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalAdviceArgument(a[i], b[i])) return false;
  return true;
}

function equalCanonicalEvidence(a: CanonicalEvidence, b: CanonicalEvidence): boolean {
  if (a === b) return true;
  if (a.rule !== b.rule || a.lexicalCategory !== b.lexicalCategory || a.clinicalKind !== b.clinicalKind ||
      a.score !== b.score || a.note !== b.note || a.spans.length !== b.spans.length) return false;
  if (a.spans !== b.spans) {
    for (let i = 0; i < a.spans.length; i++) if (!equalSourceSpan(a.spans[i], b.spans[i])) return false;
  }
  return equalStringList(a.scheduleFields, b.scheduleFields);
}

function equalCanonicalEvidenceList(a: readonly CanonicalEvidence[] | undefined, b: readonly CanonicalEvidence[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalCanonicalEvidence(a[i], b[i])) return false;
  return true;
}

function equalInstructionExpr(a: HpsgInstructionFeature | undefined, b: HpsgInstructionFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.text !== b.text || a.attachment !== b.attachment) return false;
  const leftWording = a.wordingIntent, rightWording = b.wordingIntent;
  if (leftWording !== rightWording) {
    if (typeof leftWording !== "object" || typeof rightWording !== "object") return false;
    if (leftWording.kind === "append-selected-clock") {
      if (rightWording.kind !== leftWording.kind || leftWording.sourceLocale !== rightWording.sourceLocale ||
          leftWording.sourceClock !== rightWording.sourceClock || leftWording.event !== rightWording.event ||
          leftWording.clock !== rightWording.clock) return false;
    } else if (leftWording.kind === "selected-meal-qualification") {
      if (rightWording.kind !== leftWording.kind || !equalStringList(leftWording.events, rightWording.events)) return false;
    } else if (leftWording.kind === "selected-advice-argument-label") {
      if (rightWording.kind !== leftWording.kind || leftWording.label !== rightWording.label) return false;
    } else {
      if (rightWording.kind !== leftWording.kind || !equalAdviceFrame(leftWording.source, rightWording.source)) return false;
      const leftPrior = leftWording.prior, rightPrior = rightWording.prior;
      if (leftPrior !== rightPrior && (!leftPrior || !rightPrior ||
          leftPrior.mode !== rightPrior.mode || !equalAdviceFrame(leftPrior.frame, rightPrior.frame))) return false;
    }
  }
  if (a.unresolvedMaximum !== b.unresolvedMaximum) {
    if (!a.unresolvedMaximum || !b.unresolvedMaximum ||
        a.unresolvedMaximum.count !== b.unresolvedMaximum.count ||
        a.unresolvedMaximum.scope !== b.unresolvedMaximum.scope) return false;
  }
  if (a.textualMaximum !== b.textualMaximum) {
    if (!a.textualMaximum || !b.textualMaximum ||
        a.textualMaximum.valueAsText !== b.textualMaximum.valueAsText ||
        a.textualMaximum.scope !== b.textualMaximum.scope) return false;
  }
  if (!equalAdviceFrameList(a.frames, b.frames)) return false;
  if (!equalFhirCoding(a.coding, b.coding)) return false;
  if (!equalStringRecord(a.i18n, b.i18n)) return false;
  return equalCanonicalEvidenceList(a.evidence, b.evidence);
}

function equalInstructionList(a: readonly CanonicalAdditionalInstructionExpr[] | undefined, b: readonly CanonicalAdditionalInstructionExpr[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalInstructionExpr(a[i], b[i])) return false;
  return true;
}

function equalMethodFeature(a: HpsgMethodFeature | undefined, b: HpsgMethodFeature | undefined): boolean {
  return equalMethodFields(a, b, a?.sourceRanges, b?.sourceRanges);
}

/** Compare actual selected fields with their canonical range contribution.
 * Retained scalar fields can recur with different source vectors. */
function equalMethodFields(a: HpsgMethodFeature | undefined, b: HpsgMethodFeature | undefined,
  aRanges: PhaseList<TextRange> | undefined, bRanges: PhaseList<TextRange> | undefined): boolean {
  if (a === b) return equalRangeList(aRanges, bRanges);
  if (!a || !b) return false;
  if (a.verb !== b.verb || a.defaultRoute !== b.defaultRoute || a.usesSiteRoute !== b.usesSiteRoute ||
      a.productFormKey !== b.productFormKey || a.lexicalHeadLength !== b.lexicalHeadLength ||
      a.requiresPreparation !== b.requiresPreparation ||
      a.supportVerb !== b.supportVerb || a.applicationVerb !== b.applicationVerb ||
      a.procedureHead !== b.procedureHead || a.headClass !== b.headClass || a.text !== b.text) return false;
  if (!equalRange(a.sourceRange, b.sourceRange) || !equalRangeList(aRanges, bRanges) ||
      !equalAdviceFrame(a.actionOwner, b.actionOwner)) return false;
  if (a.doseReference !== b.doseReference) {
    if (!a.doseReference || !b.doseReference || a.doseReference.unit !== b.doseReference.unit ||
        !equalAdviceFrame(a.doseReference.frame, b.doseReference.frame) ||
        !equalAdviceArgument(a.doseReference.argument, b.doseReference.argument)) return false;
  }
  if (!equalFhirCoding(a.coding, b.coding)) return false;
  return (a.durationValence === b.durationValence || equalStructuredValues(a.durationValence, b.durationValence)) &&
    (a.textElement === b.textElement || equalStructuredValues(a.textElement, b.textElement));
}

function equalRouteFeature(a: HpsgRouteFeature | undefined, b: HpsgRouteFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.code === b.code && a.ambiguousAnchor === b.ambiguousAnchor && a.productFormKey === b.productFormKey &&
    a.attachmentClass === b.attachmentClass && a.text === b.text &&
    equalRange(a.sourceRange, b.sourceRange) && equalRangeList(a.sourceRanges, b.sourceRanges);
}

function equalDoseFeature(a: HpsgDoseFeature | undefined, b: HpsgDoseFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.value !== b.value || a.unit !== b.unit || a.comparator !== b.comparator ||
      a.attachmentClass !== b.attachmentClass || a.allocation !== b.allocation ||
      a.defaulted !== b.defaulted || a.defaultedUnit !== b.defaultedUnit ||
      a.unresolvedAmount !== b.unresolvedAmount ||
      a.occurrenceMaximum !== b.occurrenceMaximum || a.divisionCount !== b.divisionCount) return false;
  if (!equalDoseRange(a.range, b.range)) return false;
  if (a.actionBinding !== b.actionBinding) {
    if (!a.actionBinding || !b.actionBinding ||
        a.actionBinding.preparation !== b.actionBinding.preparation ||
        !equalAdviceFrame(a.actionBinding.frame, b.actionBinding.frame) ||
        !equalAdviceArgument(a.actionBinding.argument, b.actionBinding.argument) ||
        !equalAdviceArgument(a.actionBinding.nominal, b.actionBinding.nominal) ||
        !equalAdviceFrame(a.actionBinding.administration, b.actionBinding.administration)) return false;
  }
  if (!equalInstructionExpr(a.divisionInstruction, b.divisionInstruction)) return false;
  return a.clinicalQuantity === b.clinicalQuantity || equalStructuredValues(a.clinicalQuantity, b.clinicalQuantity);
}

function equalScheduleFeature(a: HpsgScheduleFeature | undefined, b: HpsgScheduleFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.frequency !== b.frequency || a.frequencyMax !== b.frequencyMax || a.frequencyWithinDay !== b.frequencyWithinDay ||
      a.period !== b.period || a.periodMax !== b.periodMax || a.periodUnit !== b.periodUnit ||
      a.duration !== b.duration || a.durationMax !== b.durationMax || a.durationUnit !== b.durationUnit ||
      a.durationMaxUnit !== b.durationMaxUnit || a.durationComparator !== b.durationComparator ||
      a.count !== b.count || a.countMax !== b.countMax || a.timingCode !== b.timingCode ||
      a.attachmentClass !== b.attachmentClass || a.offset !== b.offset || a.offsetMin !== b.offsetMin ||
      a.offsetMax !== b.offsetMax || a.boundsStart !== b.boundsStart || a.boundsEnd !== b.boundsEnd ||
      a.openEndedStart !== b.openEndedStart || a.repeatCount !== b.repeatCount ||
      a.weekdayOrdinal !== b.weekdayOrdinal || a.timingReference !== b.timingReference ||
      a.treatmentStartOffsetDays !== b.treatmentStartOffsetDays || a.phaseStartReference !== b.phaseStartReference ||
      a.administrationDuration !== b.administrationDuration || a.administrationDurationMax !== b.administrationDurationMax ||
      a.administrationDurationComparator !== b.administrationDurationComparator ||
      a.administrationDurationUnit !== b.administrationDurationUnit ||
      a.administrationOffsetMinutes !== b.administrationOffsetMinutes) return false;
  if (!equalRangeList(a.sourceRanges, b.sourceRanges)) return false;
  if (!equalStringList(a.when, b.when) || !equalStringList(a.dayOfWeek, b.dayOfWeek) ||
      !equalNumberList(a.dayOfMonth, b.dayOfMonth) || !equalStringList(a.timeOfDay, b.timeOfDay)) return false;
  if (!equalRange(a.unresolvedClock, b.unresolvedClock) || !equalRange(a.unresolvedCalendar, b.unresolvedCalendar) ||
      !equalRange(a.unresolvedPhaseStart, b.unresolvedPhaseStart)) return false;
  if (a.clockWindow !== b.clockWindow) {
    if (!a.clockWindow || !b.clockWindow || a.clockWindow.start !== b.clockWindow.start ||
        a.clockWindow.end !== b.clockWindow.end || a.clockWindow.endInclusive !== b.clockWindow.endInclusive) return false;
  }
  if (a.relativeAdministrationInterval !== b.relativeAdministrationInterval) {
    if (!a.relativeAdministrationInterval || !b.relativeAdministrationInterval ||
        a.relativeAdministrationInterval.value !== b.relativeAdministrationInterval.value ||
        a.relativeAdministrationInterval.unit !== b.relativeAdministrationInterval.unit) return false;
  }
  if (a.eventWindow !== b.eventWindow) {
    if (!a.eventWindow || !b.eventWindow || a.eventWindow.start !== b.eventWindow.start ||
        a.eventWindow.end !== b.eventWindow.end) return false;
  }
  return (a.eventAlternatives === b.eventAlternatives || equalStructuredValues(a.eventAlternatives, b.eventAlternatives)) &&
    (a.cycleDayConstraint === b.cycleDayConstraint || equalStructuredValues(a.cycleDayConstraint, b.cycleDayConstraint)) &&
    (a.repeatCycle === b.repeatCycle || equalStructuredValues(a.repeatCycle, b.repeatCycle)) &&
    (a.administrationDurationRange === b.administrationDurationRange || equalStructuredValues(a.administrationDurationRange, b.administrationDurationRange)) &&
    (a.calendarEvents === b.calendarEvents || equalStructuredValues(a.calendarEvents, b.calendarEvents)) &&
    (a.activityTiming === b.activityTiming || equalStructuredValues(a.activityTiming, b.activityTiming)) &&
    (a.occurrenceCap === b.occurrenceCap || equalStructuredValues(a.occurrenceCap, b.occurrenceCap)) &&
    (a.maxDosePerPeriod === b.maxDosePerPeriod || equalStructuredValues(a.maxDosePerPeriod, b.maxDosePerPeriod)) &&
    (a.maxDosePerAdministration === b.maxDosePerAdministration || equalStructuredValues(a.maxDosePerAdministration, b.maxDosePerAdministration));
}

function equalSiteTarget(a: HpsgAdministrationTargetFeature, b: HpsgAdministrationTargetFeature): boolean {
  if (a === b) return true;
  if (a.text !== b.text || a.routeHint !== b.routeHint || a.treatmentLocus !== b.treatmentLocus ||
      a.distributive !== b.distributive ||
      a.attachmentClass !== b.attachmentClass || a.source !== b.source ||
      a.administrationTargetCount !== b.administrationTargetCount) return false;
  if (!equalRange(a.range, b.range)) return false;
  if (!equalFhirCoding(a.coding, b.coding)) return false;
  if (!equalStringRecord(a.i18n, b.i18n) || !equalStructuredValues(a.nominalWording, b.nominalWording)) return false;
  return (a.spatialRelation === b.spatialRelation || equalStructuredValues(a.spatialRelation, b.spatialRelation)) &&
    (a.restrictions === b.restrictions || equalStructuredValues(a.restrictions, b.restrictions)) &&
    (a.lookupRequest === b.lookupRequest || equalStructuredValues(a.lookupRequest, b.lookupRequest));
}

function equalSiteFeature(a: HpsgSiteFeature | undefined, b: HpsgSiteFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!equalSiteTarget(a, b)) return false;
  if (a.lateralComplement !== b.lateralComplement || a.lateralComplementRequired !== b.lateralComplementRequired ||
      a.locativeGovernor !== b.locativeGovernor || a.locationOnly !== b.locationOnly) return false;
  if (!equalAdviceArgument(a.destination, b.destination) || !equalRange(a.nominalRange, b.nominalRange)) return false;
  if (!equalAdviceFrame(a.actionOwner, b.actionOwner) || !equalAdviceFrame(a.administrationOwner, b.administrationOwner)) return false;
  if (!equalAdviceFrameList(a.preparationHeads, b.preparationHeads)) return false;
  if (a.coordination !== b.coordination) {
    if (!a.coordination || !b.coordination || a.coordination.coordination !== b.coordination.coordination ||
        a.coordination.sourceText !== b.coordination.sourceText || !equalRange(a.coordination.range, b.coordination.range) ||
        a.coordination.targets.length !== b.coordination.targets.length ||
        a.coordination.selectedTargetIndex !== b.coordination.selectedTargetIndex ||
        a.coordination.wording !== b.coordination.wording && !equalStructuredValues(a.coordination.wording, b.coordination.wording)) return false;
    for (let i = 0; i < a.coordination.targets.length; i++) {
      if (!equalSiteTarget(a.coordination.targets[i], b.coordination.targets[i])) return false;
    }
  }
  return true;
}

function equalDurationComplement(a: HpsgDurationComplement, b: HpsgDurationComplement): boolean {
  return a === b || (a.kind === b.kind && a.selectedScope === b.selectedScope &&
    a.introducer === b.introducer && a.relation === b.relation &&
    a.pairedRange === b.pairedRange && a.treatmentOrigin === b.treatmentOrigin &&
    a.followsCourse === b.followsCourse && a.phaseOrigin === b.phaseOrigin && a.timingReference === b.timingReference &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end);
}

function equalDurationList(a: readonly HpsgDurationComplement[] | undefined, b: readonly HpsgDurationComplement[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalDurationComplement(a[i], b[i])) return false;
  return true;
}

function equalClockDaughter(a: HpsgClockDaughter, b: HpsgClockDaughter): boolean {
  if (a === b) return true;
  return a.relation === b.relation && a.selectedScope === b.selectedScope &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end &&
    equalStringList(a.values, b.values) && equalAdviceFrame(a.owner, b.owner) &&
    equalAdviceArgumentList(a.arguments, b.arguments);
}

function equalClockList(a: readonly HpsgClockDaughter[] | undefined, b: readonly HpsgClockDaughter[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalClockDaughter(a[i], b[i])) return false;
  return true;
}

function equalScheduleConstraint(a: HpsgScheduleConstraintDaughter, b: HpsgScheduleConstraintDaughter): boolean {
  if (a === b) return true;
  return a.selectedScope === b.selectedScope && a.occurrenceScope === b.occurrenceScope &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end &&
    equalAdviceFrame(a.owner, b.owner) && equalAdviceArgument(a.argument, b.argument) &&
    equalScheduleFeature(a.value, b.value);
}

function equalScheduleConstraintList(a: readonly HpsgScheduleConstraintDaughter[] | undefined, b: readonly HpsgScheduleConstraintDaughter[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalScheduleConstraint(a[i], b[i])) return false;
  return true;
}

function equalEventAnchor(a: HpsgEventAnchor, b: HpsgEventAnchor): boolean {
  if (a === b) return true;
  if (a.event !== b.event || a.selectedScope !== b.selectedScope || a.onset !== b.onset ||
      a.bare !== b.bare || a.relation !== b.relation || a.nominalEvent !== b.nominalEvent ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  if (!equalRange(a.phraseRange, b.phraseRange)) return false;
  if (a.administration !== b.administration) {
    if (!a.administration || !b.administration ||
        !equalRange(a.administration.head, b.administration.head) ||
        !equalRange(a.administration.refines, b.administration.refines)) return false;
  }
  if (!equalAdviceFrame(a.owner, b.owner) || !equalAdviceArgument(a.lexicalArgument, b.lexicalArgument)) return false;
  return a.nominalEllipsis === b.nominalEllipsis || equalStructuredValues(a.nominalEllipsis, b.nominalEllipsis);
}

function equalEventAnchorList(a: readonly HpsgEventAnchor[] | undefined, b: readonly HpsgEventAnchor[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalEventAnchor(a[i], b[i])) return false;
  return true;
}

function equalEventNominal(a: HpsgEventNominal, b: HpsgEventNominal): boolean {
  if (a === b) return true;
  if (a.start !== b.start || a.end !== b.end || a.kind !== b.kind || a.lead !== b.lead ||
      a.modifiedMealState !== b.modifiedMealState ||
      a.qualifiedEventHead !== b.qualifiedEventHead ||
      a.lexicalPosition !== b.lexicalPosition ||
      a.specificity !== b.specificity || a.siteValence !== b.siteValence || a.eventPhase !== b.eventPhase) return false;
  if (a.temporalActivity !== b.temporalActivity) {
    if (!a.temporalActivity || !b.temporalActivity ||
        a.temporalActivity.text !== b.temporalActivity.text ||
        !equalStringRecord(a.temporalActivity.i18n, b.temporalActivity.i18n) ||
        !equalFhirCoding(a.temporalActivity.coding, b.temporalActivity.coding)) return false;
  }
  if (!equalAdviceArgument(a.argument, b.argument)) return false;
  if (!equalAdviceFrame(a.action, b.action)) return false;
  if (!equalRange(a.administrationRange, b.administrationRange)) return false;
  if (a.actionSynsem !== b.actionSynsem && (!a.actionSynsem || !b.actionSynsem || !equalSynsemMeaning(a.actionSynsem, b.actionSynsem))) return false;
  if (!equalEventComplementList(a.adjuncts, b.adjuncts)) return false;
  if (a.locations !== b.locations) {
    if (!a.locations || !b.locations || a.locations.length !== b.locations.length) return false;
    for (let i = 0; i < a.locations.length; i++) {
      if (!equalRange(a.locations[i].source, b.locations[i].source) ||
          !equalSiteFeature(a.locations[i].site, b.locations[i].site)) return false;
    }
  }
  return a.event === b.event || equalStructuredValues(a.event, b.event);
}

export function equalEventComplement(a: HpsgEventComplement, b: HpsgEventComplement): boolean {
  if (a === b) return true;
  if (a.start !== b.start || a.end !== b.end || a.relation !== b.relation ||
      a.recurring !== b.recurring || a.unresolved !== b.unresolved ||
      a.nominalRelation !== b.nominalRelation || a.argumentRelation !== b.argumentRelation ||
      a.bare !== b.bare || a.timing !== b.timing || a.connector !== b.connector ||
      a.positionBoundary !== b.positionBoundary) return false;
  if (!equalRange(a.immediateSource, b.immediateSource)) return false;
  if (!equalEventNominal(a.nominal, b.nominal)) return false;
  return (a.quantity === b.quantity || equalStructuredValues(a.quantity, b.quantity)) &&
    (a.cadence === b.cadence || equalStructuredValues(a.cadence, b.cadence));
}

function equalEventComplementList(a: readonly HpsgEventComplement[] | undefined, b: readonly HpsgEventComplement[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalEventComplement(a[i], b[i])) return false;
  return true;
}

function equalInstructionAmountList(a: readonly HpsgInstructionAmount[] | undefined, b: readonly HpsgInstructionAmount[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    if (!equalDoseFeature(a[i].dose, b[i].dose) || !equalMethodFeature(a[i].method, b[i].method)) return false;
  }
  return true;
}

function equalWithholdingList(a: readonly HpsgInstructionWithholdingDaughter[] | undefined, b: readonly HpsgInstructionWithholdingDaughter[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (x.calendarAdviceOnly !== y.calendarAdviceOnly || !equalRange(x.clockWindowRange, y.clockWindowRange) ||
        x.adviceOnly !== y.adviceOnly || x.requiresNegation !== y.requiresNegation ||
        x.targetComplete !== y.targetComplete || !equalRangeList(x.targetSource, y.targetSource) ||
        !equalAdviceFrame(x.frame, y.frame) ||
        (x.target !== y.target && !equalStructuredValues(x.target, y.target))) return false;
  }
  return true;
}

function equalAdminTechnique(a: HpsgAdministrationTechnique | undefined, b: HpsgAdministrationTechnique | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && equalAdviceFrame(a.head, b.head) &&
    equalAdviceFrame(a.complement, b.complement) && equalAdviceFrame(a.continuation, b.continuation);
}

function equalCoordMarker(a: HpsgCoordinationMarkerFeature | undefined, b: HpsgCoordinationMarkerFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.coordination === b.coordination && a.implicit === b.implicit && equalRange(a.sourceRange, b.sourceRange);
}

function equalClinicalAdjunct(a: HpsgClinicalAdjunctFeature | undefined, b: HpsgClinicalAdjunctFeature | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.unresolved !== b.unresolved) return false;
  if (!equalRangeList(a.localRanges, b.localRanges)) return false;
  if (!equalStringList(a.excludedDates, b.excludedDates) || !equalStringList(a.excludedWeekdays, b.excludedWeekdays)) return false;
  if (a.conditionTarget !== b.conditionTarget && !equalStructuredValues(a.conditionTarget, b.conditionTarget)) return false;
  if (a.excludedPosition !== b.excludedPosition && !equalStructuredValues(a.excludedPosition, b.excludedPosition)) return false;
  if (a.programBoundary !== b.programBoundary &&
      (!a.programBoundary || !b.programBoundary || !equalRelationMarker(a.programBoundary, b.programBoundary))) return false;
  if (a.treatmentPause !== b.treatmentPause) {
    if (!a.treatmentPause || !b.treatmentPause || a.treatmentPause.durationDays !== b.treatmentPause.durationDays ||
        !equalRange(a.treatmentPause.range, b.treatmentPause.range)) return false;
  }
  if (a.evidence !== b.evidence) {
    if (a.evidence.length !== b.evidence.length) return false;
    for (let i = 0; i < a.evidence.length; i++) {
      const x = a.evidence[i], y = b.evidence[i];
      if (x !== y && (x.rule !== y.rule || x.kind !== y.kind || !equalRangeList(x.ranges, y.ranges))) return false;
    }
  }
  if (a.withholding !== b.withholding) {
    if (!a.withholding || !b.withholding ||
        !equalAdviceFrameList(a.withholding.frames, b.withholding.frames) ||
        (a.withholding.antecedent !== b.withholding.antecedent &&
          !equalStructuredValues(a.withholding.antecedent, b.withholding.antecedent))) return false;
  }
  return (a.courseStart === b.courseStart || equalStructuredValues(a.courseStart, b.courseStart)) &&
    (a.courseEnd === b.courseEnd || equalStructuredValues(a.courseEnd, b.courseEnd)) &&
    (a.condition === b.condition || equalStructuredValues(a.condition, b.condition)) &&
    (a.calendarDayCondition === b.calendarDayCondition || equalStructuredValues(a.calendarDayCondition, b.calendarDayCondition));
}

function equalRange(a: TextRange | undefined, b: TextRange | undefined): boolean {
  if (a === b) return true;
  return Boolean(a && b && a.start === b.start && a.end === b.end);
}

function equalRangeList(a: PhaseList<TextRange> | undefined, b: PhaseList<TextRange> | undefined): boolean {
  return equalPhaseList(a, b, equalRange);
}

function equalAdviceFrame(a: AdviceFrame | undefined, b: AdviceFrame | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.force !== b.force || a.polarity !== b.polarity || a.polaritySource !== b.polaritySource ||
      a.modality !== b.modality || a.relation !== b.relation ||
      a.span.start !== b.span.start || a.span.end !== b.span.end ||
      a.sourceText !== b.sourceText || a.args.length !== b.args.length ||
      a.authoredOccurrenceId !== b.authoredOccurrenceId ||
      a.sequenceIndex !== b.sequenceIndex || a.origin !== b.origin ||
      a.confidence !== b.confidence || a.sourceId !== b.sourceId) return false;
  if (a.predicate !== b.predicate && !equalAdvicePredicate(a.predicate, b.predicate)) return false;
  if (a.args !== b.args) {
    for (let i = 0; i < a.args.length; i++) {
      if (!equalAdviceArgument(a.args[i], b.args[i])) return false;
    }
  }
  return equalFhirCoding(a.sourceRelationCoding, b.sourceRelationCoding) &&
    equalFhirCoding(a.coding, b.coding) &&
    (a.sourceExtensions === b.sourceExtensions || equalStructuredValues(a.sourceExtensions, b.sourceExtensions));
}

function equalAdviceFrameList(a: readonly AdviceFrame[] | undefined, b: readonly AdviceFrame[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!equalAdviceFrame(a[i], b[i])) return false;
  }
  return true;
}

/** The current comparison has already required pointwise equality of
 * instructionActions. If both references at this position are exactly the
 * original objects, this conjunct is identical. Position is only a hint:
 * skipped, reordered or independently authored owners compare normally. */
function equalActionReference(
  a: AdviceFrame | undefined, b: AdviceFrame | undefined,
  left: readonly AdviceFrame[] | undefined, right: readonly AdviceFrame[] | undefined, at: number
): boolean {
  if (a === b) return true;
  if (a && b && left && right && left[at] === a && right[at] === b) return true;
  return equalAdviceFrame(a, b);
}

function equalDirective(
  a: HpsgInstructionDirective, b: HpsgInstructionDirective,
  left: readonly AdviceFrame[] | undefined, right: readonly AdviceFrame[] | undefined, at: number
): boolean {
  if (a === b) return true;
  if (a.head.start !== b.head.start || a.head.end !== b.head.end ||
      a.explicit !== b.explicit || a.dependent !== b.dependent ||
      a.safetyScopeTarget !== b.safetyScopeTarget ||
      a.activityForm !== b.activityForm || a.implicitComplement !== b.implicitComplement ||
      a.directObjectRole !== b.directObjectRole || a.directObjectCategory !== b.directObjectCategory ||
      a.complementRelation !== b.complementRelation || a.requiredPolarity !== b.requiredPolarity) return false;
  if (!equalRange(a.alternativeTime?.marker, b.alternativeTime?.marker) ||
      !equalAdviceArgument(a.alternativeTime?.argument, b.alternativeTime?.argument)) return false;
  if (!equalRange(a.complementSource, b.complementSource) || !equalRange(a.pendingCalendar, b.pendingCalendar) ||
      !equalRange(a.pendingEvent, b.pendingEvent)) return false;
  if (!equalActionReference(a.frame, b.frame, left, right, at)) return false;
  if (a.independentRightBoundary !== b.independentRightBoundary &&
      !equalStructuredValues(a.independentRightBoundary, b.independentRightBoundary)) return false;
  if (a.directDoseNominal !== b.directDoseNominal &&
      !equalStructuredValues(a.directDoseNominal, b.directDoseNominal)) return false;
  if (a.directObjectCoordinations !== b.directObjectCoordinations &&
      !equalStructuredValues(a.directObjectCoordinations, b.directObjectCoordinations)) return false;
  if (a.unresolvedCoordinationTail !== b.unresolvedCoordinationTail &&
      !equalStructuredValues(a.unresolvedCoordinationTail, b.unresolvedCoordinationTail)) return false;
  if (a.possibleRepeatAmount !== b.possibleRepeatAmount &&
      !equalStructuredValues(a.possibleRepeatAmount, b.possibleRepeatAmount)) return false;
  if (a.indicatedSite !== b.indicatedSite && !equalStructuredValues(a.indicatedSite, b.indicatedSite)) return false;
  if (a.preparedMedium !== b.preparedMedium &&
      !equalStructuredValues(a.preparedMedium, b.preparedMedium)) return false;
  if (a.terminalMethodManner !== b.terminalMethodManner &&
      !equalStructuredValues(a.terminalMethodManner, b.terminalMethodManner)) return false;
  if (a.prefixMethodManner !== b.prefixMethodManner &&
      !equalStructuredValues(a.prefixMethodManner, b.prefixMethodManner)) return false;
  return a.accompanimentAmounts === b.accompanimentAmounts ||
    equalStructuredValues(a.accompanimentAmounts, b.accompanimentAmounts);
}

function equalDirectiveList(
  a: readonly HpsgInstructionDirective[] | undefined, b: readonly HpsgInstructionDirective[] | undefined,
  left: readonly AdviceFrame[] | undefined, right: readonly AdviceFrame[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalDirective(a[i], b[i], left, right, i)) return false;
  return true;
}

function equalCoordination(
  a: HpsgInstructionCoordination, b: HpsgInstructionCoordination,
  left: readonly AdviceFrame[] | undefined, right: readonly AdviceFrame[] | undefined, at: number
): boolean {
  if (a === b) return true;
  return a.coordination === b.coordination && a.implicit === b.implicit &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end &&
    equalActionReference(a.left, b.left, left, right, at) &&
    equalActionReference(a.right, b.right, left, right, at + 1);
}

function equalCoordinationList(
  a: readonly HpsgInstructionCoordination[] | undefined, b: readonly HpsgInstructionCoordination[] | undefined,
  left: readonly AdviceFrame[] | undefined, right: readonly AdviceFrame[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalCoordination(a[i], b[i], left, right, i)) return false;
  return true;
}

function equalTemporalValence(a: HpsgTemporalValence | undefined, b: HpsgTemporalValence | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.weeklySelectorFrequency !== b.weeklySelectorFrequency ||
      a.independentFrequency !== b.independentFrequency ||
      a.dailyFrequencyDefault !== b.dailyFrequencyDefault ||
      a.independentCadence !== b.independentCadence ||
      a.continuingOnset !== b.continuingOnset ||
      a.singleDayOnset !== b.singleDayOnset ||
      a.singleDayDefault !== b.singleDayDefault ||
      a.independentPhaseOrigin !== b.independentPhaseOrigin) return false;
  if (!equalRangeList(a.countCadences, b.countCadences) ||
      !equalStructuredValues(a.coordinationRanges, b.coordinationRanges) ||
      !equalRangeList(a.doseRanges, b.doseRanges) ||
      !equalRangeList(a.recurrenceRanges, b.recurrenceRanges)) return false;
  if (a.periodHeader !== b.periodHeader &&
      (!a.periodHeader || !b.periodHeader || a.periodHeader.unit !== b.periodHeader.unit ||
       a.periodHeader.ordinal !== b.periodHeader.ordinal ||
       a.periodHeader.openEnded !== b.periodHeader.openEnded ||
       !equalRange(a.periodHeader.sourceRange, b.periodHeader.sourceRange))) return false;
  if (a.dayOnset !== b.dayOnset &&
      (!a.dayOnset || !b.dayOnset || a.dayOnset.event !== b.dayOnset.event ||
        !equalRange(a.dayOnset.sourceRange, b.dayOnset.sourceRange))) return false;
  if (!equalScheduleConstraintList(a.constraints, b.constraints)) return false;
  if (!equalClockList(a.clocks, b.clocks)) return false;
  if (!equalEventAnchorList(a.eventAnchors, b.eventAnchors)) return false;
  return equalDurationList(a.durations, b.durations);
}

/** As with Action owners, two references to the exact pair of instructions
 * already checked by equalValence contribute no second constraint. */
function equalEventInstruction(
  a: CanonicalAdditionalInstructionExpr | undefined, b: CanonicalAdditionalInstructionExpr | undefined,
  left: HpsgSynsem["valence"], right: HpsgSynsem["valence"], at: number
): boolean {
  if (a === b) return true;
  if (a && b && left.instructions?.[at] === a && right.instructions?.[at] === b) return true;
  return equalInstructionExpr(a, b);
}

function equalEventSelection(
  a: HpsgEventSelection, b: HpsgEventSelection,
  left: HpsgSynsem["valence"], right: HpsgSynsem["valence"], at: number
): boolean {
  if (a === b) return true;
  const ar = a.positionedReference, br = b.positionedReference;
  if (ar !== br && (!ar || !br || ar.previousDose !== br.previousDose ||
      ar.previousMethod !== br.previousMethod || ar.reference !== br.reference || ar.source !== br.source)) return false;
  const ap = a?.materialPublication, bp = b?.materialPublication;
  if (ap !== bp && (!ap || !bp || ap.ownerText !== bp.ownerText || !equalAdviceFrame(ap.owner, bp.owner) ||
      !equalAdviceFrame(ap.complement, bp.complement) || !equalCanonicalEvidence(ap.evidence, bp.evidence))) return false;
  if (a.kind !== b.kind || a.start !== b.start || a.end !== b.end ||
      a.source.start !== b.source.start || a.source.end !== b.source.end || a.sourceText !== b.sourceText ||
      a.coordination !== b.coordination || a.representation !== b.representation ||
      a.initialActivity !== b.initialActivity || a.inheritedAdministration !== b.inheritedAdministration) return false;
  if (a.administration !== b.administration) {
    if (!a.administration || !b.administration ||
        !equalRange(a.administration.head, b.administration.head) ||
        !equalRange(a.administration.refines, b.administration.refines)) return false;
  }
  if (!equalActionReference(a.owner, b.owner, left.instructionActions, right.instructionActions, at)) return false;
  if (!equalEventComplementList(a.daughters, b.daughters)) return false;
  if (a.immediateBase !== b.immediateBase &&
      (!a.immediateBase || !b.immediateBase || !equalEventSelection(a.immediateBase, b.immediateBase, left, right, at))) return false;
  if (a.alternativeDaughters !== b.alternativeDaughters) {
    if (!a.alternativeDaughters || !b.alternativeDaughters ||
        a.alternativeDaughters.length !== b.alternativeDaughters.length) return false;
    for (let i = 0; i < a.alternativeDaughters.length; i++) {
      if (!equalEventComplementList(a.alternativeDaughters[i], b.alternativeDaughters[i])) return false;
    }
  }
  if (!equalAdviceArgumentList(a.arguments, b.arguments)) return false;
  if (a.timing !== b.timing) {
    if (!a.timing || !b.timing ||
        !equalScheduleFeature(a.timing.schedule, b.timing.schedule) ||
        !equalAdviceArgumentList(a.timing.arguments, b.timing.arguments) ||
        !equalEventInstruction(a.timing.instruction, b.timing.instruction, left, right, at) ||
        !equalEventAnchorList(a.timing.anchors, b.timing.anchors)) return false;
  }
  if (!equalEventInstruction(a.instruction, b.instruction, left, right, at)) return false;
  return a.condition === b.condition || equalStructuredValues(a.condition, b.condition);
}

function equalEventSelectionList(
  a: readonly HpsgEventSelection[] | undefined, b: readonly HpsgEventSelection[] | undefined,
  left: HpsgSynsem["valence"], right: HpsgSynsem["valence"]
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalEventSelection(a[i], b[i], left, right, i)) return false;
  return true;
}

function equalUtteranceLink(a: HpsgUtteranceLink, b: HpsgUtteranceLink): boolean {
  if (a === b) return true;
  if (a.from !== b.from || a.to !== b.to || a.kind !== b.kind ||
      a.implicit !== b.implicit || a.phaseBoundary !== b.phaseBoundary || a.replacedPosition !== b.replacedPosition ||
      a.cadenceDonor !== b.cadenceDonor || a.prnAmountEllipsis !== b.prnAmountEllipsis ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  if (!equalAdviceFrame(a.repeatedAdministration, b.repeatedAdministration)) return false;
  if (a.plannedElapsed !== b.plannedElapsed && !equalStructuredValues(a.plannedElapsed, b.plannedElapsed)) return false;
  if (a.recipientDomain !== b.recipientDomain && !equalStructuredValues(a.recipientDomain, b.recipientDomain)) return false;
  return a.condition === b.condition || equalStructuredValues(a.condition, b.condition);
}

// Each pure semantic predicate records its own exact ordered pair results.
// Source vectors and their grammar leaf arrays are immutable. A joined pair
// is recorded only after its children, so later appends reuse proved prefixes.
const phaseListEqualities = new WeakMap<object, WeakMap<object, WeakMap<object, boolean>>>();

function equalPhaseList<T>(a: PhaseList<T> | undefined, b: PhaseList<T> | undefined,
    equal: (left: T, right: T) => boolean): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  let operation = phaseListEqualities.get(equal);
  if (!operation) phaseListEqualities.set(equal, operation = new WeakMap());
  const pairs = operation;
  const remember = (left: PhaseList<T>, right: PhaseList<T>, result: boolean): void => {
    let row = pairs.get(left);
    if (!row) pairs.set(left, row = new WeakMap());
    row.set(right, result);
  };
  const pending: [PhaseList<T>, PhaseList<T>, boolean][] = [[a, b, false]];
  const reject = (left: PhaseList<T>, right: PhaseList<T>): false => {
    remember(left, right, false);
    // Only completion frames are ancestors; unvisited siblings have no result.
    for (const [parentLeft, parentRight, complete] of pending) {
      if (complete) remember(parentLeft, parentRight, false);
    }
    return false;
  };
  while (pending.length) {
    const [left, right, complete] = pending.pop()!;
    if (complete) {
      remember(left, right, true);
      continue;
    }
    if (left === right) continue;
    if (left instanceof JoinedVector && left.values === right ||
        right instanceof JoinedVector && right.values === left) {
      remember(left, right, true);
      continue;
    }
    const known = pairs.get(left)?.get(right);
    if (known !== undefined) {
      if (!known) return reject(left, right);
      continue;
    }
    const prefix = left instanceof JoinedVector ? left.left : phasePrefixes.get(left);
    const otherPrefix = right instanceof JoinedVector ? right.left : phasePrefixes.get(right);
    if (prefix && otherPrefix && prefix.length === otherPrefix.length &&
        pairs.get(prefix)?.get(otherPrefix) === false) return reject(left, right);
    if (prefix && otherPrefix && prefix.length === otherPrefix.length &&
        (prefix === otherPrefix || pairs.get(prefix)?.get(otherPrefix) === true)) {
      if (left instanceof JoinedVector && right instanceof JoinedVector) {
        pending.push([left, right, true], [left.right, right.right, false]);
        continue;
      }
      // Dense provenance certifies the whole prefix, including grouped appends.
      const x = left instanceof JoinedVector ? new SourceCursor(left.right) : left;
      const y = right instanceof JoinedVector ? new SourceCursor(right.right) : right;
      for (let i = prefix.length; i < left.length; i++) {
        if (!equal(x instanceof SourceCursor ? x.next()! : x[i],
                   y instanceof SourceCursor ? y.next()! : y[i])) return reject(left, right);
      }
      remember(left, right, true);
      continue;
    }
    if (left instanceof JoinedVector && right instanceof JoinedVector &&
        left.left.length === right.left.length) {
      pending.push([left, right, true], [left.right, right.right, false], [left.left, right.left, false]);
      continue;
    }
    if (!(left instanceof JoinedVector) && !(right instanceof JoinedVector)) {
      for (let i = 0; i < left.length; i++) if (!equal(left[i], right[i])) return reject(left, right);
    } else {
      // A differently bracketed or dense pair still needs its full exact proof.
      const x = new SourceCursor(left), y = new SourceCursor(right);
      for (let i = 0; i < left.length; i++) if (!equal(x.next()!, y.next()!)) return reject(left, right);
    }
    remember(left, right, true);
  }
  return true;
}

function equalUtteranceMember(a: HpsgUtteranceMember, b: HpsgUtteranceMember): boolean {
  if (a === b) return true;
  if (a.phase !== b.phase || a.authored !== b.authored ||
      a.administrationGroup !== b.administrationGroup ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  if (!equalSynsemMeaning(a.synsem, b.synsem) || !equalScheduleFeature(a.positionCadence, b.positionCadence)) return false;
  if (a.allowance !== b.allowance && !equalStructuredValues(a.allowance, b.allowance)) return false;
  if (a.choice !== b.choice && !equalStructuredValues(a.choice, b.choice)) return false;
  if (!equalPhaseList(a.daughters, b.daughters, equalUtteranceMember)) return false;
  return equalPhaseList(a.daughterLinks, b.daughterLinks, equalUtteranceLink);
}

function equalUtteranceAdjunct(a: HpsgUtteranceAdjunct, b: HpsgUtteranceAdjunct): boolean {
  if (a === b) return true;
  return a.from === b.from && a.to === b.to &&
    a.alternativeGroup === b.alternativeGroup && a.boundaryPending === b.boundaryPending &&
    a.pendingPhaseQualifier === b.pendingPhaseQualifier && equalRange(a.recipientBoundary, b.recipientBoundary) &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end &&
    equalSynsemMeaning(a.synsem, b.synsem);
}

function equalUtteranceAdjunctList(a: readonly HpsgUtteranceAdjunct[] | undefined, b: readonly HpsgUtteranceAdjunct[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!equalUtteranceAdjunct(a[i], b[i])) return false;
  return true;
}

function equalUtterance(a: HpsgUtterance | undefined, b: HpsgUtterance | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  const x = a.kind === "sequence" ? phaseSequences.get(a) : undefined;
  const y = b.kind === "sequence" ? phaseSequences.get(b) : undefined;
  if (!equalPhaseList(x?.members ?? a.members, y?.members ?? b.members, equalUtteranceMember)) return false;
  if (!equalPhaseList(x?.links ?? a.links, y?.links ?? b.links, equalUtteranceLink)) return false;
  if (!equalUtteranceAdjunctList(a.adjuncts, b.adjuncts)) return false;
  if (a.mealPattern !== b.mealPattern && !equalStructuredValues(a.mealPattern, b.mealPattern)) return false;
  return a.pending === b.pending || equalStructuredValues(a.pending, b.pending);
}

function equalRelationMarker(a: HpsgInstructionRelationMarker, b: HpsgInstructionRelationMarker): boolean {
  if (a === b) return true;
  return a.kind === b.kind && a.implicit === b.implicit &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end;
}

function equalRelationEndpoint(a: HpsgInstructionRelationEndpoint, b: HpsgInstructionRelationEndpoint): boolean {
  if (a === b) return true;
  if (a.administration !== b.administration ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  return equalAdviceFrame(a.action, b.action);
}

function equalInstructionRelation(a: HpsgInstructionRelation, b: HpsgInstructionRelation): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.implicit !== b.implicit ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  return equalRelationEndpoint(a.from, b.from) && equalRelationEndpoint(a.to, b.to);
}

function equalHead(a: HpsgSynsem["head"], b: HpsgSynsem["head"]): boolean {
  if (a === b) return true;
  return equalDoseFeature(a.dose, b.dose) &&
    equalMethodFeature(a.method, b.method) &&
    equalRouteFeature(a.route, b.route) &&
    equalScheduleFeature(a.schedule, b.schedule);
}

function equalNonlocal(a: HpsgSynsem["nonlocal"], b: HpsgSynsem["nonlocal"]): boolean {
  if (a === b) return true;
  const ar = a?.scopeRequirements, br = b?.scopeRequirements;
  if (ar === undefined && br === undefined) return Boolean(a) === Boolean(b);
  if (!a || !b) return false;
  return equalStructuredValues(ar, br);
}

function equalValence(a: HpsgSynsem["valence"], b: HpsgSynsem["valence"]): boolean {
  if (a === b) return true;
  if (!equalAdviceFrameList(a.instructionActions, b.instructionActions)) return false;
  if (!equalDirectiveList(a.instructionDirectives, b.instructionDirectives, a.instructionActions, b.instructionActions)) return false;
  if (!equalCoordinationList(a.instructionCoordinations, b.instructionCoordinations, a.instructionActions, b.instructionActions)) return false;
  if (!equalInstructionList(a.instructions, b.instructions)) return false;
  return equalValenceLocal(a, b);
}

function equalConditionAntecedentList(
  a: PhaseList<HpsgClosedInstructionCondition> | undefined,
  b: PhaseList<HpsgClosedInstructionCondition> | undefined
): boolean {
  return equalPhaseList(a, b, equalStructuredValues);
}

function equalValenceLocal(a: HpsgSynsem["valence"], b: HpsgSynsem["valence"]): boolean {
  if (!equalTemporalValence(a.temporal, b.temporal)) return false;
  if (!equalSiteFeature(a.site, b.site)) return false;
  if (a.prn !== b.prn && !equalStructuredValues(a.prn, b.prn)) return false;
  if (!equalInstructionAmountList(a.instructionAmounts, b.instructionAmounts)) return false;
  if (a.instructionReferences !== b.instructionReferences && !equalStructuredValues(a.instructionReferences, b.instructionReferences)) return false;
  if (a.instructionCondition !== b.instructionCondition && !equalStructuredValues(a.instructionCondition, b.instructionCondition)) return false;
  if (!equalConditionAntecedentList(a.instructionConditionAntecedents, b.instructionConditionAntecedents)) return false;
  if (!equalWithholdingList(a.instructionWithholding, b.instructionWithholding)) return false;
  if (a.instructionSupports !== b.instructionSupports && !equalStructuredValues(a.instructionSupports, b.instructionSupports)) return false;
  if (a.instructionManners !== b.instructionManners && !equalStructuredValues(a.instructionManners, b.instructionManners)) return false;
  if (a.relativeInterval !== b.relativeInterval && !equalStructuredValues(a.relativeInterval, b.relativeInterval)) return false;
  if (a.instructionSiteEllipsis !== b.instructionSiteEllipsis && !equalStructuredValues(a.instructionSiteEllipsis, b.instructionSiteEllipsis)) return false;
  if (!equalAdviceArgument(a.nominalArgument, b.nominalArgument)) return false;
  if (a.opaqueInstruction !== b.opaqueInstruction && !equalStructuredValues(a.opaqueInstruction, b.opaqueInstruction)) return false;
  if (a.maximumBound !== b.maximumBound && !equalStructuredValues(a.maximumBound, b.maximumBound)) return false;
  if (a.patientInstruction !== b.patientInstruction && !equalStructuredValues(a.patientInstruction, b.patientInstruction)) return false;
  return true;
}

function equalContentNonProjected(
  ec: HpsgSynsem["cont"], cc: HpsgSynsem["cont"],
  left: HpsgSynsem["valence"], right: HpsgSynsem["valence"]
): boolean {
  if (ec === cc) return true;
  if (!equalEventSelectionList(ec.eventSelections, cc.eventSelections, left, right)) return false;
  return equalContentLocal(ec, cc);
}

function equalContentLocal(ec: HpsgSynsem["cont"], cc: HpsgSynsem["cont"]): boolean {
  if (ec.clauseKind !== cc.clauseKind || ec.regimenAdjustment !== cc.regimenAdjustment ||
      ec.scopeClosed !== cc.scopeClosed) return false;
  if (!equalUtterance(ec.utterance, cc.utterance)) return false;
  if (ec.eventSyntax !== cc.eventSyntax && !equalStructuredValues(ec.eventSyntax, cc.eventSyntax)) return false;
  if (ec.condition !== cc.condition && !equalStructuredValues(ec.condition, cc.condition)) return false;
  if (!equalClinicalAdjunct(ec.clinicalAdjunct, cc.clinicalAdjunct)) return false;
  if (ec.guard !== cc.guard && !equalStructuredValues(ec.guard, cc.guard)) return false;
  if (ec.scopedAdministrations !== cc.scopedAdministrations && !equalStructuredValues(ec.scopedAdministrations, cc.scopedAdministrations)) return false;
  if (!equalCoordMarker(ec.coordinationMarker, cc.coordinationMarker)) return false;
  if (ec.affirmativeDirective !== cc.affirmativeDirective && !equalStructuredValues(ec.affirmativeDirective, cc.affirmativeDirective)) return false;
  if (!equalAdminTechnique(ec.administrationTechnique, cc.administrationTechnique)) return false;
  if (ec.siteRelativeMarker !== cc.siteRelativeMarker && !equalStructuredValues(ec.siteRelativeMarker, cc.siteRelativeMarker)) return false;
  if (ec.sitePredicate !== cc.sitePredicate && !equalStructuredValues(ec.sitePredicate, cc.sitePredicate)) return false;
  return ec.siteRestriction === cc.siteRestriction || equalStructuredValues(ec.siteRestriction, cc.siteRestriction);
}

type NativeMeaning = HpsgSynsem | NativeUnificationSource;
type ActualNativeMeaning = HpsgSynsem | IndependentActionSource | NativeProcedureSequenceSource;

function isProcedureMeaning(value: ActualNativeMeaning): value is NativeProcedureSequenceSource {
  return "producing" in value && "procedure" in value;
}

/** The operational primary-range vector is not a canonical sourceRanges
 * field. Native leaves keep the actual optional field; only a merged Method
 * publishes its ordered union, under the original multi-range condition. */
function procedureSourceRanges(source: ProcedureMethodSource | undefined): PhaseList<TextRange> | undefined {
  if (!source) return;
  return source.kind === "native-method" ? source.method.sourceRanges
    : source.ranges.length > 1 ? source.ranges : undefined;
}

function meaningMethod(value: ActualNativeMeaning): MethodMergeFields | undefined {
  return isProcedureMeaning(value) ? value.procedure.method?.fields : value.head.method;
}

function meaningMethodRanges(value: ActualNativeMeaning): PhaseList<TextRange> | undefined {
  return isProcedureMeaning(value) ? procedureSourceRanges(value.procedure.method) : value.head.method?.sourceRanges;
}

function meaningRelations(value: ActualNativeMeaning): PhaseList<HpsgInstructionRelation> | undefined {
  return isProcedureMeaning(value) ? value.procedure.relations
    : "producing" in value ? undefined : value.cont.instructionRelations;
}

function meaningMarkers(value: ActualNativeMeaning): HpsgSynsem["cont"]["instructionRelationMarkers"] {
  return isProcedureMeaning(value) ? value.terminal
    : "producing" in value ? value.terminal?.length ? value.terminal : undefined : value.cont.instructionRelationMarkers;
}

function equalSourceDirective(a: HpsgInstructionDirective, b: HpsgInstructionDirective): boolean {
  return equalDirective(a, b, undefined, undefined, 0);
}

function equalSourceCoordination(a: HpsgInstructionCoordination, b: HpsgInstructionCoordination): boolean {
  return equalCoordination(a, b, undefined, undefined, 0);
}

const sourceEventValence: HpsgSynsem["valence"] = {};
function equalSourceEvent(a: HpsgEventSelection, b: HpsgEventSelection): boolean {
  return equalEventSelection(a, b, sourceEventValence, sourceEventValence, 0);
}

/** Compare the original retained Action vectors with the ordinary typed
 * predicates. Positional reference shortcuts only omit already equal facts. */
function equalActionSource(a: IndependentActionSource, b: HpsgSynsem | IndependentActionSource): boolean {
  if (!equalHead(a.head, b.head)) return false;
  const native = "producing" in b;
  const v = native ? { site: b.site } : b.valence;
  const c = native ? { clauseKind: b.clause, administrationTechnique: b.path } : b.cont;
  if (!equalValenceLocal({ site: a.site }, v) || !equalContentLocal({
    clauseKind: a.clause, administrationTechnique: a.path
  }, c)) return false;
  if (!native && (!equalNonlocal({}, b.nonlocal) || b.cont.instructionRelations !== undefined)) return false;
  if (!equalPhaseList(a.terminal?.length ? a.terminal : undefined,
    native ? b.terminal?.length ? b.terminal : undefined : b.cont.instructionRelationMarkers, equalRelationMarker)) return false;
  if (!equalPhaseList(a.actions, native ? b.actions : b.valence.instructionActions, equalAdviceFrame) ||
      !equalPhaseList(a.instructions, native ? b.instructions : b.valence.instructions, equalInstructionExpr)) return false;
  if (!equalPhaseList(a.directives, native ? b.directives : b.valence.instructionDirectives,
        equalSourceDirective) ||
      !equalPhaseList(a.coordinations, native ? b.coordinations : b.valence.instructionCoordinations,
        equalSourceCoordination)) return false;
  return equalPhaseList(a.events, native ? b.events : b.cont.eventSelections, equalSourceEvent);
}

/** The closed procedure source exposes its selected columns directly. Its
 * scalar absences are the original operation's declaration, while every
 * present list uses the same typed predicates as ordinary canonical meaning. */
function equalProcedureSource(a: NativeProcedureSequenceSource, b: ActualNativeMeaning): boolean {
  const source = a.procedure;
  if (!equalMethodFields(meaningMethod(a), meaningMethod(b), meaningMethodRanges(a), meaningMethodRanges(b)))
    return false;
  let actions: PhaseList<AdviceFrame> | undefined;
  let directives: PhaseList<HpsgInstructionDirective> | undefined;
  let coordinations: PhaseList<HpsgInstructionCoordination> | undefined;
  let instructions: PhaseList<CanonicalAdditionalInstructionExpr> | undefined;
  let events: PhaseList<HpsgEventSelection> | undefined;
  if (isProcedureMeaning(b)) {
    const other = b.procedure;
    if (!equalCoordMarker(a.incoming, b.incoming) || source.clause !== other.clause || !equalAdminTechnique(source.path, other.path) ||
        !equalSiteFeature(source.site, other.site)) return false;
    actions = other.actions; directives = other.directives;
    instructions = other.instructions; events = other.events;
  } else {
    if (b.head.route !== undefined || b.head.dose !== undefined || b.head.schedule !== undefined) return false;
    if ("producing" in b) {
      if (a.incoming || !equalSiteFeature(source.site, b.site) ||
          !equalContentLocal({ clauseKind: source.clause, administrationTechnique: source.path }, {
            clauseKind: b.clause, administrationTechnique: b.path
          })) return false;
      actions = b.actions; directives = b.directives; coordinations = b.coordinations;
      instructions = b.instructions; events = b.events;
    } else {
      if (!equalNonlocal({}, b.nonlocal) || !equalValenceLocal(source.site ? { site: source.site } : sourceEventValence, b.valence) ||
          !equalContentLocal({ clauseKind: source.clause, administrationTechnique: source.path, coordinationMarker: a.incoming }, b.cont)) return false;
      actions = b.valence.instructionActions; directives = b.valence.instructionDirectives;
      coordinations = b.valence.instructionCoordinations;
      instructions = b.valence.instructions; events = b.cont.eventSelections;
    }
  }
  return equalPhaseList(source.actions, actions, equalAdviceFrame) &&
    equalPhaseList(source.directives, directives, equalSourceDirective) &&
    equalPhaseList(undefined, coordinations, equalSourceCoordination) &&
    equalPhaseList(source.instructions, instructions, equalInstructionExpr) &&
    equalPhaseList(source.events, events, equalSourceEvent) &&
    equalPhaseList(source.relations, meaningRelations(b), equalInstructionRelation) &&
    equalPhaseList(a.terminal, meaningMarkers(b), equalRelationMarker);
}

/** Direct typed comparison for non-projected synsems matching equalStructuredValues exactly. */
export function equalSynsemMeaning(existing: NativeMeaning, candidate: NativeMeaning): boolean {
  existing = actualMeaning(existing);
  candidate = actualMeaning(candidate);
  if (existing === candidate) return true;
  if (isProcedureMeaning(existing)) return equalProcedureSource(existing, candidate);
  if (isProcedureMeaning(candidate)) return equalProcedureSource(candidate, existing);
  if ("producing" in existing) return equalActionSource(existing, candidate);
  if ("producing" in candidate) return equalActionSource(candidate, existing);
  if (!equalNonlocal(existing.nonlocal, candidate.nonlocal) ||
      !equalHead(existing.head, candidate.head) ||
      !equalValence(existing.valence, candidate.valence)) return false;
  const ec = existing.cont, cc = candidate.cont;
  if (ec === cc) return true;
  const em = ec.instructionRelationMarkers, cm = cc.instructionRelationMarkers;
  if (em !== cm) {
    if (!em || !cm || em.length !== cm.length) return false;
    for (let i = 0; i < em.length; i++) if (!equalRelationMarker(em[i], cm[i])) return false;
  }
  const er = ec.instructionRelations, cr = cc.instructionRelations;
  if (!equalPhaseList(er, cr, equalInstructionRelation)) return false;
  return equalContentNonProjected(ec, cc,
    existing.valence, candidate.valence);
}

function sameFeatureInput(a: unknown, b: unknown): boolean {
  return a === b;
}

function sameDirectiveFeatureInputs(a: HpsgInstructionDirective, b: HpsgInstructionDirective): boolean {
  return a.frame === b.frame;
}

function sameCoordinationFeatureInputs(a: HpsgInstructionCoordination, b: HpsgInstructionCoordination): boolean {
  return a.left === b.left && a.right === b.right;
}

function sameRelationFeatureInputs(a: HpsgInstructionRelation, b: HpsgInstructionRelation): boolean {
  return a.from.action === b.from.action && a.to.action === b.to.action;
}

/** A sufficient equality proof for one original selected feature root. The
 * constructor supplies its actual input; an arbitrary graph has no such
 * provenance. Equal inputs retain the same cached Action/Event descendants,
 * including nested Event, nominal, quantity and SYNSEM sharing. All remaining
 * wrappers are fresh at corresponding positions and the finite shape nodes
 * come from the same original cache. False requests ordinary graph comparison;
 * it never declares the graphs unequal. This proof cannot replace the joint
 * comparison of multiple typed slots, whose roots may alias each other. */
function sameSelectedFeatureInputs(a: HpsgFeatureValue, b: HpsgFeatureValue): boolean {
  const left = selectedFeatureSource(a), right = selectedFeatureSource(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const nativeLeft = "producing" in left, nativeRight = "producing" in right;
  if (!nativeLeft && !nativeRight || !equalSynsemMeaning(left, right)) return false;
  const leftProcedure = isProcedureMeaning(left) ? left.procedure : undefined;
  const rightProcedure = isProcedureMeaning(right) ? right.procedure : undefined;
  const leftCoordinate = "producing" in left && !("procedure" in left) ? left : undefined;
  const rightCoordinate = "producing" in right && !("procedure" in right) ? right : undefined;
  const leftOrdinary = "producing" in left ? undefined : left;
  const rightOrdinary = "producing" in right ? undefined : right;
  const leftHead = leftCoordinate?.head ?? leftOrdinary?.head;
  const rightHead = rightCoordinate?.head ?? rightOrdinary?.head;
  const leftMethod = meaningMethod(left), rightMethod = meaningMethod(right);
  if (leftProcedure || rightProcedure) {
    // Full meaning equality already proves the scalar AVM fields. The
    // original Method feature only shares its actual Action owner; source
    // ranges never enter that typed head projection.
    if (Boolean(leftMethod) !== Boolean(rightMethod) || leftMethod?.actionOwner !== rightMethod?.actionOwner)
      return false;
  } else if (leftMethod !== rightMethod) return false;
  if (leftHead?.dose !== rightHead?.dose || leftHead?.route !== rightHead?.route ||
      leftHead?.schedule !== rightHead?.schedule) return false;
  const leftSite = leftCoordinate?.site ?? leftOrdinary?.valence.site;
  const rightSite = rightCoordinate?.site ?? rightOrdinary?.valence.site;
  if (leftSite !== rightSite) return false;
  const leftPath = leftProcedure?.path ?? leftCoordinate?.path ?? leftOrdinary?.cont.administrationTechnique;
  const rightPath = rightProcedure?.path ?? rightCoordinate?.path ?? rightOrdinary?.cont.administrationTechnique;
  if (leftPath !== rightPath && (!leftPath || !rightPath ||
      leftPath.head !== rightPath.head || leftPath.complement !== rightPath.complement ||
      leftPath.continuation !== rightPath.continuation)) return false;
  return equalPhaseList(leftProcedure?.actions ?? leftCoordinate?.actions ?? leftOrdinary?.valence.instructionActions,
      rightProcedure?.actions ?? rightCoordinate?.actions ?? rightOrdinary?.valence.instructionActions, sameFeatureInput) &&
    equalPhaseList(leftProcedure?.events ?? leftCoordinate?.events ?? leftOrdinary?.cont.eventSelections,
      rightProcedure?.events ?? rightCoordinate?.events ?? rightOrdinary?.cont.eventSelections, sameFeatureInput) &&
    equalPhaseList(leftProcedure?.directives ?? leftCoordinate?.directives ?? leftOrdinary?.valence.instructionDirectives,
      rightProcedure?.directives ?? rightCoordinate?.directives ?? rightOrdinary?.valence.instructionDirectives,
      sameDirectiveFeatureInputs) &&
    equalPhaseList(leftCoordinate?.coordinations ?? leftOrdinary?.valence.instructionCoordinations,
      rightCoordinate?.coordinations ?? rightOrdinary?.valence.instructionCoordinations, sameCoordinationFeatureInputs) &&
    equalPhaseList(meaningRelations(left), meaningRelations(right), sameRelationFeatureInputs) &&
    equalPhaseList(meaningMarkers(left), meaningMarkers(right), sameFeatureInput);
}

/** The view is the candidate's actual two fields, including undefined empties.
 * The complete declared grammar path is explicit; nested authored values keep
 * the original full structural comparison, including opaque source facts. */
export function equalNativeRelationMeaning(
  existing: HpsgSynsem, candidate: HpsgSynsem, view: HpsgInstructionRelationView
): boolean {
  // The admission bucket hash omits markers and relations; verify them first so
  // relation-differing candidates reject before traversing head/valence trees.
  const markers = existing.cont.instructionRelationMarkers;
  let markerCount = 0;
  for (let slot = 0; slot < view.markerSlots; slot++) {
    const marker = view.markerAtSlot(slot);
    if (marker === undefined) continue;
    if (!markers || markerCount >= markers.length ||
        !equalRelationMarker(markers[markerCount], marker)) return false;
    markerCount++;
  }
  if (markerCount ? markerCount !== markers!.length : markers !== undefined) return false;
  const relations = existing.cont.instructionRelations;
  if (relations && relations.length > view.relationSlots) return false;
  let count = 0;
  for (let slot = 0; slot < view.relationSlots; slot++) {
    const relation = view.relationAtSlot(slot);
    if (relation === undefined) continue;
    if (!relations || count >= relations.length || !equalInstructionRelation(relations[count], relation)) return false;
    count++;
  }
  if (count ? count !== relations!.length : relations !== undefined) return false;
  if (!equalNonlocal(existing.nonlocal, candidate.nonlocal) ||
      !equalHead(existing.head, candidate.head) ||
      !equalValence(existing.valence, candidate.valence)) return false;
  return equalContentNonProjected(existing.cont, candidate.cont,
    existing.valence, candidate.valence);
}

/** One parse's uniform candidate buckets omit only the two deferred fields.
 * Omitted-field roots have separate caches from ordinary immutable subvalues;
 * a content/SYNSEM object used elsewhere still receives its complete hash.
 * Every collision requires native full or projected equality before packing. */
export class NativeRelationAdmissionHash {
  private readonly values = new WeakMap<object, number>();
  // Boundary refinements can retain these exact immutable child arrays.
  // Each typed list keeps its own projection within this parse.
  private utteranceMemberLists?: WeakMap<readonly HpsgUtteranceMember[], number>;
  private utteranceLinkLists?: WeakMap<readonly HpsgUtteranceLink[], number>;
  private utteranceAdjunctLists?: WeakMap<readonly HpsgUtteranceAdjunct[], number>;
  private readonly synsems = new WeakMap<object, number>();
  // Raw rows compose before the canonical array length is finalized.
  private readonly listRows = new WeakMap<object, HashColumnRow>();

  private hashList<T>(list: PhaseList<T>, itemHash: (item: T) => number,
    values = this.values, rows = this.listRows): number {
    const cached = values.get(list);
    if (cached !== undefined) return cached;
    const row = foldPhaseRow(list, rows,
      (prior, item) => appendHashColumn(prior ?? EMPTY_HASH_COLUMN, itemHash(item)),
      joinHashColumns) ?? EMPTY_HASH_COLUMN;
    const result = Math.imul(row.rawHash ^ list.length, 0x01000193) >>> 0;
    values.set(list, result);
    return result;
  }
  private hashConditionAntecedentList(list: PhaseList<HpsgClosedInstructionCondition>): number {
    return this.hashList(list, item => hashStructuredValue(item, this.values));
  }

  private readonly conditionTargetRows = new WeakMap<object, HashColumnRow>();
  private hashConditionTargets(list: PhaseList<HpsgClosedInstructionCondition>): number {
    const row = foldPhaseRow(list, this.conditionTargetRows,
      (prior, target) => appendHashColumn(appendHashColumn(prior ?? EMPTY_HASH_COLUMN,
        target.targetStart), target.targetEnd), joinHashColumns) ?? EMPTY_HASH_COLUMN;
    return Math.imul(row.rawHash ^ list.length, 0x01000193) >>> 0;
  }

  private readonly contents = new WeakMap<object, number>();
  private lastContentCount = 0;
  private durationLists?: WeakMap<readonly HpsgDurationComplement[], number>;
  private markerLists?: WeakMap<object, number>;
  private markerRows?: WeakMap<object, HashColumnRow>;

  /** A necessary partition for chart lookup only. Both native equalities
   * require matching heads, selected action and instruction rows, sites,
   * target extents, scoped administrations and utterances. The deferred
   * relation lists are never inspected here. Equal keys do not establish
   * equal meanings. No partial hash is stored as a full structural hash. */
  chartPartition(synsem: HpsgSynsem): number {
    const v = synsem.valence, c = synsem.cont;
    let key = this.hashHead(synsem.head);
    if (v.instructionActions) key = Math.imul(key ^ this.hashAdviceFrameList(v.instructionActions), 0x01000193);
    if (v.instructions) key = Math.imul(key ^ this.hashInstructionList(v.instructions), 0x01000193);
    if (v.site) key = Math.imul(key ^ this.hashSiteFeature(v.site), 0x01000193);
    if (v.instructionConditionAntecedents?.length) {
      // Like the Action and instruction columns, retain this field's digest
      // independently of the head so a changed head cannot rescan old guards.
      key = Math.imul(key ^ this.hashConditionTargets(v.instructionConditionAntecedents), 0x01000193);
    }
    if (c.scopedAdministrations) {
      for (const item of c.scopedAdministrations) {
        key = Math.imul(key ^ item.condition.targetStart, 0x01000193);
        key = Math.imul(key ^ item.condition.targetEnd, 0x01000193);
        key = Math.imul(key ^ this.hashHead(item.head), 0x01000193);
        if (item.site) key = Math.imul(key ^ this.hashSiteFeature(item.site), 0x01000193);
        if (item.instructions) key = Math.imul(key ^ this.hashInstructionList(item.instructions), 0x01000193);
      }
    }
    if (c.utterance) key = Math.imul(key ^ this.hashUtterance(c.utterance), 0x01000193);
    return key;
  }

  hash(meaning: NativeMeaning): number {
    const synsem = actualMeaning(meaning);
    const cached = this.synsems.get(synsem);
    if (cached !== undefined) return cached;
    const native = "producing" in synsem;
    let hash = (0x6a09e667 +
      Math.imul(HEAD_HASH ^ this.hashHead(isProcedureMeaning(synsem) ? synsem : synsem.head), 0x01000193) +
      Math.imul(VALENCE_HASH ^ this.hashValence(native ? synsem : synsem.valence), 0x01000193) +
      Math.imul(CONT_HASH ^ this.content(native ? synsem : synsem.cont), 0x01000193)) >>> 0;
    let count = 3;
    const nonlocal = native ? {} : synsem.nonlocal;
    if (nonlocal !== undefined) {
      hash = (hash + Math.imul(NONLOCAL_HASH ^ this.hashNonlocal(nonlocal), 0x01000193)) >>> 0;
      count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.synsems.set(synsem, result);
    return result;
  }

  private hashFullContent(value: HpsgSynsem["cont"]): number {
    const cached = this.values.get(value);
    if (cached !== undefined) return cached;
    let hash = this.contentCore(value);
    let count = this.lastContentCount;
    if (value.instructionRelations !== undefined) {
      hash = (hash + Math.imul(K_INST_RELATIONS ^ this.hashRelationList(value.instructionRelations), 0x01000193)) >>> 0;
      count++;
    }
    if (value.instructionRelationMarkers !== undefined) {
      hash = (hash + Math.imul(K_INST_MARKERS ^ this.hashMarkerList(value.instructionRelationMarkers), 0x01000193)) >>> 0;
      count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(value, result);
    return result;
  }

  private hashFullSynsem(synsem: HpsgSynsem): number {
    const cached = this.values.get(synsem);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(HEAD_HASH ^ this.hashHead(synsem.head), 0x01000193) +
      Math.imul(VALENCE_HASH ^ this.hashValence(synsem.valence), 0x01000193) +
      Math.imul(CONT_HASH ^ this.hashFullContent(synsem.cont), 0x01000193)) >>> 0;
    let count = 3;
    if (synsem.nonlocal !== undefined) {
      hash = (hash + Math.imul(NONLOCAL_HASH ^ this.hashNonlocal(synsem.nonlocal), 0x01000193)) >>> 0;
      count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(synsem, result);
    return result;
  }

  private hashHead(value: HpsgSynsem["head"] | NativeProcedureSequenceSource): number {
    const procedure = "producing" in value ? value.procedure : undefined;
    const head = "producing" in value ? undefined : value;
    let hash = 0x6a09e667, count = 0;
    const method = procedure?.method;
    if (method !== undefined) {
      hash = (hash + Math.imul(K_METHOD ^ this.hashMethodFields(method.fields, procedureSourceRanges(method)), 0x01000193)) >>> 0;
      count++;
    } else if (head?.method !== undefined) {
      hash = (hash + Math.imul(K_METHOD ^ this.hashMethodFeature(head.method), 0x01000193)) >>> 0; count++;
    }
    if (head?.route !== undefined) { hash = (hash + Math.imul(K_ROUTE ^ this.hashRouteFeature(head.route), 0x01000193)) >>> 0; count++; }
    if (head?.dose !== undefined) { hash = (hash + Math.imul(K_DOSE ^ this.hashDoseFeature(head.dose), 0x01000193)) >>> 0; count++; }
    if (head?.schedule !== undefined) { hash = (hash + Math.imul(K_SCHEDULE ^ this.hashScheduleFeature(head.schedule), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashFhirCoding(c: FhirCoding): number {
    // The shared value cache has one canonical hash for every supported field.
    return hashStructuredValue(c, this.values);
  }

  private hashFhirCodingList(list: readonly FhirCoding[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) hash = appendArrayHash(hash, this.hashFhirCoding(list[i]));
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashAdvicePredicate(p: AdviceFrame["predicate"]): number {
    const cached = this.values.get(p);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 + Math.imul(K_LEMMA ^ hashStr(p.lemma), 0x01000193)) >>> 0;
    let count = 1;
    if (p.semanticClass !== undefined) { hash = (hash + Math.imul(K_SEMANTIC_CLASS ^ hashStr(p.semanticClass), 0x01000193)) >>> 0; count++; }
    if (p.display !== undefined) { hash = (hash + Math.imul(K_DISPLAY ^ hashStr(p.display), 0x01000193)) >>> 0; count++; }
    if (p.i18n !== undefined) { hash = (hash + Math.imul(K_I18N ^ hashStringRecord(p.i18n), 0x01000193)) >>> 0; count++; }
    if (p.realizer !== undefined) { hash = (hash + Math.imul(K_REALIZER ^ hashStr(p.realizer), 0x01000193)) >>> 0; count++; }
    if (p.realizerConfig !== undefined) { hash = (hash + Math.imul(K_REALIZER_CFG ^ hashStructuredValue(p.realizerConfig, this.values), 0x01000193)) >>> 0; count++; }
    if (p.codings !== undefined) { hash = (hash + Math.imul(K_CODINGS ^ this.hashFhirCodingList(p.codings), 0x01000193)) >>> 0; count++; }
    if (p.semanticComponents !== undefined) { hash = (hash + Math.imul(K_SEM_COMPS ^ hashStructuredValue(p.semanticComponents, this.values), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(p, result);
    return result;
  }

  private hashAdviceArgQuantity(q: NonNullable<AdviceArgument["quantity"]>): number {
    let hash = 0x6a09e667, count = 0;
    if (q.value !== undefined) { hash = (hash + Math.imul(K_VALUE ^ hashNumber(q.value), 0x01000193)) >>> 0; count++; }
    if (q.range !== undefined) { hash = (hash + Math.imul(K_RANGE ^ hashDoseRange(q.range), 0x01000193)) >>> 0; count++; }
    if (q.unit !== undefined) { hash = (hash + Math.imul(K_UNIT ^ hashStr(q.unit), 0x01000193)) >>> 0; count++; }
    if (q.comparator !== undefined) { hash = (hash + Math.imul(K_COMPARATOR ^ hashStr(q.comparator), 0x01000193)) >>> 0; count++; }
    if (q.comparatorElement !== undefined) { hash = (hash + Math.imul(K_COMP_EL ^ hashStructuredValue(q.comparatorElement, this.values), 0x01000193)) >>> 0; count++; }
    if (q.comparatorExtensions !== undefined) { hash = (hash + Math.imul(K_COMP_EXT ^ hashStructuredValue(q.comparatorExtensions, this.values), 0x01000193)) >>> 0; count++; }
    if (q.id !== undefined) { hash = (hash + Math.imul(K_ID ^ hashStr(q.id), 0x01000193)) >>> 0; count++; }
    if (q.fieldMetadata !== undefined) { hash = (hash + Math.imul(K_FIELD_META ^ hashStructuredValue(q.fieldMetadata, this.values), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashAdviceArgument(a: AdviceArgument): number {
    const cached = this.values.get(a);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(K_ROLE ^ hashStr(a.role), 0x01000193) +
      Math.imul(K_TEXT ^ hashStr(a.text), 0x01000193)) >>> 0;
    let count = 2;
    if (a.asNeeded !== undefined) { hash = (hash + Math.imul(K_AS_NEEDED ^ hashBool(a.asNeeded), 0x01000193)) >>> 0; count++; }
    if (a.authoredPhrase !== undefined) { hash = (hash + Math.imul(K_AUTHORED_PHRASE ^ hashBool(a.authoredPhrase), 0x01000193)) >>> 0; count++; }
    if (a.medicationReferenceI18n !== undefined) { hash = (hash + Math.imul(K_MED_REF_I18N ^ hashStringRecord(a.medicationReferenceI18n), 0x01000193)) >>> 0; count++; }
    if (a.relation !== undefined) { hash = (hash + Math.imul(K_RELATION ^ hashStr(a.relation), 0x01000193)) >>> 0; count++; }
    if (a.clockAlternatives !== undefined) { hash = (hash + Math.imul(K_CLOCK_ALTS ^ hashStructuredValue(a.clockAlternatives, this.values), 0x01000193)) >>> 0; count++; }
    if (a.relationAlternatives !== undefined) { hash = (hash + Math.imul(K_REL_ALTS ^ hashStringList(a.relationAlternatives), 0x01000193)) >>> 0; count++; }
    if (a.sourceRelationCoding !== undefined) { hash = (hash + Math.imul(K_SRC_REL_CODING ^ this.hashFhirCoding(a.sourceRelationCoding), 0x01000193)) >>> 0; count++; }
    if (a.normalized !== undefined) { hash = (hash + Math.imul(K_NORMALIZED ^ hashStr(a.normalized), 0x01000193)) >>> 0; count++; }
    if (a.conceptId !== undefined) { hash = (hash + Math.imul(K_CONCEPT_ID ^ hashStr(a.conceptId), 0x01000193)) >>> 0; count++; }
    if (a.conditionDomain !== undefined) { hash = (hash + Math.imul(K_CONDITION_DOMAIN ^ hashStr(a.conditionDomain), 0x01000193)) >>> 0; count++; }
    if (a.coding !== undefined) { hash = (hash + Math.imul(K_CODING ^ this.hashFhirCoding(a.coding), 0x01000193)) >>> 0; count++; }
    if (a.codings !== undefined) { hash = (hash + Math.imul(K_CODINGS ^ this.hashFhirCodingList(a.codings), 0x01000193)) >>> 0; count++; }
    if (a.administrationSiteReference !== undefined) { hash = (hash + Math.imul(K_ADMIN_SITE_REF ^ hashBool(a.administrationSiteReference), 0x01000193)) >>> 0; count++; }
    if (a.administrationTargetCount !== undefined) { hash = (hash + Math.imul(K_ADMIN_TARGET_COUNT ^ hashNumber(a.administrationTargetCount), 0x01000193)) >>> 0; count++; }
    if (a.components !== undefined) { hash = (hash + Math.imul(K_COMPONENTS ^ hashStructuredValue(a.components, this.values), 0x01000193)) >>> 0; count++; }
    if (a.i18n !== undefined) { hash = (hash + Math.imul(K_I18N ^ hashStringRecord(a.i18n), 0x01000193)) >>> 0; count++; }
    if (a.sourceId !== undefined) { hash = (hash + Math.imul(K_SOURCE_ID ^ hashStr(a.sourceId), 0x01000193)) >>> 0; count++; }
    if (a.sourceExtensions !== undefined) { hash = (hash + Math.imul(K_SOURCE_EXT ^ hashStructuredValue(a.sourceExtensions, this.values), 0x01000193)) >>> 0; count++; }
    const site = (a as PresentationArgument)[argumentPresentation];
    if (site !== undefined) {
      let siteHash = hashKey(site.kind);
      if (site.kind === "coordinated-nominal") {
        for (const daughter of site.daughters)
          siteHash = appendArrayHash(siteHash, this.hashAdviceArgument(daughter.argument) ^ hashStr(daughter.connector));
      } else if (site.kind === "object-determiner") {
        siteHash = appendArrayHash(siteHash, hashStr(site.determiner));
        if (site.normalize) siteHash = appendArrayHash(siteHash, hashBool(site.normalize));
        if (site.labels) siteHash = appendArrayHash(siteHash, hashStringRecord(site.labels));
        if (site.source) siteHash = appendArrayHash(siteHash, hashStr(site.source.locale) ^ hashStr(site.source.text));
        if (site.base) siteHash = appendArrayHash(siteHash, this.hashAdviceArgument(site.base));
      } else if (site.kind === "localized-relative") {
        siteHash = appendArrayHash(siteHash, hashStr(site.sourceLocale));
        siteHash = appendArrayHash(siteHash, this.hashAdviceArgument(site.base));
        siteHash = appendArrayHash(siteHash, hashStructuredValue(site.restriction, this.values));
      } else siteHash = hashStructuredValue(site, this.values);
      hash = (hash + Math.imul(hashKey("argumentPresentation") ^ siteHash, 0x01000193)) >>> 0;
      count++;
    }
    if (a.quantity !== undefined) { hash = (hash + Math.imul(K_QUANTITY ^ this.hashAdviceArgQuantity(a.quantity), 0x01000193)) >>> 0; count++; }
    if (a.span !== undefined) { hash = (hash + Math.imul(K_SPAN ^ hashRange(a.span), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(a, result);
    return result;
  }

  private hashAdviceArgumentList(list: readonly AdviceArgument[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) hash = appendArrayHash(hash, this.hashAdviceArgument(list[i]));
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashCanonicalEvidenceList(list: readonly CanonicalEvidence[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      let sh = 0x517cc1b7;
      for (let j = 0; j < e.spans.length; j++) sh = appendArrayHash(sh, hashSourceSpan(e.spans[j], this.values));
      sh = Math.imul(sh ^ e.spans.length, 0x01000193) >>> 0;
      let eh = (0x6a09e667 + Math.imul(K_RULE ^ hashStr(e.rule), 0x01000193) + Math.imul(K_SPANS ^ sh, 0x01000193)) >>> 0;
      let cnt = 2;
      if (e.lexicalCategory !== undefined) { eh = (eh + Math.imul(K_LEX_CAT ^ hashStr(e.lexicalCategory), 0x01000193)) >>> 0; cnt++; }
      if (e.clinicalKind !== undefined) { eh = (eh + Math.imul(K_CLIN_KIND ^ hashStr(e.clinicalKind), 0x01000193)) >>> 0; cnt++; }
      if (e.scheduleFields !== undefined) { eh = (eh + Math.imul(K_SCHED_FIELDS ^ hashStringList(e.scheduleFields), 0x01000193)) >>> 0; cnt++; }
      if (e.score !== undefined) { eh = (eh + Math.imul(K_SCORE ^ hashNumber(e.score), 0x01000193)) >>> 0; cnt++; }
      if (e.note !== undefined) { eh = (eh + Math.imul(K_NOTE ^ hashStr(e.note), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(eh ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashInstructionExpr(inst: HpsgInstructionFeature): number {
    const cached = this.values.get(inst);
    if (cached !== undefined) return cached;
    let hash = 0x6a09e667, count = 0;
    if (inst.attachment !== undefined) { hash = (hash + Math.imul(K_ATTACHMENT ^ hashStr(inst.attachment), 0x01000193)) >>> 0; count++; }
    if (inst.unresolvedMaximum !== undefined) {
      const um = inst.unresolvedMaximum;
      const uh = Math.imul(((0x6a09e667 + Math.imul(K_COUNT ^ hashNumber(um.count), 0x01000193) +
        Math.imul(hashKey("scope") ^ hashStr(um.scope), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_UNRES_MAX ^ uh, 0x01000193)) >>> 0; count++;
    }
    if (inst.textualMaximum !== undefined) {
      const tm = inst.textualMaximum;
      const th = Math.imul(((0x6a09e667 + Math.imul(K_AS_TEXT ^ hashStr(tm.valueAsText), 0x01000193) +
        Math.imul(hashKey("scope") ^ hashStr(tm.scope), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_TEXT_MAX ^ th, 0x01000193)) >>> 0; count++;
    }
    if (inst.wordingIntent !== undefined) {
      const intent = inst.wordingIntent;
      let wording = typeof intent === "string" ? hashStr(intent)
        : Math.imul(hashStr(intent.kind) ^ (intent.kind === "selected-advice-argument-label"
          ? hashStr(intent.label) : intent.kind === "selected-meal-qualification"
            ? hashStringList(intent.events) : intent.kind === "append-selected-clock"
              ? hashStructuredValue(intent, this.values) : this.hashAdviceFrame(intent.source)), 0x01000193);
      if (typeof intent !== "string" && intent.kind === "default-accompaniment-if-stock" && intent.prior) {
        wording = Math.imul(wording ^ hashStr(intent.prior.mode), 0x01000193);
        wording = Math.imul(wording ^ this.hashAdviceFrame(intent.prior.frame), 0x01000193);
      }
      hash = (hash + Math.imul(hashKey("wordingIntent") ^ wording, 0x01000193)) >>> 0;
      count++;
    }
    if (inst.text !== undefined) { hash = (hash + Math.imul(K_TEXT ^ hashStr(inst.text), 0x01000193)) >>> 0; count++; }
    if (inst.i18n !== undefined) { hash = (hash + Math.imul(K_I18N ^ hashStringRecord(inst.i18n), 0x01000193)) >>> 0; count++; }
    if (inst.coding !== undefined) { hash = (hash + Math.imul(K_CODING ^ this.hashFhirCoding(inst.coding), 0x01000193)) >>> 0; count++; }
    if (inst.frames !== undefined) { hash = (hash + Math.imul(K_FRAMES ^ this.hashAdviceFrameList(inst.frames), 0x01000193)) >>> 0; count++; }
    if (inst.evidence !== undefined) { hash = (hash + Math.imul(K_EVIDENCE ^ this.hashCanonicalEvidenceList(inst.evidence), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(inst, result);
    return result;
  }

  private hashInstructionList(list: PhaseList<CanonicalAdditionalInstructionExpr>): number {
    return this.hashList(list, item => this.hashInstructionExpr(item));
  }
  private hashMethodFeature(m: HpsgMethodFeature): number {
    const cached = this.values.get(m);
    if (cached !== undefined) return cached;
    const result = this.hashMethodFields(m, m.sourceRanges);
    this.values.set(m, result);
    return result;
  }

  /** External range vectors do not belong in the canonical Method-object cache. */
  private hashMethodFields(m: HpsgMethodFeature, ranges: PhaseList<TextRange> | undefined): number {
    let hash = (0x6a09e667 + Math.imul(K_VERB ^ hashStr(m.verb), 0x01000193)) >>> 0;
    let count = 1;
    if (m.defaultRoute !== undefined) { hash = (hash + Math.imul(K_DEFAULT_ROUTE ^ hashStr(m.defaultRoute), 0x01000193)) >>> 0; count++; }
    if (m.usesSiteRoute !== undefined) { hash = (hash + Math.imul(K_USES_SITE_ROUTE ^ hashBool(m.usesSiteRoute), 0x01000193)) >>> 0; count++; }
    if (m.productFormKey !== undefined) { hash = (hash + Math.imul(K_PROD_FORM_KEY ^ hashStr(m.productFormKey), 0x01000193)) >>> 0; count++; }
    if (m.actionOwner !== undefined) { hash = (hash + Math.imul(K_ACTION_OWNER ^ this.hashAdviceFrame(m.actionOwner), 0x01000193)) >>> 0; count++; }
    if (m.lexicalHeadLength !== undefined) { hash = (hash + Math.imul(K_LEX_HEAD_LEN ^ hashNumber(m.lexicalHeadLength), 0x01000193)) >>> 0; count++; }
    if (m.sourceRange !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGE ^ hashRange(m.sourceRange), 0x01000193)) >>> 0; count++; }
    if (ranges !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGES ^ this.hashList(ranges, hashRange), 0x01000193)) >>> 0; count++; }
    if (m.requiresPreparation !== undefined) { hash = (hash + Math.imul(K_REQUIRES_PREPARATION ^ hashBool(m.requiresPreparation), 0x01000193)) >>> 0; count++; }
    if (m.doseReference !== undefined) {
      const dr = m.doseReference;
      let dh = (0x6a09e667 + Math.imul(K_FRAME ^ this.hashAdviceFrame(dr.frame), 0x01000193) +
        Math.imul(K_ARGUMENT ^ this.hashAdviceArgument(dr.argument), 0x01000193)) >>> 0;
      let dc = 2;
      if (dr.unit !== undefined) { dh = (dh + Math.imul(K_UNIT ^ hashStr(dr.unit), 0x01000193)) >>> 0; dc++; }
      hash = (hash + Math.imul(K_DOSE_REF ^ (Math.imul(dh ^ dc, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (m.durationValence !== undefined) { hash = (hash + Math.imul(K_DUR_VALENCE ^ hashStructuredValue(m.durationValence, this.values), 0x01000193)) >>> 0; count++; }
    if (m.supportVerb !== undefined) { hash = (hash + Math.imul(K_SUPPORT_VERB ^ hashBool(m.supportVerb), 0x01000193)) >>> 0; count++; }
    if (m.applicationVerb !== undefined) { hash = (hash + Math.imul(K_APP_VERB ^ hashBool(m.applicationVerb), 0x01000193)) >>> 0; count++; }
    if (m.procedureHead !== undefined) { hash = (hash + Math.imul(K_PROC_HEAD ^ hashBool(m.procedureHead), 0x01000193)) >>> 0; count++; }
    if (m.headClass !== undefined) { hash = (hash + Math.imul(K_HEAD_CLASS ^ hashStr(m.headClass), 0x01000193)) >>> 0; count++; }
    if (m.text !== undefined) { hash = (hash + Math.imul(K_TEXT ^ hashStr(m.text), 0x01000193)) >>> 0; count++; }
    if (m.textElement !== undefined) { hash = (hash + Math.imul(K_TEXT_EL ^ hashStructuredValue(m.textElement, this.values), 0x01000193)) >>> 0; count++; }
    if (m.coding !== undefined) { hash = (hash + Math.imul(K_CODING ^ this.hashFhirCoding(m.coding), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    return result;
  }

  private hashRouteFeature(r: HpsgRouteFeature): number {
    let hash = (0x6a09e667 + Math.imul(K_CODE ^ hashStr(r.code), 0x01000193)) >>> 0;
    let count = 1;
    if (r.ambiguousAnchor !== undefined) { hash = (hash + Math.imul(K_AMBIGUOUS_ANCHOR ^ hashStr(r.ambiguousAnchor), 0x01000193)) >>> 0; count++; }
    if (r.sourceRange !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGE ^ hashRange(r.sourceRange), 0x01000193)) >>> 0; count++; }
    if (r.sourceRanges !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGES ^ this.hashList(r.sourceRanges, hashRange), 0x01000193)) >>> 0; count++; }
    if (r.productFormKey !== undefined) { hash = (hash + Math.imul(K_PROD_FORM_KEY ^ hashStr(r.productFormKey), 0x01000193)) >>> 0; count++; }
    if (r.attachmentClass !== undefined) { hash = (hash + Math.imul(K_ATTACH_CLASS ^ hashStr(r.attachmentClass), 0x01000193)) >>> 0; count++; }
    if (r.text !== undefined) { hash = (hash + Math.imul(K_TEXT ^ hashStr(r.text), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashDoseFeature(d: HpsgDoseFeature): number {
    const cached = this.values.get(d);
    if (cached !== undefined) return cached;
    let hash = 0x6a09e667, count = 0;
    if (d.allocation !== undefined) { hash = (hash + Math.imul(K_ALLOCATION ^ hashStr(d.allocation), 0x01000193)) >>> 0; count++; }
    if (d.defaulted !== undefined) { hash = (hash + Math.imul(K_DEFAULTED ^ hashBool(d.defaulted), 0x01000193)) >>> 0; count++; }
    if (d.defaultedUnit !== undefined) { hash = (hash + Math.imul(K_DEFAULTED_UNIT ^ hashStr(d.defaultedUnit), 0x01000193)) >>> 0; count++; }
    if (d.actionBinding !== undefined) {
      const ab = d.actionBinding;
      let ah = (0x6a09e667 + Math.imul(K_FRAME ^ this.hashAdviceFrame(ab.frame), 0x01000193) +
        Math.imul(K_ARGUMENT ^ this.hashAdviceArgument(ab.argument), 0x01000193)) >>> 0;
      let ac = 2;
      if (ab.nominal !== undefined) { ah = (ah + Math.imul(K_NOMINAL ^ this.hashAdviceArgument(ab.nominal), 0x01000193)) >>> 0; ac++; }
      if (ab.preparation !== undefined) { ah = (ah + Math.imul(K_PREPARATION ^ hashStr(ab.preparation), 0x01000193)) >>> 0; ac++; }
      if (ab.administration !== undefined) { ah = (ah + Math.imul(K_ADMINISTRATION ^ this.hashAdviceFrame(ab.administration), 0x01000193)) >>> 0; ac++; }
      hash = (hash + Math.imul(K_ACTION_BINDING ^ (Math.imul(ah ^ ac, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (d.attachmentClass !== undefined) { hash = (hash + Math.imul(K_ATTACH_CLASS ^ hashStr(d.attachmentClass), 0x01000193)) >>> 0; count++; }
    if (d.value !== undefined) { hash = (hash + Math.imul(K_VALUE ^ hashNumber(d.value), 0x01000193)) >>> 0; count++; }
    if (d.range !== undefined) { hash = (hash + Math.imul(K_RANGE ^ hashDoseRange(d.range), 0x01000193)) >>> 0; count++; }
    if (d.unit !== undefined) { hash = (hash + Math.imul(K_UNIT ^ hashStr(d.unit), 0x01000193)) >>> 0; count++; }
    if (d.comparator !== undefined) { hash = (hash + Math.imul(K_COMPARATOR ^ hashStr(d.comparator), 0x01000193)) >>> 0; count++; }
    if (d.clinicalQuantity !== undefined) { hash = (hash + Math.imul(K_CLIN_QTY ^ hashStructuredValue(d.clinicalQuantity, this.values), 0x01000193)) >>> 0; count++; }
    if (d.occurrenceMaximum) { hash = (hash + Math.imul(K_OCCURRENCE_MAXIMUM ^ hashBool(true), 0x01000193)) >>> 0; count++; }
    if (d.unresolvedAmount) { hash = (hash + Math.imul(K_UNRESOLVED_AMOUNT ^ hashStr(d.unresolvedAmount), 0x01000193)) >>> 0; count++; }
    if (d.divisionCount !== undefined) { hash = (hash + Math.imul(K_DIV_COUNT ^ hashNumber(d.divisionCount), 0x01000193)) >>> 0; count++; }
    if (d.divisionInstruction !== undefined) { hash = (hash + Math.imul(K_DIV_INST ^ this.hashInstructionExpr(d.divisionInstruction), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(d, result);
    return result;
  }

  private hashScheduleFeature(s: HpsgScheduleFeature): number {
    const cached = this.values.get(s);
    if (cached !== undefined) return cached;
    let hash = 0x6a09e667, count = 0;
    if (s.eventAlternatives !== undefined) { hash = (hash + Math.imul(K_EVENT_ALTS ^ hashStructuredValue(s.eventAlternatives, this.values), 0x01000193)) >>> 0; count++; }
    if (s.cycleDayConstraint !== undefined) { hash = (hash + Math.imul(K_CYCLE_DAY ^ hashStructuredValue(s.cycleDayConstraint, this.values), 0x01000193)) >>> 0; count++; }
    if (s.repeatCycle !== undefined) { hash = (hash + Math.imul(K_REPEAT_CYCLE ^ hashStructuredValue(s.repeatCycle, this.values), 0x01000193)) >>> 0; count++; }
    if (s.repeatCount !== undefined) { hash = (hash + Math.imul(K_REPEAT_COUNT ^ hashNumber(s.repeatCount), 0x01000193)) >>> 0; count++; }
    if (s.unresolvedClock !== undefined) { hash = (hash + Math.imul(K_UNRESOLVED_CLOCK ^ hashRange(s.unresolvedClock), 0x01000193)) >>> 0; count++; }
    if (s.unresolvedPhaseStart !== undefined) { hash = (hash + Math.imul(K_UNRESOLVED_PHASE_START ^ hashRange(s.unresolvedPhaseStart), 0x01000193)) >>> 0; count++; }
    if (s.unresolvedCalendar !== undefined) { hash = (hash + Math.imul(K_UNRESOLVED_CALENDAR ^ hashRange(s.unresolvedCalendar), 0x01000193)) >>> 0; count++; }
    if (s.clockWindow !== undefined) {
      const cw = s.clockWindow;
      const cwh = Math.imul(((0x6a09e667 + Math.imul(K_START ^ hashStr(cw.start), 0x01000193) +
        Math.imul(K_END ^ hashStr(cw.end), 0x01000193) + Math.imul(K_END_INCL ^ hashBool(cw.endInclusive), 0x01000193)) >>> 0) ^ 3, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_CLOCK_WINDOW ^ cwh, 0x01000193)) >>> 0; count++;
    }
    if (s.weekdayOrdinal !== undefined) { hash = (hash + Math.imul(K_WEEKDAY_ORD ^ hashInt(s.weekdayOrdinal), 0x01000193)) >>> 0; count++; }
    if (s.timingReference !== undefined) { hash = (hash + Math.imul(K_TIMING_REF ^ hashStr(s.timingReference), 0x01000193)) >>> 0; count++; }
    if (s.treatmentStartOffsetDays !== undefined) { hash = (hash + Math.imul(K_TREAT_OFFSET ^ hashNumber(s.treatmentStartOffsetDays), 0x01000193)) >>> 0; count++; }
    if (s.phaseStartReference !== undefined) { hash = (hash + Math.imul(K_PHASE_START_REF ^ hashStr(s.phaseStartReference), 0x01000193)) >>> 0; count++; }
    if (s.attachmentClass !== undefined) { hash = (hash + Math.imul(K_ATTACH_CLASS ^ hashStr(s.attachmentClass), 0x01000193)) >>> 0; count++; }
    if (s.sourceRanges !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGES ^ this.hashList(s.sourceRanges, hashRange), 0x01000193)) >>> 0; count++; }
    if (s.timingCode !== undefined) { hash = (hash + Math.imul(K_TIMING_CODE ^ hashStr(s.timingCode), 0x01000193)) >>> 0; count++; }
    if (s.count !== undefined) { hash = (hash + Math.imul(K_COUNT ^ hashNumber(s.count), 0x01000193)) >>> 0; count++; }
    if (s.countMax !== undefined) { hash = (hash + Math.imul(K_COUNT_MAX ^ hashNumber(s.countMax), 0x01000193)) >>> 0; count++; }
    if (s.duration !== undefined) { hash = (hash + Math.imul(K_DURATION ^ hashNumber(s.duration), 0x01000193)) >>> 0; count++; }
    if (s.durationMax !== undefined) { hash = (hash + Math.imul(K_DURATION_MAX ^ hashNumber(s.durationMax), 0x01000193)) >>> 0; count++; }
    if (s.durationUnit !== undefined) { hash = (hash + Math.imul(K_DURATION_UNIT ^ hashStr(s.durationUnit), 0x01000193)) >>> 0; count++; }
    if (s.durationMaxUnit !== undefined) { hash = (hash + Math.imul(K_DURATION_MAX_UNIT ^ hashStr(s.durationMaxUnit), 0x01000193)) >>> 0; count++; }
    if (s.durationComparator !== undefined) { hash = (hash + Math.imul(K_DURATION_COMP ^ hashStr(s.durationComparator), 0x01000193)) >>> 0; count++; }
    if (s.administrationDuration !== undefined) { hash = (hash + Math.imul(K_ADMIN_DUR ^ hashNumber(s.administrationDuration), 0x01000193)) >>> 0; count++; }
    if (s.administrationDurationMax !== undefined) { hash = (hash + Math.imul(K_ADMIN_DUR_MAX ^ hashNumber(s.administrationDurationMax), 0x01000193)) >>> 0; count++; }
    if (s.administrationDurationComparator !== undefined) { hash = (hash + Math.imul(K_ADMIN_DUR_COMP ^ hashStr(s.administrationDurationComparator), 0x01000193)) >>> 0; count++; }
    if (s.administrationDurationRange !== undefined) { hash = (hash + Math.imul(K_ADMIN_DUR_RANGE ^ hashStructuredValue(s.administrationDurationRange, this.values), 0x01000193)) >>> 0; count++; }
    if (s.administrationDurationUnit !== undefined) { hash = (hash + Math.imul(K_ADMIN_DUR_UNIT ^ hashStr(s.administrationDurationUnit), 0x01000193)) >>> 0; count++; }
    if (s.administrationOffsetMinutes !== undefined) { hash = (hash + Math.imul(K_ADMIN_OFFSET_MIN ^ hashNumber(s.administrationOffsetMinutes), 0x01000193)) >>> 0; count++; }
    if (s.relativeAdministrationInterval !== undefined) {
      const ri = s.relativeAdministrationInterval;
      const rih = Math.imul(((0x6a09e667 + Math.imul(K_VALUE ^ hashNumber(ri.value), 0x01000193) +
        Math.imul(K_UNIT ^ hashStr(ri.unit), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_REL_ADMIN_INT ^ rih, 0x01000193)) >>> 0; count++;
    }
    if (s.boundsStart !== undefined) { hash = (hash + Math.imul(K_BOUNDS_START ^ hashStr(s.boundsStart), 0x01000193)) >>> 0; count++; }
    if (s.openEndedStart !== undefined) { hash = (hash + Math.imul(K_OPEN_ENDED_START ^ hashBool(s.openEndedStart), 0x01000193)) >>> 0; count++; }
    if (s.boundsEnd !== undefined) { hash = (hash + Math.imul(K_BOUNDS_END ^ hashStr(s.boundsEnd), 0x01000193)) >>> 0; count++; }
    if (s.frequency !== undefined) { hash = (hash + Math.imul(K_FREQUENCY ^ hashNumber(s.frequency), 0x01000193)) >>> 0; count++; }
    if (s.frequencyWithinDay !== undefined) { hash = (hash + Math.imul(K_FREQ_WITHIN_DAY ^ hashBool(s.frequencyWithinDay), 0x01000193)) >>> 0; count++; }
    if (s.frequencyMax !== undefined) { hash = (hash + Math.imul(K_FREQUENCY_MAX ^ hashNumber(s.frequencyMax), 0x01000193)) >>> 0; count++; }
    if (s.period !== undefined) { hash = (hash + Math.imul(K_PERIOD ^ hashNumber(s.period), 0x01000193)) >>> 0; count++; }
    if (s.periodMax !== undefined) { hash = (hash + Math.imul(K_PERIOD_MAX ^ hashNumber(s.periodMax), 0x01000193)) >>> 0; count++; }
    if (s.periodUnit !== undefined) { hash = (hash + Math.imul(K_PERIOD_UNIT ^ hashStr(s.periodUnit), 0x01000193)) >>> 0; count++; }
    if (s.offset !== undefined) { hash = (hash + Math.imul(K_OFFSET ^ hashNumber(s.offset), 0x01000193)) >>> 0; count++; }
    if (s.offsetMin !== undefined) { hash = (hash + Math.imul(K_OFFSET_MIN ^ hashNumber(s.offsetMin), 0x01000193)) >>> 0; count++; }
    if (s.offsetMax !== undefined) { hash = (hash + Math.imul(K_OFFSET_MAX ^ hashNumber(s.offsetMax), 0x01000193)) >>> 0; count++; }
    if (s.when !== undefined) { hash = (hash + Math.imul(K_WHEN ^ hashStringList(s.when), 0x01000193)) >>> 0; count++; }
    if (s.dayOfWeek !== undefined) { hash = (hash + Math.imul(K_DAY_OF_WEEK ^ hashStringList(s.dayOfWeek), 0x01000193)) >>> 0; count++; }
    if (s.dayOfMonth !== undefined) { hash = (hash + Math.imul(K_DAY_OF_MONTH ^ hashNumberList(s.dayOfMonth), 0x01000193)) >>> 0; count++; }
    if (s.timeOfDay !== undefined) { hash = (hash + Math.imul(K_TIME_OF_DAY ^ hashStringList(s.timeOfDay), 0x01000193)) >>> 0; count++; }
    if (s.calendarEvents !== undefined) { hash = (hash + Math.imul(K_CAL_EVENTS ^ hashStructuredValue(s.calendarEvents, this.values), 0x01000193)) >>> 0; count++; }
    if (s.activityTiming !== undefined) { hash = (hash + Math.imul(K_ACT_TIMING ^ hashStructuredValue(s.activityTiming, this.values), 0x01000193)) >>> 0; count++; }
    if (s.eventWindow !== undefined) {
      const ew = s.eventWindow;
      const ewh = Math.imul(((0x6a09e667 + Math.imul(K_START ^ hashStr(ew.start), 0x01000193) +
        Math.imul(K_END ^ hashStr(ew.end), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_EVENT_WINDOW ^ ewh, 0x01000193)) >>> 0; count++;
    }
    if (s.occurrenceCap !== undefined) { hash = (hash + Math.imul(K_OCC_CAP ^ hashStructuredValue(s.occurrenceCap, this.values), 0x01000193)) >>> 0; count++; }
    if (s.maxDosePerPeriod !== undefined) { hash = (hash + Math.imul(K_MAX_DOSE_PER_PERIOD ^ hashStructuredValue(s.maxDosePerPeriod, this.values), 0x01000193)) >>> 0; count++; }
    if (s.maxDosePerAdministration !== undefined) { hash = (hash + Math.imul(K_MAX_DOSE_PER_ADMIN ^ hashStructuredValue(s.maxDosePerAdministration, this.values), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(s, result);
    return result;
  }

  private hashSiteTargetFields(s: HpsgAdministrationTargetFeature): [number, number] {
    let hash = 0x6a09e667, count = 0;
    if (s.routeHint !== undefined) { hash = (hash + Math.imul(K_ROUTE_HINT ^ hashStr(s.routeHint), 0x01000193)) >>> 0; count++; }
    if (s.distributive !== undefined) { hash = (hash + Math.imul(K_DISTRIBUTIVE ^ hashBool(s.distributive), 0x01000193)) >>> 0; count++; }
    if (s.treatmentLocus !== undefined) { hash = (hash + Math.imul(K_TREAT_LOCUS ^ hashBool(s.treatmentLocus), 0x01000193)) >>> 0; count++; }
    if (s.attachmentClass !== undefined) { hash = (hash + Math.imul(K_ATTACH_CLASS ^ hashStr(s.attachmentClass), 0x01000193)) >>> 0; count++; }
    if (s.text !== undefined) { hash = (hash + Math.imul(K_TEXT ^ hashStr(s.text), 0x01000193)) >>> 0; count++; }
    if (s.i18n !== undefined) { hash = (hash + Math.imul(K_I18N ^ hashStringRecord(s.i18n), 0x01000193)) >>> 0; count++; }
    if (s.nominalWording !== undefined) { hash = (hash + Math.imul(K_NOMINAL_WORDING ^ hashStructuredValue(s.nominalWording, this.values), 0x01000193)) >>> 0; count++; }
    if (s.source !== undefined) { hash = (hash + Math.imul(K_SOURCE ^ hashStr(s.source), 0x01000193)) >>> 0; count++; }
    if (s.coding !== undefined) { hash = (hash + Math.imul(K_CODING ^ this.hashFhirCoding(s.coding), 0x01000193)) >>> 0; count++; }
    if (s.spatialRelation !== undefined) { hash = (hash + Math.imul(K_SPATIAL_REL ^ hashStructuredValue(s.spatialRelation, this.values), 0x01000193)) >>> 0; count++; }
    if (s.restrictions !== undefined) { hash = (hash + Math.imul(K_RESTRICTIONS ^ hashStructuredValue(s.restrictions, this.values), 0x01000193)) >>> 0; count++; }
    if (s.lookupRequest !== undefined) { hash = (hash + Math.imul(K_LOOKUP_REQ ^ hashStructuredValue(s.lookupRequest, this.values), 0x01000193)) >>> 0; count++; }
    if (s.administrationTargetCount !== undefined) { hash = (hash + Math.imul(K_ADMIN_TARGET_COUNT ^ hashNumber(s.administrationTargetCount), 0x01000193)) >>> 0; count++; }
    if (s.range !== undefined) { hash = (hash + Math.imul(K_RANGE ^ hashRange(s.range), 0x01000193)) >>> 0; count++; }
    return [hash, count];
  }

  private hashSiteFeature(s: HpsgSiteFeature): number {
    const cached = this.values.get(s);
    if (cached !== undefined) return cached;
    let [hash, count] = this.hashSiteTargetFields(s);
    if (s.nominalRange !== undefined) { hash = (hash + Math.imul(K_NOMINAL_RANGE ^ hashRange(s.nominalRange), 0x01000193)) >>> 0; count++; }
    if (s.lateralComplement !== undefined) { hash = (hash + Math.imul(K_LAT_COMP ^ hashStr(s.lateralComplement), 0x01000193)) >>> 0; count++; }
    if (s.lateralComplementRequired !== undefined) { hash = (hash + Math.imul(K_LAT_COMP_REQ ^ hashBool(s.lateralComplementRequired), 0x01000193)) >>> 0; count++; }
    if (s.locativeGovernor !== undefined) { hash = (hash + Math.imul(K_LOC_GOV ^ hashStr(s.locativeGovernor), 0x01000193)) >>> 0; count++; }
    if (s.destination !== undefined) { hash = (hash + Math.imul(K_DESTINATION_ARG ^ this.hashAdviceArgument(s.destination), 0x01000193)) >>> 0; count++; }
    if (s.locationOnly !== undefined) { hash = (hash + Math.imul(K_LOC_ONLY ^ hashBool(s.locationOnly), 0x01000193)) >>> 0; count++; }
    if (s.actionOwner !== undefined) { hash = (hash + Math.imul(K_ACTION_OWNER ^ this.hashAdviceFrame(s.actionOwner), 0x01000193)) >>> 0; count++; }
    if (s.administrationOwner !== undefined) { hash = (hash + Math.imul(K_ADMIN_OWNER ^ this.hashAdviceFrame(s.administrationOwner), 0x01000193)) >>> 0; count++; }
    if (s.preparationHeads !== undefined) { hash = (hash + Math.imul(K_PREP_HEADS ^ this.hashAdviceFrameList(s.preparationHeads), 0x01000193)) >>> 0; count++; }
    if (s.coordination !== undefined) {
      const c = s.coordination;
      let th = 0x517cc1b7;
      for (let i = 0; i < c.targets.length; i++) {
        const [tHash, tCount] = this.hashSiteTargetFields(c.targets[i]);
        th = appendArrayHash(th, (Math.imul(tHash ^ tCount, 0x01000193) >>> 0));
      }
      th = Math.imul(th ^ c.targets.length, 0x01000193) >>> 0;
      const selected = c.selectedTargetIndex;
      const ch = Math.imul(((0x6a09e667 +
        Math.imul(K_COORDINATION ^ hashStr(c.coordination), 0x01000193) +
        Math.imul(K_SOURCE_TEXT ^ hashStr(c.sourceText), 0x01000193) +
        Math.imul(K_RANGE ^ hashRange(c.range), 0x01000193) +
        Math.imul(K_TARGETS ^ th, 0x01000193) +
        (c.wording ? Math.imul(hashKey("siteCoordinationWording") ^ hashStructuredValue(c.wording, this.values), 0x01000193) : 0) +
        (selected === undefined ? 0 : Math.imul(hashKey("siteCoordinationSelectedTarget") ^ hashNumber(selected), 0x01000193))) >>> 0) ^
        (4 + Number(c.wording !== undefined) + Number(selected !== undefined)), 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_COORDINATION ^ ch, 0x01000193)) >>> 0; count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(s, result);
    return result;
  }

  private hashDurationList(list: readonly HpsgDurationComplement[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cache = this.durationLists ??= new WeakMap();
    const prior = cache.get(list);
    if (prior !== undefined) return prior;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      let dh = (0x6a09e667 + Math.imul(K_KIND ^ hashStr(d.kind), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(d.sourceRange), 0x01000193)) >>> 0;
      let cnt = 2;
      if (d.selectedScope !== undefined) { dh = (dh + Math.imul(K_SELECTED_SCOPE ^ hashStr(d.selectedScope), 0x01000193)) >>> 0; cnt++; }
      if (d.introducer !== undefined) { dh = (dh + Math.imul(K_INTRODUCER ^ hashStr(d.introducer), 0x01000193)) >>> 0; cnt++; }
      if (d.relation !== undefined) { dh = (dh + Math.imul(K_RELATION ^ hashStr(d.relation), 0x01000193)) >>> 0; cnt++; }
      if (d.pairedRange !== undefined) { dh = (dh + Math.imul(K_PAIRED_RANGE ^ hashBool(d.pairedRange), 0x01000193)) >>> 0; cnt++; }
      if (d.treatmentOrigin !== undefined) { dh = (dh + Math.imul(K_TREATMENT_ORIGIN ^ hashBool(d.treatmentOrigin), 0x01000193)) >>> 0; cnt++; }
      if (d.followsCourse !== undefined) { dh = (dh + Math.imul(K_FOLLOWS_COURSE ^ hashBool(d.followsCourse), 0x01000193)) >>> 0; cnt++; }
      if (d.timingReference !== undefined) { dh = (dh + Math.imul(K_TIMING_REF ^ hashStr(d.timingReference), 0x01000193)) >>> 0; cnt++; }
      if (d.phaseOrigin !== undefined) { dh = (dh + Math.imul(K_PHASE_ORIGIN ^ hashStr(d.phaseOrigin), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(dh ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    cache.set(list, result);
    return result;
  }

  private hashClockList(list: readonly HpsgClockDaughter[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      let ch = (0x6a09e667 + Math.imul(K_SOURCE_RANGE ^ hashRange(c.sourceRange), 0x01000193) +
        Math.imul(K_VALUES ^ hashStringList(c.values), 0x01000193)) >>> 0;
      let cnt = 2;
      if (c.arguments !== undefined) { ch = (ch + Math.imul(K_ARGUMENTS ^ this.hashAdviceArgumentList(c.arguments), 0x01000193)) >>> 0; cnt++; }
      if (c.relation !== undefined) { ch = (ch + Math.imul(K_RELATION ^ hashStr(c.relation), 0x01000193)) >>> 0; cnt++; }
      if (c.owner !== undefined) { ch = (ch + Math.imul(K_OWNER ^ this.hashAdviceFrame(c.owner), 0x01000193)) >>> 0; cnt++; }
      if (c.selectedScope !== undefined) { ch = (ch + Math.imul(K_SELECTED_SCOPE ^ hashStr(c.selectedScope), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(ch ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashScheduleConstraintList(list: readonly HpsgScheduleConstraintDaughter[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      let ch = (0x6a09e667 + Math.imul(K_SOURCE_RANGE ^ hashRange(c.sourceRange), 0x01000193) +
        Math.imul(K_VALUE ^ this.hashScheduleFeature(c.value), 0x01000193)) >>> 0;
      let cnt = 2;
      if (c.occurrenceScope !== undefined) { ch = (ch + Math.imul(K_OCCURRENCE_SCOPE ^ hashStr(c.occurrenceScope), 0x01000193)) >>> 0; cnt++; }
      if (c.argument !== undefined) { ch = (ch + Math.imul(K_ARGUMENT ^ this.hashAdviceArgument(c.argument), 0x01000193)) >>> 0; cnt++; }
      if (c.owner !== undefined) { ch = (ch + Math.imul(K_OWNER ^ this.hashAdviceFrame(c.owner), 0x01000193)) >>> 0; cnt++; }
      if (c.selectedScope !== undefined) { ch = (ch + Math.imul(K_SELECTED_SCOPE ^ hashStr(c.selectedScope), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(ch ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashEventAnchorList(list: readonly HpsgEventAnchor[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      let ah = (0x6a09e667 + Math.imul(K_EVENT ^ hashStr(a.event), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(a.sourceRange), 0x01000193)) >>> 0;
      let cnt = 2;
      if (a.owner !== undefined) { ah = (ah + Math.imul(K_OWNER ^ this.hashAdviceFrame(a.owner), 0x01000193)) >>> 0; cnt++; }
      if (a.lexicalArgument !== undefined) { ah = (ah + Math.imul(K_LEXICAL_ARGUMENT ^ this.hashAdviceArgument(a.lexicalArgument), 0x01000193)) >>> 0; cnt++; }
      if (a.selectedScope !== undefined) { ah = (ah + Math.imul(K_SELECTED_SCOPE ^ hashStr(a.selectedScope), 0x01000193)) >>> 0; cnt++; }
      if (a.phraseRange !== undefined) { ah = (ah + Math.imul(K_PHRASE_RANGE ^ hashRange(a.phraseRange), 0x01000193)) >>> 0; cnt++; }
      if (a.onset !== undefined) { ah = (ah + Math.imul(K_ONSET ^ hashBool(a.onset), 0x01000193)) >>> 0; cnt++; }
      if (a.bare !== undefined) { ah = (ah + Math.imul(K_BARE ^ hashBool(a.bare), 0x01000193)) >>> 0; cnt++; }
      if (a.relation !== undefined) { ah = (ah + Math.imul(K_RELATION ^ hashStr(a.relation), 0x01000193)) >>> 0; cnt++; }
      if (a.nominalEvent !== undefined) { ah = (ah + Math.imul(K_NOMINAL_EVENT ^ hashStr(a.nominalEvent), 0x01000193)) >>> 0; cnt++; }
      if (a.nominalEllipsis !== undefined) { ah = (ah + Math.imul(K_NOMINAL_ELLIPSIS ^ hashStructuredValue(a.nominalEllipsis, this.values), 0x01000193)) >>> 0; cnt++; }
      if (a.administration !== undefined) {
        let adm = (0x6a09e667 + Math.imul(K_HEAD ^ hashRange(a.administration.head), 0x01000193)) >>> 0;
        let ac = 1;
        if (a.administration.refines !== undefined) { adm = (adm + Math.imul(K_REFINES ^ hashRange(a.administration.refines), 0x01000193)) >>> 0; ac++; }
        ah = (ah + Math.imul(K_ADMINISTRATION ^ (Math.imul(adm ^ ac, 0x01000193) >>> 0), 0x01000193)) >>> 0; cnt++;
      }
      hash = appendArrayHash(hash, (Math.imul(ah ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashEventNominal(n: HpsgEventNominal): number {
    const cached = this.values.get(n);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(K_START ^ hashInt(n.start), 0x01000193) +
      Math.imul(K_END ^ hashInt(n.end), 0x01000193) +
      Math.imul(K_KIND ^ hashStr(n.kind), 0x01000193) +
      Math.imul(K_LEAD ^ hashStr(n.lead), 0x01000193) +
      Math.imul(K_SPECIFICITY ^ hashNumber(n.specificity), 0x01000193)) >>> 0;
    let count = 5;
    if (n.event !== undefined) { hash = (hash + Math.imul(K_EVENT ^ hashStructuredValue(n.event, this.values), 0x01000193)) >>> 0; count++; }
    if (n.modifiedMealState !== undefined) { hash = (hash + Math.imul(K_MODIFIED_MEAL_STATE ^ hashBool(n.modifiedMealState), 0x01000193)) >>> 0; count++; }
    if (n.qualifiedEventHead !== undefined) { hash = (hash + Math.imul(K_QUALIFIED_EVENT_HEAD ^ hashBool(n.qualifiedEventHead), 0x01000193)) >>> 0; count++; }
    if (n.lexicalPosition !== undefined) { hash = (hash + Math.imul(K_LEXICAL_POSITION ^ hashBool(n.lexicalPosition), 0x01000193)) >>> 0; count++; }
    if (n.eventPhase !== undefined) { hash = (hash + Math.imul(K_EVENT_PHASE ^ hashStr(n.eventPhase), 0x01000193)) >>> 0; count++; }
    if (n.argument !== undefined) { hash = (hash + Math.imul(K_ARGUMENT ^ this.hashAdviceArgument(n.argument), 0x01000193)) >>> 0; count++; }
    if (n.temporalActivity !== undefined) {
      const ta = n.temporalActivity;
      let th = (0x6a09e667 + Math.imul(K_TEXT ^ hashStr(ta.text), 0x01000193)) >>> 0;
      let tc = 1;
      if (ta.i18n !== undefined) { th = (th + Math.imul(K_I18N ^ hashStringRecord(ta.i18n), 0x01000193)) >>> 0; tc++; }
      if (ta.coding !== undefined) { th = (th + Math.imul(K_CODING ^ this.hashFhirCoding(ta.coding), 0x01000193)) >>> 0; tc++; }
      hash = (hash + Math.imul(K_TEMP_ACT ^ (Math.imul(th ^ tc, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (n.adjuncts !== undefined) { hash = (hash + Math.imul(K_ADJUNCTS ^ this.hashEventComplementList(n.adjuncts), 0x01000193)) >>> 0; count++; }
    if (n.locations !== undefined) {
      let lh = 0x517cc1b7;
      for (let i = 0; i < n.locations.length; i++) {
        const loc = n.locations[i];
        const eh = Math.imul(((0x6a09e667 + Math.imul(K_SITE ^ this.hashSiteFeature(loc.site), 0x01000193) +
          Math.imul(K_SOURCE ^ hashRange(loc.source), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
        lh = appendArrayHash(lh, eh);
      }
      hash = (hash + Math.imul(K_LOCATIONS ^ (Math.imul(lh ^ n.locations.length, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (n.action !== undefined) { hash = (hash + Math.imul(K_ACTION ^ this.hashAdviceFrame(n.action), 0x01000193)) >>> 0; count++; }
    if (n.actionSynsem !== undefined) { hash = (hash + Math.imul(K_ACTION_SYNSEM ^ this.hashFullSynsem(n.actionSynsem), 0x01000193)) >>> 0; count++; }
    if (n.siteValence !== undefined) { hash = (hash + Math.imul(K_SITE_VALENCE ^ hashStr(n.siteValence), 0x01000193)) >>> 0; count++; }
    if (n.administrationRange !== undefined) { hash = (hash + Math.imul(K_ADMINISTRATION_RANGE ^ hashRange(n.administrationRange), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(n, result);
    return result;
  }

  private hashEventComplementList(list: readonly HpsgEventComplement[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      let ch = this.values.get(c);
      if (ch === undefined) {
        let h = (0x6a09e667 +
          Math.imul(K_START ^ hashInt(c.start), 0x01000193) +
          Math.imul(K_END ^ hashInt(c.end), 0x01000193) +
          Math.imul(K_NOMINAL ^ this.hashEventNominal(c.nominal), 0x01000193) +
          Math.imul(K_CONNECTOR ^ hashStr(c.connector), 0x01000193)) >>> 0;
        let cnt = 4;
        if (c.relation !== undefined) { h = (h + Math.imul(K_RELATION ^ hashStr(c.relation), 0x01000193)) >>> 0; cnt++; }
        if (c.quantity !== undefined) { h = (h + Math.imul(K_QUANTITY ^ hashStructuredValue(c.quantity, this.values), 0x01000193)) >>> 0; cnt++; }
        if (c.recurring !== undefined) { h = (h + Math.imul(K_RECURRING ^ (c.recurring === true ? hashBool(true) : hashStr(c.recurring)), 0x01000193)) >>> 0; cnt++; }
        if (c.cadence !== undefined) { h = (h + Math.imul(K_CADENCE ^ hashStructuredValue(c.cadence, this.values), 0x01000193)) >>> 0; cnt++; }
        if (c.unresolved !== undefined) { h = (h + Math.imul(K_UNRESOLVED ^ hashBool(c.unresolved), 0x01000193)) >>> 0; cnt++; }
        if (c.nominalRelation !== undefined) { h = (h + Math.imul(K_NOMINAL_REL ^ hashStr(c.nominalRelation), 0x01000193)) >>> 0; cnt++; }
        if (c.argumentRelation !== undefined) { h = (h + Math.imul(K_ARG_REL ^ hashStr(c.argumentRelation), 0x01000193)) >>> 0; cnt++; }
        if (c.bare !== undefined) { h = (h + Math.imul(K_BARE ^ hashBool(c.bare), 0x01000193)) >>> 0; cnt++; }
        if (c.immediateSource !== undefined) { h = (h + Math.imul(K_IMMEDIATE_SRC ^ hashRange(c.immediateSource), 0x01000193)) >>> 0; cnt++; }
        if (c.timing !== undefined) { h = (h + Math.imul(K_TIMING ^ hashStr(c.timing), 0x01000193)) >>> 0; cnt++; }
        if (c.positionBoundary) { h = (h + Math.imul(K_POSITION_BOUNDARY ^ hashBool(true), 0x01000193)) >>> 0; cnt++; }
        ch = Math.imul(h ^ cnt, 0x01000193) >>> 0;
        this.values.set(c, ch);
      }
      hash = appendArrayHash(hash, ch);
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashInstructionAmountList(list: readonly HpsgInstructionAmount[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      let ah = (0x6a09e667 + Math.imul(K_DOSE ^ this.hashDoseFeature(a.dose), 0x01000193)) >>> 0;
      let cnt = 1;
      if (a.method !== undefined) { ah = (ah + Math.imul(K_METHOD ^ this.hashMethodFeature(a.method), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(ah ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashWithholdingList(list: readonly HpsgInstructionWithholdingDaughter[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.values.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      let wh = (0x6a09e667 + Math.imul(K_FRAME ^ this.hashAdviceFrame(w.frame), 0x01000193) +
        Math.imul(K_TARGET ^ hashStructuredValue(w.target, this.values), 0x01000193)) >>> 0;
      let cnt = 2;
      if (w.calendarAdviceOnly !== undefined) { wh = (wh + Math.imul(K_CAL_ADVICE_ONLY ^ hashBool(w.calendarAdviceOnly), 0x01000193)) >>> 0; cnt++; }
      if (w.adviceOnly !== undefined) { wh = (wh + Math.imul(K_ADVICE_ONLY ^ hashBool(w.adviceOnly), 0x01000193)) >>> 0; cnt++; }
      if (w.requiresNegation !== undefined) { wh = (wh + Math.imul(K_REQ_NEG ^ hashBool(w.requiresNegation), 0x01000193)) >>> 0; cnt++; }
      if (w.clockWindowRange !== undefined) { wh = (wh + Math.imul(K_CLOCK_WINDOW_RANGE ^ hashRange(w.clockWindowRange), 0x01000193)) >>> 0; cnt++; }
      if (w.targetSource !== undefined) { wh = (wh + Math.imul(K_TARGET_SOURCE ^ this.hashList(w.targetSource, hashRange), 0x01000193)) >>> 0; cnt++; }
      if (w.targetComplete !== undefined) { wh = (wh + Math.imul(K_TARGET_COMPLETE ^ hashBool(w.targetComplete), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(wh ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    this.values.set(list, result);
    return result;
  }

  private hashClinicalAdjunct(c: HpsgClinicalAdjunctFeature): number {
    const cached = this.values.get(c);
    if (cached !== undefined) return cached;
    let eh = 0x517cc1b7;
    for (let i = 0; i < c.evidence.length; i++) {
      const e = c.evidence[i];
      const item = Math.imul(((0x6a09e667 +
        Math.imul(K_RULE ^ hashStr(e.rule), 0x01000193) +
        Math.imul(K_KIND ^ hashStr(e.kind), 0x01000193) +
        Math.imul(K_RANGES ^ this.hashList(e.ranges, hashRange), 0x01000193)) >>> 0) ^ 3, 0x01000193) >>> 0;
      eh = appendArrayHash(eh, item);
    }
    eh = Math.imul(eh ^ c.evidence.length, 0x01000193) >>> 0;
    let hash = (0x6a09e667 +
      Math.imul(K_LOCAL_RANGES ^ this.hashList(c.localRanges, hashRange), 0x01000193) +
      Math.imul(K_EVIDENCE ^ eh, 0x01000193)) >>> 0;
    let count = 2;
    if (c.courseStart !== undefined) { hash = (hash + Math.imul(K_COURSE_START ^ hashStructuredValue(c.courseStart, this.values), 0x01000193)) >>> 0; count++; }
    if (c.courseEnd !== undefined) { hash = (hash + Math.imul(K_COURSE_END ^ hashStructuredValue(c.courseEnd, this.values), 0x01000193)) >>> 0; count++; }
    if (c.treatmentPause !== undefined) {
      const tp = c.treatmentPause;
      const tph = Math.imul(((0x6a09e667 + Math.imul(hashKey("durationDays") ^ hashNumber(tp.durationDays), 0x01000193) +
        Math.imul(K_RANGE ^ hashRange(tp.range), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_TREAT_PAUSE ^ tph, 0x01000193)) >>> 0; count++;
    }
    if (c.condition !== undefined) { hash = (hash + Math.imul(K_CONDITION ^ hashStructuredValue(c.condition, this.values), 0x01000193)) >>> 0; count++; }
    if (c.withholding !== undefined) {
      const w = c.withholding;
      const wh = Math.imul(((0x6a09e667 + Math.imul(K_ANTECEDENT ^ hashStructuredValue(w.antecedent, this.values), 0x01000193) +
        Math.imul(K_FRAMES ^ this.hashAdviceFrameList(w.frames), 0x01000193)) >>> 0) ^ 2, 0x01000193) >>> 0;
      hash = (hash + Math.imul(K_WITHHOLDING ^ wh, 0x01000193)) >>> 0; count++;
    }
    if (c.calendarDayCondition !== undefined) { hash = (hash + Math.imul(K_CAL_DAY_COND ^ hashStructuredValue(c.calendarDayCondition, this.values), 0x01000193)) >>> 0; count++; }
    if (c.conditionTarget !== undefined) { hash = (hash + Math.imul(K_COND_TARGET ^ hashStructuredValue(c.conditionTarget, this.values), 0x01000193)) >>> 0; count++; }
    if (c.excludedPosition !== undefined) { hash = (hash + Math.imul(K_EXCL_POSITION ^ hashStructuredValue(c.excludedPosition, this.values), 0x01000193)) >>> 0; count++; }
    if (c.excludedDates !== undefined) { hash = (hash + Math.imul(K_EXCL_DATES ^ hashStringList(c.excludedDates), 0x01000193)) >>> 0; count++; }
    if (c.excludedWeekdays !== undefined) { hash = (hash + Math.imul(K_EXCL_WEEKDAYS ^ hashStringList(c.excludedWeekdays), 0x01000193)) >>> 0; count++; }
    if (c.programBoundary !== undefined) {
      const m = c.programBoundary;
      let mh = (0x6a09e667 + Math.imul(K_KIND ^ hashStr(m.kind), 0x01000193) + Math.imul(K_SOURCE_RANGE ^ hashRange(m.sourceRange), 0x01000193)) >>> 0;
      let mc = 2;
      if (m.implicit !== undefined) { mh = (mh + Math.imul(K_IMPLICIT ^ hashBool(m.implicit), 0x01000193)) >>> 0; mc++; }
      hash = (hash + Math.imul(K_PROG_BOUNDARY ^ (Math.imul(mh ^ mc, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (c.unresolved !== undefined) { hash = (hash + Math.imul(K_UNRESOLVED ^ hashBool(c.unresolved), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(c, result);
    return result;
  }

  private hashAdminTechnique(t: HpsgAdministrationTechnique): number {
    let hash = (0x6a09e667 +
      Math.imul(K_KIND ^ hashStr(t.kind), 0x01000193) +
      Math.imul(K_HEAD ^ this.hashAdviceFrame(t.head), 0x01000193) +
      Math.imul(K_COMPLEMENT ^ this.hashAdviceFrame(t.complement), 0x01000193)) >>> 0;
    let count = 3;
    if (t.continuation !== undefined) { hash = (hash + Math.imul(K_CONTINUATION ^ this.hashAdviceFrame(t.continuation), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashCoordMarker(m: HpsgCoordinationMarkerFeature): number {
    let hash = (0x6a09e667 + Math.imul(K_COORDINATION ^ hashStr(m.coordination), 0x01000193)) >>> 0;
    let count = 1;
    if (m.sourceRange !== undefined) { hash = (hash + Math.imul(K_SOURCE_RANGE ^ hashRange(m.sourceRange), 0x01000193)) >>> 0; count++; }
    if (m.implicit !== undefined) { hash = (hash + Math.imul(K_IMPLICIT ^ hashBool(m.implicit), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashNonlocal(nonlocal: NonNullable<HpsgSynsem["nonlocal"]>): number {
    if (nonlocal.scopeRequirements === undefined) return Math.imul(0x6a09e667, 0x01000193) >>> 0;
    const hash = (0x6a09e667 + Math.imul(K_SCOPE_REQUIREMENTS ^ hashStructuredValue(nonlocal.scopeRequirements, this.values), 0x01000193)) >>> 0;
    return Math.imul(hash ^ 1, 0x01000193) >>> 0;
  }

  private hashAdviceFrame(frame: AdviceFrame): number {
    const cached = this.values.get(frame);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(K_FORCE ^ hashStr(frame.force), 0x01000193) +
      Math.imul(K_PREDICATE ^ this.hashAdvicePredicate(frame.predicate), 0x01000193) +
      Math.imul(K_ARGS ^ this.hashAdviceArgumentList(frame.args), 0x01000193) +
      Math.imul(K_SPAN ^ hashRange(frame.span), 0x01000193) +
      Math.imul(K_SOURCE_TEXT ^ hashStr(frame.sourceText), 0x01000193)) >>> 0;
    let count = 5;
    if (frame.polarity !== undefined) { hash = (hash + Math.imul(K_POLARITY ^ hashStr(frame.polarity), 0x01000193)) >>> 0; count++; }
    if (frame.authoredOccurrenceId !== undefined) { hash = (hash + Math.imul(K_AUTHORED_OCC ^ hashStr(frame.authoredOccurrenceId), 0x01000193)) >>> 0; count++; }
    if (frame.polaritySource !== undefined) { hash = (hash + Math.imul(K_POL_SOURCE ^ hashStr(frame.polaritySource), 0x01000193)) >>> 0; count++; }
    if (frame.modality !== undefined) { hash = (hash + Math.imul(K_MODALITY ^ hashStr(frame.modality), 0x01000193)) >>> 0; count++; }
    if (frame.relation !== undefined) { hash = (hash + Math.imul(K_RELATION ^ hashStr(frame.relation), 0x01000193)) >>> 0; count++; }
    if (frame.sourceRelationCoding !== undefined) { hash = (hash + Math.imul(K_SRC_REL_CODING ^ this.hashFhirCoding(frame.sourceRelationCoding), 0x01000193)) >>> 0; count++; }
    if (frame.sequenceIndex !== undefined) { hash = (hash + Math.imul(K_SEQ_INDEX ^ hashInt(frame.sequenceIndex), 0x01000193)) >>> 0; count++; }
    if (frame.origin !== undefined) { hash = (hash + Math.imul(K_ORIGIN ^ hashStr(frame.origin), 0x01000193)) >>> 0; count++; }
    if (frame.confidence !== undefined) { hash = (hash + Math.imul(K_CONFIDENCE ^ hashNumber(frame.confidence), 0x01000193)) >>> 0; count++; }
    if (frame.coding !== undefined) { hash = (hash + Math.imul(K_CODING ^ this.hashFhirCoding(frame.coding), 0x01000193)) >>> 0; count++; }
    if (frame.sourceId !== undefined) { hash = (hash + Math.imul(K_SOURCE_ID ^ hashStr(frame.sourceId), 0x01000193)) >>> 0; count++; }
    if (frame.sourceExtensions !== undefined) { hash = (hash + Math.imul(K_SOURCE_EXT ^ hashStructuredValue(frame.sourceExtensions, this.values), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(frame, result);
    return result;
  }

  private hashAdviceFrameList(list: PhaseList<AdviceFrame>): number {
    return this.hashList(list, item => this.hashAdviceFrame(item));
  }
  private hashDirective(d: HpsgInstructionDirective): number {
    const cached = this.values.get(d);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(K_FRAME ^ this.hashAdviceFrame(d.frame), 0x01000193) +
      Math.imul(K_HEAD ^ hashRange(d.head), 0x01000193)) >>> 0;
    let count = 2;
    if (d.explicit !== undefined) { hash = (hash + Math.imul(K_EXPLICIT ^ hashBool(d.explicit), 0x01000193)) >>> 0; count++; }
    if (d.dependent !== undefined) { hash = (hash + Math.imul(K_DEPENDENT ^ hashBool(d.dependent), 0x01000193)) >>> 0; count++; }
    if (d.alternativeTime) { hash = (hash + Math.imul(K_ALTERNATIVE_TIME ^ appendArrayHash(hashRange(d.alternativeTime.marker), this.hashAdviceArgument(d.alternativeTime.argument)), 0x01000193)) >>> 0; count++; }
    if (d.pendingCalendar) { hash = (hash + Math.imul(K_PENDING_CALENDAR ^ hashRange(d.pendingCalendar), 0x01000193)) >>> 0; count++; }
    if (d.pendingEvent) { hash = (hash + Math.imul(K_PENDING_EVENT ^ hashRange(d.pendingEvent), 0x01000193)) >>> 0; count++; }
    if (d.safetyScopeTarget !== undefined) { hash = (hash + Math.imul(K_DIR_SAFETY ^ hashBool(d.safetyScopeTarget), 0x01000193)) >>> 0; count++; }
    if (d.activityForm !== undefined) { hash = (hash + Math.imul(K_ACTIVITY_FORM ^ hashStr(d.activityForm), 0x01000193)) >>> 0; count++; }
    if (d.implicitComplement !== undefined) { hash = (hash + Math.imul(K_IMPLICIT_COMP ^ hashBool(d.implicitComplement), 0x01000193)) >>> 0; count++; }
    if (d.directObjectRole !== undefined) { hash = (hash + Math.imul(K_DIR_OBJ_ROLE ^ hashStr(d.directObjectRole), 0x01000193)) >>> 0; count++; }
    if (d.directObjectCategory !== undefined) { hash = (hash + Math.imul(K_DIR_OBJ_CAT ^ hashStr(d.directObjectCategory), 0x01000193)) >>> 0; count++; }
    if (d.independentRightBoundary !== undefined) {
      hash = (hash + Math.imul(K_INDEPENDENT_RIGHT_BOUNDARY ^ hashStructuredValue(d.independentRightBoundary, this.values), 0x01000193)) >>> 0;
      count++;
    }
    if (d.directDoseNominal) {
      hash = (hash + Math.imul(K_DIR_DOSE_NOMINAL ^ hashStructuredValue(d.directDoseNominal, this.values), 0x01000193)) >>> 0;
      count++;
    }
    if (d.directObjectCoordinations !== undefined) { hash = (hash + Math.imul(K_DIR_OBJ_COORDS ^ hashStructuredValue(d.directObjectCoordinations, this.values), 0x01000193)) >>> 0; count++; }
    if (d.unresolvedCoordinationTail !== undefined) { hash = (hash + Math.imul(K_UNRES_TAIL ^ hashStructuredValue(d.unresolvedCoordinationTail, this.values), 0x01000193)) >>> 0; count++; }
    if (d.possibleRepeatAmount !== undefined) {
      hash = (hash + Math.imul(K_POSSIBLE_REPEAT_AMOUNT ^ hashStructuredValue(d.possibleRepeatAmount, this.values), 0x01000193)) >>> 0;
      count++;
    }
    if (d.indicatedSite !== undefined) { hash = (hash + Math.imul(K_INDICATED_SITE ^ hashStructuredValue(d.indicatedSite, this.values), 0x01000193)) >>> 0; count++; }
    if (d.preparedMedium !== undefined) { hash = (hash + Math.imul(K_PREPARED_MEDIUM ^ hashStructuredValue(d.preparedMedium, this.values), 0x01000193)) >>> 0; count++; }
    if (d.terminalMethodManner !== undefined) { hash = (hash + Math.imul(K_METHOD_MANNER ^ hashStructuredValue(d.terminalMethodManner, this.values), 0x01000193)) >>> 0; count++; }
    if (d.prefixMethodManner !== undefined) { hash = (hash + Math.imul(K_PREFIX_METHOD_MANNER ^ hashStructuredValue(d.prefixMethodManner, this.values), 0x01000193)) >>> 0; count++; }
    if (d.accompanimentAmounts !== undefined) { hash = (hash + Math.imul(K_ACCOMP_AMOUNTS ^ hashStructuredValue(d.accompanimentAmounts, this.values), 0x01000193)) >>> 0; count++; }
    if (d.complementRelation !== undefined) { hash = (hash + Math.imul(K_COMP_REL ^ hashStr(d.complementRelation), 0x01000193)) >>> 0; count++; }
    if (d.complementSource !== undefined) { hash = (hash + Math.imul(K_COMP_SOURCE ^ hashRange(d.complementSource), 0x01000193)) >>> 0; count++; }
    if (d.requiredPolarity !== undefined) { hash = (hash + Math.imul(K_REQ_POL ^ hashStr(d.requiredPolarity), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(d, result);
    return result;
  }

  private hashDirectiveList(list: PhaseList<HpsgInstructionDirective>): number {
    return this.hashList(list, item => this.hashDirective(item));
  }
  private hashCoordination(c: HpsgInstructionCoordination): number {
    let ch = (0x6a09e667 +
      Math.imul(K_LEFT ^ this.hashAdviceFrame(c.left), 0x01000193) +
      Math.imul(K_RIGHT ^ this.hashAdviceFrame(c.right), 0x01000193) +
      Math.imul(K_COORDINATION ^ hashStr(c.coordination), 0x01000193) +
      Math.imul(K_SOURCE_RANGE ^ hashRange(c.sourceRange), 0x01000193)) >>> 0;
    let cnt = 4;
    if (c.implicit !== undefined) { ch = (ch + Math.imul(K_IMPLICIT ^ hashBool(c.implicit), 0x01000193)) >>> 0; cnt++; }
    return Math.imul(ch ^ cnt, 0x01000193) >>> 0;
  }

  private hashCoordinationList(list: PhaseList<HpsgInstructionCoordination>): number {
    return this.hashList(list, item => this.hashCoordination(item));
  }
  private hashTemporalValence(t: HpsgTemporalValence): number {
    const cached = this.values.get(t);
    if (cached !== undefined) return cached;
    let hash = 0x6a09e667, count = 0;
    if (t.constraints !== undefined) { hash = (hash + Math.imul(K_CONSTRAINTS ^ this.hashScheduleConstraintList(t.constraints), 0x01000193)) >>> 0; count++; }
    if (t.clocks !== undefined) { hash = (hash + Math.imul(K_CLOCKS ^ this.hashClockList(t.clocks), 0x01000193)) >>> 0; count++; }
    if (t.weeklySelectorFrequency !== undefined) { hash = (hash + Math.imul(K_WEEKLY_FREQ ^ hashBool(t.weeklySelectorFrequency), 0x01000193)) >>> 0; count++; }
    if (t.independentFrequency !== undefined) { hash = (hash + Math.imul(K_INDEP_FREQ ^ hashBool(t.independentFrequency), 0x01000193)) >>> 0; count++; }
    if (t.dailyFrequencyDefault !== undefined) { hash = (hash + Math.imul(K_DAILY_FREQ_DEFAULT ^ hashBool(t.dailyFrequencyDefault), 0x01000193)) >>> 0; count++; }
    if (t.independentCadence !== undefined) { hash = (hash + Math.imul(K_INDEP_CADENCE ^ hashBool(t.independentCadence), 0x01000193)) >>> 0; count++; }
    if (t.countCadences !== undefined) { hash = (hash + Math.imul(K_COUNT_CAD ^ this.hashList(t.countCadences, hashRange), 0x01000193)) >>> 0; count++; }
    if (t.coordinationRanges !== undefined) { hash = (hash + Math.imul(K_TEMPORAL_COORD ^ hashStructuredValue(t.coordinationRanges, this.values), 0x01000193)) >>> 0; count++; }
    if (t.eventAnchors !== undefined) { hash = (hash + Math.imul(K_EVENT_ANCHORS ^ this.hashEventAnchorList(t.eventAnchors), 0x01000193)) >>> 0; count++; }
    if (t.periodHeader) {
      const h = t.periodHeader;
      const key = hashRange(h.sourceRange) ^ Math.imul(hashStr(h.unit), 17) ^ Math.imul(hashNumber(h.ordinal), 31) ^ hashBool(h.openEnded);
      hash = (hash + Math.imul(K_PERIOD_HEADER ^ key, 0x01000193)) >>> 0; count++;
    }
    if (t.dayOnset !== undefined) {
      let dh = (0x6a09e667 + Math.imul(K_SOURCE_RANGE ^ hashRange(t.dayOnset.sourceRange), 0x01000193)) >>> 0;
      let dc = 1;
      if (t.dayOnset.event !== undefined) { dh = (dh + Math.imul(K_EVENT ^ hashStr(t.dayOnset.event), 0x01000193)) >>> 0; dc++; }
      hash = (hash + Math.imul(K_DAY_ONSET ^ (Math.imul(dh ^ dc, 0x01000193) >>> 0), 0x01000193)) >>> 0; count++;
    }
    if (t.durations !== undefined) { hash = (hash + Math.imul(K_DURATIONS ^ this.hashDurationList(t.durations), 0x01000193)) >>> 0; count++; }
    if (t.doseRanges !== undefined) { hash = (hash + Math.imul(K_DOSE_RANGES ^ this.hashList(t.doseRanges, hashRange), 0x01000193)) >>> 0; count++; }
    if (t.recurrenceRanges !== undefined) { hash = (hash + Math.imul(K_REC_RANGES ^ this.hashList(t.recurrenceRanges, hashRange), 0x01000193)) >>> 0; count++; }
    if (t.continuingOnset !== undefined) { hash = (hash + Math.imul(K_CONT_ONSET ^ hashBool(t.continuingOnset), 0x01000193)) >>> 0; count++; }
    if (t.singleDayOnset !== undefined) { hash = (hash + Math.imul(K_SINGLE_ONSET ^ hashBool(t.singleDayOnset), 0x01000193)) >>> 0; count++; }
    if (t.singleDayDefault !== undefined) { hash = (hash + Math.imul(K_SINGLE_DAY_DEFAULT ^ hashStr(t.singleDayDefault), 0x01000193)) >>> 0; count++; }
    if (t.independentPhaseOrigin !== undefined) { hash = (hash + Math.imul(K_INDEP_PHASE ^ hashBool(t.independentPhaseOrigin), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(t, result);
    return result;
  }

  private hashValence(value: HpsgSynsem["valence"] | IndependentActionSource | NativeProcedureSequenceSource): number {
    const native = "producing" in value ? value : undefined;
    const procedure = native && "procedure" in native ? native.procedure : undefined;
    const coordinate = native && !("procedure" in native) ? native : undefined;
    const v: HpsgSynsem["valence"] = native ? {} : value as HpsgSynsem["valence"];
    const cached = native ? undefined : this.values.get(v);
    if (cached !== undefined) return cached;
    const site = procedure ? procedure.site : coordinate ? coordinate.site : v.site;
    const actions = procedure ? procedure.actions : coordinate ? coordinate.actions : v.instructionActions;
    const directives = procedure ? procedure.directives : coordinate ? coordinate.directives : v.instructionDirectives;
    const coordinations = coordinate ? coordinate.coordinations : v.instructionCoordinations;
    const instructions = procedure ? procedure.instructions : coordinate ? coordinate.instructions : v.instructions;
    let hash = 0x6a09e667, count = 0;
    if (site !== undefined) { hash = (hash + Math.imul(K_SITE ^ this.hashSiteFeature(site), 0x01000193)) >>> 0; count++; }
    if (v.prn !== undefined) { hash = (hash + Math.imul(K_PRN ^ hashStructuredValue(v.prn, this.values), 0x01000193)) >>> 0; count++; }
    if (v.temporal !== undefined) { hash = (hash + Math.imul(K_TEMPORAL ^ this.hashTemporalValence(v.temporal), 0x01000193)) >>> 0; count++; }
    if (v.nominalArgument !== undefined) { hash = (hash + Math.imul(K_NOMINAL_ARG ^ this.hashAdviceArgument(v.nominalArgument), 0x01000193)) >>> 0; count++; }
    if (v.opaqueInstruction !== undefined) { hash = (hash + Math.imul(K_OPAQUE_INST ^ hashStructuredValue(v.opaqueInstruction, this.values), 0x01000193)) >>> 0; count++; }
    if (v.maximumBound !== undefined) { hash = (hash + Math.imul(K_MAX_BOUND ^ hashStructuredValue(v.maximumBound, this.values), 0x01000193)) >>> 0; count++; }
    if (actions !== undefined) { hash = (hash + Math.imul(K_INST_ACTIONS ^ this.hashAdviceFrameList(actions), 0x01000193)) >>> 0; count++; }
    if (directives !== undefined) { hash = (hash + Math.imul(K_INST_DIRECTIVES ^ this.hashDirectiveList(directives), 0x01000193)) >>> 0; count++; }
    if (coordinations !== undefined) { hash = (hash + Math.imul(K_INST_COORDS ^ this.hashCoordinationList(coordinations), 0x01000193)) >>> 0; count++; }
    if (v.instructionAmounts !== undefined) { hash = (hash + Math.imul(K_INST_AMOUNTS ^ this.hashInstructionAmountList(v.instructionAmounts), 0x01000193)) >>> 0; count++; }
    if (v.instructionReferences !== undefined) { hash = (hash + Math.imul(K_INST_REFS ^ hashStructuredValue(v.instructionReferences, this.values), 0x01000193)) >>> 0; count++; }
    if (v.instructionCondition !== undefined) { hash = (hash + Math.imul(K_INST_COND ^ hashStructuredValue(v.instructionCondition, this.values), 0x01000193)) >>> 0; count++; }
    if (v.instructionConditionAntecedents !== undefined) { hash = (hash + Math.imul(K_INST_COND_ANT ^ this.hashConditionAntecedentList(v.instructionConditionAntecedents), 0x01000193)) >>> 0; count++; }
    if (v.instructionWithholding !== undefined) { hash = (hash + Math.imul(K_INST_WITHHOLD ^ this.hashWithholdingList(v.instructionWithholding), 0x01000193)) >>> 0; count++; }
    if (v.instructionSupports !== undefined) { hash = (hash + Math.imul(K_INST_SUPPORTS ^ hashStructuredValue(v.instructionSupports, this.values), 0x01000193)) >>> 0; count++; }
    if (v.instructionManners !== undefined) { hash = (hash + Math.imul(K_INST_MANNERS ^ hashStructuredValue(v.instructionManners, this.values), 0x01000193)) >>> 0; count++; }
    if (v.relativeInterval !== undefined) { hash = (hash + Math.imul(K_REL_INTERVAL ^ hashStructuredValue(v.relativeInterval, this.values), 0x01000193)) >>> 0; count++; }
    if (v.instructionSiteEllipsis !== undefined) { hash = (hash + Math.imul(K_SITE_ELLIPSIS ^ hashStructuredValue(v.instructionSiteEllipsis, this.values), 0x01000193)) >>> 0; count++; }
    if (instructions !== undefined) { hash = (hash + Math.imul(K_INSTRUCTIONS ^ this.hashInstructionList(instructions), 0x01000193)) >>> 0; count++; }
    if (v.patientInstruction !== undefined) { hash = (hash + Math.imul(K_PATIENT_INST ^ hashStructuredValue(v.patientInstruction, this.values), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    if (!native && count > 0) this.values.set(v, result);
    return result;
  }

  private hashMarkerList(list: PhaseList<HpsgInstructionRelationMarker>): number {
    return this.hashList(list, m => {
      let mh = (0x6a09e667 + Math.imul(K_KIND ^ hashStr(m.kind), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(m.sourceRange), 0x01000193)) >>> 0;
      let cnt = 2;
      if (m.implicit !== undefined) { mh = (mh + Math.imul(K_IMPLICIT ^ hashBool(m.implicit), 0x01000193)) >>> 0; cnt++; }
      return Math.imul(mh ^ cnt, 0x01000193) >>> 0;
    }, this.markerLists ??= new WeakMap(), this.markerRows ??= new WeakMap());
  }

  private hashEndpoint(e: HpsgInstructionRelationEndpoint): number {
    let hash = (0x6a09e667 + Math.imul(K_SOURCE_RANGE ^ hashRange(e.sourceRange), 0x01000193)) >>> 0;
    let count = 1;
    if (e.action !== undefined) { hash = (hash + Math.imul(K_ACTION ^ this.hashAdviceFrame(e.action), 0x01000193)) >>> 0; count++; }
    if (e.administration !== undefined) { hash = (hash + Math.imul(K_ADMINISTRATION ^ hashBool(e.administration), 0x01000193)) >>> 0; count++; }
    return Math.imul(hash ^ count, 0x01000193) >>> 0;
  }

  private hashRelationList(list: PhaseList<HpsgInstructionRelation>): number {
    return this.hashList(list, r => {
      let rh = (0x6a09e667 +
        Math.imul(K_KIND ^ hashStr(r.kind), 0x01000193) +
        Math.imul(K_FROM ^ this.hashEndpoint(r.from), 0x01000193) +
        Math.imul(K_TO ^ this.hashEndpoint(r.to), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(r.sourceRange), 0x01000193)) >>> 0;
      let cnt = 4;
      if (r.implicit !== undefined) { rh = (rh + Math.imul(K_IMPLICIT ^ hashBool(r.implicit), 0x01000193)) >>> 0; cnt++; }
      return Math.imul(rh ^ cnt, 0x01000193) >>> 0;
    });
  }

  /** The existing full SYNSEM port signature includes the two fields omitted
   * from the main admission bucket. Their actual retained lists use the same
   * ordered hash as canonical arrays, without publishing either list. */
  projectedFieldsHash(relations: PhaseList<HpsgInstructionRelation> | undefined,
    markers: readonly HpsgInstructionRelationMarker[] | undefined): number {
    return (relations === undefined ? 0 : this.hashRelationList(relations)) ^
      (markers === undefined ? 0 : this.hashMarkerList(markers));
  }
  private hashEventSelection(e: HpsgEventSelection): number {
    let eh = this.values.get(e);
    if (eh === undefined) {
      let h = (0x6a09e667 +
        Math.imul(K_KIND ^ hashStr(e.kind), 0x01000193) +
        Math.imul(K_START ^ hashInt(e.start), 0x01000193) +
        Math.imul(K_END ^ hashInt(e.end), 0x01000193) +
        Math.imul(K_SOURCE ^ hashRange(e.source), 0x01000193) +
        Math.imul(K_SOURCE_TEXT ^ hashStr(e.sourceText), 0x01000193) +
        Math.imul(K_DAUGHTERS ^ this.hashEventComplementList(e.daughters), 0x01000193)) >>> 0;
      let cnt = 6;
      if (e.immediateBase !== undefined) {
        h = (h + Math.imul(K_IMMEDIATE_BASE ^ this.hashEventSelection(e.immediateBase), 0x01000193)) >>> 0; cnt++;
      }
      if (e.alternativeDaughters !== undefined) {
        let ah = 0x517cc1b7;
        for (let j = 0; j < e.alternativeDaughters.length; j++) ah = appendArrayHash(ah, this.hashEventComplementList(e.alternativeDaughters[j]));
        h = (h + Math.imul(K_ALT_DAUGHTERS ^ (Math.imul(ah ^ e.alternativeDaughters.length, 0x01000193) >>> 0), 0x01000193)) >>> 0; cnt++;
      }
      if (e.coordination !== undefined) { h = (h + Math.imul(K_COORDINATION ^ hashStr(e.coordination), 0x01000193)) >>> 0; cnt++; }
      if (e.arguments !== undefined) { h = (h + Math.imul(K_ARGUMENTS ^ this.hashAdviceArgumentList(e.arguments), 0x01000193)) >>> 0; cnt++; }
      if (e.timing !== undefined) {
        const tm = e.timing;
        let th = (0x6a09e667 + Math.imul(K_SCHEDULE ^ this.hashScheduleFeature(tm.schedule), 0x01000193) +
          Math.imul(K_ARGUMENTS ^ this.hashAdviceArgumentList(tm.arguments), 0x01000193) +
          Math.imul(K_INSTRUCTION ^ this.hashInstructionExpr(tm.instruction), 0x01000193)) >>> 0;
        let tc = 3;
        if (tm.anchors !== undefined) { th = (th + Math.imul(K_ANCHORS ^ this.hashEventAnchorList(tm.anchors), 0x01000193)) >>> 0; tc++; }
        h = (h + Math.imul(K_TIMING ^ (Math.imul(th ^ tc, 0x01000193) >>> 0), 0x01000193)) >>> 0; cnt++;
      }
      if (e.materialPublication) {
        const proof = e.materialPublication;
        const content = Math.imul(this.hashAdviceFrame(proof.owner) ^ this.hashAdviceFrame(proof.complement), 0x01000193)
          ^ hashStr(proof.ownerText) ^ this.hashCanonicalEvidenceList([proof.evidence]);
        h = (h + Math.imul(hashKey("materialPublication") ^ content, 0x01000193)) >>> 0; cnt++;
      }
      if (e.instruction !== undefined) { h = (h + Math.imul(K_INSTRUCTION ^ this.hashInstructionExpr(e.instruction), 0x01000193)) >>> 0; cnt++; }
      if (e.owner !== undefined) { h = (h + Math.imul(K_OWNER ^ this.hashAdviceFrame(e.owner), 0x01000193)) >>> 0; cnt++; }
      if (e.condition !== undefined) { h = (h + Math.imul(K_CONDITION ^ hashStructuredValue(e.condition, this.values), 0x01000193)) >>> 0; cnt++; }
      if (e.representation !== undefined) { h = (h + Math.imul(K_REPRESENTATION ^ hashStr(e.representation), 0x01000193)) >>> 0; cnt++; }
      if (e.administration !== undefined) {
        let adm = (0x6a09e667 + Math.imul(K_HEAD ^ hashRange(e.administration.head), 0x01000193)) >>> 0;
        let ac = 1;
        if (e.administration.refines !== undefined) { adm = (adm + Math.imul(K_REFINES ^ hashRange(e.administration.refines), 0x01000193)) >>> 0; ac++; }
        h = (h + Math.imul(K_ADMINISTRATION ^ (Math.imul(adm ^ ac, 0x01000193) >>> 0), 0x01000193)) >>> 0; cnt++;
      }
      if (e.positionedReference) {
        const ref = e.positionedReference;
        const content = this.hashDoseFeature(ref.previousDose) ^ this.hashMethodFeature(ref.previousMethod) ^
          this.hashAdviceFrame(ref.reference) ^ hashRange(ref.source);
        h = (h + Math.imul(hashKey("positionedReference") ^ content, 0x01000193)) >>> 0; cnt++;
      }
      if (e.initialActivity !== undefined) { h = (h + Math.imul(K_INITIAL_ACTIVITY ^ hashBool(e.initialActivity), 0x01000193)) >>> 0; cnt++; }
      if (e.inheritedAdministration !== undefined) { h = (h + Math.imul(K_INHERITED_ADMIN ^ hashBool(e.inheritedAdministration), 0x01000193)) >>> 0; cnt++; }
      eh = Math.imul(h ^ cnt, 0x01000193) >>> 0;
      this.values.set(e, eh);
    }
    return eh;
  }

  private hashEventSelectionList(list: PhaseList<HpsgEventSelection>): number {
    return this.hashList(list, item => this.hashEventSelection(item));
  }
  private hashUtteranceLinkList(list: readonly HpsgUtteranceLink[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.utteranceLinkLists?.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const l = list[i];
      let lh = (0x6a09e667 +
        Math.imul(K_FROM ^ hashInt(l.from), 0x01000193) +
        Math.imul(K_TO ^ hashInt(l.to), 0x01000193) +
        Math.imul(K_KIND ^ hashStr(l.kind), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(l.sourceRange), 0x01000193)) >>> 0;
      let cnt = 4;
      if (l.implicit !== undefined) { lh = (lh + Math.imul(K_IMPLICIT ^ hashBool(l.implicit), 0x01000193)) >>> 0; cnt++; }
      if (l.phaseBoundary !== undefined) { lh = (lh + Math.imul(K_PHASE_BOUNDARY ^ hashBool(l.phaseBoundary), 0x01000193)) >>> 0; cnt++; }
      if (l.replacedPosition !== undefined) { lh = (lh + Math.imul(K_REPLACED_POSITION ^ hashBool(l.replacedPosition), 0x01000193)) >>> 0; cnt++; }
      if (l.cadenceDonor !== undefined) { lh = (lh + Math.imul(K_CADENCE_DONOR ^ hashInt(l.cadenceDonor), 0x01000193)) >>> 0; cnt++; }
      if (l.prnAmountEllipsis !== undefined) { lh = (lh + Math.imul(K_PRN_AMOUNT_ELLIPSIS ^ hashBool(l.prnAmountEllipsis), 0x01000193)) >>> 0; cnt++; }
      if (l.repeatedAdministration !== undefined) { lh = (lh + Math.imul(K_REPEATED_ADMINISTRATION ^ this.hashAdviceFrame(l.repeatedAdministration), 0x01000193)) >>> 0; cnt++; }
      if (l.plannedElapsed !== undefined) { lh = (lh + Math.imul(K_PLANNED_ELAPSED ^ hashStructuredValue(l.plannedElapsed, this.values), 0x01000193)) >>> 0; cnt++; }
      if (l.recipientDomain !== undefined) { lh = (lh + Math.imul(K_RECIPIENT_DOMAIN ^ hashStructuredValue(l.recipientDomain, this.values), 0x01000193)) >>> 0; cnt++; }
      if (l.condition !== undefined) { lh = (lh + Math.imul(K_CONDITION ^ hashStructuredValue(l.condition, this.values), 0x01000193)) >>> 0; cnt++; }
      hash = appendArrayHash(hash, (Math.imul(lh ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    (this.utteranceLinkLists ??= new WeakMap()).set(list, result);
    return result;
  }

  private hashUtteranceMemberList(list: readonly HpsgUtteranceMember[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.utteranceMemberLists?.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      let mh = this.values.get(m);
      if (mh === undefined) {
        let h = (0x6a09e667 +
          Math.imul(K_SYNSEM ^ this.hashFullSynsem(m.synsem), 0x01000193) +
          Math.imul(K_SOURCE_RANGE ^ hashRange(m.sourceRange), 0x01000193) +
          Math.imul(K_PHASE ^ hashInt(m.phase), 0x01000193)) >>> 0;
        let cnt = 3;
        if (m.authored !== undefined) { h = (h + Math.imul(K_AUTHORED ^ hashBool(m.authored), 0x01000193)) >>> 0; cnt++; }
        if (m.administrationGroup !== undefined) { h = (h + Math.imul(K_ADMIN_GROUP ^ hashStr(m.administrationGroup), 0x01000193)) >>> 0; cnt++; }
        if (m.positionCadence !== undefined) {
          h = (h + Math.imul(K_POSITION_CADENCE ^ this.hashScheduleFeature(m.positionCadence), 0x01000193)) >>> 0;
          cnt++;
        }
        if (m.allowance !== undefined) { h = (h + Math.imul(K_ALLOWANCE ^ hashStructuredValue(m.allowance, this.values), 0x01000193)) >>> 0; cnt++; }
        if (m.daughters !== undefined) { h = (h + Math.imul(K_DAUGHTERS ^ this.hashUtteranceMemberList(m.daughters), 0x01000193)) >>> 0; cnt++; }
        if (m.daughterLinks !== undefined) { h = (h + Math.imul(K_DAUGHTER_LINKS ^ this.hashUtteranceLinkList(m.daughterLinks), 0x01000193)) >>> 0; cnt++; }
        if (m.choice !== undefined) { h = (h + Math.imul(K_CHOICE ^ hashStructuredValue(m.choice, this.values), 0x01000193)) >>> 0; cnt++; }
        mh = Math.imul(h ^ cnt, 0x01000193) >>> 0;
        this.values.set(m, mh);
      }
      hash = appendArrayHash(hash, mh);
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    (this.utteranceMemberLists ??= new WeakMap()).set(list, result);
    return result;
  }

  private hashUtteranceAdjunctList(list: readonly HpsgUtteranceAdjunct[]): number {
    if (list.length === 0) return Math.imul(0x517cc1b7, 0x01000193) >>> 0;
    const cached = this.utteranceAdjunctLists?.get(list);
    if (cached !== undefined) return cached;
    let hash = 0x517cc1b7;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      let ah = (0x6a09e667 +
        Math.imul(K_SYNSEM ^ this.hashFullSynsem(a.synsem), 0x01000193) +
        Math.imul(K_SOURCE_RANGE ^ hashRange(a.sourceRange), 0x01000193) +
        Math.imul(K_FROM ^ hashInt(a.from), 0x01000193) +
        Math.imul(K_TO ^ hashInt(a.to), 0x01000193)) >>> 0;
      let cnt = 4;
      if (a.alternativeGroup !== undefined) { ah = (ah + Math.imul(K_ALT_GROUP ^ hashStr(a.alternativeGroup), 0x01000193)) >>> 0; cnt++; }
      if (a.boundaryPending !== undefined) { ah = (ah + Math.imul(K_BOUNDARY_PENDING ^ hashBool(a.boundaryPending), 0x01000193)) >>> 0; cnt++; }
      if (a.recipientBoundary !== undefined) {
        ah = (ah + Math.imul(K_RECIPIENT_BOUNDARY ^ hashRange(a.recipientBoundary), 0x01000193)) >>> 0; cnt++;
      }
      if (a.pendingPhaseQualifier !== undefined) {
        ah = (ah + Math.imul(K_PENDING_PHASE_QUALIFIER ^ hashBool(a.pendingPhaseQualifier), 0x01000193)) >>> 0; cnt++;
      }
      hash = appendArrayHash(hash, (Math.imul(ah ^ cnt, 0x01000193) >>> 0));
    }
    const result = Math.imul(hash ^ list.length, 0x01000193) >>> 0;
    (this.utteranceAdjunctLists ??= new WeakMap()).set(list, result);
    return result;
  }

  private hashUtterance(u: HpsgUtterance): number {
    const cached = this.values.get(u);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(K_MEMBERS ^ this.hashUtteranceMemberList(u.members), 0x01000193) +
      Math.imul(K_LINKS ^ this.hashUtteranceLinkList(u.links), 0x01000193)) >>> 0;
    let count = 2;
    if (u.mealPattern !== undefined) { hash = (hash + Math.imul(K_MEAL_PATTERN ^ hashStructuredValue(u.mealPattern, this.values), 0x01000193)) >>> 0; count++; }
    if (u.kind !== undefined) { hash = (hash + Math.imul(K_KIND ^ hashStr(u.kind), 0x01000193)) >>> 0; count++; }
    if (u.adjuncts !== undefined) { hash = (hash + Math.imul(K_ADJUNCTS ^ this.hashUtteranceAdjunctList(u.adjuncts), 0x01000193)) >>> 0; count++; }
    if (u.pending !== undefined) { hash = (hash + Math.imul(K_PENDING ^ hashStructuredValue(u.pending, this.values), 0x01000193)) >>> 0; count++; }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.values.set(u, result);
    return result;
  }

  private contentCore(source: HpsgSynsem["cont"] | IndependentActionSource | NativeProcedureSequenceSource): number {
    const native = "producing" in source ? source : undefined;
    const procedure = native && "procedure" in native ? native.procedure : undefined;
    const coordinate = native && !("procedure" in native) ? native : undefined;
    const value: HpsgSynsem["cont"] = native ? {} : source as HpsgSynsem["cont"];
    const marker = native && "procedure" in native ? native.incoming : value.coordinationMarker;
    const events = procedure ? procedure.events : coordinate ? coordinate.events : value.eventSelections;
    const clause = procedure ? procedure.clause : coordinate ? coordinate.clause : value.clauseKind;
    const technique = procedure ? procedure.path : coordinate ? coordinate.path : value.administrationTechnique;
    let hash = 0x6a09e667, count = 0;
    if (value.utterance !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[0] ^ this.hashUtterance(value.utterance), 0x01000193)) >>> 0; count++; }
    if (value.eventSyntax !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[1] ^ hashStructuredValue(value.eventSyntax, this.values), 0x01000193)) >>> 0; count++; }
    if (events !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[2] ^ this.hashEventSelectionList(events), 0x01000193)) >>> 0; count++; }
    if (value.regimenAdjustment !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[3] ^ hashStr(value.regimenAdjustment), 0x01000193)) >>> 0; count++; }
    if (clause !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[4] ^ hashStr(clause), 0x01000193)) >>> 0; count++; }
    if (value.condition !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[5] ^ hashStructuredValue(value.condition, this.values), 0x01000193)) >>> 0; count++; }
    if (value.clinicalAdjunct !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[6] ^ this.hashClinicalAdjunct(value.clinicalAdjunct), 0x01000193)) >>> 0; count++; }
    if (value.guard !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[7] ^ hashStructuredValue(value.guard, this.values), 0x01000193)) >>> 0; count++; }
    if (value.scopedAdministrations !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[8] ^ hashStructuredValue(value.scopedAdministrations, this.values), 0x01000193)) >>> 0; count++; }
    if (value.scopeClosed !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[9] ^ hashBool(value.scopeClosed), 0x01000193)) >>> 0; count++; }
    if (marker !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[10] ^ this.hashCoordMarker(marker), 0x01000193)) >>> 0; count++; }
    if (technique !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[11] ^ this.hashAdminTechnique(technique), 0x01000193)) >>> 0; count++; }
    if (value.siteRelativeMarker !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[12] ^ hashStructuredValue(value.siteRelativeMarker, this.values), 0x01000193)) >>> 0; count++; }
    if (value.sitePredicate !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[13] ^ hashStructuredValue(value.sitePredicate, this.values), 0x01000193)) >>> 0; count++; }
    if (value.siteRestriction !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[14] ^ hashStructuredValue(value.siteRestriction, this.values), 0x01000193)) >>> 0; count++; }
    if (value.affirmativeDirective !== undefined) { hash = (hash + Math.imul(CONTENT_FIELD_HASHES[15] ^ hashStructuredValue(value.affirmativeDirective, this.values), 0x01000193)) >>> 0; count++; }
    this.lastContentCount = count;
    return hash;
  }

  private content(value: HpsgSynsem["cont"] | IndependentActionSource | NativeProcedureSequenceSource): number {
    const cached = this.contents.get(value);
    if (cached !== undefined) return cached;
    const hash = this.contentCore(value);
    const result = Math.imul(hash ^ this.lastContentCount, 0x01000193) >>> 0;
    this.contents.set(value, result);
    return result;
  }
}

/** Rank dominators for a grammar-certified, unread native interface.
 * The ordinary chart owns the real signs and retains all unrestricted
 * alternatives. An unmaterialized candidate is never a rank witness.
 * Snapshot only the live postings of one anchored source. */
export function rankedInterfaceWitnesses(type: HpsgSign["type"], project: (source: HpsgSynsem) => HpsgSynsem | undefined) {
  type Posting = { sign?: HpsgSign };
  type Rank = { entry: Posting; score: number; evidence: number };
  const better = (a: Rank, b: Rank) => a.score > b.score || a.score === b.score && a.evidence < b.evidence;
  let seen = 0, last: Posting | undefined;
  let classes = new NativePortIndex();
  const index = new Map<NativePortClass, ObligationAgenda<Posting, Rank>>();
  function ports(end: number, synsem: HpsgSynsem): NativeObservedPort[] {
    return [{ kind: "value", value: end }, { kind: "synsem", synsem }];
  }
  return (row: readonly Posting[] | undefined, end: number, source: HpsgSynsem,
    score: number, evidence: number): boolean => {
    const projected = project(source);
    if (!projected) return false;
    if (seen && row?.[seen - 1] !== last) {
      seen = 0;
      last = undefined;
      classes = new NativePortIndex();
      index.clear();
    }
    if (row) while (seen < row.length) {
      const entry = row[seen++], sign = entry.sign;
      last = entry;
      if (sign?.type !== type || sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) continue;
      const term = project(sign.synsem);
      if (!term) continue;
      const key = classes.intern(ports(sign.span.end, term));
      let live = index.get(key);
      if (!live) index.set(key, live = new ObligationAgenda(better));
      live.set(entry, { entry, score: sign.score, evidence: evidenceLength(sign) });
    }
    // Entries append once and retirement clears the sign permanently.
    // Only the strongest live witness can affect the answer. A retired
    // witness is removed at most once, even when weaker ones survive.
    const key = classes.lookup(ports(end, projected));
    const live = key && index.get(key);
    if (!live) return false;
    let best = live.first();
    while (best && !best.entry.sign) {
      live.delete(best.entry);
      best = live.first();
    }
    return !!best && (best.score > score || best.score === score && best.evidence <= evidence);
  };
}

/** A rule supplies one ordered observation tuple for each daughter.
 * Nominal slots are actual identities exposed to another constituent.
 * Typed slots are local variables compared jointly up to renaming.
 * An unfilled variable names its obligation, never a wildcard. */
export type NativeObservedPort =
  | { readonly kind: "absent" }
  | { readonly kind: "open"; readonly obligation: object }
  | { readonly kind: "nominal"; readonly origin: object }
  | { readonly kind: "nominal-column"; readonly column: NativeNominalColumn }
  | { readonly kind: "typed"; readonly feature: HpsgFeatureValue }
  | { readonly kind: "value"; readonly value: unknown }
  | { readonly kind: "synsem"; readonly synsem: NativeMeaning };

export interface NativePortClass {
  readonly id: number;
  readonly open: boolean;
}

type NominalName = (origin?: object) => void;
type NominalProjector<T> = (item: T, name: NominalName) => void;

/** A port retains only its actual input and observation. Numeric names and
 * rows belong to the receiving NativePortIndex, including on index reuse. */
type NativeNominalColumn =
  | { readonly kind: "list"; readonly source: PhaseList<unknown>;
      readonly project: NominalProjector<unknown> }
  | { readonly kind: "relations"; readonly source: HpsgInstructionRelationView };

interface NominalColumnRow extends HashColumnRow {
  readonly count: number;
}
interface NominalColumnCache {
  readonly rows: WeakMap<object, NominalColumnRow>;
  readonly columns: WeakMap<object, NativeNominalColumn>;
}
interface NominalCursor {
  next(): object | undefined;
}
const EMPTY_NOMINAL_COLUMN: NominalColumnRow = { ...EMPTY_HASH_COLUMN, count: 0 };

function joinNominalColumns(left: NominalColumnRow, right: NominalColumnRow): NominalColumnRow {
  return { ...joinHashColumns(left, right), count: left.count + right.count };
}

/** Buffer only the current record's emitted identities, never a column.
 * Undefined names are omitted; order and repeated actual owners survive. */
function nominalCursor<T>(items: { next(): T | undefined },
  project: NominalProjector<T>): NominalCursor {
  const pending: object[] = [];
  let position = 0;
  return {
    next() {
      while (position === pending.length) {
        const item = items.next();
        if (item === undefined) return;
        position = 0;
        pending.length = 0;
        project(item, origin => { if (origin) pending.push(origin); });
      }
      return pending[position++];
    }
  };
}

function nominalColumnCursor(column: NativeNominalColumn): NominalCursor {
  if (column.kind === "list") return nominalCursor(new SourceCursor(column.source), column.project);
  const view = column.source;
  let slot = 0;
  return nominalCursor({
    next(): HpsgInstructionRelation | undefined {
      while (slot < view.relationSlots) {
        const edge = view.relationAtSlot(slot++);
        if (edge) return edge;
      }
    }
  }, observeRelationOwners);
}

interface PortBinding {
  ports: readonly NativeObservedPort[];
  state: NativePortClass;
  meanings?: Map<number, PortBinding>;
  variants?: Map<number, PortBinding[]>;
}

/** One graph comparison preserves reentrancies across feature slots.
 * In particular, a shared slot and two equal but separate slots differ. */
function equalPortBindings(a: readonly NativeObservedPort[], b: readonly NativeObservedPort[],
  equalValues: (left: unknown, right: unknown) => boolean,
  equalNominals: (left: NativeNominalColumn, right: NativeNominalColumn) => boolean): boolean {
  if (a.length !== b.length) return false;
  let first: HpsgFeatureValue | undefined, second: HpsgFeatureValue | undefined;
  let left: HpsgFeatureNode | undefined, right: HpsgFeatureNode | undefined;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.kind !== y.kind) return false;
    switch (x.kind) {
      case "absent": break;
      case "nominal": if (y.kind !== "nominal" || x.origin !== y.origin) return false; break;
      case "nominal-column":
        if (y.kind !== "nominal-column" || !equalNominals(x.column, y.column)) return false;
        break;
      case "open": if (y.kind !== "open" || x.obligation !== y.obligation) return false; break;
      case "value": if (y.kind !== "value" || !equalValues(x.value, y.value)) return false; break;
      case "synsem": if (y.kind !== "synsem" || !equalSynsemMeaning(x.synsem, y.synsem)) return false; break;
      case "typed":
        if (y.kind !== "typed") return false;
        if (!first || !second) {
          first = x.feature;
          second = y.feature;
        } else {
          left ??= { type: "ports", kind: "node", features: { first } };
          right ??= { type: "ports", kind: "node", features: { first: second } };
          left.features[i] = x.feature;
          right.features[i] = y.feature;
        }
    }
  }
  if (!left && first && second && sameSelectedFeatureInputs(first, second)) return true;
  return equalFeatureGraphs(left ?? first, right ?? second);
}

/** A second, joint partition is needed only when a rule observes
 * distinct graphs behind the same surface tuple. Number variables on
 * first visit in sorted feature order. Revisiting a shared variable
 * emits its earlier number, including in cyclic feature structures. */
function featurePartition(ports: readonly NativeObservedPort[], values: WeakMap<object, number>): number {
  let hash = 0;
  const ids = new Map<HpsgFeatureValue, number>();
  const nodes: HpsgFeatureValue[] = [];
  function mix(key: number) { hash = Math.imul(hash ^ key, 0x01000193); }
  function visit(node: HpsgFeatureValue) {
    let id = ids.get(node);
    if (id === undefined) {
      id = nodes.push(node);
      ids.set(node, id);
    }
    mix(id);
  }
  for (const port of ports) if (port.kind === "typed") visit(port.feature);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    mix(hashStructuredValue(node.type));
    if (node.kind === "atom") {
      mix(hashStructuredValue(node.value, values));
    } else {
      const keys = Object.keys(node.features).sort();
      mix(keys.length);
      for (const key of keys) {
        mix(hashStructuredValue(key));
        visit(node.features[key]);
      }
    }
  }
  return hash;
}

interface NumericValueRow extends HashColumnRow {
  noNaN: boolean;
  count: number;
  /** A witnessed unit-stride sequence of safe integer source positions. */
  first?: number;
  last?: number;
}

interface NumericValuePiece {
  source: PhaseList<number>;
  start: number;
  length: number;
}

/** Split only at an actual source boundary. Array suffixes retain their
 * original array and offset; they never copy or reconstruct a prefix. */
function splitNumericValue(parts: NumericValuePiece[]): boolean {
  const part = parts[parts.length - 1], source = part.source;
  if (source instanceof JoinedVector && source.values) {
    // Published coverage can deduplicate its original operands.
    parts[parts.length - 1] = { source: source.values, start: part.start, length: part.length };
    return true;
  }
  if (part.start !== 0 || part.length !== source.length) return false;
  const prefix = source instanceof JoinedVector ? source.left :
    phasePrefixes.get(source) as PhaseList<number> | undefined;
  if (!prefix || !(source instanceof JoinedVector) && prefix.length === 0) return false;
  parts.pop();
  const right = source instanceof JoinedVector ? source.right : source;
  const start = source instanceof JoinedVector ? 0 : prefix.length;
  const length = part.length - prefix.length;
  if (length) parts.push({ source: right, start, length });
  if (prefix.length) parts.push({ source: prefix, start: 0, length: prefix.length });
  return true;
}

interface EqualSourceClass {
  parent?: EqualSourceClass;
  rank: number;
}

/** Each link is a proved equality, not a matching hash. Cells carry
 * no reference back to the authored objects that own them. */
function equalSourceRoot(cell: EqualSourceClass): EqualSourceClass {
  while (cell.parent) {
    if (cell.parent.parent) cell.parent = cell.parent.parent;
    cell = cell.parent;
  }
  return cell;
}

/** Scoped to one rule, side and parse. Only observations are retained.
 * A matched tuple never stands in for a live derivation or its evidence. */
export class NativePortIndex {
  private readonly cells = new Map<number, PortBinding>();
  private readonly names = new WeakMap<object, number>();
  private readonly values = new WeakMap<object, number>();
  private readonly numericRows = new WeakMap<object, NumericValueRow>();
  private readonly nominalLists = new WeakMap<object, NominalColumnCache>();
  private readonly nominalRelationRows = new WeakMap<HpsgInstructionRelationView, NominalColumnRow>();
  private readonly nominalRelationColumns = new WeakMap<HpsgInstructionRelationView, NativeNominalColumn>();
  private readonly equalNominals = new WeakMap<NativeNominalColumn, WeakSet<NativeNominalColumn>>();
  private readonly sourceValues = new WeakMap<object, boolean>();
  private readonly equalValues = new WeakMap<object, EqualSourceClass>();
  private readonly meanings = new NativeRelationAdmissionHash();
  private nextName = 0;
  private nextState = 0;

  private identity(value: object): number {
    let id = this.names.get(value);
    if (id === undefined) this.names.set(value, id = ++this.nextName);
    return id;
  }

  private nominalCache(project: object): NominalColumnCache {
    let cache = this.nominalLists.get(project);
    if (!cache) this.nominalLists.set(project, cache = { rows: new WeakMap(), columns: new WeakMap() });
    return cache;
  }

  private appendNominal<T>(prior: NominalColumnRow, item: T,
    project: NominalProjector<T>): NominalColumnRow {
    let { rawHash, power, count } = prior;
    project(item, origin => {
      if (!origin) return;
      rawHash = appendArrayHash(rawHash, this.identity(origin));
      power = Math.imul(power, 0x01000193) >>> 0;
      count++;
    });
    return count === prior.count ? prior : { rawHash, power, count };
  }

  private nominalRow(column: NativeNominalColumn): NominalColumnRow {
    if (column.kind === "list") {
      return foldPhaseRow(column.source, this.nominalCache(column.project).rows,
        (prior, item) => this.appendNominal(prior ?? EMPTY_NOMINAL_COLUMN, item, column.project),
        joinNominalColumns) ?? EMPTY_NOMINAL_COLUMN;
    }
    const view = column.source;
    let row = this.nominalRelationRows.get(view);
    if (row) return row;
    row = EMPTY_NOMINAL_COLUMN;
    for (let slot = 0; slot < view.relationSlots; slot++) {
      const edge = view.relationAtSlot(slot);
      if (edge) row = this.appendNominal(row, edge, observeRelationOwners);
    }
    this.nominalRelationRows.set(view, row);
    return row;
  }

  /** One existing nominal namespace, observed over an actual retained list.
   * The projector selects a cache only; equality compares the emitted names. */
  nominalColumn<T>(source: PhaseList<T>, project: NominalProjector<T>): NativeObservedPort | undefined {
    const cache = this.nominalCache(project);
    let column = cache.columns.get(source);
    if (!column) {
      // Erase only the paired generic item type; retain both original values.
      column = { kind: "list", source, project: project as NominalProjector<unknown> };
      cache.columns.set(source, column);
    }
    return this.nominalRow(column).count ? { kind: "nominal-column", column } : undefined;
  }

  nominalRelationColumn(view: HpsgInstructionRelationView): NativeObservedPort | undefined {
    let column = this.nominalRelationColumns.get(view);
    if (!column) {
      column = { kind: "relations", source: view };
      this.nominalRelationColumns.set(view, column);
    }
    return this.nominalRow(column).count ? { kind: "nominal-column", column } : undefined;
  }

  private readonly equalNominalColumns = (left: NativeNominalColumn, right: NativeNominalColumn): boolean => {
    if (left === right) return true;
    const count = this.nominalRow(left).count;
    if (count !== this.nominalRow(right).count) return false;
    if (this.equalNominals.get(left)?.has(right) || this.equalNominals.get(right)?.has(left)) return true;
    const a = nominalColumnCursor(left), b = nominalColumnCursor(right);
    for (let i = 0; i < count; i++) {
      const owner = a.next();
      if (owner === undefined || owner !== b.next()) return false;
    }
    if (a.next() !== undefined || b.next() !== undefined) return false;
    let known = this.equalNominals.get(left);
    if (!known) this.equalNominals.set(left, known = new WeakSet());
    known.add(right);
    return true;
  };

  private numericRow(source: PhaseList<number>): NumericValueRow {
    const empty: NumericValueRow = { ...EMPTY_HASH_COLUMN, noNaN: true, count: 0 };
    return foldPhaseRow(source, this.numericRows,
      (prior, item) => {
        const contiguous = Number.isSafeInteger(item) &&
          (!prior?.count || prior.last !== undefined && prior.last + 1 === item);
        return {
          ...appendHashColumn(prior ?? empty, hashStructuredValue(item, this.values)),
          noNaN: (prior?.noNaN ?? true) && item === item,
          count: (prior?.count ?? 0) + 1,
          first: contiguous ? prior?.first ?? item : undefined,
          last: contiguous ? item : undefined
        };
      },
      (left, right) => {
        const contiguous = left.last !== undefined && right.first !== undefined && left.last + 1 === right.first;
        return {
          ...joinHashColumns(left, right),
          noNaN: left.noNaN && right.noNaN,
          count: left.count + right.count,
          first: !left.count ? right.first : !right.count || contiguous ? left.first : undefined,
          last: !right.count ? left.last : !left.count || contiguous ? right.last : undefined
        };
      }) ?? empty;
  }

  /** The native extra tuple contains numeric source lists. Prime their
   * array hashes in the original immutable-value cache before the original
   * structured hash visits the enclosing tuple. Ordinary object leaves
   * keep their existing value semantics. */
  private prepareValue(value: unknown): boolean {
    if (value === null || typeof value !== "object") return false;
    const known = this.sourceValues.get(value);
    if (known !== undefined) return known;
    if (this.values.has(value)) {
      this.sourceValues.set(value, false);
      return false;
    }
    let source = false;
    if (value instanceof JoinedVector) {
      const row = this.numericRow(value as JoinedVector<number>);
      const hash = Math.imul(row.rawHash ^ value.length, 0x01000193) >>> 0;
      this.values.set(value, hash);
      if (value.values) this.values.set(value.values, hash);
      source = true;
    } else if (Array.isArray(value)) {
      for (const item of value) if (this.prepareValue(item)) source = true;
    }
    this.sourceValues.set(value, source);
    return source;
  }

  private valueHash(value: unknown): number {
    this.prepareValue(value);
    return hashStructuredValue(value, this.values);
  }

  private knownValues(left: object, right: object): boolean {
    const a = this.equalValues.get(left);
    if (!a) return false;
    const b = this.equalValues.get(right);
    return !!b && (a === b || equalSourceRoot(a) === equalSourceRoot(b));
  }

  private rememberValues(left: object, right: object): void {
    const a = this.equalValues.get(left), b = this.equalValues.get(right);
    if (!a && !b) {
      const cell: EqualSourceClass = { rank: 0 };
      this.equalValues.set(left, cell);
      this.equalValues.set(right, cell);
    } else if (!a) this.equalValues.set(left, equalSourceRoot(b!));
    else if (!b) this.equalValues.set(right, equalSourceRoot(a));
    else if (a !== b) {
      const x = equalSourceRoot(a), y = equalSourceRoot(b);
      if (x === y) return;
      if (x.rank < y.rank) x.parent = y;
      else {
        y.parent = x;
        if (x.rank === y.rank) x.rank++;
      }
    }
  }

  private equalNumbers(left: PhaseList<number>, right: PhaseList<number>): boolean {
    if (left instanceof JoinedVector && left.values) left = left.values;
    if (right instanceof JoinedVector && right.values) right = right.values;
    if (left === right) return true;
    if (left.length !== right.length) return false;
    if (this.knownValues(left, right)) return true;
    if (left.length === 0) {
      this.rememberValues(left, right);
      return true;
    }
    // A shared prefix containing NaN is not evidence that two distinct
    // flattened arrays compare equal under the original scalar === rule.
    const x = this.numericRow(left), y = this.numericRow(right);
    if (!x.noNaN || !y.noNaN) return false;
    // Inclusive source bounds and span length are a complete exact
    // witness for these two immutable columns. Different bracketings
    // then require neither flattening nor a pairwise equality cache.
    if (x.first !== undefined && y.first !== undefined) return x.first === y.first;
    const a: NumericValuePiece[] = [{ source: left, start: 0, length: left.length }];
    const b: NumericValuePiece[] = [{ source: right, start: 0, length: right.length }];
    const proofs: { left: PhaseList<number>; right: PhaseList<number>; end: number }[] = [];
    let position = 0;
    while (a.length && b.length) {
      const x = a[a.length - 1], y = b[b.length - 1];
      if (x.length !== y.length) {
        const parts = x.length > y.length ? a : b;
        if (!splitNumericValue(parts)) {
          const part = parts.pop()!, length = Math.min(x.length, y.length);
          parts.push({ source: part.source, start: part.start + length, length: part.length - length },
            { source: part.source, start: part.start, length });
        }
        continue;
      }
      const whole = x.start === 0 && x.length === x.source.length &&
        y.start === 0 && y.length === y.source.length;
      // The original numeric fold already certifies contiguous runs on
      // source pieces. Their unique value at each offset proves equal
      // slices across unequal bracketings without walking the leaves.
      const firstX = this.numericRows.get(x.source)?.first;
      const firstY = this.numericRows.get(y.source)?.first;
      const completeRun = firstX !== undefined && firstY !== undefined;
      if (completeRun && firstX + x.start !== firstY + y.start) return false;
      const known = completeRun || whole && (x.source === y.source || this.knownValues(x.source, y.source));
      if (!known) {
        if (whole) proofs.push({ left: x.source, right: y.source, end: position + x.length });
        const splitLeft = splitNumericValue(a), splitRight = splitNumericValue(b);
        if (splitLeft || splitRight) continue;
        // Only original array slices remain. A cursor reads a whole leaf;
        // a suffix addresses that same array at its certified offset.
        const first = x.start === 0 ? new SourceCursor(x.source) : undefined;
        const second = y.start === 0 ? new SourceCursor(y.source) : undefined;
        for (let i = 0; i < x.length; i++) {
          const p = first ? first.next() : (x.source as readonly number[])[x.start + i];
          const q = second ? second.next() : (y.source as readonly number[])[y.start + i];
          if (p !== q) return false;
        }
      }
      a.pop(); b.pop();
      position += x.length;
      while (proofs.length && proofs[proofs.length - 1].end === position) {
        const proof = proofs.pop()!;
        this.rememberValues(proof.left, proof.right);
      }
    }
    this.rememberValues(left, right);
    return true;
  }

  private readonly equalValue = (left: unknown, right: unknown): boolean => {
    if (left === right) return true;
    if (left instanceof JoinedVector || right instanceof JoinedVector) {
      if (!(left instanceof JoinedVector || Array.isArray(left)) ||
          !(right instanceof JoinedVector || Array.isArray(right))) return false;
      return this.equalNumbers(left as PhaseList<number>, right as PhaseList<number>);
    }
    if (Array.isArray(left) && Array.isArray(right) &&
        (this.sourceValues.get(left) || this.sourceValues.get(right))) {
      if (left.length !== right.length) return false;
      if (this.knownValues(left, right)) return true;
      for (let i = 0; i < left.length; i++) if (!this.equalValue(left[i], right[i])) return false;
      this.rememberValues(left, right);
      return true;
    }
    return equalStructuredValues(left, right);
  };

  intern(ports: readonly NativeObservedPort[]): NativePortClass {
    return this.resolve(ports, true)!;
  }

  lookup(ports: readonly NativeObservedPort[]): NativePortClass | undefined {
    return this.resolve(ports, false);
  }

  private meaningKey(ports: readonly NativeObservedPort[]): number {
    let hash = 0;
    for (const port of ports) if (port.kind === "synsem") {
      const s = actualMeaning(port.synsem);
      let key = this.meanings.hash(s);
      key ^= this.meanings.projectedFieldsHash(meaningRelations(s), meaningMarkers(s));
      hash = Math.imul(hash ^ key, 0x01000193);
    }
    return hash;
  }

  private resolve(ports: readonly NativeObservedPort[], insert: boolean): NativePortClass | undefined {
    let hash = 0x811c9dc5, open = false, hasMeaning = false;
    for (const port of ports) {
      let key: number;
      switch (port.kind) {
        case "nominal": key = this.identity(port.origin); break;
        case "nominal-column": {
          const row = this.nominalRow(port.column);
          key = Math.imul(row.rawHash ^ row.count, 0x01000193) >>> 0;
          break;
        }
        case "open": key = ~this.identity(port.obligation); open = true; break;
        case "absent": key = 0; break;
        case "value": key = this.valueHash(port.value); break;
        case "synsem": hasMeaning = true; key = 1; break;
        case "typed":
          // The graph may be cyclic or lazy. Only its root is needed for
          // partitioning. Equality checks the complete demanded graph.
          key = hashStructuredValue(port.feature.type);
          break;
      }
      hash = Math.imul(hash ^ key, 0x01000193);
    }
    // Most source tuples name only one meaning. Index SYNSEM when
    // that source is reused, before opening any lazy feature graphs.
    let cells = this.cells;
    let cell = cells.get(hash);
    if (cell && hasMeaning) {
      if (!cell.meanings) {
        if (equalPortBindings(cell.ports, ports, this.equalValue, this.equalNominalColumns)) return cell.state;
        if (!insert) return;
        cell.meanings = new Map([[this.meaningKey(cell.ports), cell]]);
      }
      cells = cell.meanings;
      hash = this.meaningKey(ports);
      cell = cells.get(hash);
    }
    let variants: PortBinding[] | undefined;
    if (cell) {
      if (equalPortBindings(cell.ports, ports, this.equalValue, this.equalNominalColumns)) return cell.state;
      if (!insert && !cell.variants) return;
      const key = featurePartition(ports, this.values);
      const groups = cell.variants ??= new Map();
      variants = groups.get(key);
      if (variants) {
        for (const item of variants) if (equalPortBindings(item.ports, ports, this.equalValue, this.equalNominalColumns)) return item.state;
      } else if (insert) groups.set(key, variants = []);
    }
    if (!insert) return;
    const state = { id: ++this.nextState, open };
    const item = { ports: ports.slice(), state };
    if (variants) variants.push(item);
    else cells.set(hash, item);
    return state;
  }
}

/** SYNSEM records the values of selected arguments. A later rule can
 * additionally ask if an argument is the very object selected by the
 * other daughter. Publish those external names in their grammar order.
 * Internal phrase daughters, proof objects and caches are not owners. */
type OwnerItem = AdviceFrame | HpsgInstructionDirective | HpsgInstructionCoordination |
  HpsgEventSelection | HpsgInstructionRelation | HpsgClosedInstructionCondition;
type OwnerListObserver = <T extends OwnerItem>(list: PhaseList<T>,
  append: (item: T, name: (origin?: object) => void) => void) => void;

function observeNominalOwner(origin: object, emit: NominalName): void {
  emit(origin);
}
function observeDirectiveOwners(item: HpsgInstructionDirective, emit: NominalName): void {
  emit(item.frame);
  if (item.alternativeTime) { emit(item.alternativeTime.argument); emit(item.alternativeTime.marker); }
}
function observeCoordinationOwners(pair: HpsgInstructionCoordination, emit: NominalName): void {
  emit(pair.left); emit(pair.right);
}
function observeAntecedentOwners(selected: HpsgClosedInstructionCondition, emit: NominalName): void {
  emit(selected.predicate);
  emit(selected.predicateTiming);
  for (const frame of selected.frames) emit(frame);
}
function observeRelationOwners(edge: HpsgInstructionRelation, emit: NominalName): void {
  emit(edge.from.action); emit(edge.to.action);
}
function observeEventOwners(item: HpsgEventSelection, emit: NominalName): void {
  // The native binder selects this actual Event and its local row. Reusing
  // a value-equal Event would leave the derived owner bound to the old row
  // when an inherited instruction list is substituted by supportedMeaning.
  emit(item);
  emit(item.owner);
  for (const d of item.daughters) { emit(d.nominal.action); emit(d.nominal.argument); }
}

export function observedOwners(s: NativeMeaning, ports: NativeObservedPort[],
  relations?: HpsgInstructionRelationView, observeList?: OwnerListObserver,
  observeRelations?: (view: HpsgInstructionRelationView) => void): void {
  function name(origin?: object) {
    if (origin) ports.push({ kind: "nominal", origin });
  }
  function binding(dose?: HpsgDoseFeature) {
    const b = dose?.actionBinding;
    if (!b) return;
    name(b.frame);
    name(b.argument);
    name(b.nominal);
    name(b.administration);
  }
  // A later weekday or guard can revisit the actual lexical dose
  // through either the selected nominal or its clinical projection.
  // Merging an unrelated equal value may instead create a second hold.
  function target(item: NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>) {
    if (item.dose) {
      name(item.dose);
      name(item.clockWindow);
      name(item.clockLimit);
      name(item.when);
      name(item.timeOfDay);
      if (item.timeOfDay && item.excludedWeekdays) {
        name(item.excludedWeekdays);
        name(item.sourceActionRanges);
      }
    }
    if (item.members) for (const member of item.members) {
      if (item.clockRanges?.length || item.when?.length)
        ports.push({ kind: "value", value: member.sourceActionRanges === item.sourceActionRanges });
      target(member);
    }
  }
  function clinical(item: HpsgClinicalAdjunctFeature) {
    if (item.conditionTarget) target(item.conditionTarget);
    name(item.condition);
    if (item.withholding) for (const frame of item.withholding.frames) name(frame);
  }
  function methodOwners(method: MethodMergeFields | undefined) {
    name(method?.actionOwner);
    name(method?.doseReference?.frame);
    name(method?.doseReference?.argument);
  }
  function siteOwners(site?: HpsgSiteFeature) {
    name(site?.actionOwner);
    name(site?.administrationOwner);
    name(site?.destination);
    for (const frame of site?.preparationHeads ?? []) name(frame);
  }
  function administration(h: HpsgSynsem["head"], site?: HpsgSiteFeature, prn?: HpsgSynsem["valence"]["prn"]) {
    methodOwners(h.method);
    binding(h.dose);
    siteOwners(site);
    for (const arg of prn?.instructionArguments ?? []) name(arg);
  }
  function condition(selected: NonNullable<HpsgSynsem["cont"]["condition"]>) {
    name(selected.predicateDaughter);
    name(selected.predicate);
    name(selected.predicateTiming);
    for (const frame of selected.frames) name(frame);
    for (const frame of selected.boundWithholdingActions ?? []) name(frame);
  }
  function column<T extends OwnerItem>(list: PhaseList<T> | undefined,
    append: (item: T, emit: (origin?: object) => void) => void) {
    if (!list?.length) return;
    if (observeList) observeList(list, append);
    else if (list instanceof JoinedVector) {
      const cursor = new SourceCursor(list);
      for (let i = 0; i < list.length; i++) append(cursor.next()!, name);
    } else for (const item of list) append(item, name);
  }
  s = actualMeaning(s);
  if (isProcedureMeaning(s)) {
    const source = s.procedure;
    methodOwners(source.method?.fields);
    siteOwners(source.site);
    column(source.actions, observeNominalOwner);
    column(source.directives, observeDirectiveOwners);
    if (relations && observeRelations) observeRelations(relations);
    else if (relations) {
      for (let i = 0; i < relations.relationSlots; i++) {
        const edge = relations.relationAtSlot(i);
        if (edge) { name(edge.from.action); name(edge.to.action); }
      }
    } else column(source.relations, observeRelationOwners);
    name(source.path?.head);
    name(source.path?.complement);
    name(source.path?.continuation);
    column(source.events, observeEventOwners);
    return;
  }
  if ("producing" in s) {
    administration(s.head, s.site);
    column(s.actions, observeNominalOwner);
    column(s.directives, observeDirectiveOwners);
    column(s.coordinations, observeCoordinationOwners);
    name(s.path?.head);
    name(s.path?.complement);
    name(s.path?.continuation);
    column(s.events, observeEventOwners);
    return;
  }
  const { head: h, valence: v, cont: c } = s;
  administration(h, v.site, v.prn);
  name(v.nominalArgument);
  column(v.instructionActions, observeNominalOwner);
  column(v.instructionDirectives, observeDirectiveOwners);
  column(v.instructionCoordinations, observeCoordinationOwners);
  for (const item of v.instructionAmounts ?? []) { binding(item.dose); name(item.method?.actionOwner); }
  for (const item of v.instructionReferences ?? []) { name(item.frame); name(item.argument); }
  for (const item of v.instructionSupports ?? []) { name(item.frame); name(item.administration); }
  for (const item of v.instructionManners ?? []) { name(item.frame); name(item.argument); }
  for (const item of v.instructionWithholding ?? []) {
    name(item.frame);
    target(item.target);
  }
  if (c.clinicalAdjunct) clinical(c.clinicalAdjunct);
  // Both prepared and calendar recipients require the actual selected
  // guard, including when it survives only inside an administration.
  name(v.instructionCondition);
  name(v.instructionCondition?.predicate);
  name(v.instructionCondition?.predicateTiming);
  column(v.instructionConditionAntecedents, observeAntecedentOwners);
  if (c.condition) condition(c.condition);
  for (const scope of c.scopedAdministrations ?? []) {
    condition(scope.condition);
    if (scope.clinicalAdjunct) clinical(scope.clinicalAdjunct);
    administration(scope.head, scope.site, scope.prn);
  }
  name(v.instructionSiteEllipsis?.governor);
  name(v.instructionSiteEllipsis?.argument);
  for (const slot of v.temporal?.clocks ?? []) {
    name(slot.owner);
    for (const arg of slot.arguments ?? []) name(arg);
  }
  for (const slot of v.temporal?.constraints ?? []) {
    name(slot.owner);
    name(slot.argument);
    if (slot.value.clockWindow)
      ports.push({ kind: "value", value: slot.value.clockWindow === h.schedule?.clockWindow });
  }
  for (const slot of v.temporal?.eventAnchors ?? []) { name(slot.owner); name(slot.lexicalArgument); }
  if (relations && observeRelations) observeRelations(relations);
  else if (relations) {
    for (let i = 0; i < relations.relationSlots; i++) {
      const edge = relations.relationAtSlot(i);
      if (edge) { name(edge.from.action); name(edge.to.action); }
    }
  } else column(c.instructionRelations, observeRelationOwners);
  name(c.affirmativeDirective?.frame);
  name(c.administrationTechnique?.head);
  name(c.administrationTechnique?.complement);
  name(c.administrationTechnique?.continuation);
  const syntax = c.eventSyntax;
  if (syntax?.kind === "nominal") { name(syntax.nominal.action); name(syntax.nominal.argument); }
  column(c.eventSelections, observeEventOwners);
  // Event composition unions these outstanding conditions by identity.
  // Utterance productions separately observe selected member, adjunct
  // and connective signs. Their container records are not owners.
  for (const item of s.nonlocal?.scopeRequirements ?? []) ports.push({ kind: "open", obligation: item });
}

/** Lexical Site ordinals are distinct and local to their actual Sign.
 * Native composition joins adjacent disjoint supports, so the retained
 * vector already is appendUnique's exact selected order. Both retained
 * children contribute their canonical numeric-array row. */
function selectedIndexHash(source: PhaseList<number>, rows: WeakMap<object, HashColumnRow>): number {
  const row = foldPhaseRow(source, rows,
    (prior, value) => appendHashColumn(prior ?? EMPTY_HASH_COLUMN, hashNumber(value)),
    joinHashColumns) ?? EMPTY_HASH_COLUMN;
  return Math.imul(row.rawHash ^ source.length, 0x01000193) >>> 0;
}

function equalSourceIndex(left: number, right: number): boolean {
  return left === right;
}

type NativeSourceMetadata = NativePayloadSource &
  Partial<Pick<HpsgSign, "selectedScheduleDaughters" | "ownedScheduleDaughterStart">> &
  { readonly siteIndices?: PhaseList<number> };

/** Observe the fields that the selected operation actually publishes. */
function selectedSourceSlots(source: HpsgMotherSource | NativeSourceMetadata) {
  const actual = "producing" in source && source.nativeSign ? source.nativeSign : source;
  return [actual.selectedScheduleDaughters, actual.ownedScheduleDaughterStart] as const;
}

function selectedSiteIndices(source: HpsgMotherTraits | NativeSourceMetadata): PhaseList<number> | undefined {
  if (!("producing" in source)) return source.siteTokenIndices;
  if (source.nativeSign) return source.nativeSign.siteTokenIndices;
  if ("siteIndices" in source) return source.siteIndices?.length ? source.siteIndices : undefined;
  return source.traits.siteTokenIndices;
}

function equalSelectedIndices(a: HpsgMotherTraits | NativeUnificationSource,
  b: HpsgMotherTraits | NativeUnificationSource): boolean {
  return equalPhaseList(selectedSiteIndices(a), selectedSiteIndices(b), equalSourceIndex);
}

interface ChildOwnerRow {
  readonly classes: SourceVector<number>;
  key?: number;
}

/** A chart may compare weights only after proving that subsequent
 * consumers can address the same arguments. Keep lexical ownership
 * independent of semantic value equality and of derivation identity.
 * The projected and materialized proposals expose identical endpoints. */
export class NativePacking extends NativeRelationAdmissionHash {
  private readonly owners = new NativePortIndex();
  private readonly ownerClasses = new WeakMap<NativeMeaning, number>();
  private readonly siteIndexRows = new WeakMap<object, HashColumnRow>();
  private readonly sources = new WeakMap<HpsgMotherSource | NativeUnificationSource,
    { start: number; end: number; key: number }>();

  /** Omitted schedule slots and their exact token support can select
   * different partners even at the same width. Zero names the ordinary
   * contiguous interval, already fixed by the chart cell. */
  source(start: number, end: number, source?: HpsgMotherSource | NativeUnificationSource): number {
    if (!source) return 0;
    if ("producing" in source && source.nativeSign) return this.source(start, end, source.nativeSign);
    const known = this.sources.get(source);
    if (known?.start === start && known.end === end) return known.key;
    const [slots, owned] = selectedSourceSlots(source);
    const tokens = "producing" in source ? source.coverage : source.consumedTokenIndices;
    if (owned === undefined && slots === undefined) {
      const contiguous = "producing" in source
        ? source.span.start === start && source.span.end === end && completeCoverage(source)
        : coversInterval(source.consumedTokenIndices, start, end);
      if (contiguous) {
        this.sources.set(source, { start, end, key: 0 });
        return 0;
      }
    }
    // The original value index observes retained numeric vectors as their
    // exact published ordered support, including an existing coverage union.
    const key = this.owners.intern([{ kind: "value", value: [tokens, slots, owned] }]).id;
    this.sources.set(source, { start, end, key });
    return key;
  }

  signSource(sign: HpsgSign | NativeUnificationSource): number {
    if ("producing" in sign) return this.source(sign.span.start, sign.span.end, sign);
    if (!sign.selectedScheduleDaughters && sign.ownedScheduleDaughterStart === undefined &&
        (sign.type === "utterance-phrase" || sign.type === "utterance-coordination-tail") &&
        completeCoverage(sign)) return 0;
    return this.source(sign.span.start, sign.span.end, sign);
  }

  /** Partition by the same observable traits before comparing the full
   * meaning. A prohibited alternative is the actual selected frame.
   * Hash matches still require sameTraits and exact source equality. */
  typedHash(type: HpsgSign["type"], source: HpsgMotherTraits | NativeUnificationSource, meaning: number): number {
    const native = "producing" in source ? source : undefined;
    const traits = native ? native.nativeSign ?? native.traits : source as HpsgMotherTraits;
    const { construction, prohibitedAlternative, warnings } = traits;
    let key = Math.imul(meaning ^ hashStr(type), 0x01000193);
    key = Math.imul(key ^ observedConstruction(type, construction), 0x01000193);
    if (prohibitedAlternative) {
      const owner = this.owners.intern([{ kind: "nominal", origin: prohibitedAlternative }]);
      key = Math.imul(key ^ owner.id, 0x01000193);
    }
    if (warnings) key = Math.imul(key ^ hashStructuredValue(warnings), 0x01000193);
    const indices = selectedSiteIndices(source);
    if (indices) key = Math.imul(key ^ selectedIndexHash(indices, this.siteIndexRows), 0x01000193);
    return key;
  }

  // Rank cannot retire the only eligible input to a later production.
  // Use the same construction distinctions on proposals and live signs.
  sameTraits(a: HpsgSign | NativeUnificationSource, type: HpsgSign["type"],
    b: HpsgMotherTraits | NativeUnificationSource): boolean {
    const left = "producing" in a ? a.nativeSign ?? a.traits : a;
    const right = "producing" in b ? b.nativeSign ?? b.traits : b;
    return a.type === type && observedConstruction(type, left.construction) === observedConstruction(type, right.construction) &&
      left.prohibitedAlternative === right.prohibitedAlternative &&
      (left.warnings === right.warnings || equalStructuredValues(left.warnings, right.warnings)) &&
      equalSelectedIndices(a, b);
  }

  sameSign(a: HpsgSign, b: HpsgSign): boolean {
    return this.sameTraits(a, b.type, b) && this.equal(a.synsem, b.synsem) && this.signSource(a) === this.signSource(b);
  }


  // Pending connectors can change the root while keeping the same
  // ordered member and adjunct vectors. Intern child classes once per
  // immutable vector, in this packing's lexical identity namespace.
  private childClasses?: WeakMap<object, ChildOwnerRow>;
  private children(items: PhaseList<HpsgUtteranceMember | HpsgUtteranceAdjunct>): number {
    if (!items.length) return 0;
    // Fold the exact child ownership classes, but name only the vector
    // actually requested by a receiving port. Prefixes in a source tree
    // need not themselves be admitted or compared as complete owners.
    const row = foldPhaseRow(items, this.childClasses ??= new WeakMap<object, ChildOwnerRow>(),
      (prior, item): ChildOwnerRow => {
        const next = [this.ownership(item.synsem)];
        return { classes: prior ? new JoinedVector(prior.classes, next) : next };
      },
      (left, right): ChildOwnerRow => ({ classes: new JoinedVector(left.classes, right.classes) }));
    if (!row) return 0;
    return row.key ??= this.owners.intern([{ kind: "value", value: row.classes }]).id;
  }

  private ownership(s: NativeMeaning, view?: HpsgInstructionRelationView): number {
    s = actualMeaning(s);
    if (!view) {
      const known = this.ownerClasses.get(s);
      if (known !== undefined) return known;
    }
    const ports: NativeObservedPort[] = [];
    observedOwners(s, ports, view, (list, append) => {
      const column = this.owners.nominalColumn(list, append);
      if (column) ports.push(column);
    }, relations => {
      const column = this.owners.nominalRelationColumn(relations);
      if (column) ports.push(column);
    });
    const body = "producing" in s ? undefined : s.cont.utterance;
    if (body) {
      const members = (body.kind === "sequence" ? phaseSequences.get(body)?.members : undefined) ?? body.members;
      if (members.length) ports.push({ kind: "value", value: this.children(members) });
      if (body.adjuncts?.length) ports.push({ kind: "value", value: this.children(body.adjuncts) });
    }
    const key = ports.length ? this.owners.intern(ports).id : 0;
    if (!view) this.ownerClasses.set(s, key);
    return key;
  }

  packingHash(s: NativeMeaning, view?: HpsgInstructionRelationView): number {
    return Math.imul(this.hash(s) ^ this.ownership(s, view), 0x01000193);
  }

  equal(existing: NativeMeaning, candidate: NativeMeaning, view?: HpsgInstructionRelationView): boolean {
    existing = actualMeaning(existing);
    candidate = actualMeaning(candidate);
    if (!view && existing === candidate) return true;
    if (view && !("producing" in existing) && !("producing" in candidate)) {
      if (!equalNativeRelationMeaning(existing, candidate, view)) return false;
    } else if (!equalSynsemMeaning(existing, candidate)) return false;
    return this.ownership(existing) === this.ownership(candidate, view);
  }
}

/** These daughters have a SYNSEM override. The rule observes a
 * source endpoint or a selected argument identity, plus the type and
 * presence checks in combineSignFeatureStructures. Actual FS daughter
 * links stay on the witness. Consecutive source tokens and coverage
 * are determined by the span. An interior hole, reordered token, or
 * noncanonical token identity remains independently observable. */
export function sourceDaughterPort(
  tokens: readonly HpsgSign["tokens"][number][],
  observe: (sign: HpsgSign) => NativeObservedPort,
  carry?: (sign: HpsgSign, ports: NativeObservedPort[]) => void
) {
  const index = new NativePortIndex(), evidence = new ArgumentEvidenceIndex();
  return (sign: HpsgSign) => {
    const { start, end } = sign.span;
    const consumed = sign.consumedTokenIndices;
    const consecutive = coversInterval(consumed, start, end);
    const ports: NativeObservedPort[] = [observe(sign), { kind: "value", value: [
      sign.type, start, end, sign.fs.type, !!sign.fs.features.SYNSEM,
      consecutive ? undefined : consumed, sign.tokens.length,
      sign.score, evidenceLength(sign), evidence.read(sign)
    ] }];
    carry?.(sign, ports);
    for (let i = 0; i < sign.tokens.length; i++) {
      const origin = sign.tokens[i];
      if (tokens[start + i] === origin) continue;
      ports.push({ kind: "value", value: i }, { kind: "nominal", origin });
    }
    return index.intern(ports);
  };
}

export function sourceDaughterPorts(
  tokens: readonly HpsgSign["tokens"][number][],
  start: (sign: HpsgSign) => number | undefined,
  end: (sign: HpsgSign) => number | undefined
): HpsgDaughterPorts {
  return {
    left: sourceDaughterPort(tokens, sign => ({ kind: "value", value: start(sign) })),
    right: sourceDaughterPort(tokens, sign => ({ kind: "value", value: end(sign) }))
  };
}

/** A mother retains both actual daughters for the winning derivation.
 * Only lexical Clock status, procedure and marker traits, marked PRN
 * type, terminal connective and the supporting Method are inspected
 * from that construction when it becomes another rule's input. */
function observedConstruction(type: HpsgSign["type"], c: HpsgSign["construction"]): number {
  if (!c) return 0;
  const marker = c.kind === "head-marker", indication = type === "head-marker-phrase";
  return 1 | (c.kind === "procedure-sequence" ? 2 : 0) | (marker ? 4 : 0) |
    ((marker || indication) && c.leftType === "connector-sign" ? 8 : 0) |
    (indication && c.rightType === "prn-sign" ? 16 : 0) |
    (indication && c.rightType === "medication-guard-phrase" ? 32 : 0) |
    (c.kind === "utterance" && c.rightType === "connector-sign" ? 64 : 0) |
    (c.rightType === "method-sign" ? 128 : 0);
}

/** Native unification reads FS type and SYNSEM. LEFT_DTR, RIGHT_DTR
 * and the headed daughter links belong to the actual support edge.
 * The evidence projection is specific to the consuming construction. */
export type NativeDaughterObserver<T> = ((sign: HpsgSign, left: boolean) => T) & {
  native?: (source: NativeUnificationSource, left: boolean) => T;
};

export function nativeDaughterPorts(
  observeEvidence?: NativeDaughterObserver<unknown>,
  separateRank = false,
  shared?: NativeDaughterObserver<NativePortClass>,
  inventory?: readonly HpsgSign["tokens"][number][]
): HpsgDaughterPorts {
  const canonical = inventory && canonicalSource(inventory);
  let evidence: ArgumentEvidenceIndex | undefined;
  // Nominal tokens and semantic owners do not depend on proof rank,
  // sign shell, or side. Distinct vectors still compare by every token
  // identity. Scope obligations stay open on the enclosing port.
  let parts: NativePortIndex | undefined;
  let sources: WeakMap<object, NativePortClass> | undefined;
  let owners: WeakMap<object, NativePortClass> | undefined;

  function source(tokens: PhaseList<HpsgSign["tokens"][number]>) {
    const known = sources?.get(tokens as object);
    if (known) return known;
    const index = parts ??= new NativePortIndex();
    const column = index.nominalColumn(tokens, observeNominalOwner);
    const key = index.intern([column ?? { kind: "absent" }]);
    (sources ??= new WeakMap()).set(tokens as object, key);
    return key;
  }

  function ownerPort(value: NativeMeaning): NativeObservedPort {
    let key = owners?.get(value as object);
    if (!key) {
      const row: NativeObservedPort[] = [];
      const index = parts ??= new NativePortIndex();
      observedOwners(value, row, undefined, (list, append) => {
        const column = index.nominalColumn(list, append);
        if (column) row.push(column);
      });
      key = index.intern(row);
      (owners ??= new WeakMap()).set(value as object, key);
    }
    return key.open ? { kind: "open", obligation: key } : { kind: "nominal", origin: key };
  }

  const meanings = separateRank ? new WeakMap<object, object>() : undefined;
  function side(left: boolean) {
    const ordinary = new NativePortIndex();
    const ranked = meanings && new NativePortIndex();
    function finish(base: NativePortClass, score: number, proof: number): NativePortClass {
      if (!ranked) return base;
      const port = ranked.intern([
        base.open ? { kind: "open", obligation: base } : { kind: "nominal", origin: base },
        { kind: "value", value: [score, proof] }
      ]);
      meanings!.set(port, base);
      return port;
    }

    // Both representations retain the same original typed slot. The selected
    // feature constructor owns a lazy source observation, so this index never
    // substitutes a previously seen graph for the actual daughter graph.
    function typedClass(core: NativeObservedPort[], feature: HpsgFeatureValue | undefined,
      score: number, proof: number): NativePortClass {
      core.push(feature ? { kind: "typed", feature } : { kind: "absent" });
      return finish(ordinary.intern(core), score, proof);
    }

    const signPort = (sign: HpsgSign): NativePortClass => {
      const feature = sign.fs.features.SYNSEM;
      // An operand already interned by the consumer carries its own
      // source, meaning, and observed owner dependencies. The outer
      // relation adds only its remaining syntactic and witness reads.
      const operand = shared?.(sign, left);
      const contiguous = !operand && canonical?.(sign);
      const proof = evidenceLength(sign);
      const core: NativeObservedPort[] = operand ? [
        operand.open ? { kind: "open", obligation: operand } : { kind: "nominal", origin: operand },
        { kind: "value", value: [sign.fs.type, observedConstruction(sign.type, sign.construction),
          sign.ownedScheduleDaughterStart, sign.siteTokenIndices, sign.warnings,
          separateRank ? undefined : sign.score, separateRank ? undefined : proof] },
        { kind: "value", value: observeEvidence?.(sign, left) }
      ] : [
        { kind: "value", value: [sign.type, sign.span.start, sign.span.end, sign.fs.type,
          observedConstruction(sign.type, sign.construction), sign.ownedScheduleDaughterStart,
          sign.selectedScheduleDaughters, contiguous ? undefined : sign.consumedTokenIndices,
          sign.siteTokenIndices, sign.warnings,
          separateRank ? undefined : sign.score, separateRank ? undefined : proof] },
        // Keep meaning comparison behind the complete source tuple.
        { kind: "synsem", synsem: sign.synsem },
        ownerPort(sign.synsem), contiguous ? { kind: "absent" } : { kind: "nominal", origin: source(sign.tokens) },
        { kind: "value", value: observeEvidence ? observeEvidence(sign, left) :
          (evidence ??= new ArgumentEvidenceIndex()).read(sign) },
        sign.prohibitedAlternative ? { kind: "nominal", origin: sign.prohibitedAlternative } : { kind: "absent" }
      ];
      return typedClass(core, feature, sign.score, proof);
    };

    const sourcePort = (input: NativeUnificationSource): NativePortClass => {
      if (input.nativeSign) return signPort(input.nativeSign);
      const sharedNative = shared?.native;
      if (shared && !sharedNative)
        throw new TypeError("Native source requires the consuming port observer");
      const observedNative = observeEvidence?.native;
      if (observeEvidence && !observedNative)
        throw new TypeError("Native source requires the consuming evidence observer");
      const operand = sharedNative?.(input, left);
      const contiguous = !operand && canonical?.(input);
      const traits = input.traits;
      const [slots, owned] = selectedSourceSlots(input);
      const indices = selectedSiteIndices(input);
      const proof = input.history.proof.length;
      const core: NativeObservedPort[] = operand ? [
        operand.open ? { kind: "open", obligation: operand } : { kind: "nominal", origin: operand },
        { kind: "value", value: [input.fs.type, observedConstruction(input.type, traits.construction),
          owned, indices, traits.warnings,
          separateRank ? undefined : input.score, separateRank ? undefined : proof] },
        { kind: "value", value: observedNative?.(input, left) }
      ] : [
        { kind: "value", value: [input.type, input.span.start, input.span.end, input.fs.type,
          observedConstruction(input.type, traits.construction), owned,
          slots, contiguous ? undefined : input.coverage, indices, traits.warnings,
          separateRank ? undefined : input.score, separateRank ? undefined : proof] },
        { kind: "synsem", synsem: input },
        ownerPort(input), contiguous ? { kind: "absent" } : { kind: "nominal", origin: source(input.tokens) },
        { kind: "value", value: observedNative ? observedNative(input, left) :
          (evidence ??= new ArgumentEvidenceIndex()).read(input.history) },
        traits.prohibitedAlternative ? { kind: "nominal", origin: traits.prohibitedAlternative } : { kind: "absent" }
      ];
      return typedClass(core, input.fs.features.SYNSEM, input.score, proof);
    };
    return { signPort, sourcePort };
  }
  const left = side(true), right = side(false);
  return {
    left: left.signPort,
    right: right.signPort,
    source(payload, first) {
      if (!("producing" in payload)) throw new TypeError("Unknown native source payload");
      const input = payload as NativeUnificationSource;
      return first ? left.sourcePort(input) : right.sourcePort(input);
    },
    meaning: meanings && (port => meanings.get(port)!)
  };
}

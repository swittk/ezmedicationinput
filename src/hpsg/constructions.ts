import { getInstructionActionLocaleAdapter, realizeMedicationMeasurement } from "../instruction-action-locale-adapter";
import { inferMedicationLocale } from "../locale-detection";
import { relationHasGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface } from "../relation-terminology";
import {
  medicationGuardLeadLexeme, medicationConditionAtomLexeme, conditionSourceLexemes, conditionNegationPrefixLength,
  medicationGuardClauseBoundary, medicationConditionLexicalFeatures, normalizeMedicationConditionStateText, namedCycleTreatmentMaxima,
  medicationConditionStateWordingCovered,
  type MedicationConditionLexicalFeatures, type MedicationGuardLeadLexeme
} from "../medication-condition";
import { lexInput } from "../lexer/lex";
import { LexKind } from "../lexer/token-types";
import { persistenceQualifierText, readDefaultSymptomDefinition, resolveSymptomDefinition } from "../symptom-terminology";
import { isConditionState } from "../condition-predicate";
import { annotateLexTokens, hasEventTimingMeaning, hasTimingAbbreviationMeaning } from "../lexer/meaning";
import type { Token } from "../parser-state";
import type { MedicationCondition, CanonicalInstructionCondition, ParseOptions, TextRange } from "../types";
import { actionMatchAt, isNegativeAdministrationAbility, key, knownTemporalActivity } from "../instruction-action-parser";
import { isMedicationInstructionActivityOnlyAlias, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { argumentFromConceptDefinition, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { INSTRUCTION_NOMINAL_ARTICLES, directivesStartingWith, directivesEndingWith, ACTION_DIRECTIVE_SUBJECTS, ACTION_SEQUENCE_MARKERS, courseContinuationDurationAt, DURATION_LEAD_TOKENS, coordinationConnectorKind, parseClockToken, CLOCK_LEAD_TOKENS, MEAL_RELATION_BY_TOKEN, normalizeTokenLower } from "./lexical-classes";
import { contextualDoseLexicalEnd } from "./rules/core-rules";
import { clinicalDurationAt, maximumDosePerPeriodAt, maximumCountLeadAt } from "./rule-context";
import { courseDurationUnit, followingCourseDurationHeaderAt } from "./timing-lexicon";
import { maximumOccurrenceAt, isIndependentMaximum, type MaximumPredicateScope } from "./rules/timing-rules";
import { lexicalSign, type HpsgGuardExpression, type HpsgInstructionPredicateSelection, type HpsgSynsem, type HpsgPhraseRule } from "./signature";
import { combineSignFeatureStructures } from "./feature-structure";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../types";
import type {
  HpsgConstruction,
  HpsgConstructionKind,
  HpsgConstructionOperation,
  HpsgSign,
  HpsgType
} from "./signature";
import { grammaticalCoordinationScopes } from "../regimen/grammar";
import { equalStructuredValues } from "../stable-structure";
import type {
  BoundaryRelation,
  CoordinationScopeFacts,
  RegimenSemanticSelection
} from "./signature";

export interface HpsgConstructionSelection {
  motherType: HpsgType;
  construction: HpsgConstruction;
}

export interface HpsgCoordinationScopeSelection extends HpsgConstructionSelection {
  semantic: RegimenSemanticSelection;
}

/** Typed daughter facts for one administration with coordinated timing anchors. */
export interface HpsgTimingAnchorCoordinationFacts {
  relation?: BoundaryRelation;
  sameSourceExpansion: boolean;
  adjacent: boolean;
  leftComplete: boolean;
  rightComplete: boolean;
  sameAdministration: boolean;
  compatibleMethod: boolean;
  leftHasMethod: boolean;
  rightHasMethod: boolean;
  leftAnchorOnly: boolean;
  rightAnchorOnly: boolean;
  sameScheduleContext: boolean;
  addsAnchor: boolean;
  /** The left event is already the first equal-dose occurrence of the right interval. */
  originOfRightInterval?: boolean;
}

export interface HpsgTimingAnchorCoordinationSelection
  extends HpsgConstructionSelection {
  id: "hpsg.cx.regimen.coordinated-timing-anchors" | "hpsg.cx.regimen.interval-origin";
  scheduleComposition: "union-anchors" | "right-interval";
}

/** Compact intrinsic grammar facts; schema membership does not allocate per pair. */
const SIGN_TRAIT_BITS = {
  "any": 1 << 0,
  "condition": 1 << 1,
  "marker": 1 << 2,
  "administration-head": 1 << 3,
  "method-specialization": 1 << 4,
  "complement": 1 << 5,
  "adjunct": 1 << 6,
  "clinical-adjunct": 1 << 7,
  "dose": 1 << 8,
  "site": 1 << 9,
  "site-head": 1 << 10,
  "procedure": 1 << 11,
  "scope-target": 1 << 12,
  "marked": 1 << 13,
  "site-relative-marker": 1 << 14,
  "site-predicate": 1 << 15,
  "site-relative": 1 << 16
} as const;
type SignTrait = keyof typeof SIGN_TRAIT_BITS;

type HeadSource = "left" | "right" | "administration-head" | "method-specialization" | "scope-target" | "non-marker" | "none";

interface ConstructionSchema {
  motherType: HpsgType;
  kind: HpsgConstructionKind;
  left: readonly SignTrait[];
  right: readonly SignTrait[];
  symmetric?: boolean;
  headFrom?: HeadSource;
  operation?: HpsgConstructionOperation;
  forbidLeft?: readonly SignTrait[];
  forbidRight?: readonly SignTrait[];
}

function signTraits(sign: HpsgSign): number {
  let traits = SIGN_TRAIT_BITS.any;
  if (sign.synsem.cont.condition && !sign.synsem.cont.scopeClosed) traits |= SIGN_TRAIT_BITS["condition"];
  if (sign.type === "connector-sign") traits |= SIGN_TRAIT_BITS["marker"];
  if (sign.synsem.cont.siteRelativeMarker) traits |= SIGN_TRAIT_BITS["site-relative-marker"];
  if (sign.synsem.cont.sitePredicate) {
    traits |= SIGN_TRAIT_BITS["site-predicate"];
  }
  if (sign.synsem.cont.siteRestriction) {
    traits |= SIGN_TRAIT_BITS["site-relative"];
  }
  if (sign.synsem.head.method) {
    traits |= SIGN_TRAIT_BITS["administration-head"];
    if (sign.synsem.head.method.text) traits |= SIGN_TRAIT_BITS["method-specialization"];
    if (sign.synsem.head.method.headClass === "procedure") traits |= SIGN_TRAIT_BITS["procedure"];
  }
  if (sign.synsem.head.route || sign.synsem.head.dose || sign.synsem.valence.site) traits |= SIGN_TRAIT_BITS["complement"];
  if (sign.synsem.head.dose) traits |= SIGN_TRAIT_BITS["dose"];
  if (sign.synsem.valence.site) traits |= SIGN_TRAIT_BITS["site"];
  if (sign.type === "site-sign" || sign.type === "restricted-site-phrase") {
    traits |= SIGN_TRAIT_BITS["site-head"];
  }
  if (
    sign.synsem.head.schedule ||
    sign.synsem.valence.prn ||
    sign.synsem.valence.instructions?.length ||
    sign.type === "adjustment-sign"
  ) traits |= SIGN_TRAIT_BITS["adjunct"];
  if (sign.synsem.cont.clinicalAdjunct) {
    traits |= SIGN_TRAIT_BITS["adjunct"];
    traits |= SIGN_TRAIT_BITS["clinical-adjunct"];
  }
  if (sign.synsem.valence.patientInstruction || sign.construction?.kind === "procedure-sequence") {
    traits |= SIGN_TRAIT_BITS["procedure"];
  }
  if (sign.synsem.valence.patientInstruction || sign.synsem.valence.instructions?.length) {
    traits |= SIGN_TRAIT_BITS["scope-target"];
  }
  if (sign.construction?.kind === "head-marker" && sign.type !== "site-relative-clause") {
    traits |= SIGN_TRAIT_BITS["marked"];
  }
  return traits;
}

const CONSTRUCTION_SCHEMAS: readonly ConstructionSchema[] = [
  {
    motherType: "site-relative-clause",
    kind: "head-marker",
    left: ["site-relative-marker"],
    right: ["site-predicate"],
    headFrom: "right",
    operation: "form-site-relative"
  },
  {
    motherType: "restricted-site-phrase",
    kind: "head-adjunct",
    left: ["site-head"],
    right: ["site-relative"],
    headFrom: "left",
    operation: "restrict-site"
  },
  {
    motherType: "conditional-instruction-phrase",
    kind: "conditional-instruction",
    left: ["condition"],
    right: ["scope-target"],
    symmetric: true,
    headFrom: "scope-target",
    operation: "scope"
  },
  {
    motherType: "head-marker-phrase",
    kind: "head-marker",
    left: ["marker"],
    right: ["any"],
    symmetric: true,
    headFrom: "non-marker",
    forbidLeft: ["site-relative-marker", "site-predicate", "site-relative"],
    forbidRight: ["site-relative-marker", "site-predicate", "site-relative"]
  },
  {
    motherType: "procedure-sequence-phrase",
    kind: "procedure-sequence",
    left: ["procedure"],
    right: ["procedure"],
    headFrom: "none"
  },
  {
    motherType: "head-complement-phrase",
    kind: "head-complement",
    left: ["administration-head"],
    right: ["method-specialization"],
    symmetric: true,
    headFrom: "method-specialization"
  },
  {
    motherType: "head-complement-phrase",
    kind: "head-complement",
    left: ["administration-head"],
    right: ["complement"],
    symmetric: true,
    headFrom: "administration-head"
  },
  {
    motherType: "head-adjunct-phrase",
    kind: "head-adjunct",
    left: ["administration-head"],
    right: ["adjunct"],
    symmetric: true,
    headFrom: "administration-head"
  },
  {
    motherType: "administration-clause",
    kind: "administration-clause",
    left: ["administration-head"],
    right: ["procedure"],
    symmetric: true,
    headFrom: "administration-head"
  },
  {
    motherType: "site-coordination-phrase",
    kind: "coordination",
    left: ["marked", "site"],
    right: ["site"],
    symmetric: true,
    headFrom: "none",
    forbidLeft: ["condition", "administration-head", "dose", "adjunct", "procedure"],
    forbidRight: ["condition", "administration-head", "dose", "adjunct", "procedure"]
  },
  {
    motherType: "coordination-phrase",
    kind: "coordination",
    left: ["marked"],
    right: ["any"],
    symmetric: true,
    headFrom: "administration-head",
    forbidLeft: ["condition", "site-relative-marker", "site-predicate", "site-relative"],
    forbidRight: ["condition", "site-relative-marker", "site-predicate", "site-relative"]
  },
  {
    motherType: "administration-clause",
    kind: "administration-clause",
    left: ["administration-head"],
    right: ["any"],
    symmetric: true,
    headFrom: "administration-head",
    forbidLeft: ["condition", "site-relative-marker", "site-predicate", "site-relative"],
    forbidRight: ["condition", "site-relative-marker", "site-predicate", "site-relative"]
  },
  {
    motherType: "clause-sign",
    kind: "generic",
    left: ["any"],
    right: ["any"],
    headFrom: "none",
    forbidLeft: ["condition", "site-relative-marker", "site-predicate", "site-relative"],
    forbidRight: ["condition", "site-relative-marker", "site-predicate", "site-relative"]
  }
];

interface IndexedConstructionSchema {
  schema: ConstructionSchema;
  left: number;
  right: number;
  forbidLeft: number;
  forbidRight: number;
}

function traitMask(values: readonly SignTrait[] | undefined): number {
  let mask = 0;
  for (const value of values ?? []) mask |= SIGN_TRAIT_BITS[value];
  return mask;
}

const INDEXED_CONSTRUCTION_SCHEMAS: readonly IndexedConstructionSchema[] = CONSTRUCTION_SCHEMAS.map(schema => ({
  schema, left: traitMask(schema.left), right: traitMask(schema.right),
  forbidLeft: traitMask(schema.forbidLeft), forbidRight: traitMask(schema.forbidRight)
}));

function hasTrait(traits: number, trait: SignTrait): boolean {
  return Boolean(traits & SIGN_TRAIT_BITS[trait]);
}

function acceptsTraits(actual: number, required: number, forbidden: number): boolean {
  return (actual & required) === required && !(actual & forbidden);
}

function scopeRequirementSatisfied(left: HpsgSign, right: HpsgSign): boolean {
  const conditionSign = left.synsem.cont.condition && !left.synsem.cont.scopeClosed ? left
    : right.synsem.cont.condition && !right.synsem.cont.scopeClosed ? right
    : undefined;
  if (!conditionSign) return false;
  const target = conditionSign === left ? right : left;
  const condition = conditionSign.synsem.cont.condition;
  if (!condition || !target.tokens.length) return false;
  let start = Infinity;
  let end = -Infinity;
  for (const token of target.tokens) {
    // The condition owns its exact action constituent. A neighboring
    // medication duration or cap unifies outside that scope.
    if (token.kind !== LexKind.Separator &&
        (token.sourceStart < condition.targetStart || token.sourceEnd > condition.targetEnd)) return false;
    start = Math.min(start, token.sourceStart);
    end = Math.max(end, token.sourceEnd);
  }
  return start <= condition.targetStart && end >= condition.targetEnd;
}

/** Bit 1 is a direct match and bit 2 is a symmetric match. */
function schemaMatches(entry: IndexedConstructionSchema, leftTraits: number, rightTraits: number): number {
  const direct = acceptsTraits(leftTraits, entry.left, entry.forbidLeft) &&
    acceptsTraits(rightTraits, entry.right, entry.forbidRight);
  const swapped = entry.schema.symmetric && acceptsTraits(leftTraits, entry.right, entry.forbidRight) &&
    acceptsTraits(rightTraits, entry.left, entry.forbidLeft);
  return (direct ? 1 : 0) | (swapped ? 2 : 0);
}

function rawTraitHeadSide(
  source: HeadSource | undefined,
  leftTraits: number,
  rightTraits: number
): "left" | "right" | undefined {
  if (!source || source === "none") return undefined;
  if (source === "left" || source === "right") return source;
  if (source === "non-marker") {
    if (hasTrait(leftTraits, "marker") !== hasTrait(rightTraits, "marker")) {
      return hasTrait(leftTraits, "marker") ? "right" : "left";
    }
    return undefined;
  }
  const trait: SignTrait | undefined = source === "administration-head"
    ? "administration-head"
    : source === "method-specialization"
      ? "method-specialization"
      : source === "scope-target"
        ? "scope-target"
        : undefined;
  if (!trait) return undefined;
  const left = hasTrait(leftTraits, trait) && (source !== "scope-target" || !hasTrait(leftTraits, "condition"));
  const right = hasTrait(rightTraits, trait) && (source !== "scope-target" || !hasTrait(rightTraits, "condition"));
  return left === right ? undefined : left ? "left" : "right";
}

function headedMatchIsAmbiguous(
  source: HeadSource | undefined,
  match: number,
  leftTraits: number,
  rightTraits: number
): boolean {
  if (!source || source === "none") return false;
  if ((source === "left" || source === "right") && match === 3) return true;
  if (source === "administration-head") {
    return hasTrait(leftTraits, "administration-head") && hasTrait(rightTraits, "administration-head");
  }
  if (source === "method-specialization") {
    return hasTrait(leftTraits, "method-specialization") && hasTrait(rightTraits, "method-specialization");
  }
  if (source === "scope-target") {
    const left = hasTrait(leftTraits, "scope-target") && !hasTrait(leftTraits, "condition");
    const right = hasTrait(rightTraits, "scope-target") && !hasTrait(rightTraits, "condition");
    return left && right;
  }
  if (source === "non-marker") {
    return hasTrait(leftTraits, "marker") && hasTrait(rightTraits, "marker");
  }
  return false;
}

function physicalHeadSide(match: number, schemaSide: "left" | "right"): "left" | "right" {
  return match === 1 ? schemaSide : schemaSide === "left" ? "right" : "left";
}

function schemaTraitHeadSide(
  schema: ConstructionSchema,
  match: number,
  source: HeadSource | undefined,
  leftTraits: number,
  rightTraits: number
): "left" | "right" | undefined {
  if (!source || source === "none") return undefined;
  if (match !== 3) {
    if (source === "left" || source === "right") return physicalHeadSide(match, source);
    const trait: SignTrait | undefined = source === "administration-head"
      ? "administration-head"
      : source === "method-specialization"
        ? "method-specialization"
        : source === "scope-target"
          ? "scope-target"
          : source === "non-marker"
            ? "marker"
            : undefined;
    if (trait) {
      const leftRequires = schema.left.indexOf(trait) >= 0;
      const rightRequires = schema.right.indexOf(trait) >= 0;
      if (leftRequires !== rightRequires) {
        if (source === "non-marker") return physicalHeadSide(match, leftRequires ? "right" : "left");
        return physicalHeadSide(match, leftRequires ? "left" : "right");
      }
    }
  }
  return rawTraitHeadSide(source, leftTraits, rightTraits);
}

export function selectHpsgConstruction(left: HpsgSign, right: HpsgSign): HpsgConstructionSelection | undefined {
  const leftTraits = signTraits(left);
  const rightTraits = signTraits(right);
  let ambiguousHeadedMatch = false;
  const schemas = INDEXED_CONSTRUCTION_SCHEMAS;
  for (let schemaIndex = 0; schemaIndex < schemas.length; schemaIndex++) {
    const entry = schemas[schemaIndex];
    const schema = entry.schema;
    const match = schemaMatches(entry, leftTraits, rightTraits);
    if (!match) continue;
    if (schema.operation === "scope" && !scopeRequirementSatisfied(left, right)) continue;

    const headed = Boolean(schema.headFrom && schema.headFrom !== "none");
    const headSide = schemaTraitHeadSide(schema, match, schema.headFrom, leftTraits, rightTraits);
    if (headed && !headSide) {
      if (headedMatchIsAmbiguous(schema.headFrom, match, leftTraits, rightTraits)) {
        ambiguousHeadedMatch = true;
      }
      continue;
    }
    if (schema.kind === "generic" && ambiguousHeadedMatch) return undefined;

    return {
      motherType: schema.motherType,
      construction: {
        kind: schema.kind,
        operation: schema.operation ?? "unify",
        headSide,
        leftType: left.type,
        rightType: right.type
      }
    };
  }
  return undefined;
}

/**
 * Select a construction over two already chart-parsed administration clauses.
 * This is the cross-clause counterpart of `selectHpsgConstruction`: the chart
 * daughters retain their own dose/site values while the licensed adjunct
 * daughter scopes over the coordinated phrase. An alternative has no head:
 * neither daughter is privileged as the executable administration.
 */
export function selectHpsgCoordinationScopeConstruction(
  facts: CoordinationScopeFacts
): HpsgCoordinationScopeSelection | undefined {
  const semantic = grammaticalCoordinationScopes(facts)[0];
  if (!semantic) return undefined;
  const operation = semantic.construction.operation;
  return {
    motherType: "coordination-phrase",
    construction: {
      kind: "coordination",
      operation: "scope",
      headSide: operation === "preserve-disjunctive-dosages"
        ? undefined
        : operation === "share-leading-adjuncts" || operation === "inherit-event-timing-administration" ||
          operation === "inherit-event-timing-and-share-trailing-course-duration" ||
          operation === "inherit-administration-head" ||
          operation === "inherit-administration-head-and-share-trailing-course-duration"
          ? "left" : "right",
      leftType: "administration-clause",
      rightType: "administration-clause"
    },
    semantic
  };
}

/**
 * License two complete administration daughters as one dosage with coordinated
 * timing anchors. Sequence and alternative relations remain separate phases;
 * a meal-dash expansion is already one source construction and needs no
 * surface connector relation.
 */
export function selectHpsgTimingAnchorCoordinationConstruction(
  facts: HpsgTimingAnchorCoordinationFacts
): HpsgTimingAnchorCoordinationSelection | undefined {
  const relationLicensed = facts.sameSourceExpansion || Boolean(
    facts.relation?.kind === "coordination"
  );
  const intervalOrigin = facts.relation?.semanticLicense === "interval-origin" &&
    facts.originOfRightInterval === true;
  if (!relationLicensed || !facts.adjacent ||
      !facts.leftComplete || !facts.rightComplete ||
      !facts.sameAdministration || !facts.compatibleMethod ||
      !facts.leftAnchorOnly || !facts.sameScheduleContext ||
      (!intervalOrigin && (!facts.rightAnchorOnly || !facts.addsAnchor))) {
    return undefined;
  }

  return {
    id: intervalOrigin ? "hpsg.cx.regimen.interval-origin" : "hpsg.cx.regimen.coordinated-timing-anchors",
    scheduleComposition: intervalOrigin ? "right-interval" : "union-anchors",
    motherType: "coordination-phrase",
    construction: {
      kind: "coordination",
      operation: "unify",
      headSide: facts.leftHasMethod || !facts.rightHasMethod ? "left" : "right",
      leftType: "administration-clause",
      rightType: "administration-clause"
    }
  };
}


/** Source-typed calendar alternatives can omit a shared clock and head. */
export interface HpsgCalendarClockEllipsisFacts {
  relation: BoundaryRelation;
  adjacent: boolean;
  calendarAlternatives: boolean;
  compatibleAdministration: boolean;
  omittedHead: boolean;
  omittedClock: boolean;
  /** Every antecedent contributes its clock; absence or disagreement blocks binding. */
  donorClocks: readonly (string | undefined)[];
}

export function selectHpsgCalendarClockEllipsisConstruction(
  facts: HpsgCalendarClockEllipsisFacts
): (HpsgConstructionSelection & { id: string; timeOfDay: string[] }) | undefined {
  const clock = facts.donorClocks[0];
  if ((facts.relation.kind !== "coordination" && facts.relation.kind !== "independent") ||
      !facts.adjacent || !facts.calendarAlternatives || !facts.compatibleAdministration ||
      !facts.omittedHead || !facts.omittedClock || clock === undefined ||
      !facts.donorClocks.every(value => value === clock)) return undefined;
  return {
    id: "hpsg.cx.coordination.calendar-clock-ellipsis",
    timeOfDay: [clock],
    motherType: "coordination-phrase",
    construction: {
      kind: "coordination", operation: "scope", headSide: "left",
      leftType: "administration-clause", rightType: "administration-clause"
    }
  };
}

/**
 * A selected shared-polarity link joins the immediately preceding negative
 * daughter. Explicit directives and positive administrations start new groups.
 * Consumers must use the original selected frame order, not a filtered subset.
 */
export function sharedNegativeActionGroupStart(
  frames: readonly AdviceFrame[], endIndex = frames.length - 1
): number | undefined {
  if (frames[endIndex]?.polarity !== AdvicePolarity.Negate) return undefined;
  let start = endIndex;
  while (start > 0 && frames[start].polaritySource === "shared" &&
      frames[start - 1].polarity === AdvicePolarity.Negate) start--;
  return start;
}

function directiveTemporalArgument(argument: AdviceArgument, frame: AdviceFrame): boolean {
  return argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Time ||
    (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Result) &&
      relationHasSemanticClass(argument.relation ?? frame.relation, "temporal");
}

/**
 * The existing typed coordination owns one directive's polarity and modality.
 * A trailing temporal qualification applies to every daughter of that selected
 * group. Explicit local temporal scope remains local; material
 * and Amount arguments never become shared temporal qualifications.
 */
export function composeCoordinatedActionDirective(
  frames: AdviceFrame[],
  right: AdviceFrame,
  coordination: "conjunction" | "disjunction" | "unknown",
  explicitRightDirective: boolean,
  localModifierSpan?: TextRange
): AdviceFrame {
  const left = frames[frames.length - 1];
  if (coordination === "unknown" || explicitRightDirective || left?.polarity !== AdvicePolarity.Negate)
    return right;
  const scopedRight: AdviceFrame = { ...right, polarity: AdvicePolarity.Negate,
    polaritySource: "shared", force: AdviceForce.Warning, modality: right.modality ?? left.modality };
  const qualification = right.args.filter(argument => directiveTemporalArgument(argument, right) &&
      (!localModifierSpan || argument.span?.start !== localModifierSpan.start || argument.span.end !== localModifierSpan.end))
    .map(argument => {
      // A copied temporal target keeps the governor owned by its source frame.
      // A bare Duration has its own default, not the following event's relation.
      const inherited = !argument.relation && argument.role !== AdviceArgumentRole.Duration &&
        (relationHasSemanticClass(right.relation, "temporal") ||
          argument.role === AdviceArgumentRole.Time && relationHasGrammarFeature(right.relation, "timeComplement"));
      return inherited ? { ...argument, relation: right.relation } : argument;
    });
  if (qualification.length) {
    const groupStart = sharedNegativeActionGroupStart(frames)!;
    for (let index = groupStart; index < frames.length; index++) {
      const daughter = frames[index];
      if (!daughter.args.some(argument => directiveTemporalArgument(argument, daughter)))
        frames[index] = { ...daughter, args: [...daughter.args, ...qualification] };
    }
  }
  return scopedRight;
}

/** A contact clause licenses a preposed physical theme, as in a directive
 * preventing a bottle tip from touching the eye. A nominal and contact head
 * are required; the causative marker cannot turn an ordinary GIVE into this
 * construction or spread negation to an unrelated following action.
 */
export function licensesPreposedContactTheme(
  role: AdviceArgumentRole,
  semanticClass?: string
): boolean {
  return semanticClass === "contact" && (
    role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme ||
    role === AdviceArgumentRole.Container
  );
}

/** Compose the two contact participants under their existing directive scope. */
export function composePreposedContactTheme(
  frame: AdviceFrame,
  theme: AdviceArgument
): AdviceFrame {
  if (!licensesPreposedContactTheme(theme.role, frame.predicate.semanticClass)) return frame;
  return {
    ...frame,
    relation: frame.relation ?? AdviceRelation.To,
    args: [{ ...theme, role: AdviceArgumentRole.Theme }, ...frame.args]
  };
}

export interface ParsedMedicationGuard {
  condition: MedicationCondition;
  start: number;
  markerEnd: number;
  end: number;
  /** Administration head already selected by the guard's consequent construction. */
  administrationStart?: number;
  /** Selected registered withholding consequent; it does not administer a choice dose. */
  withholdingConsequent?: true;
  text: string;
  otherwiseHold: boolean;
  otherwise?: { start: number; end: number };
  alternative?: { start: number; end: number };
  /** Selected positive alternative dose, with an explicit or omitted administration head. */
  alternativeDoseStart?: number;
  /** Authoritative typed derivation reused by the main clause chart. */
  sign: HpsgSign;
}
interface GuardHead { name: string; unit?: string }
interface GuardConstituentContext {
  options?: ParseOptions;
  lexicon: MedicationConditionLexicalFeatures;
  marker?: NonNullable<ReturnType<typeof medicationGuardLeadLexeme>>["marker"];
  source: string;
  range: { start: number; end: number };
  /** Licensed by a registered withholding action with a medication-dose object. */
  withholdingConsequent?: true;
  proceduralList?: true;
}

/** A coordinate can share only the last explicitly typed measurement head. */
function guardMeasurementHead(value: HpsgGuardExpression): GuardHead | undefined {
  if (value.kind === "predicate" && value.value.kind === "measurement") {
    return { name: value.value.name, ...(value.value.unit ? { unit: value.value.unit } : {}) };
  }
  if (value.kind === "coordination" && value.parts.length) {
    return guardMeasurementHead(value.parts[value.parts.length - 1]);
  }
  return undefined;
}

/** Discharge a missing comparison head across a licensed coordinate daughter. */
function bindGuardMeasurementHead(value: HpsgGuardExpression, head?: GuardHead): HpsgGuardExpression {
  if (value.kind === "measurement-complement" && head) {
    return { kind: "predicate", value: {
      kind: "measurement", name: head.name, operation: value.operation, value: value.value,
      ...(value.unit || head.unit ? { unit: value.unit ?? head.unit } : {}), text: value.text
    } };
  }
  if (value.kind === "coordination") {
    let shared = head;
    const parts = value.parts.map(part => {
      const resolved = bindGuardMeasurementHead(part, shared);
      shared = guardMeasurementHead(resolved);
      return resolved;
    });
    return { ...value, parts };
  }
  return value;
}

/** Project a completed predicate constituent without further surface analysis. */
function guardPredicateValue(value: HpsgGuardExpression, eligibility?: GuardConstituentContext): MedicationCondition {
  switch (value.kind) {
    case "predicate": {
      const predicate = value.value;
      let wording = predicate.kind === "state" && value.instruction?.condition.aspect
        ? value.instruction.condition : undefined;
      if (eligibility && predicate.kind === "state") {
        const options = eligibility.options;
        // Preserve an exact configured state before trying registered morphology.
        // Opaque history/activity predicates keep their existing name and text.
        let name = predicate.name;
        const stockText = predicate.text !== name ? resolveSymptomDefinition(predicate.text) : undefined;
        const configuredText = (options?.prnReasonMap || options?.symptomMap) && predicate.text !== name
          ? resolveSymptomDefinition(predicate.text, options?.prnReasonMap, options?.symptomMap) : undefined;
        const customText = configuredText && (!stockText ||
          configuredText.coding?.system !== stockText.coding?.system ||
          configuredText.coding?.code !== stockText.coding?.code) ? configuredText : undefined;
        let definition = customText ??
          resolveSymptomDefinition(name, options?.prnReasonMap, options?.symptomMap) ??
          configuredText ?? stockText;
        if (!definition) {
          name = normalizeMedicationConditionStateText(predicate.text, eligibility.lexicon, true);
          if (name !== predicate.name) {
            definition = resolveSymptomDefinition(name, options?.prnReasonMap, options?.symptomMap);
            if (definition && !wording && !medicationConditionStateWordingCovered(predicate.text, name, eligibility.lexicon)) {
              // Nominal lookup identifies the finding, not an unrepresented
              // qualifier such as onset. Keep the complete observed predicate.
              wording = { role: AdviceArgumentRole.Condition, text: predicate.text };
              if (value.instruction?.condition.span) wording.span = value.instruction.condition.span;
            }
          }
        }
        const coding = definition?.coding;
        if (coding?.system && coding.code) {
          // The exact selected finding owns identity; retain the authored aspect and wording.
          if (wording?.aspect) wording = { ...wording, coding, codings: [coding] };
          const { system, code, version, display } = coding;
          // Finding lookup may normalize the nominal, but the observation key remains authored.
          return { ...predicate, finding: { system, code, ...(version ? { version } : {}), ...(display ? { display } : {}) },
            ...(wording ? { wording } : {}) };
        }
      }
      return predicate.kind === "state" && wording ? { ...predicate, wording } : predicate;
    }
    case "measurement-complement": return { kind: "text", text: value.text };
    case "negation": return { kind: "not", condition: guardPredicateValue(value.operand, eligibility) };
    case "coordination": return { kind: value.operator, conditions: value.parts.map(part => guardPredicateValue(part, eligibility)) };
  }
}
/** Whole-day invariance is a compositional predicate type, not a text test. */
function guardExpressionHasDayDomain(value: HpsgGuardExpression): boolean {
  if (value.kind === "predicate") return value.dayInvariant === true;
  if (value.kind === "negation") return guardExpressionHasDayDomain(value.operand);
  return value.kind === "coordination" && value.parts.length > 0 &&
    value.parts.every(guardExpressionHasDayDomain);
}

export function guardHasMeasurement(value: MedicationCondition): boolean {
  return value.kind === "measurement" ||
    (value.kind === "all" || value.kind === "any") && value.conditions.some(guardHasMeasurement) ||
    value.kind === "not" && guardHasMeasurement(value.condition);
}

/** Only the final predicate daughter supplies scope for a following limit or prospective course. */
function guardFinalPredicateScope(
  value: HpsgGuardExpression, selected: MedicationCondition,
  lexicon: MedicationConditionLexicalFeatures, options?: ParseOptions
): MaximumPredicateScope {
  // The composed guard has already selected any normalized finding.
  // Descend through the matching final operand, including outer Unless.
  while (selected.kind === "not") selected = selected.condition;
  if (value.kind === "coordination") {
    const last = value.parts[value.parts.length - 1];
    const condition = selected.kind === value.operator && selected.conditions[selected.conditions.length - 1];
    return last && condition ? guardFinalPredicateScope(last, condition, lexicon, options) : "unresolved";
  }
  if (value.kind === "negation") return guardFinalPredicateScope(value.operand, selected, lexicon, options);
  if (value.kind !== "predicate") return "unresolved";
  if (value.value.kind === "measurement") return "measurement";
  // A selected finding or persistence qualifier already closes the predicate.
  if (value.value.kind === "state" && selected.kind === "state" &&
      (selected.finding || selected.wording?.aspect)) return "condition";
  return value.value.kind === "state" && Boolean(resolveSymptomDefinition(
      value.value.name, options?.prnReasonMap, options?.symptomMap)) ||
    value.dayInvariant === true || value.value.kind === "text" &&
      medicationConditionAtomLexeme(value.value.text, lexicon).licensesBareIf === true
    ? "condition" : "unresolved";
}

/** Create a binary feature-structure derivation from already licensed daughters. */
function guardMother(
  left: HpsgSign, right: HpsgSign, type: HpsgType,
  synsem: HpsgSynsem, rule: string, headSide?: "left" | "right"
): HpsgSign | undefined {
  const fs = combineSignFeatureStructures(left.fs, right.fs, type, headSide, synsem);
  if (!fs) return undefined;
  const seen = new Set<number>();
  const tokens = [...left.tokens, ...right.tokens].filter(token => {
    if (seen.has(token.index)) return false;
    seen.add(token.index); return true;
  }).sort((a, b) => a.index - b.index);
  const consumedTokenIndices = tokens.map(token => token.index);
  return { type, synsem, fs, tokens,
    span: { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) },
    construction: { kind: type === "guard-predicate-phrase" ? "coordination" :
        type === "guard-coordination-tail" || type === "guard-negation-phrase" ? "head-complement" : "head-marker",
      operation: "unify", headSide, leftType: left.type, rightType: right.type },
    consumedTokenIndices,
    evidence: [...left.evidence, ...right.evidence, { rule, tokenIndices: consumedTokenIndices }],
    score: left.score + right.score + 1 };
}

/** A Boolean coordinator selects a predicate complement, never a dosage. */
const GUARD_COORDINATOR_COMPLEMENT: HpsgPhraseRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.coordinator-complement",
  combine(_context, left, right) {
    const operator = left.synsem.cont.guard?.operator;
    const predicate = right.synsem.cont.guard;
    if ((operator !== "all" && operator !== "any") || !predicate?.expression) return undefined;
    const term = predicate.expression;
    const expression = term.kind === "predicate" && term.instruction?.closingAspect
      ? { ...term, instruction: { ...term.instruction, overtCoordinator: true as const } } : term;
    return guardMother(left, right, "guard-coordination-tail", {
      head: {}, valence: {}, cont: { guard: { ...predicate, expression, operator } }
    }, this.id, "left");
  }
};

/** A lexical negator selects exactly one predicate daughter. */
const GUARD_NEGATED_PREDICATE: HpsgPhraseRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.negated-predicate",
  combine(_context, left, right) {
    const predicate = right.synsem.cont.guard;
    if (left.synsem.cont.guard?.operator !== "not" || !predicate?.expression) return undefined;
    return guardMother(left, right, "guard-negation-phrase", {
      head: {}, valence: {}, cont: { guard: {
        expression: { kind: "negation", operand: predicate.expression },
        ...(predicate.observationDuration ? { observationDuration: true as const } : {}),
        ...(predicate.licensesBareIf ? { licensesBareIf: true as const } : {})
      } }
    }, this.id, "left");
  }
};

/** Overt and list-elliptic coordination share the same typed mother. */
function coordinateGuardPredicates(left: HpsgSign, right: HpsgSign,
  operator: "all" | "any", rule: string): HpsgSign | undefined {
  const first = left.synsem.cont.guard, tail = right.synsem.cont.guard;
  if (!first?.expression || !tail?.expression) return undefined;
  const last = bindGuardMeasurementHead(tail.expression, guardMeasurementHead(first.expression));
  const parts = first.expression.kind === "coordination" && first.expression.operator === operator
    ? [...first.expression.parts, last] : [first.expression, last];
  return guardMother(left, right, "guard-predicate-phrase", {
    head: {}, valence: {}, cont: { guard: {
      expression: { kind: "coordination", operator, parts },
      ...(first.marker && first.marker === tail.marker ? { marker: first.marker } : {}),
      // Only the final observation can border a following prospective course.
      ...(tail.observationDuration ? { observationDuration: true as const } : {}),
      ...(first.licensesBareIf || tail.licensesBareIf ? { licensesBareIf: true as const } : {})
    } }
  }, rule);
}

/** Boolean coordination and measurement-head ellipsis share this construction. */
const GUARD_PREDICATE_COORDINATION: HpsgPhraseRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.predicate-coordination",
  combine(_context, left, right) {
    const operator = right.synsem.cont.guard?.operator;
    return operator === "all" || operator === "any"
      ? coordinateGuardPredicates(left, right, operator, this.id) : undefined;
  }
};

/** IF/UNLESS selects a complete predicate; bare symptom IF remains PRN syntax. */
const MEDICATION_GUARD_HEAD: HpsgPhraseRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.head-predicate",
  combine(context, left, right) {
    const marker = left.synsem.cont.guard?.marker, predicate = right.synsem.cont.guard;
    if (!marker || !predicate?.expression) return undefined;
    const positive = guardPredicateValue(predicate.expression,
      left.synsem.cont.guard?.intervalEligibility || context.withholdingConsequent ? context : undefined);
    if (marker === "if" && !predicate.licensesBareIf && !guardHasMeasurement(positive) &&
        !context.withholdingConsequent) return undefined;
    // Explicit coordinated guard heads have already scoped each exception.
    const condition: MedicationCondition = marker === "unless" && predicate.marker !== "unless"
      ? { kind: "not", condition: positive } : positive;
    const result = guardMother(left, right, "medication-guard-phrase", {
      head: {}, valence: {}, cont: { clauseKind: "administration", clinicalAdjunct: {
        condition, localRanges: [context.range],
        ...(guardExpressionHasDayDomain(predicate.expression) ? { calendarDayCondition: condition } : {}),
        evidence: [{ rule: this.id, kind: "condition", ranges: [context.range] }]
      } }
    }, this.id, "left");
    if (result) result.score = 56 + result.consumedTokenIndices.length;
    return result;
  }
};

/** Attach already typed procedural withholding/target scope to the same guard
 * derivation. This retains the predicate daughters in the clause feature graph.
 * @param guard Selected conditional head/predicate analysis.
 * @param scope Existing clinical scope sign (including otherwise-hold ownership).
 */
export function scopeMedicationGuardSign(guard: ParsedMedicationGuard, scope: HpsgSign): HpsgSign {
  const dayPredicate = guard.sign.synsem.cont.clinicalAdjunct?.calendarDayCondition;
  const adjunct = scope.synsem.cont.clinicalAdjunct;
  const condition = adjunct?.condition;
  // A scoped HOLD can negate the guard. Invariance survives that operator,
  // but never transfers to a distinct or newly mixed clinical predicate.
  const retainsDayDomain = dayPredicate && condition && (
    equalStructuredValues(condition, dayPredicate) ||
    condition.kind === "not" && equalStructuredValues(condition.condition, dayPredicate) ||
    dayPredicate.kind === "not" && equalStructuredValues(dayPredicate.condition, condition));
  const synsem = retainsDayDomain ? { ...scope.synsem, cont: { ...scope.synsem.cont,
    clinicalAdjunct: { ...adjunct!, calendarDayCondition: condition } } } : scope.synsem;
  const result = guardMother(guard.sign, scope, "medication-guard-phrase", synsem,
    "hpsg.cx.guard.administration-scope", "left");
  if (!result) return scope;
  // Scope realization does not gain extra ranking weight merely for having
  // retained its derivation: candidate ranking remains source-meaning based.
  result.score = scope.score;
  return result;
}

/** A complete unmarked duration belongs to its single measurement observation.
 * Retain that whole predicate as opaque; no treatment course or elapsed-history
 * execution meaning follows from recognizing the duration's lexical extent. */
function measurementObservationDuration(
  context: GuardConstituentContext, tokens: Token[], start: number, end: number
): ReturnType<typeof medicationConditionAtomLexeme> | undefined {
  const boundary = tokens.findIndex(token => token.sourceStart >= end);
  const limit = boundary < 0 ? tokens.length : boundary;
  if (!limit || tokens[limit - 1].sourceEnd !== end) return undefined;
  for (let index = limit - 2; index >= 0 && tokens[index].sourceStart > start; index--) {
    const token = tokens[index];
    if (!DURATION_LEAD_TOKENS.has(normalizeTokenLower(token))) continue;
    const bounded = { tokens, limit };
    const duration = clinicalDurationAt(bounded, index + 1, true);
    if (!duration) continue;
    if (duration.end !== limit) {
      // A complete episode count can qualify the observation itself. Retain
      // that whole opaque guard so its count cannot become a separate limit.
      const episodes = maximumOccurrenceAt(bounded, duration.end);
      if (episodes?.occurrenceScope !== "generic" || episodes.headStart + episodes.tokens.length !== limit ||
          isIndependentMaximum(bounded, duration.end, episodes, "condition")) continue;
    }
    const headText = context.source.slice(start, token.sourceStart).trim();
    // An ordinary Boolean head keeps its original tree and independent scope.
    if (conditionNegationPrefixLength(headText, context.lexicon) !== undefined ||
        conditionSourceLexemes(context.source, start, token.sourceStart, context.lexicon)
          .some(term => term.operator !== undefined)) continue;
    const head = medicationConditionAtomLexeme(headText, context.lexicon).expression;
    if (head?.kind !== "predicate" || head.value.kind !== "measurement") continue;
    return { expression: { kind: "predicate",
      value: { kind: "text", text: context.source.slice(start, end) } }, observationDuration: true, licensesBareIf: true };
  }
  return undefined;
}

/** The additive connector of one mixed-number duration ("1 and a half hours")
 * belongs to its operand; it does not coordinate two observations. */
function joinMixedDurationTerms<T extends { start: number; end: number; operator?: unknown }>(
  tokens: Token[], terms: T[]
): T[] {
  for (let index = terms.length - 2; index > 0; index--) {
    const term = terms[index];
    if (!term.operator) continue;
    const connector = tokens.findIndex(token => token.sourceStart >= term.start);
    const duration = connector > 0 ? clinicalDurationAt({ tokens, limit: tokens.length }, connector - 1) : undefined;
    if (duration && duration.end > connector + 1)
      terms.splice(index - 1, 3, { ...terms[index - 1], end: terms[index + 1].end });
  }
  return terms;
}

/** A later UNLESS opening its own exception clause. */
function startsException(context: GuardConstituentContext, term: { start: number; end: number; operator?: unknown }) {
  if (term.operator) return undefined;
  const lead = medicationGuardLeadLexeme(context.source.slice(term.start, term.end), true, context.lexicon);
  return lead?.start === 0 && lead.marker === "unless" ? lead : undefined;
}

/** Bounded predicate grammar driver. AND closes before OR; actual meanings and
 * ellipsis are contributed only by the typed phrase rules above. */
function guardPredicateConstituent(
  context: GuardConstituentContext, tokens: Token[], start: number, end: number
): HpsgSign | undefined {
  // Candidate and final predicates share the same lexical extent; the enclosing
  // guard retains its independent source range, including a consequent delimiter.
  while (start < end && /\s/u.test(context.source[start])) start++;
  while (end > start && /[\s.!?;,]/u.test(context.source[end - 1])) end--;
  if (start >= end) return undefined;
  const tokenRange = (from: number, to: number) => tokens.filter(token => token.sourceStart < to && from < token.sourceEnd);
  const atom = (from: number, to: number, coordinated = false,
    selected?: HpsgInstructionPredicateSelection,
    selectedGuard?: ReturnType<typeof medicationConditionAtomLexeme>): HpsgSign | undefined => {
    const members = tokenRange(from, to);
    if (!members.length) return undefined;
    if (coordinated) {
      const lead = medicationGuardLeadLexeme(context.source.slice(from, to), true, context.lexicon);
      if (lead?.start === 0 && (lead.marker !== "unless" || context.marker === "unless")) {
        let predicateStart = from + lead.end;
        while (predicateStart < to && /\s/u.test(context.source[predicateStart])) predicateStart++;
        const markerTokens = tokenRange(from, from + lead.end), predicate = atom(predicateStart, to);
        if (markerTokens.length && predicate) {
          // A repeated positive lead marks this predicate daughter. Repeated
          // exception heads are scoped separately by the clause driver below.
          const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.guard.marker", tokens: markerTokens,
            synsem: { head: {}, valence: {}, cont: { guard: { marker: lead.marker } } }, score: 1 });
          const expression = predicate.synsem.cont.guard?.expression;
          const synsem = expression?.kind === "predicate" && expression.instruction ? {
            ...predicate.synsem, cont: { ...predicate.synsem.cont, guard: { ...predicate.synsem.cont.guard!,
              expression: { ...expression, instruction: { ...expression.instruction, ownLead: true as const } } } }
          } : predicate.synsem;
          return guardMother(marker, predicate, "head-marker-phrase", synsem,
            "hpsg.cx.guard.coordinated-marker", "right");
        }
      }
    }
    const text = context.source.slice(from, to);
    const prefixLength = conditionNegationPrefixLength(text, context.lexicon);
    if (prefixLength !== undefined) {
      const negatorTokens = tokenRange(from, from + prefixLength);
      const complement = atom(from + prefixLength, to);
      if (negatorTokens.length && complement) {
        const negator = lexicalSign({ type: "guard-operator-sign", rule: "hpsg.lex.guard.predicate-negation",
          tokens: negatorTokens, synsem: { head: {}, valence: {}, cont: { guard: { operator: "not" } } }, score: 1 });
        return GUARD_NEGATED_PREDICATE.combine(context, negator, complement);
      }
    }
    let guard = selectedGuard ?? medicationConditionAtomLexeme(text, context.lexicon);
    // Whole coordination cannot itself be one observation. Apply the
    // existing observation rule to its bounded, unselected daughters.
    if ((from !== start || to !== end) && !selected && !selectedGuard && !guard.licensesBareIf)
      guard = measurementObservationDuration(context, members, from, to) ?? guard;
    // Intrinsic predicate wording belongs to the guard daughter in either scope.
    if (guard.expression?.kind === "predicate" &&
        (guard.expression.value.kind === "state" || guard.expression.value.kind === "text")) {
      const instruction = selected ?? selectInstructionCondition(text, context.options,
        guard.expression.value.kind === "state" ? guard.expression.value.name : undefined);
      if (instruction) guard.expression.instruction = instruction;
    }
    if (!guard.licensesBareIf && guard.expression?.kind === "predicate" &&
        isNegativeAdministrationAbility(members, context.options)) guard.licensesBareIf = true;
    if (!guard.licensesBareIf && guard.expression?.kind === "predicate") {
      const lead = context.lexicon.activityConcernLead?.exec(text);
      let head: Token | undefined, tail: RegExpExecArray | null | undefined;
      if (lead?.index === 0) {
        const headStart = from + lead[0].length;
        head = members.find(token => token.sourceStart === headStart);
      } else {
        tail = context.lexicon.activityConcernTail?.exec(text);
        const first = members[0];
        if (tail && tail.index + tail[0].length === text.length && first.sourceStart === from &&
            first.sourceEnd <= from + tail.index) head = first;
      }
      if (head) {
        const alias = key(head);
        const action = resolveMedicationInstructionAction(alias, context.options);
        if (action?.primaryAdministrationHead || action?.definesDose && action.administrationMethod) {
          if (tail) {
            // A trailing qualifier closes the selected activity and its overt object.
            const object = context.source.slice(head.sourceEnd, from + tail.index).trim();
            const concept = object && resolveMedicationInstructionConcept(object, context.options);
            if (!object || concept && (concept.role === AdviceArgumentRole.Object || concept.code === "product")) {
              guard.licensesBareIf = true;
            }
          } else if (isMedicationInstructionActivityOnlyAlias(action, alias)) {
            guard.licensesBareIf = true;
          }
        }
      }
    }
    return lexicalSign({ type: "guard-predicate-sign", rule: "hpsg.lex.guard.predicate-atom", tokens: members,
      synsem: { head: {}, valence: {}, cont: { guard } }, score: members.length });
  };
  const surface = context.source.slice(start, end);
  const counted = context.lexicon.countedAdviceSituation?.(surface);
  if (counted && !surface.slice(counted.end).trim()) return atom(start, end);
  const selectedWhole = context.proceduralList && selectInstructionCondition(surface, context.options);
  if (selectedWhole) return atom(start, end, false, selectedWhole);
  const whole = medicationConditionAtomLexeme(surface, context.lexicon);
  if (whole.licensesBareIf && whole.expression?.kind === "predicate" &&
      whole.expression.value.kind === "text" && !whole.expression.dayInvariant) return atom(start, end);
  const observation = !whole.licensesBareIf && measurementObservationDuration(context, tokens, start, end);
  if (observation) return atom(start, end, false, undefined, observation);
  const terms = joinMixedDurationTerms(tokens,
    conditionSourceLexemes(context.source, start, end, context.lexicon));
  // Only a procedural list with an overt, uniform closing coordinator can
  // license unmarked members. Every member must be an exact coded predicate;
  // unknown prose and mixed Boolean groups retain their original atom.
  const closing = context.proceduralList && terms.length > 2 ? terms[terms.length - 2].operator : undefined;
  const listOperator = closing && terms.every(term => !term.operator || term.operator === closing) ? closing : undefined;
  const knownLeaf = (from: number, to: number): HpsgInstructionPredicateSelection | undefined => {
    const raw = context.source.slice(from, to).trim();
    const lexical = medicationConditionAtomLexeme(raw, context.lexicon).expression;
    return lexical?.kind === "predicate" &&
      (lexical.value.kind === "state" || lexical.value.kind === "text")
      ? selectInstructionCondition(raw, context.options, lexical.value.kind === "state" ? lexical.value.name : undefined)
      : undefined;
  };
  const listAtom = (from: number, to: number, coordinated: boolean): HpsgSign | undefined => {
    if (!listOperator) return undefined;
    const selected = knownLeaf(from, to);
    if (selected) return atom(from, to, coordinated, selected);
    const members = tokenRange(from, to);
    if (members.length < 2 || members.length > 32) return undefined;
    let cursor = 0, count = 0;
    let result: HpsgSign | undefined;
    while (cursor < members.length) {
      if (members[cursor].original === ",") return undefined;
      let selectedEnd = -1;
      let selectedLeaf: HpsgInstructionPredicateSelection | undefined;
      for (let last = Math.min(cursor + 7, members.length - 1); last >= cursor; last--) {
        const next = members[last + 1];
        if (members[last].original === ",") continue;
        if (next && next.original !== "," &&
            !/^\s+$/u.test(context.source.slice(members[last].sourceEnd, next.sourceStart))) continue;
        const candidate = knownLeaf(members[cursor].sourceStart, members[last].sourceEnd);
        if (candidate) {
          selectedEnd = last; selectedLeaf = candidate; break;
        }
      }
      if (selectedEnd < 0 || ++count > 8) return undefined;
      const daughter = atom(members[cursor].sourceStart, members[selectedEnd].sourceEnd, false, selectedLeaf);
      if (!daughter) return undefined;
      result = result ? coordinateGuardPredicates(result, daughter, listOperator,
        "hpsg.cx.guard.predicate-list-coordination") : daughter;
      if (!result) return undefined;
      cursor = selectedEnd + 1;
      if (members[cursor]?.original === ",") cursor++;
    }
    return count > 1 ? result : undefined;
  };
  const nodes: HpsgSign[] = [], operators: HpsgSign[] = [];
  const reduce = (values = nodes, joins = operators): boolean => {
    const operator = joins.pop(), right = values.pop(), left = values.pop();
    if (!operator || !right || !left) return false;
    const tail = GUARD_COORDINATOR_COMPLEMENT.combine(context, operator, right);
    const mother = tail && GUARD_PREDICATE_COORDINATION.combine(context, left, tail);
    if (!mother) return false;
    values.push(mother); return true;
  };
  // A repeated UNLESS names another exception, and any one exception withholds
  // the dose. "And unless" negates each clause; an "or" between exceptions never
  // cancels one, so the outer head negates them together. Coordinators inside a
  // clause still belong to that clause's single exception.
  const sharedException = context.marker === "unless" && terms.some((term, index) => index > 0 &&
    terms[index - 1].operator === "any" && startsException(context, term));
  let clauses: HpsgSign[] | undefined, clauseJoins: HpsgSign[] | undefined;
  let markerStart = context.range.start, markerEnd = start;
  const closeException = (predicate: HpsgSign): HpsgSign | undefined => {
    const guard = predicate.synsem.cont.guard;
    const markerTokens = tokenRange(markerStart, markerEnd);
    if (!guard?.expression || !markerTokens.length) return undefined;
    const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.guard.marker", tokens: markerTokens,
      synsem: { head: {}, valence: {}, cont: { guard: { marker: "unless" } } }, score: 1 });
    return guardMother(marker, predicate, "head-marker-phrase", sharedException ? predicate.synsem : {
      head: {}, valence: {}, cont: { guard: { ...guard, marker: "unless",
        expression: { kind: "negation", operand: guard.expression } } }
    }, "hpsg.cx.guard.coordinated-marker", "right");
  };
  for (const term of terms) {
    if (!term.operator) {
      const repeated = context.marker === "unless" && operators.length ? startsException(context, term) : undefined;
      if (repeated) {
        const join = operators.pop()!;
        while (operators.length) if (!reduce()) return atom(start, end);
        const previous = nodes.length === 1 ? closeException(nodes.pop()!) : undefined;
        if (!previous) return atom(start, end);
        (clauses ??= []).push(previous);
        clauseJoins ??= [];
        while (clauseJoins.length) if (!reduce(clauses, clauseJoins)) return atom(start, end);
        clauseJoins.push(sharedException ? { ...join,
          synsem: { ...join.synsem, cont: { ...join.synsem.cont, guard: { operator: "any" } } } } : join);
        markerStart = term.start;
        markerEnd = term.start + repeated.end;
        const sign = atom(markerEnd, term.end);
        if (!sign) return undefined;
        nodes.push(sign);
      } else {
        const sign = listOperator ? listAtom(term.start, term.end, operators.length > 0) ??
          atom(term.start, term.end, operators.length > 0) : atom(term.start, term.end, operators.length > 0);
        if (!sign) return undefined;
        nodes.push(sign);
      }
    } else {
      const members = tokenRange(term.start, term.end);
      if (!members.length || !nodes.length) return atom(start, end);
      while (operators.length && (operators[operators.length - 1].synsem.cont.guard?.operator === "all" || term.operator === "any")) {
        if (!reduce()) return atom(start, end);
      }
      operators.push(lexicalSign({ type: "guard-operator-sign", rule: "hpsg.lex.guard.boolean-operator", tokens: members,
        synsem: { head: {}, valence: {}, cont: { guard: { operator: term.operator } } }, score: 1 }));
    }
  }
  while (operators.length) if (!reduce()) return atom(start, end);
  if (clauses && clauseJoins) {
    const last = nodes.length === 1 ? closeException(nodes[0]) : undefined;
    if (!last) return atom(start, end);
    clauses.push(last);
    while (clauseJoins.length) if (!reduce(clauses, clauseJoins)) return atom(start, end);
  }
  const result = clauses?.[0] ?? (nodes.length === 1 ? nodes[0] : atom(start, end));
  const guard = result?.synsem.cont.guard;
  if (!result || !guard?.expression) return result;
  let expression = shareGuardClosingAspect(guard.expression, context.lexicon);
  // "No A or B" excludes both bare findings. Independently qualified clauses keep their own polarity.
  if (expression.kind === "coordination" && expression.operator === "any" &&
      expression.parts[0]?.kind === "negation" && context.lexicon.negationPrefix.exec(surface)?.[1]) {
    const parts = [expression.parts[0].operand, ...expression.parts.slice(1)];
    if (parts.every(part => part.kind === "predicate" && part.instruction?.bareNominal))
      expression = { kind: "coordination", operator: "all", parts: parts.map(operand => ({ kind: "negation", operand })) };
  }
  return expression === guard.expression ? result : { ...result,
    synsem: { ...result.synsem, cont: { ...result.synsem.cont, guard: { ...guard, expression } } } };
}

type InstructionConditionLeaf = Extract<CanonicalInstructionCondition, { text: string }>;
type InstructionConditionSelection = Omit<HpsgInstructionPredicateSelection, "condition">;

function withInstructionConditionAspect(
  leaf: InstructionConditionLeaf, aspect: NonNullable<InstructionConditionLeaf["aspect"]>
): InstructionConditionLeaf {
  // Keep the selected aspect and its qualifier text. Persistence has no
  // exact registered qualifier code. Existing components remain authoritative.
  if (aspect === "persists")
    return { ...leaf, aspect, components: [...(leaf.components ?? []),
      { role: "qualifier", text: persistenceQualifierText }] };
  const coding = { system: "http://snomed.info/sct", code: "230993007", display: "Worsening (qualifier value)" };
  return { ...leaf, aspect, components: [...(leaf.components ?? []),
    { role: "qualifier", text: coding.display, coding }] };
}

function instructionConditionAtom(body: string, options?: ParseOptions, normalized?: string,
  selection?: InstructionConditionSelection): InstructionConditionLeaf | undefined {
  const locale = inferMedicationLocale(body, options?.locale);
  const adapter = getInstructionActionLocaleAdapter(locale);
  const lexicon = medicationConditionLexicalFeatures(locale);
  const counted = lexicon.countedAdviceSituation?.(body);
  if (counted && !body.slice(counted.end).trim()) {
    const concept = resolveMedicationInstructionConcept(counted.conceptId, options);
    if (concept?.role === AdviceArgumentRole.Condition) {
      const leaf = argumentFromConceptDefinition(concept,body);
      const components = leaf.components ?? (leaf.coding ? [{role:"head" as const,text:leaf.normalized ?? body,coding:leaf.coding}] : []);
      if (counted.consecutive) components.push({role:"qualifier",text:"consecutive"});
      const quantity = {value:counted.count,unit:counted.unit,...(counted.comparator ? {comparator:counted.comparator}: {})};
      // The code belongs to the underlying situation, not the entire
      // counted proposition. Preserve a typed quantity and composition.
      const result:AdviceArgument = {...leaf,normalized:body,coding:undefined,codings:undefined,components,quantity};
      const i18n:Record<string,string> = {};
      for(const language of Object.keys(leaf.i18n??{})){
        const provider=getInstructionActionLocaleAdapter(language);
        const rendered=provider.locale===language ? provider.renderCountedAdviceSituation?.(result) : undefined;
        if(rendered)i18n[language]=rendered;
      }
      i18n[locale]=body;
      return {...result,i18n};
    }
  }
  // Exact identity owns the complete wording; lexical morphology separately
  // distinguishes a bare nominal from an already finite proposition.
  const complete = resolveMedicationInstructionConcept(body, options);
  const completeInstruction = complete?.role === AdviceArgumentRole.Condition || complete?.conditionEvent
    ? complete : undefined;
  const completeSymptom = completeInstruction ? undefined : resolveSymptomDefinition(body, options?.symptomMap);
  const space = body.indexOf(" ");
  const articleSymptom = !completeInstruction && !completeSymptom && space > 0 &&
    INSTRUCTION_NOMINAL_ARTICLES.has(body.slice(0, space).toLowerCase())
    ? resolveSymptomDefinition(body.slice(space + 1).trim(), options?.symptomMap) : undefined;
  const completeFinding = completeInstruction ?? completeSymptom ?? articleSymptom;
  // Exact identity owns wording, while the same lexical morphology still
  // distinguishes a bare nominal from an already finite configured predicate.
  const morphology = !completeFinding || Boolean(selection);
  const persistence = morphology ? adapter.parseConditionPersistence(body) : { body, persists: false };
  const worsening = morphology && !persistence.persists && adapter.parseConditionWorsening?.(body);
  const authoredSurface = completeFinding ? body : worsening || persistence.body;
  const surface = completeFinding ? body
    : normalizeMedicationConditionStateText(authoredSurface, lexicon, true);
  // Reuse the exact-surface selection, including a miss, before resolving
  // genuinely transformed wording through the same registry.
  const definition = completeInstruction ?? (completeSymptom ? undefined :
    (authoredSurface === body ? complete : resolveMedicationInstructionConcept(authoredSurface, options)) ??
    (surface !== authoredSurface ? resolveMedicationInstructionConcept(surface, options) : undefined));
  let leaf: AdviceArgument | undefined;
  if (definition?.role === AdviceArgumentRole.Condition || definition?.conditionEvent) {
    leaf = { ...argumentFromConceptDefinition(definition, body), role: AdviceArgumentRole.Condition };
  } else {
    // "Sleeping" is a PRN alias of insomnia, but as a condition it is the state itself.
    const symptom = isConditionState(surface) && completeSymptom?.coding?.code !== undefined &&
        completeSymptom.coding.code === readDefaultSymptomDefinition(surface)?.coding?.code ? undefined : completeSymptom ?? articleSymptom ??
      (surface !== body ? resolveSymptomDefinition(surface, options?.symptomMap) : undefined) ??
      (!persistence.persists && !worsening && normalized && normalized !== surface && normalized !== body
        ? resolveSymptomDefinition(normalized, options?.symptomMap) : undefined);
    if (symptom) {
      leaf = { role: AdviceArgumentRole.Condition, text: body,
        normalized: symptom.text ?? symptom.coding?.display ?? surface,
        ...(symptom.coding ? { coding: symptom.coding, codings: [symptom.coding] } : {}),
        // Stock presence wording cannot translate an independently retained onset.
        ...(completeSymptom || articleSymptom || persistence.persists || worsening ||
          medicationConditionStateWordingCovered(body, surface, lexicon)
          ? { i18n: { ...symptom.i18n, ...symptom.conditionI18n } } : {}) };
    }
  }
  if (!leaf) return undefined;
  const selectedAspect = persistence.persists ? "persists" : worsening ? "worsens" : undefined;
  const aspect = completeFinding ? undefined : selectedAspect;
  if (selection) {
    selection.bareNominal = !persistence.persists && !worsening &&
      (completeFinding ? normalizeMedicationConditionStateText(body, lexicon, true) : surface) === body;
    // The locale provider already selected the nominal and aspect. A leading
    // qualifier (for example Thai ยัง) cannot govern earlier conjuncts.
    const selectedNominal = worsening || persistence.body;
    if (selectedAspect && body.length > selectedNominal.length && body.startsWith(selectedNominal) &&
        (completeFinding
          ? normalizeMedicationConditionStateText(selectedNominal, lexicon, true) === selectedNominal
          : authoredSurface === surface)) {
      selection.closingAspect = selectedAspect;
      selection.closingAspectSuffix = body.slice(selectedNominal.length);
    }
  }
  return aspect ? withInstructionConditionAspect(leaf, aspect) : leaf;
}

function selectInstructionCondition(body: string, options?: ParseOptions,
  normalized?: string): HpsgInstructionPredicateSelection | undefined {
  const selection: InstructionConditionSelection = {};
  const condition = instructionConditionAtom(body, options, normalized, selection);
  return condition ? { condition, ...selection } : undefined;
}

interface InstructionConditionProjection extends InstructionConditionSelection {
  condition: CanonicalInstructionCondition;
}

/** A closing qualifier scopes over the trailing bare nominal daughters of a
 * complete Boolean constituent, before medication and procedure projections. */
function shareGuardClosingAspect(expression: HpsgGuardExpression, lexicon: MedicationConditionLexicalFeatures): HpsgGuardExpression {
  if (expression.kind === "negation") {
    const operand = shareGuardClosingAspect(expression.operand, lexicon);
    return operand === expression.operand ? expression : { ...expression, operand };
  }
  if (expression.kind !== "coordination") return expression;
  const parts = expression.parts.map(part => shareGuardClosingAspect(part, lexicon));
  let changed = parts.some((part, index) => part !== expression.parts[index]);
  let trailingNominalStart = 0;
  for (let index = 0; index < parts.length; index++) {
    const member = parts[index];
    // Aspect is never shared backwards into another antecedent.
    if (member.kind === "predicate" && member.instruction?.ownLead) trailingNominalStart = index;
    const selection = member.kind === "predicate" &&
      !(member.value.kind === "state" && !member.value.expected) ? member.instruction : undefined;
    // An internal comma-list item can qualify itself without governing
    // its neighbors. Only an overt coordinator licenses an earlier close.
    if (selection?.closingAspect && (index === parts.length - 1 || selection.overtCoordinator)) {
      // Each observation has its own subject. A shared plural verb can
      // also need singular agreement on the closing daughter itself.
      const suffix = selection.closingAspectSuffix!.replace(/\s+/gu, " ");
      const stateSuffix = suffix.toLowerCase();
      if (trailingNominalStart < index && lexicon.sharedAspectName && selection.condition.aspect &&
          member.kind === "predicate" && member.value.kind === "state" && member.value.name.endsWith(stateSuffix)) {
        const subject = member.value.name.slice(0, -stateSuffix.length);
        const name = lexicon.sharedAspectName(subject, suffix).toLowerCase();
        if (name !== member.value.name) {
          parts[index] = { ...member, value: { ...member.value, name } };
          changed = true;
        }
      }
      for (let prior = trailingNominalStart; prior < index; prior++) {
        const nominal = parts[prior];
        if (nominal.kind !== "predicate" || !nominal.instruction) continue;
        // The same selected suffix qualifies the observation operand as well
        // as its wording. Raw predicate text and source extents stay authored.
        parts[prior] = { ...nominal,
          value: nominal.value.kind === "state" ? { ...nominal.value,
            name: (lexicon.sharedAspectName?.(nominal.value.name, suffix) ??
              nominal.value.name + suffix).toLowerCase() } : nominal.value,
          instruction: { ...nominal.instruction,
            condition: withInstructionConditionAspect(nominal.instruction.condition, selection.closingAspect) } };
        changed = true;
      }
    }
    if (!selection?.bareNominal) trailingNominalStart = index + 1;
  }
  return changed ? { ...expression, parts } : expression;
}

/** Consume the selected HPSG tree directly, retaining opaque daughters beside
 * known ones. Measurement-head ellipsis has already been bound by coordination. */
function instructionConditionValue(expression: HpsgGuardExpression,
  evidence: { source: string; cursor: number; end: number }): InstructionConditionProjection | undefined {
  if (expression.kind === "coordination") {
    const operands: CanonicalInstructionCondition[] = [];
    for (const part of expression.parts) {
      const member = instructionConditionValue(part, evidence);
      if (!member) return undefined;
      operands.push(member.condition);
    }
    return operands.length ? { condition: {operator: expression.operator, operands} } : undefined;
  }
  if (expression.kind === "negation") {
    const operand = instructionConditionValue(expression.operand, evidence);
    return operand && { condition: {operator: "not", operands: [operand.condition]} };
  }
  const predicate = expression.kind === "predicate" ? expression.value
    : { kind: "text" as const, text: expression.text };
  if (predicate.kind !== "state" && predicate.kind !== "text" && predicate.kind !== "measurement") return undefined;
  const selection = expression.kind === "predicate" ? expression.instruction : undefined;
  const leaf: InstructionConditionLeaf = predicate.kind === "measurement"
    ? { role: AdviceArgumentRole.Condition, text: predicate.text,
        normalized: realizeMedicationMeasurement(predicate), measurement: predicate }
    : selection?.condition ?? { role: AdviceArgumentRole.Condition, text: predicate.text };
  const start = evidence.source.indexOf(predicate.text, evidence.cursor);
  if (start >= evidence.cursor && start + predicate.text.length <= evidence.end) {
    leaf.span = { start, end: start + predicate.text.length };
    evidence.cursor = leaf.span.end;
  }
  return predicate.kind === "state" && !predicate.expected
    ? { condition: {operator: "not", operands: [leaf]} }
    : { ...selection, condition: leaf };
}

/** The same predicate constituent is also the daughter of a procedural
 * advice conditional. It need not license a medication administration guard. */
export function closedInstructionPredicate(
  source: string, tokens: Token[], start: number, end: number,
  lexicon: MedicationConditionLexicalFeatures, options?: ParseOptions
): Pick<import("./signature").HpsgConditionFeature, "predicate" | "predicateTiming"> {
  // A terminal, explicitly governed registered activity is the event
  // adjunct of the entire closed predicate. Reuse the action valence's
  // exact lexical resolver; do not infer a time from an unknown phrase.
  let predicateEnd = end;
  let predicateTiming: AdviceArgument | undefined;
  let last = tokens.length;
  while (last > 0 && (tokens[last - 1].sourceEnd > end ||
      /^[,.;!?]$/u.test(tokens[last - 1].original))) last--;
  for (let index = last - 2; index >= 0 && tokens[index].sourceStart > start; index--) {
    const relation = resolveActionRelationSurface(normalizeTokenLower(tokens[index]));
    if (!relationHasSemanticClass(relation, "temporal") ||
        !relationHasGrammarFeature(relation, "conditionScope") ||
        !relationHasGrammarFeature(relation, "activityFallback")) continue;
    const activity = knownTemporalActivity(tokens, index + 1, last, source, options);
    if (!activity?.conceptId) continue;
    predicateEnd = tokens[index].sourceStart;
    predicateTiming = { ...activity, relation,
      span: { start: tokens[index + 1].sourceStart, end: tokens[last - 1].sourceEnd } };
    break;
  }
  const context: GuardConstituentContext = { source, lexicon, range: { start, end: predicateEnd },
    proceduralList: true, options };
  const sign = guardPredicateConstituent(context, tokens, start, predicateEnd);
  const expression = sign?.synsem.cont.guard?.expression;
  if (!expression) return {};
  const predicate = instructionConditionValue(expression, { source, cursor: start, end: predicateEnd })?.condition;
  if (predicate && "operator" in predicate && sign?.tokens.length) {
    // HPSG sign spans use token indices; the selected daughters retain the
    // actual character range of this complete predicate, including its joins.
    predicate.span = { start: sign.tokens[0].sourceStart,
      end: sign.tokens[sign.tokens.length - 1].sourceEnd };
    predicate.text = source.slice(predicate.span.start, predicate.span.end);
  }
  return { predicate, ...(predicateTiming ? { predicateTiming } : {}) };
}

/** An opaque consequent can select a closed predicate without exporting a
 * medication guard or inventing a typed action inside that consequent. */
export function hasFrontedInstructionCondition(
  source: string, tokens: Token[], head: Token, end: number,
  lexicon: MedicationConditionLexicalFeatures
): boolean {
  const start = head.sourceStart;
  const lead = medicationGuardLeadLexeme(source.slice(start, end), true, lexicon);
  const markerEnd = lead?.start === 0 ? start + lead.end
    : relationHasGrammarFeature(resolveActionRelationSurface(normalizeTokenLower(head)), "conditionalTail")
      ? head.sourceEnd : undefined;
  return markerEnd !== undefined && Boolean(guardPredicateConstituent(
    { source, lexicon, marker: lead?.marker, range: { start, end } },
    tokens, markerEnd, end
  ));
}

/** Single source of medication-guard meaning: lexical daughters compose via
 * HPSG predicate/coordination/head constructions, reused by planner and chart.
 * @param source Exact clinician text.
 * @param existingTokens Already-lexed tokens when the caller has a source context.
 * @param withholdingConsequent License supplied only by a typed medication-withholding action daughter.
 * @param options Registered action vocabulary used by the enclosing clause.
 * @param scope An already selected conditional relation and optional closed predicate span.
 */
export function parseMedicationGuard(
  source: string, existingTokens?: Token[], withholdingConsequent?: true, options?: ParseOptions,
  scope?: { relation: AdviceRelation; start: number; markerEnd: number; end?: number }
): ParsedMedicationGuard | undefined {
  const candidate = parseMedicationGuardAt(source, existingTokens, withholdingConsequent, options, scope, 0);
  return candidate && "condition" in candidate ? candidate : undefined;
}

/** Continue through each selected guard and branch in the same typed grammar
 * so every independent administration retains its own condition scope. */
export function parseMedicationGuards(
  source: string, tokens: Token[], options?: ParseOptions
): ParsedMedicationGuard[] {
  const guards: ParsedMedicationGuard[] = [];
  let start = 0;
  while (start < source.length) {
    const guard = parseMedicationGuardAt(source, tokens, undefined, options, undefined, start);
    if (!guard) break;
    if (!("condition" in guard)) {
      // A lexical lead need not compose (for example PRN "if pain"). Its
      // marker still advances discovery to a later independent guard.
      start = guard.markerEnd;
      continue;
    }
    guards.push(guard);
    const closing = guard.otherwise ?? guard.alternative;
    start = closing?.end ?? guard.end;
  }
  return guards;
}

function parseMedicationGuardAt(
  source: string, existingTokens: Token[] | undefined, withholdingConsequent: true | undefined,
  options: ParseOptions | undefined, scope: Parameters<typeof parseMedicationGuard>[4], searchFrom: number
): ParsedMedicationGuard | Pick<ParsedMedicationGuard, "markerEnd"> | undefined {
  const lexicon = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(source));
  let lead: MedicationGuardLeadLexeme | undefined = scope ? { start: scope.start, end: scope.markerEnd,
    marker: scope.relation === AdviceRelation.Unless ? "unless" as const : "if" as const }
    : medicationGuardLeadLexeme(source.slice(searchFrom), withholdingConsequent, lexicon);
  if (!lead) return undefined;
  if (!scope && searchFrom) lead = { ...lead, start: lead.start + searchFrom, end: lead.end + searchFrom };
  const tokens = existingTokens ?? annotateLexTokens(lexInput(source, options));
  // A concessive lead owns instruction scope, never medication eligibility.
  const markerToken = tokens.find(token => token.sourceStart <= lead!.start && token.sourceEnd > lead!.start);
  if (markerToken && relationHasSemanticClass(resolveActionRelationSurface(normalizeTokenLower(markerToken)), "concessive"))
    return { markerEnd: markerToken.sourceEnd };
  const administrationMatch = (match: ReturnType<typeof actionMatchAt>) => {
    const action = match?.definition;
    return match && (action?.primaryAdministrationHead || action?.definesDose && action.administrationMethod ||
      action?.argumentParserConfig?.medicationConditionEffect)
      ? match : undefined;
  };
  const administrationAt = (index: number) => index < 0 || index >= tokens.length
    ? undefined : administrationMatch(actionMatchAt(tokens, index, options));
  const completeConsequentAt = (index: number) => {
    const match = administrationAt(index);
    return match && (!match.definition.procedural || match.definition.argumentParserConfig?.medicationConditionEffect ||
      contextualDoseLexicalEnd(tokens, index + match.length, options) !== undefined) ? match : undefined;
  };
  const guardBoundaryConnector = (token: Token | undefined): boolean => {
    if (!token) return false;
    const lower = normalizeTokenLower(token);
    return coordinationConnectorKind(lower) !== "unknown" || ACTION_SEQUENCE_MARKERS.has(lower);
  };
  const consequentIndexAt = (index: number): number => {
    if (index >= 0 && index < tokens.length && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(tokens[index]))) index++;
    if (index >= 0 && index < tokens.length && ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(tokens[index]))) index++;
    if (index < 0 || index >= tokens.length) return index;
    for (const directive of directivesStartingWith(normalizeTokenLower(tokens[index]))) {
      if (index + directive.parts.length <= tokens.length &&
          directive.parts.every((part, offset) => normalizeTokenLower(tokens[index + offset]) === part)) {
        index += directive.parts.length;
        break;
      }
    }
    return index;
  };
  let end = scope?.end ?? source.length, tail = source.slice(lead.end, end);
  let alternative: TextRange | undefined, otherwise: TextRange | undefined;
  let alternativeDoseStart: number | undefined;
  let alternativePredicate: { end: number; sign: HpsgSign } | undefined;
  let cueOffset = 0;
  // A registered alternative selects a following branch, not a terminal
  // predicate adverb followed by independent coordination or punctuation.
  // Continue after a rejected cue so a later real ELSE keeps its own scope.
  while (cueOffset < tail.length) {
    const cue = lexicon.boundaries.alternative.exec(tail.slice(cueOffset));
    if (!cue) break;
    const cueStart = cueOffset + cue.index;
    const candidate = { start: lead.end + cueStart, end: lead.end + cueStart + cue[0].length };
    const index = consequentIndexAt(tokens.findIndex(token => token.sourceStart >= candidate.end));
    const branch = index >= 0 ? tokens[index] : undefined;
    if (branch && branch.sourceStart < end && !/^[,.;!?]$/u.test(branch.original) &&
        coordinationConnectorKind(normalizeTokenLower(branch)) === "unknown") {
      const noDose = lexicon.boundaries.noDoseConsequent.exec(tail.slice(cueStart));
      const alternativeHead = administrationAt(index);
      const doseIndex = alternativeHead && !alternativeHead.definition.argumentParserConfig?.medicationConditionEffect
        ? index + alternativeHead.length : index;
      const doseStart = contextualDoseLexicalEnd(tokens, doseIndex, options) !== undefined
        ? tokens[doseIndex].sourceStart : undefined;
      // A terminal predicate cue may include its closing delimiter. A complete
      // no-dose or quantified branch still licenses the registered whitespace-
      // led alternative; its selected dose fact is reused by all consumers.
      const closesPredicate = /^\s+[^\s,;:][\s\S]*,\s*$/u.test(cue[0]) &&
        noDose?.index !== 0 && doseStart === undefined;
      let licensedBranch = !closesPredicate;
      if (closesPredicate) {
        let predicateEnd = candidate.start;
        const delimiter = source.slice(lead.end, predicateEnd).search(/[,;:]/u);
        if (delimiter >= 0) {
          const delimiterEnd = lead.end + delimiter;
          const next = consequentIndexAt(tokens.findIndex(token => token.sourceStart >= delimiterEnd + 1));
          if (completeConsequentAt(next) && tokens[next].sourceStart < candidate.start) predicateEnd = delimiterEnd;
        }
        const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker,
          range: { start: lead.start, end: predicateEnd },
          ...(withholdingConsequent ? { withholdingConsequent } : {}) };
        const predicate = guardPredicateConstituent(context, tokens, lead.end, predicateEnd);
        const selected = predicate?.synsem.cont.guard;
        // The selected consequent is outside its fronted predicate. An explicit
        // ONLY IF licenses a state; a bare IF still needs an observation.
        // An opaque terminal adverb remains part of an ordinary predicate.
        if (predicate && selected?.expression && (lead.marker === "only-if" || selected.licensesBareIf ||
            guardHasMeasurement(guardPredicateValue(selected.expression)))) {
          alternativePredicate = { end: predicateEnd, sign: predicate };
          licensedBranch = true;
        }
      }
      if (licensedBranch) {
        alternative = candidate;
        alternativeDoseStart = doseStart;
        if (noDose?.index === 0) otherwise = {
          start: candidate.start, end: candidate.start + noDose[0].length
        };
        break;
      }
    }
    cueOffset = cueStart + Math.max(1, cue[0].length);
  }
  if (otherwise || alternative) end = (otherwise ?? alternative)!.start;
  // A later independently guarded administration owns its own alternative.
  // The first punctuation span can contain a coordinated administration too;
  // a Boolean predicate continuation has no complete administration daughter.
  if (!scope) {
    let cursor = lead.end;
    let tokenIndex = 0;
    while (cursor < end) {
      const clauseEnd = cursor + medicationGuardClauseBoundary(source.slice(cursor, end));
      const clause = source.slice(cursor, clauseEnd);
      while (tokenIndex < tokens.length && tokens[tokenIndex].sourceStart < cursor) tokenIndex++;
      let independentStart: number | undefined;
      let markerOffset = 0;
      // A repeated Boolean lead can precede a later independent administration
      // within this same punctuation span.
      while (markerOffset < clause.length) {
        const next = medicationGuardLeadLexeme(clause.slice(markerOffset), withholdingConsequent, lexicon);
        if (!next) break;
        const markerStart = cursor + markerOffset + next.start, markerEnd = cursor + markerOffset + next.end;
        const connector = tokens[tokenIndex];
        const fronted = markerOffset === 0 && (!clause.slice(0, next.start).trim() ||
          connector && guardBoundaryConnector(connector) &&
          connector.sourceEnd <= markerStart &&
          (tokenIndex + 1 >= tokens.length || tokens[tokenIndex + 1].sourceStart >= markerStart));
        markerOffset += next.end;
        // A fronted continuation in the current predicate cannot contain a
        // preceding administration. Keep the cursor for its next marker.
        if (fronted && cursor === lead.end) continue;
        if (fronted)
          while (tokenIndex < tokens.length && tokens[tokenIndex].sourceStart < markerEnd) tokenIndex++;
        const candidateEnd = fronted ? clauseEnd : markerStart;
        // Visit each earlier candidate once as successive Boolean markers
        // advance. A later clause's fronted guard still admits its consequent.
        for (; tokenIndex < tokens.length && tokens[tokenIndex].sourceStart < candidateEnd; tokenIndex++) {
          let actionIndex = tokenIndex;
          if (cursor === lead.end) {
            const marker = normalizeTokenLower(tokens[tokenIndex]);
            if (coordinationConnectorKind(marker) === "unknown" && !ACTION_SEQUENCE_MARKERS.has(marker)) continue;
            actionIndex = consequentIndexAt(tokenIndex + 1);
            // This candidate may become eligible at a subsequent marker.
            if (actionIndex >= tokens.length || tokens[actionIndex].sourceStart >= markerStart) break;
          }
          const match = completeConsequentAt(actionIndex);
          if (match) {
            independentStart = cursor === lead.end ? tokens[tokenIndex].sourceStart : cursor;
            break;
          }
        }
        if (independentStart === undefined && fronted && cursor > lead.end && clauseEnd < end) {
          let index = tokenIndex;
          while (index < tokens.length && tokens[index].sourceStart <= clauseEnd) index++;
          index = consequentIndexAt(index < tokens.length ? index : -1);
          const match = completeConsequentAt(index);
          if (match && tokens[index].sourceStart < end) independentStart = cursor;
        }
        if (independentStart !== undefined) break;
      }
      if (independentStart !== undefined) {
        end = independentStart;
        alternative = undefined;
        alternativeDoseStart = undefined;
        alternativePredicate = undefined;
        otherwise = undefined;
        break;
      }
      cursor = clauseEnd + 1;
    }
  }
  tail = source.slice(lead.end, end);
  const markerTokens = tokens.filter(token => token.sourceStart < lead.end && lead.start < token.sourceEnd);
  if (!markerTokens.length) return { markerEnd: lead.end };
  const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.guard.marker", tokens: markerTokens,
    synsem: { head: {}, valence: {}, cont: { guard: {
      marker: lead.marker, ...(lead.intervalEligibility ? { intervalEligibility: true as const } : {})
    } } }, score: 1 });
  const prefix = source.slice(0, lead.start).trim();
  let scopedGuard: HpsgSign | undefined;
  let administrationStart: number | undefined;
  let consequentWithholdsAdministration: true | undefined;
  const precedingIndex = tokens.indexOf(markerTokens[0]) - 1;
  const coordinatedFronted = precedingIndex >= 0 &&
    guardBoundaryConnector(tokens[precedingIndex]) &&
    (precedingIndex === 0 || /^[,;.!?]$/u.test(tokens[precedingIndex - 1].original));
  const fronted = !prefix || /[.;!?]$/u.test(prefix) || coordinatedFronted;
  const unscopedEnd = end;
  if (scope?.end === undefined) {
    const comma = tail.search(/[,;:]/u);
    end = Math.min(end, lead.end + (comma >= 0 ? comma : tail.length));
    // Registered administration heads and their directive prefixes delimit the
    // consequent. Locale lexing supplies their canonical tokens and source spans.
    let delimitedConsequent = false;
    let delimitedFallback = false;
    if (comma >= 0) {
      const next = consequentIndexAt(tokens.findIndex(token => token.sourceStart >= end + 1));
      // A complete consequent after the delimiter licenses an antecedent
      // containing its own activity, including a quantified ability predicate.
      const match = completeConsequentAt(next);
      delimitedConsequent = Boolean(match);
      if (delimitedConsequent) {
        const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end },
          ...(withholdingConsequent || match?.definition.argumentParserConfig?.medicationConditionEffect
            ? { withholdingConsequent: true as const } : {}) };
        const predicate = alternativePredicate?.end === end ? alternativePredicate.sign
          : guardPredicateConstituent(context, tokens, lead.end, end);
        scopedGuard = predicate && MEDICATION_GUARD_HEAD.combine(context, marker, predicate);
        if (scopedGuard) {
          administrationStart = tokens[next].sourceStart;
          consequentWithholdsAdministration = match?.definition.argumentParserConfig?.medicationConditionEffect ? true : undefined;
        }
        const condition = scopedGuard?.synsem.cont.clinicalAdjunct?.condition;
        delimitedFallback = Boolean(condition && !predicate?.synsem.cont.guard?.licensesBareIf &&
          !guardHasMeasurement(condition));
      }
    }
    // A complete selected antecedent owns its internal activity predicates.
    // Otherwise the same action boundary search still licenses an undelimited guard.
    // A generic delimited state is provisional when an earlier complete
    // observation already selects its administration. Licensed activity
    // predicates retain their complete comma-delimited scope.
    for (let index = 0; (!scopedGuard || delimitedFallback) && index < tokens.length; index++) {
      const token = tokens[index];
      if (token.sourceStart < lead.end) continue;
      if (token.sourceStart >= end) break;
      const match = actionMatchAt(tokens, index, options);
      if (!match) continue;
      const administration = administrationMatch(match);
      let consequentIndex = index;
      let positiveDirective = false;
      if (index > 0) for (const directive of directivesEndingWith(normalizeTokenLower(tokens[index - 1]))) {
        const start = index - directive.parts.length;
        if (start >= 0 && tokens[start].sourceStart >= lead.end &&
            directive.parts.every((part, offset) => normalizeTokenLower(tokens[start + offset]) === part)) {
          consequentIndex = start;
          positiveDirective = !directive.polarity && !directive.modality && !directive.complement;
          break;
        }
      }
      // An overt procedural directive closes the same complete observation.
      // Its later coordinated withholding daughter owns any medication effect;
      // a Call-only consequent remains under ordinary procedural scope.
      if (!administration && (!match.definition.procedural || !positiveDirective)) continue;
      const doseEnd = contextualDoseLexicalEnd(tokens, index + match.length, options);
      if (consequentIndex > 0 && tokens[consequentIndex - 1].sourceStart >= lead.end &&
          ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(tokens[consequentIndex - 1]))) consequentIndex--;
      if (consequentIndex > 0 && tokens[consequentIndex - 1].sourceStart >= lead.end &&
          ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(tokens[consequentIndex - 1]))) consequentIndex--;
      const consequentStart = tokens[consequentIndex].sourceStart;
      const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end: consequentStart },
        ...(withholdingConsequent || match.definition.argumentParserConfig?.medicationConditionEffect
          ? { withholdingConsequent: true as const } : {}) };
      const predicate = guardPredicateConstituent(context, tokens, lead.end, consequentStart);
      const guard = predicate && MEDICATION_GUARD_HEAD.combine(context, marker, predicate);
      const condition = guard?.synsem.cont.clinicalAdjunct?.condition;
      if (!condition) continue;
      const licensedObservation = predicate?.synsem.cont.guard?.licensesBareIf || guardHasMeasurement(condition);
      if (scopedGuard && !licensedObservation) continue;
      // A selected observation closes before its administration even when a
      // later comma starts another action. An activity/ability antecedent still
      // belongs to the explicit consequent after that delimiter.
      // A registered timing head can complete a dose-less consequent under an
      // explicit guard. Delimited ability/activity antecedents keep their scope.
      let timingIndex = index + match.length;
      const timingLead = tokens[timingIndex] && normalizeTokenLower(tokens[timingIndex]);
      if (timingLead && (CLOCK_LEAD_TOKENS.has(timingLead) || MEAL_RELATION_BY_TOKEN.has(timingLead))) timingIndex++;
      const timing = tokens[timingIndex];
      const timedConsequent = lead.marker === "only-if" && timing &&
        (parseClockToken(timing, tokens[timingIndex + 1]) || hasEventTimingMeaning(timing) || hasTimingAbbreviationMeaning(timing));
      if ((delimitedConsequent || doseEnd === undefined && !timedConsequent) && !licensedObservation) continue;
      end = consequentStart;
      scopedGuard = guard;
      administrationStart = administration ? token.sourceStart : undefined;
      consequentWithholdsAdministration = match.definition.argumentParserConfig?.medicationConditionEffect ? true : undefined;
      break;
    }
  }
  if (scope?.end === undefined && !scopedGuard && !fronted) {
    end = Math.min(unscopedEnd, lead.end + medicationGuardClauseBoundary(tail));
    if (lead.intervalEligibility) for (const cap of namedCycleTreatmentMaxima(source, lexicon.calendar.cycle, lead.end, end)) {
      end = cap.start;
      break;
    }
    const boundaryIndex = tokens.findIndex(token => token.sourceStart >= end);
    const lexicalContext = { tokens, options, limit: boundaryIndex < 0 ? tokens.length : boundaryIndex };
    for (let index = 0; index < lexicalContext.limit; index++) {
      const token = tokens[index];
      if (token.sourceStart < lead.end) continue;
      if (token.sourceStart >= end) break;
      if (lead.intervalEligibility && token.sourceStart > lead.end) {
        const action = actionMatchAt(tokens, index, options)?.definition;
        if (action?.procedural && !action.definesDose) {
          // A complete coded finding can close before an independent action.
          const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker,
            range: { start: lead.start, end: token.sourceStart } };
          const predicate = guardPredicateConstituent(context, tokens, lead.end, token.sourceStart);
          const guard = predicate && MEDICATION_GUARD_HEAD.combine(context, marker, predicate);
          const condition = guard?.synsem.cont.clinicalAdjunct?.condition;
          if (condition?.kind === "state" && condition.finding) {
            end = token.sourceStart;
            scopedGuard = guard;
            break;
          }
        }
      }
      const header = followingCourseDurationHeaderAt(tokens, index);
      // The header supplies the prospective license; the shared duration
      // daughter owns a repeated-unit range beyond its first unit. A complete
      // course keeps its own end when an independent cap follows it.
      const prospectiveCourseEnd = header?.prospective
        ? header.tokenEnd === lexicalContext.limit ? header.tokenEnd
          : clinicalDurationAt(lexicalContext, header.valueIndex, true, courseDurationUnit)?.end ?? header.tokenEnd
        : courseContinuationDurationAt(tokens, index, lexicalContext.limit)?.end;
      const prospectiveCourse = prospectiveCourseEnd !== undefined && prospectiveCourseEnd <= lexicalContext.limit;
      const maximumHead = prospectiveCourse ? undefined : maximumCountLeadAt(lexicalContext, index);
      const maximum = maximumHead && (maximumDosePerPeriodAt(lexicalContext, index, maximumHead) ??
        maximumOccurrenceAt(lexicalContext, index, maximumHead));
      if (!prospectiveCourse && !maximum) continue;
      const boundary = token.sourceStart;
      const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end: boundary },
        ...(withholdingConsequent ? { withholdingConsequent } : {}) };
      const predicate = guardPredicateConstituent(context, tokens, lead.end, boundary);
      const guard = predicate && MEDICATION_GUARD_HEAD.combine(context, marker, predicate);
      if (!guard?.synsem.cont.clinicalAdjunct?.condition) continue;
      const expression = predicate?.synsem.cont.guard?.expression;
      // A bounded observation history closes before a medication limit, but a
      // generic occurrence count may still describe the observed episodes.
      const predicateScope = maximum && predicate?.synsem.cont.guard?.observationDuration ? "condition" :
        expression ? guardFinalPredicateScope(expression, guard.synsem.cont.clinicalAdjunct.condition, lexicon, options) : "unresolved";
      // Only an explicitly prospective header closes a recognized state.
      // Bare durations and opaque histories retain their observation scope.
      if (maximum ? !isIndependentMaximum(lexicalContext, index, maximum, predicateScope) :
          predicateScope !== "measurement" && !(header?.prospective &&
            (predicateScope === "condition" || predicate?.synsem.cont.guard?.observationDuration))) continue;
      end = boundary;
      scopedGuard = guard;
      break;
    }
  }
  const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end },
    ...(withholdingConsequent ? { withholdingConsequent } : {}) };
  const predicate = scopedGuard ? undefined : alternativePredicate?.end === end
    ? alternativePredicate.sign : guardPredicateConstituent(context, tokens, lead.end, end);
  const sign = scopedGuard ?? (predicate && MEDICATION_GUARD_HEAD.combine(context, marker, predicate));
  const condition = sign?.synsem.cont.clinicalAdjunct?.condition;
  return sign && condition ? { condition, start: lead.start, markerEnd: lead.end, end, text: source.slice(lead.start, end),
    ...(administrationStart !== undefined ? { administrationStart } : {}),
    ...(consequentWithholdsAdministration ? { withholdingConsequent: true } : {}),
    otherwiseHold: Boolean(otherwise), ...(otherwise ? { otherwise } : {}),
    ...(alternative ? { alternative } : {}),
    ...(alternativeDoseStart !== undefined ? { alternativeDoseStart } : {}), sign } : { markerEnd: lead.end };
}

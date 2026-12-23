import { withholdingFindingLead } from "../withholding-finding-lead";
import { argumentPresentation, countedSituationArgument, type PresentationArgument } from "./argument-presentation";
import { selectedActionOrigin } from "../action-origin";
import { publishNominatedDaughter } from "./daughter-relation";
import type { NativeUnificationSource, IndependentActionSource } from "./unification";
import { conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { SourceCursor, nativeSourceMeaning } from "./source-history";

export type HpsgConstructionInput = HpsgConditionInput & Pick<HpsgSign, "construction" | "warnings">;
import { conditionAffixEnd } from "../condition-morphology";
import { EvidenceHistory, evidenceHistory } from "./evidence-history";
import { retainConditionSyntax, guardSupport, guardNominalCount, withGuardNominals, withoutGuardNominals } from "./guard-support";
import { containingRanges, exactSourceTokenIndex } from "./source-ranges";
import { conditionCommandStart, medicationLimit, plainScopeTarget, conditionCanCloseMarker, markerPrecedesPredicate, conditionSourceCanSeparate, nonlocalConditionTarget } from "./condition-source";
import { medicationConditionalExclusionLead } from "../medication-condition";
import { sharedStateName } from "../advice-locale-adapter";
import { governedActionComplement } from "../action-complements";
import { clockAlternativeOwner, intrinsicActionDirective } from "./action-binding";
import { implicitCoordinationDelimiter } from "./action-scope";
import { realizeMedicationMeasurement } from "../measurement-wording";
import { getInstructionActionLocaleAdapter } from "../instruction-locale-providers";
import { inferMedicationLocale, medicationSourceLocales } from "../locale-detection";
import { relationHasGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface } from "../relation-terminology";
import {
  medicationGuardLeadLexeme, medicationConditionAtomLexeme, conditionSourceLexemes, conditionNegationPrefixLength, conditionNominalForm,
  medicationGuardClauseBoundary, medicationConditionLexicalFeatures, normalizeMedicationConditionStateText, namedCycleTreatmentMaxima,
  type MedicationConditionLexicalFeatures, type MedicationGuardLeadLexeme
} from "../medication-condition";
import { lexInput, tokenBoundaryAtOrAfter } from "../lexer/lex";
import { LexKind } from "../lexer/token-types";
import { hasSymptomPrefix, symptomSurfaceState, resolveSymptomDefinition, matchPrnReasonSelection, normalizeSymptomKey } from "../symptom-terminology";
import { annotateLexTokens, hasEventTimingMeaning, hasTimingAbbreviationMeaning } from "../lexer/meaning";
import type { Token } from "../parser-state";
import type { HpsgClauseContext } from "./rule-context";
import type { MedicationCondition, CanonicalInstructionCondition, ParseOptions, TextRange } from "../types";
import { actionActivityForm, actionDirectiveLicenseAt, actionMatchAt, selectedConsequentPrefixAt, isNegativeAdministrationAbility, key, knownTemporalActivity } from "../instruction-action-parser";
import { isMedicationInstructionActivityOnlyAlias, resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { actionCandidatePositions, coveringFrames, framesStartingAt, getInstructionActionCandidates } from "./procedural-context";
import { argumentFromConceptDefinition, medicationInstructionConceptSurfaceState, registeredConceptSurfaceState, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { ACTION_DIRECTIVE_PREFIXES, ACTION_DIRECTIVE_SUBJECTS, ACTION_SEQUENCE_MARKERS, LIST_SEPARATORS, MAXIMUM_COUNT_LEAD_FIRST_TOKENS, courseContinuationDurationAt, coordinationConnectorKind, parseClockAt, parseClockToken, sequenceConnectorEnd, CLOCK_LEAD_TOKENS, MEAL_RELATION_BY_TOKEN, normalizeTokenLower } from "./lexical-classes";
import { contextualDoseLexicalEnd, connectorLexicalRule } from "./rules/core-rules";
import { medicationAmountAt } from "./quantity-lexicon";
import { clinicalDurationAt, maximumConstituentAt, isIndependentMaximum, type MaximumPredicateScope } from "./rule-context";
import { courseDurationUnit, followingCourseDurationHeaderAt } from "./timing-lexicon";
import { cadenceBoundaryNominalAt, weekdayNominalAt, closedCadenceNominalEnd, relativeAdministrationIntervalSign, durationNominalAt, cycleSchedulesForContext, authoredOccurrenceMaximumAt, pendingOccurrenceExtent, type CycleSchedule } from "./rules/timing-rules";
import { hasSymptomOnsetPrnAt, indicationMember } from "./rules/prn-rules";
import { lexicalSign, type HpsgGuardFeature, type HpsgGuardExpression, type HpsgInstructionPredicateSelection, type HpsgSynsem, type HpsgNominatedRule } from "./signature";
import { combineSignFeatureStructures } from "./feature-structure";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../types";
import type {
  HpsgConstruction,
  HpsgConditionFeature,
  HpsgDaughterJoin,
  HpsgInstructionConditionDaughter,
  HpsgConstructionKind,
  HpsgConstructionOperation,
  HpsgSign,
  HpsgType
} from "./signature";
import { equalStructuredValues } from "../stable-structure";

export interface HpsgConstructionSelection {
  motherType: HpsgType;
  construction: Pick<HpsgConstruction, "kind" | "operation" | "headSide">;
}

/** Intrinsic grammar facts fit in one compact mask; no source or scope is cached. */
export const SIGN_TRAIT_BITS = {
  "any": 1 << 0,
  "condition": 1 << 1,
  "marker": 1 << 2,
  "administration-head": 1 << 3,
  "regimen-adjustment-head": 1 << 4,
  "method-specialization": 1 << 5,
  "complement": 1 << 6,
  "adjunct": 1 << 7,
  "clinical-adjunct": 1 << 8,
  "dose": 1 << 9,
  "site": 1 << 10,
  "site-head": 1 << 11,
  "procedure": 1 << 12,
  "instruction-action": 1 << 13,
  "event-adjunct": 1 << 14,
  "marked-action": 1 << 15,
  "scope-target": 1 << 16,
  "marked": 1 << 17,
  "site-relative-marker": 1 << 18,
  "site-predicate": 1 << 19,
  "site-relative": 1 << 20,
  "site-location": 1 << 22,
  "closed-action-site": 1 << 23,
  "local-cadence-indication": 1 << 24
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


export function signTraits(sign: HpsgConstructionInput, selectedCondition = false): number {
  const s = sign.synsem, construction = sign.construction;
  const coverage = conditionInputCoverage(sign).length;
  const first = conditionInputToken(sign.tokens, 0)!;
  const last = conditionInputToken(sign.tokens, sign.tokens.length - 1)!;
  const head: HpsgSynsem["head"] = selectedCondition ? {} : s.head;
  const valence = s.valence, cont = s.cont;
  let traits = SIGN_TRAIT_BITS.any;
  if (selectedCondition || valence.instructionCondition || cont.condition && !cont.scopeClosed) traits |= SIGN_TRAIT_BITS["condition"];
  // Punctuation closes neither the alternative's antecedent nor its target.
  // It retains the same marker role until a selected predicate binds it.
  if (sign.type === "connector-sign" || sign.type === "head-marker-phrase" &&
      valence.instructionCondition?.alternative && !valence.instructionCondition.predicate)
    traits |= SIGN_TRAIT_BITS["marker"];
  const actions = valence.instructionActions;
  if (actions?.length) {
    traits |= SIGN_TRAIT_BITS["instruction-action"];
    if (cont.coordinationMarker) traits |= SIGN_TRAIT_BITS["marked-action"];
  } else if (cont.eventSelections?.length) {
    traits |= SIGN_TRAIT_BITS["event-adjunct"];
  }
  if (cont.regimenAdjustment && !head.dose) traits |= SIGN_TRAIT_BITS["regimen-adjustment-head"];
  if (cont.siteRelativeMarker) traits |= SIGN_TRAIT_BITS["site-relative-marker"];
  if (cont.sitePredicate) traits |= SIGN_TRAIT_BITS["site-predicate"];
  if (cont.siteRestriction) traits |= SIGN_TRAIT_BITS["site-relative"];
  const method = head.method;
  if (method) {
    traits |= SIGN_TRAIT_BITS["administration-head"];
    if (method.productFormKey) traits |= SIGN_TRAIT_BITS["method-specialization"];
    if (method.headClass === "procedure") traits |= SIGN_TRAIT_BITS["procedure"];
  }
  const site = valence.site;
  if (head.route || head.dose || site) traits |= SIGN_TRAIT_BITS["complement"];
  if (head.dose) traits |= SIGN_TRAIT_BITS["dose"];
  if (site) traits |= SIGN_TRAIT_BITS["site"];
  // The nominal article widens the Site's grammatical constituent, not
  // its anatomical range. The whole selected nominal still heads a relative.
  const completeSiteNominal = sign.type === "head-marker-phrase" && site?.nominalRange &&
    site.nominalRange.start === first.sourceStart && site.nominalRange.end === last.sourceEnd;
  if (sign.type === "site-sign" || sign.type === "restricted-site-phrase" || completeSiteNominal) {
    traits |= SIGN_TRAIT_BITS["site-head"];
    if (sign.type === "site-sign" &&
        (site?.locativeGovernor || site?.spatialRelation) &&
        (site.coding?.code || site.spatialRelation?.targetCoding?.code))
      traits |= SIGN_TRAIT_BITS["site-location"];
  }
  // Closed, non-dosing Action owners accept a bare local qualifier through
  // their own head; a free Site is not an owner.
  if (!head.dose && !head.method && site?.actionOwner && actions?.length === 1 &&
      actions[0] === site.actionOwner && !!site.coding?.code && site.attachmentClass === "procedure" &&
      !actions[0].polarity && !actions[0].modality && !cont.condition && !cont.coordinationMarker &&
      actions[0].span.start === first.sourceStart && actions[0].span.end <= last.sourceEnd)
    traits |= SIGN_TRAIT_BITS["closed-action-site"];
  const recurrence = head.schedule && valence.temporal?.independentCadence && !valence.prn &&
    !head.schedule?.timeOfDay?.length && !head.schedule?.when?.length &&
    valence.temporal.recurrenceRanges?.length === 1;
  const indication = !head.schedule && valence.prn?.enabled && !valence.prn.conditional && !valence.prn.reasonText;
  if ((recurrence || indication) && !head.dose && !head.method && !head.route && !site && !actions?.length &&
      !cont.coordinationMarker && !cont.condition && !valence.instructionCondition &&
      (sign.type === "schedule-sign" || sign.type === "prn-sign"))
    traits |= SIGN_TRAIT_BITS["local-cadence-indication"];
  if (head.schedule || valence.prn || valence.instructions?.length || sign.type === "adjustment-sign")
    traits |= SIGN_TRAIT_BITS["adjunct"];
  if (cont.clinicalAdjunct) {
    traits |= SIGN_TRAIT_BITS["adjunct"] | SIGN_TRAIT_BITS["clinical-adjunct"];
  }
  // Procedure composition is licensed by a complete selected action, not by
  // an optional duplicate of its source in the patient-instruction field.
  if (!(traits & SIGN_TRAIT_BITS["procedure"])) {
    if (valence.patientInstruction || construction?.kind === "procedure-sequence") {
      traits |= SIGN_TRAIT_BITS["procedure"];
    } else if (actions?.length && coverage === sign.span.end - sign.span.start && sign.tokens.length) {
      const start = first.sourceStart, end = last.sourceEnd;
      for (let i = 0; i < actions.length; i++) {
        const span = actions[i].span;
        if (start <= span.start && span.end <= end) {
          traits |= SIGN_TRAIT_BITS["procedure"];
          break;
        }
      }
    }
  }
  if (actions?.length || head.dose || head.schedule?.sourceRanges?.length ||
      valence.patientInstruction || valence.instructions?.length) {
    traits |= SIGN_TRAIT_BITS["scope-target"];
  }
  if (construction?.kind === "head-marker" && sign.type !== "site-relative-clause") {
    traits |= SIGN_TRAIT_BITS["marked"];
  }
  return traits;
}

/** A bare open condition can only take a scope target or a marker.
 * Alternative, Activity and already selected conditions may instead
 * supply their own arguments at preselection. */
export function bareConditionOperand(sign: HpsgConstructionInput): boolean {
  return !!sign.synsem.valence.instructionCondition && !sign.synsem.cont.condition &&
    !sign.synsem.cont.eventSyntax && sign.type !== "head-marker-phrase" &&
    signTraits(sign) === (SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.condition);
}

const CONSTRUCTION_SCHEMAS: readonly ConstructionSchema[] = [
  {
    motherType: "head-complement-phrase",
    kind: "head-complement",
    left: ["regimen-adjustment-head"],
    right: ["dose"],
    headFrom: "left"
  },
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
    right: ["site-location"],
    headFrom: "left",
    operation: "locate-site"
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
    motherType: "coordination-phrase",
    kind: "coordination",
    left: ["marked-action"],
    right: ["instruction-action"],
    symmetric: true,
    headFrom: "none",
    operation: "coordinate-actions",
    forbidLeft: ["condition"],
    forbidRight: ["condition"]
  },
  {
    motherType: "head-adjunct-phrase",
    kind: "head-adjunct",
    left: ["instruction-action"],
    right: ["event-adjunct"],
    symmetric: true,
    headFrom: "left",
    forbidLeft: ["condition"],
    forbidRight: ["condition"]
  },
  {
    motherType: "head-adjunct-phrase",
    kind: "head-adjunct",
    left: ["closed-action-site"],
    right: ["local-cadence-indication"],
    headFrom: "left",
    forbidLeft: ["condition", "administration-head"],
    forbidRight: ["condition"]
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
  selectedHeadSide?: "left" | "right";
  selections: readonly HpsgConstructionSelection[];
}

function traitMask(values: readonly SignTrait[] | undefined): number {
  let mask = 0;
  for (const value of values ?? []) mask |= SIGN_TRAIT_BITS[value];
  return mask;
}

/** Compile the schema-owned head position once; daughter-dependent ambiguity
 * remains a runtime constraint over the actual pair. */
function schemaSelectedHeadSide(schema: ConstructionSchema): "left" | "right" | undefined {
  const source = schema.headFrom;
  if (!source || source === "none") return undefined;
  if (source === "left" || source === "right") return source;
  const trait = source === "non-marker" ? "marker" : source;
  const left = schema.left.indexOf(trait) >= 0;
  const right = schema.right.indexOf(trait) >= 0;
  if (left === right) return undefined;
  return source === "non-marker" ? left ? "right" : "left" : left ? "left" : "right";
}

/** These are grammar declarations, not selected daughter meanings. Materialize
 * their daughter type fields only after the mother survives native admission. */
function schemaSelections(schema: ConstructionSchema): readonly HpsgConstructionSelection[] {
  const selections: HpsgConstructionSelection[] = [];
  for (const headSide of [undefined, "left", "right"] as const) selections.push({
    motherType: schema.motherType,
    construction: { kind: schema.kind, operation: schema.operation ?? "unify", headSide }
  });
  return selections;
}

const INDEXED_CONSTRUCTION_SCHEMAS: readonly IndexedConstructionSchema[] = CONSTRUCTION_SCHEMAS.map(schema => ({
  schema, left: traitMask(schema.left), right: traitMask(schema.right),
  forbidLeft: traitMask(schema.forbidLeft), forbidRight: traitMask(schema.forbidRight),
  selectedHeadSide: schemaSelectedHeadSide(schema),
  selections: schemaSelections(schema)
}));
const SCHEMA_WORD_COUNT = Math.ceil(INDEXED_CONSTRUCTION_SCHEMAS.length / 32);
const SYMMETRIC_SCHEMA_BITS: readonly number[] = (() => {
  const bits = new Array<number>(SCHEMA_WORD_COUNT).fill(0);
  for (let index = 0; index < INDEXED_CONSTRUCTION_SCHEMAS.length; index++)
    if (INDEXED_CONSTRUCTION_SCHEMAS[index].schema.symmetric)
      bits[index >>> 5] |= 1 << (index & 31);
  return bits;
})();
interface ConstructionTraitIndex {
  readonly left: readonly number[];
  readonly right: readonly number[];
}
const CONSTRUCTIONS_BY_TRAITS = new Map<number, ConstructionTraitIndex>();

function acceptsTraits(actual: number, required: number, forbidden: number): boolean {
  return (actual & required) === required && !(actual & forbidden);
}

/** Index only the immutable schema's declared daughter requirements. A pair
 * intersects these indices before applying its actual scope and head constraints.
 * Words preserve declaration order without limiting the grammar to 32 schemas. */
function schemasForTraits(traits: number): ConstructionTraitIndex {
  let schemas = CONSTRUCTIONS_BY_TRAITS.get(traits);
  if (!schemas) {
    const left = new Array<number>(SCHEMA_WORD_COUNT).fill(0);
    const right = new Array<number>(SCHEMA_WORD_COUNT).fill(0);
    for (let index = 0; index < INDEXED_CONSTRUCTION_SCHEMAS.length; index++) {
      const entry = INDEXED_CONSTRUCTION_SCHEMAS[index], word = index >>> 5, bit = 1 << (index & 31);
      if (acceptsTraits(traits, entry.left, entry.forbidLeft)) left[word] |= bit;
      if (acceptsTraits(traits, entry.right, entry.forbidRight)) right[word] |= bit;
    }
    schemas = { left, right };
    CONSTRUCTIONS_BY_TRAITS.set(traits, schemas);
  }
  return schemas;
}

function hasTrait(actual: number, trait: SignTrait): boolean {
  return Boolean(actual & SIGN_TRAIT_BITS[trait]);
}

export interface SelectedConditionScope {
  readonly left?: HpsgConditionFeature;
  readonly right?: HpsgConditionFeature;
}

function scopeRequirementSatisfied(left: HpsgConstructionInput, right: HpsgConstructionInput,
  selected?: SelectedConditionScope): boolean {
  const conditionSign = selected?.left ? left : selected?.right ? right
    : left.synsem.cont.condition && !left.synsem.cont.scopeClosed ? left
    : right.synsem.cont.condition && !right.synsem.cont.scopeClosed ? right
    : undefined;
  if (!conditionSign) return false;
  const target = conditionSign === left ? right : left;
  const condition = (conditionSign === left ? selected?.left : selected?.right) ?? conditionSign.synsem.cont.condition;
  if (!condition || !target.tokens.length) return false;
  let start = Infinity;
  let end = -Infinity;
  let ownedRanges: ReturnType<typeof containingRanges> | undefined;
  const cursor = new SourceCursor(target.tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    // The condition owns its exact action constituent. A neighboring
    // medication duration or cap unifies outside that scope.
    if (token.kind !== LexKind.Separator &&
        (token.sourceStart < condition.targetStart || token.sourceEnd > condition.targetEnd)) {
      // A closed inner scope retains its antecedent beside the selected actions
      // it owns. Only that antecedent may extend beyond the outer action target.
      if (!ownedRanges) {
        const scopes = target.synsem.cont.scopedAdministrations;
        if (!scopes?.length) return false;
        const selected = new Set(condition.frames.map(selectedActionOrigin));
        const present = new Set((target.synsem.valence.instructionActions ?? []).map(selectedActionOrigin));
        const ownership = new Map<readonly AdviceFrame[], boolean>();
        const ranges: TextRange[] = [];
        for (const scope of scopes) {
          const prior = scope.condition;
          if (prior.targetStart < condition.targetStart || prior.targetEnd > condition.targetEnd ||
              !prior.frames.length) continue;
          let owns = ownership.get(prior.frames);
          if (owns === undefined) {
            owns = true;
            for (const frame of prior.frames) {
              const origin = selectedActionOrigin(frame);
              if (!selected.has(origin) || !present.has(origin)) { owns = false; break; }
            }
            ownership.set(prior.frames, owns);
          }
          if (owns) ranges.push({ start: prior.sourceStart, end: prior.sourceEnd });
        }
        ownedRanges = containingRanges(ranges);
      }
      if (!ownedRanges(token.sourceStart, token.sourceEnd)) return false;
      continue;
    }
    start = Math.min(start, token.sourceStart);
    end = Math.max(end, token.sourceEnd);
  }
  return start <= condition.targetStart && end >= condition.targetEnd;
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

function schemaTraitHeadSide(
  entry: IndexedConstructionSchema,
  match: number,
  leftTraits: number,
  rightTraits: number
): "left" | "right" | undefined {
  if (match !== 3 && entry.selectedHeadSide)
    return match === 1 ? entry.selectedHeadSide : entry.selectedHeadSide === "left" ? "right" : "left";
  return rawTraitHeadSide(entry.schema.headFrom, leftTraits, rightTraits);
}

/** An undelimited withholding directive with an open Calendar position.
 * A selected Time, an authored separator or another predicate closes it. */
export function bareWithholdingAction(sign: HpsgConstructionInput): boolean {
  const { head, valence, cont } = sign.synsem, actions = valence.instructionActions;
  if (head.method || head.dose || head.schedule || valence.temporal?.constraints?.length ||
      valence.site || valence.prn || cont.condition || cont.guard || actions?.length !== 1) return false;
  const action = actions[0];
  return action.predicate.semanticClass === "withhold-administration" &&
    action.span.start === conditionInputToken(sign.tokens, 0)?.sourceStart &&
    action.span.end === conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd &&
    !action.args.some(argument => argument.role === AdviceArgumentRole.Time) &&
    !!valence.instructionWithholding?.some(daughter => !daughter.requiresNegation &&
      selectedActionOrigin(daughter.frame) === selectedActionOrigin(action));
}

/** A coordinator is discharged by two actual selected action daughters.
 * Nominal arguments sharing an enclosing action cannot close this valence. */
function actionCoordinationSatisfied(left: HpsgConstructionInput, right: HpsgConstructionInput): boolean {
  const leftMarker = left.synsem.cont.coordinationMarker;
  const rightMarker = right.synsem.cont.coordinationMarker;
  // Keep the inner choice open until the scope binder has selected
  // a non-executable recipient for both Clock daughters.
  if (leftMarker && rightMarker && (leftMarker.implicit || leftMarker.coordination !== "disjunction" ||
      !left.synsem.valence.instructionActions?.some(action => action.polarity === AdvicePolarity.Negate) ||
      !clockAlternativeOwner(right.synsem))) return false;
  const marker = leftMarker ?? rightMarker, range = marker?.sourceRange;
  if (range && marker?.coordination === "disjunction") {
    // Calendar composition may associate an unbound operand with the earlier
    // administration before its OR meets the selected withholding Time. That
    // provisional schedule projection is not an Action-owned OR operand.
    // Distinct selected owners, or an actual argument on either Action, retain
    // ordinary Action coordination; no owner is inferred from a source hull.
    let before: Token | undefined, after: Token | undefined;
    for (const sign of [left, right]) {
      const cursor = new SourceCursor(sign.tokens);
      for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
      if (token.sourceEnd <= range.start && (!before || before.sourceEnd < token.sourceEnd)) before = token;
      if (range.end <= token.sourceStart && (!after || token.sourceStart < after.sourceStart)) after = token;
      }
    }
    const operand = (token: Token): { owner?: AdviceFrame; withholdingTimeOwner?: AdviceFrame } | undefined => {
      let found: { owner?: AdviceFrame; withholdingTimeOwner?: AdviceFrame } | undefined;
      for (const sign of [left, right]) for (const value of sign.synsem.valence.temporal?.constraints ?? []) {
        if (!value.value.dayOfWeek?.length ||
            !(value.value.sourceRanges ?? [value.sourceRange]).some(nominal =>
              nominal.start <= token.sourceStart && token.sourceEnd <= nominal.end)) continue;
        const actions = sign.synsem.valence.instructionActions ?? [], owner = value.owner;
        if (owner ? actions.indexOf(owner) < 0 : value.selectedScope ||
            actions.some(action => action.args.some(argument => argument.span &&
              argument.span.start <= token.sourceStart && token.sourceEnd <= argument.span.end))) return undefined;
        const withholdingTimeOwner = owner && value.selectedScope === "procedure" &&
          sign.synsem.valence.instructionWithholding?.some(daughter =>
            daughter.frame === owner && !daughter.requiresNegation) &&
          owner.args.some(argument => argument.role === AdviceArgumentRole.Time &&
            argument.relation === AdviceRelation.On && argument.span &&
            argument.span.start <= value.sourceRange.start && value.sourceRange.end <= argument.span.end)
          ? owner : undefined;
        if (found && found.owner !== owner) return undefined;
        found = { owner, withholdingTimeOwner: found?.withholdingTimeOwner ?? withholdingTimeOwner };
      }
      return found;
    };
    if (before && after) {
      const a = operand(before), b = operand(after);
      // OR inside two provisional weekdays cannot also coordinate the
      // preceding administration with the following bare withholding head.
      if (a && b && !a.owner && !b.owner && leftMarker &&
          after.sourceEnd === conditionInputToken(left.tokens, left.tokens.length - 1)!.sourceEnd &&
          bareWithholdingAction(right)) return false;
      if (a && b && (!a.owner || !b.owner || a.owner === b.owner) &&
          (a.withholdingTimeOwner || b.withholdingTimeOwner)) return false;
    }
  }
  return Boolean(range &&
    left.synsem.valence.instructionActions?.some(frame => frame.span.end <= range.start) &&
    right.synsem.valence.instructionActions?.some(frame => frame.span.start >= range.end));
}

/** Generic construction cannot discharge an unfinished Event head or nominal.
 * The same intrinsic obligation is available to staged daughter restriction. */
export function generalEventOperandClosed(source: HpsgConditionInput | NativeUnificationSource): boolean {
  const meaning = "synsem" in source ? source.synsem : nativeSourceMeaning(source);
  return "producing" in meaning || !meaning.cont.eventSyntax || meaning.cont.eventSyntax.kind === "phrase";
}

/** The original closed-Action source observation, shared by the existing
 * construction equation and a constructor that retains the same source. */
function independentActionSourceTraits(source: IndependentActionSource): number {
  let traits = SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS["instruction-action"] |
    SIGN_TRAIT_BITS.adjunct | SIGN_TRAIT_BITS["scope-target"];
  if (source.site) traits |= SIGN_TRAIT_BITS.complement | SIGN_TRAIT_BITS.site;
  if (source.incoming) traits |= SIGN_TRAIT_BITS["marked-action"];
  if (source.traits.construction?.kind === "procedure-sequence" ||
      source.coverage.length === source.span.end - source.span.start && source.tokens.length &&
      source.firstToken.sourceStart <= source.firstAction.span.start &&
      source.firstAction.span.end <= source.lastToken.sourceEnd)
    traits |= SIGN_TRAIT_BITS.procedure;
  if (source.traits.construction?.kind === "head-marker" && source.type !== "site-relative-clause")
    traits |= SIGN_TRAIT_BITS.marked;
  return traits;
}

/** Select the original ordered schema for a certified retained Action source.
 * Callers supply the actual marker and adjacent source premises. This reads
 * existing Sign traits or the same closed Action traits without publication. */
export function selectNativeActionConstruction(
  left: HpsgSign | IndependentActionSource, right: IndependentActionSource
): HpsgConstructionSelection | undefined {
  const a = "producing" in left ? left.nativeSign ?? left : left;
  const b = right.nativeSign ?? right;
  return selectSchema("synsem" in a ? signTraits(a) : independentActionSourceTraits(a),
    "synsem" in b ? signTraits(b) : independentActionSourceTraits(b));
}

export function selectHpsgConstruction(left: HpsgConstructionInput, right: HpsgConstructionInput,
  selectedCondition?: SelectedConditionScope): HpsgConstructionSelection | undefined {
  if (left.synsem.valence.instructionSiteEllipsis || right.synsem.valence.instructionSiteEllipsis) return undefined;
  // Event heads and nominal daughters discharge their valence in dedicated
  // main-chart phrase rules; generic adjacency cannot execute a partial event.
  if (!generalEventOperandClosed(left) || !generalEventOperandClosed(right)) return undefined;
  // An adjustment head selects its following amount. A prior selected dose
  // is an independent administration, not a left-hand argument of that head.
  if (right.synsem.cont.regimenAdjustment && left.synsem.head.dose) return undefined;
  // A native predicate selects its target before scope construction. Pass
  // that actual selection without creating an altered predicate Sign.
  const leftCondition = !!selectedCondition?.left && !left.synsem.valence.instructionCondition?.alternative;
  const rightCondition = !!selectedCondition?.right && !right.synsem.valence.instructionCondition?.alternative;
  return selectSchema(signTraits(left, leftCondition), signTraits(right, rightCondition),
    left, right, true, selectedCondition);
}

/** Admission sees the same ordered schemas and head ambiguity as
 * construction. Only the actual signs can witness a scope or Action
 * link, so those obligations remain on the surviving pair. */
export function selectSchema(leftTraits: number, rightTraits: number,
  left?: HpsgConstructionInput, right?: HpsgConstructionInput, scopePossible = true,
  selectedCondition?: SelectedConditionScope): HpsgConstructionSelection | undefined {
  let ambiguousHeadedMatch = false;
  const leftSchemas = schemasForTraits(leftTraits), rightSchemas = schemasForTraits(rightTraits);
  for (let word = 0; word < SCHEMA_WORD_COUNT; word++) {
    const direct = leftSchemas.left[word] & rightSchemas.right[word];
    const swapped = leftSchemas.right[word] & rightSchemas.left[word] & SYMMETRIC_SCHEMA_BITS[word];
    let matching = direct | swapped;
    while (matching) {
      const bit = matching & -matching;
      matching ^= bit;
      const entry = INDEXED_CONSTRUCTION_SCHEMAS[(word << 5) + 31 - Math.clz32(bit)];
      const schema = entry.schema;
      const match = (direct & bit ? 1 : 0) | (swapped & bit ? 2 : 0);
      if (schema.operation === "scope" &&
          (!scopePossible || left && right && !scopeRequirementSatisfied(left, right, selectedCondition))) continue;
      if (schema.operation === "coordinate-actions" && left && right && !actionCoordinationSatisfied(left, right)) continue;

      const headed = Boolean(schema.headFrom && schema.headFrom !== "none");
      const headSide = schemaTraitHeadSide(entry, match, leftTraits, rightTraits);
      if (headed && !headSide) {
        if (headedMatchIsAmbiguous(schema.headFrom, match, leftTraits, rightTraits)) {
          ambiguousHeadedMatch = true;
        }
        continue;
      }
      if (schema.kind === "generic" && ambiguousHeadedMatch) return undefined;

      return entry.selections[headSide === "left" ? 1 : headSide === "right" ? 2 : 0];
    }
  }
  return undefined;
}

/** A postfix Condition cannot license a bare Time. With a bound
 * administration Amount, every selected Action must have that same
 * owner. Unlike a preposed guard, postfix selection cannot set aside
 * a WITHOUT complement. Clipping a lexical argument does not change
 * its selected origin. Preparation, references and shared prohibitions
 * keep their full target equation in selectedInstructionCondition. */
function excludesPostfixTarget(sign: HpsgConditionInput, traits: number, source?: HpsgSign["tokens"]): boolean {
  const { valence, head, cont } = sign.synsem;
  if (hasTrait(traits, "marker") || valence.instructionCondition || cont.condition ||
      cont.eventSyntax?.kind === "phrase") return false;
  const actions = valence.instructionActions, dose = head.dose;
  if (!actions?.length) return !dose && (!medicationLimit(head.schedule) || !conditionCommandStart(sign.span.start, true, source));
  const binding = dose?.actionBinding;
  if (!binding || actions.length < 2 || binding.preparation || dose?.attachmentClass === "procedure" ||
      valence.instructionReferences?.length) return false;
  const owner = selectedActionOrigin(binding.administration ?? binding.frame);
  for (const action of actions) if (selectedActionOrigin(action) !== owner) return true;
  return false;
}

interface ConstructionOperand {
  readonly traits: number;
  readonly condition: number;
  readonly indication: number;
  readonly marked: boolean;
  readonly adjustment: boolean;
  readonly postfix: boolean;
  readonly excludesPostfix: boolean;
  readonly intrinsicCondition: boolean;
  readonly unownedBoundary: boolean;
  readonly plainPredicateStart?: number;
  readonly indicationPredicate: boolean;
  readonly pendingMarkerEnd?: number | null;
}

/** The rule consumes only construction and head roles here. Preselection
 * can select a Condition in place of an ordinary head, or discharge a
 * coordination marker. The former has its own schema domain. Discharge
 * can only remove the marked-action license, never add a schema.
 * Branch, target, origin, rank and provider data stay on the original
 * signs for the exact construction. A posting is not a sign equivalence. */
export function constructionDaughterJoin(
  mode: "adjacent" | "fragment", ordered?: HpsgSign["tokens"], source = ordered
): HpsgDaughterJoin {
  const separated = !source || conditionSourceCanSeparate(source);
  type Conditions = Map<number, ConstructionOperand>;
  type Roles = Map<number, Conditions>;
  const unscoped = new Map<number, Conditions>();
  let scoped: Map<number, Roles> | undefined;
  function project(sign: HpsgConstructionInput): ConstructionOperand {
    const { valence, cont } = sign.synsem;
    const traits = signTraits(sign);
    const condition = (valence.instructionCondition && !valence.instructionCondition.alternative ||
      cont.eventSyntax?.kind === "phrase") ? signTraits(sign, true) : traits;
    const member = mode === "adjacent" ? indicationMember(sign) : undefined;
    const indication = member?.key ?? 0;
    const marked = member?.marked ?? false;
    const adjustment = !!cont.regimenAdjustment;
    const predicate = valence.instructionCondition;
    const postfix = !!(ordered && predicate?.predicate && !predicate.alternative && !cont.condition &&
      !cont.eventSyntax && !(traits & ~(SIGN_TRAIT_BITS.any | SIGN_TRAIT_BITS.condition | SIGN_TRAIT_BITS.marked)) &&
      ordered[sign.span.start]?.sourceStart <= predicate.sourceStart && predicate.sourceStart < predicate.sourceEnd);
    const excludesPostfix = !!(ordered && sign.tokens.length &&
      conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd <= ordered[sign.span.end - 1]?.sourceEnd &&
      excludesPostfixTarget(sign, traits, source));
    // Already selected scope, Activity predicates and a rate whose
    // consequent can be reified are different observed operand plans.
    const intrinsicCondition = !!(predicate && !cont.condition && !cont.eventSyntax);
    const plainTarget = plainScopeTarget(sign.synsem);
    const unownedBoundary = separated && plainTarget && nonlocalConditionTarget(sign);
    // The ordinary guard cannot discharge a different source connector.
    // A licensed measured/cadence daughter may: its constructor keeps the
    // existing open dependency instead of observing an unchanged marker.
    const plainPredicateStart = intrinsicCondition && !sign.synsem.head.dose &&
      !sign.synsem.head.schedule && !valence.relativeInterval && predicate!.sourceStart >= 0
      ? predicate!.sourceStart : undefined;
    const indicationPredicate = plainPredicateStart !== undefined && !!predicate?.prnReading;
    const pendingMarkerEnd = plainTarget && cont.coordinationMarker
      ? cont.coordinationMarker.sourceRange?.end ?? null : undefined;
    return intern(traits, condition, indication, marked, adjustment, postfix, excludesPostfix, intrinsicCondition, unownedBoundary,
      plainPredicateStart, indicationPredicate, pendingMarkerEnd);
  }
  function intern(traits: number, condition: number, indication: number, marked: boolean,
    adjustment: boolean, postfix: boolean, excludesPostfix: boolean, intrinsicCondition: boolean,
    unownedBoundary: boolean, plainPredicateStart: number | undefined, indicationPredicate: boolean,
    pendingMarkerEnd: number | null | undefined): ConstructionOperand {
    const role = (traits << 9) | (indication << 2) | (marked ? 1 : 0) | (adjustment ? 2 : 0) |
      (postfix ? 32 : 0) | (excludesPostfix ? 64 : 0) |
      (intrinsicCondition ? 128 : 0) | (unownedBoundary ? 256 : 0);
    // Intrinsic predicates and their unscoped target operands are disjoint.
    // Only an indication compares its source position with a pending
    // marker. Other plain predicates reject every such marker. Their
    // actual positions stay on the signed daughters for construction.
    const scopeKey = plainPredicateStart !== undefined ? (indicationPredicate ? plainPredicateStart + 2 : 1)
      : pendingMarkerEnd === null ? -1 : pendingMarkerEnd === undefined ? 0 : -(pendingMarkerEnd + 2);
    let domains = unscoped;
    if (scopeKey) {
      const source = scoped ??= new Map();
      let observed = source.get(scopeKey);
      if (!observed) source.set(scopeKey, observed = new Map());
      domains = observed;
    }
    let variants = domains.get(role);
    if (!variants) domains.set(role, variants = new Map());
    let operand = variants.get(condition);
    if (!operand) variants.set(condition, operand = {
      traits, condition, indication, marked, adjustment, postfix, excludesPostfix, intrinsicCondition, unownedBoundary,
      plainPredicateStart, indicationPredicate, pendingMarkerEnd
    });
    return operand;
  }
  function sourceTerm(value: object): ConstructionOperand {
    const source = value as NativeUnificationSource;
    if (source.nativeSign) return project(source.nativeSign);
    // Every semantic operation retains its actual Dose, Condition, source
    // boundaries and warnings for this same original construction equation.
    if ("conditionInput" in source) return project(source.conditionInput);
    const traits = "kind" in source && source.kind === "procedure-sequence" ? source.producing.traits :
      "firstAction" in source ? independentActionSourceTraits(source) : undefined;
    if (traits === undefined)
      throw new TypeError("Native construction source has no original semantic input");
    // Both declared Action families retain empty Condition, indication, Dose
    // binding and coordination fields. Procedure traits are certified by its
    // original producer; actual lexical punctuation still constrains scope.
    return intern(traits, traits, 0, false, false, false, false, false,
      separated && nonlocalConditionTarget(source), undefined, false, undefined);
  }
  return {
    left: project, right: project, sourceTerm,
    admits(a, b) {
      const left = a as ConstructionOperand, right = b as ConstructionOperand;
      // The rule can first coordinate a marked indication. At most
      // one daughter is selected as a Condition by preselection.
      if (!left.marked && right.marked && left.indication === right.indication) return true;
      if (right.postfix && left.excludesPostfix) return false;
      const scope = !(left.intrinsicCondition && right.unownedBoundary ||
        right.intrinsicCondition && left.unownedBoundary) &&
        (left.plainPredicateStart === undefined ||
          conditionCanCloseMarker(left.indicationPredicate, markerPrecedesPredicate(right.pendingMarkerEnd, left.plainPredicateStart))) &&
        (right.plainPredicateStart === undefined ||
          conditionCanCloseMarker(right.indicationPredicate, markerPrecedesPredicate(left.pendingMarkerEnd, right.plainPredicateStart)));
      if (!right.adjustment || !hasTrait(left.traits, "dose")) {
        if (selectSchema(left.traits, right.traits, undefined, undefined, scope) ||
            right.condition !== right.traits && selectSchema(left.traits, right.condition, undefined, undefined, scope)) return true;
      }
      return left.condition !== left.traits && !!selectSchema(left.condition, right.traits, undefined, undefined, scope);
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
  const args: AdviceArgument[] = [{ ...theme, role: AdviceArgumentRole.Theme }];
  for (const argument of frame.args) args.push(
    !argument.relation && (argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Object)
      ? governedActionComplement(argument, AdviceRelation.To)!
      : argument);
  return { ...frame, relation: frame.relation ?? AdviceRelation.To, args };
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
  lexicalFacts?: Pick<HpsgClauseContext["clinicalCache"], "conditionEndings">;
}

/** Each operand is fixed by the lexical head, prefix complement or
 * operator stack. Preserve those exact daughters, including source
 * scope and selected terminology. This path never accepts a posting. */
function nominatedGuard(rule: HpsgNominatedRule<GuardConstituentContext>, context: GuardConstituentContext,
  left: HpsgSign, right: HpsgSign): HpsgSign | undefined {
  return publishNominatedDaughter(rule, context, left, right);
}

/** A homogeneous Boolean reduction observes just the last coordinate
 * for head sharing. Keep the complete ordered list on its owning
 * expression. Only an actual request for that list expands the spine. */
type GuardList = Extract<HpsgGuardExpression, { kind: "coordination" }>;
const coordinates = new WeakMap<GuardList, { first: HpsgGuardExpression; last: HpsgGuardExpression; size: number }>();
const guardClosingAspects = new WeakMap<HpsgGuardExpression, boolean>();

function finalCoordinate(value: GuardList) {
  return coordinates.get(value)?.last ?? value.parts[value.parts.length - 1];
}

function coordinateExpression(first: HpsgGuardExpression, last: HpsgGuardExpression,
  operator: GuardList["operator"]): GuardList {
  let parts: HpsgGuardExpression[] | undefined;
  const result: GuardList = {
    kind: "coordination", operator,
    get parts() {
      if (parts) return parts;
      const reversed = [last];
      let prefix = first;
      while (prefix.kind === "coordination" && prefix.operator === operator) {
        const preceding = coordinates.get(prefix);
        if (!preceding) return parts = prefix.parts.concat(reversed.reverse());
        reversed.push(preceding.last);
        prefix = preceding.first;
      }
      reversed.push(prefix);
      return parts = reversed.reverse();
    }
  };
  const size = first.kind === "coordination" && first.operator === operator
    ? coordinates.get(first)?.size ?? first.parts.length : 1;
  coordinates.set(result, { first, last, size: size + 1 });
  guardClosingAspects.set(result,
    guardExpressionHasClosingAspect(first) || guardExpressionHasClosingAspect(last));
  return result;
}

interface GuardMeasurementState {
  pending: boolean;
  initial: boolean;
  empty?: boolean;
  head?: GuardHead;
}
const guardMeasurementStates = new WeakMap<HpsgGuardExpression, GuardMeasurementState>();
const boundMeasurements = new WeakMap<HpsgGuardExpression,
  Map<string | undefined, Map<string | undefined, HpsgGuardExpression>>>();

/** The selected expression contributes its unresolved comparisons and final
 * measurement head once. Negation and ordinary states do not share a head. */
function guardMeasurementState(value: HpsgGuardExpression): GuardMeasurementState {
  const known = guardMeasurementStates.get(value);
  if (known) return known;
  const initial = value.kind === "measurement-complement";
  let state: GuardMeasurementState = { pending: initial, initial };
  if (value.kind === "predicate" && value.value.kind === "measurement") {
    state.head = { name: value.value.name, ...(value.value.unit ? { unit: value.value.unit } : {}) };
  } else if (value.kind === "coordination") {
    const edge = coordinates.get(value);
    if (edge) {
      const first = guardMeasurementState(edge.first), last = guardMeasurementState(edge.last);
      const emptyFirst = edge.first.kind === "coordination" && edge.first.operator === value.operator && first.empty;
      state = { pending: first.pending || last.pending, initial: emptyFirst ? last.initial : first.initial, head: last.head };
    } else {
      let first = true;
      state.empty = !value.parts.length;
      for (const part of value.parts) {
        const member = guardMeasurementState(part);
        if (first) { state.initial = member.initial; first = false; }
        state.pending ||= member.pending;
        state.head = member.head;
      }
    }
  }
  guardMeasurementStates.set(value, state);
  return state;
}

/** A coordinate can share only the last explicitly typed measurement head. */
function guardMeasurementHead(value: HpsgGuardExpression): GuardHead | undefined {
  return guardMeasurementState(value).head;
}

/** Bind only actual missing comparison heads. An immutable operand observes
 * the incoming measurement name and unit, independent of its prior witness. */
function bindGuardMeasurementHead(value: HpsgGuardExpression, head?: GuardHead): HpsgGuardExpression {
  const state = guardMeasurementState(value);
  if (!state.pending) return value;
  if (!state.initial) head = undefined;
  let names = boundMeasurements.get(value);
  let units = names?.get(head?.name);
  const known = units?.get(head?.unit);
  if (known) return known;
  let result = value;
  if (value.kind === "measurement-complement" && head) {
    result = { kind: "predicate", value: {
      kind: "measurement", name: head.name, operation: value.operation, value: value.value,
      ...(value.unit || head.unit ? { unit: value.unit ?? head.unit } : {}), text: value.text
    } };
  } else if (value.kind === "coordination") {
    const edge = coordinates.get(value);
    if (edge) {
      const first = bindGuardMeasurementHead(edge.first, head);
      const emptyFirst = first.kind === "coordination" && first.operator === value.operator &&
        guardMeasurementState(first).empty;
      const last = bindGuardMeasurementHead(edge.last, emptyFirst ? head : guardMeasurementHead(first));
      if (first !== edge.first || last !== edge.last)
        result = coordinateExpression(first, last, value.operator);
    } else {
      let shared = head, changed = false;
      const parts: HpsgGuardExpression[] = [];
      for (const part of value.parts) {
        const resolved = bindGuardMeasurementHead(part, shared);
        changed ||= resolved !== part;
        parts.push(resolved);
        shared = guardMeasurementHead(resolved);
      }
      if (changed) result = { ...value, parts };
    }
  }
  if (!names) boundMeasurements.set(value, names = new Map());
  if (!units) names.set(head?.name, units = new Map());
  units.set(head?.unit, result);
  return result;
}

type GuardPredicateValues = WeakMap<HpsgGuardExpression, MedicationCondition>;
const plainGuardValues: GuardPredicateValues = new WeakMap();
const findingGuardValues = new WeakMap<MedicationConditionLexicalFeatures,
  WeakMap<object, WeakMap<object, GuardPredicateValues>>>();
const noFindingMap = {};
const guardValueExpressions = new WeakMap<MedicationCondition, HpsgGuardExpression>();

/** Only lexical normalization and the two finding catalogs can change this
 * projection. Source boundaries, marker scope and witness rank are separate. */
function guardPredicateValues(context?: GuardConstituentContext): GuardPredicateValues {
  if (!context) return plainGuardValues;
  let reasons = findingGuardValues.get(context.lexicon);
  if (!reasons) findingGuardValues.set(context.lexicon, reasons = new WeakMap());
  const reasonMap = context.options?.prnReasonMap ?? noFindingMap;
  let symptoms = reasons.get(reasonMap);
  if (!symptoms) reasons.set(reasonMap, symptoms = new WeakMap());
  const symptomMap = context.options?.symptomMap ?? noFindingMap;
  let values = symptoms.get(symptomMap);
  if (!values) symptoms.set(symptomMap, values = new WeakMap());
  return values;
}

function cachedGuardPredicateValue(value: HpsgGuardExpression,
  eligibility: GuardConstituentContext | undefined, values: GuardPredicateValues): MedicationCondition {
  const known = values.get(value);
  if (known) return known;
  const result = createGuardPredicateValue(value, eligibility, values);
  values.set(value, result);
  guardValueExpressions.set(result, value);
  return result;
}

/** Project a completed predicate constituent without further surface analysis. */
function guardPredicateValue(value: HpsgGuardExpression, eligibility?: GuardConstituentContext): MedicationCondition {
  return cachedGuardPredicateValue(value, eligibility, guardPredicateValues(eligibility));
}

function createGuardPredicateValue(value: HpsgGuardExpression,
  eligibility: GuardConstituentContext | undefined, values: GuardPredicateValues): MedicationCondition {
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
        let definition = resolveSymptomDefinition(name, options?.prnReasonMap, options?.symptomMap);
        if (!definition) {
          name = normalizeMedicationConditionStateText(predicate.text, eligibility.lexicon, true);
          if (name !== predicate.name)
            definition = resolveSymptomDefinition(name, options?.prnReasonMap, options?.symptomMap);
        }
        const coding = definition?.coding;
        if (coding?.system && coding.code) {
          // A configured finding may carry its own finite wording.
          // Keep it only when the selected condition and the eligibility
          // lookup agree. A separately supplied PRN reason can differ.
          const selected = value.instruction?.condition;
          if (!wording && definition && options?.symptomMap && name === predicate.name &&
              selected?.role === AdviceArgumentRole.Condition && selected.text === predicate.text &&
              selected.i18n && Object.keys(selected.i18n).length &&
              equalStructuredValues(selected.coding, coding) &&
              equalStructuredValues(selected.i18n, { ...definition.i18n, ...definition.conditionI18n }) &&
              !equalStructuredValues(definition, resolveSymptomDefinition(name))) {
            const { span, ...label } = selected;
            wording = label;
          }
          const { system, code, version, display } = coding;
          // Finding lookup may normalize the nominal, but the observation key remains authored.
          return { ...predicate, finding: { system, code, ...(version ? { version } : {}), ...(display ? { display } : {}) },
            ...(wording ? { wording } : {}) };
        }
      }
      if (predicate.kind !== "state") return predicate;
      // A selected condition can have registered wording without
      // being a clinical finding. Keep its observation key unchanged.
      const selected = value.instruction?.condition;
      if (!wording && !predicate.finding && selected?.conceptId && selected.i18n &&
          selected.text === predicate.text && selected.role === AdviceArgumentRole.Condition) {
        // The graph retains each authored occurrence. Its offsets
        // do not distinguish two otherwise identical state predicates.
        const { span, ...wording } = selected;
        return { ...predicate, wording };
      }
      return wording ? { ...predicate, wording } : predicate;
    }
    case "measurement-complement": return { kind: "text", text: value.text };
    case "negation": return { kind: "not", condition: cachedGuardPredicateValue(value.operand, eligibility, values) };
    case "coordination": {
      let conditions: MedicationCondition[] | undefined;
      return { kind: value.operator, get conditions() {
        return conditions ??= value.parts.map(part => cachedGuardPredicateValue(part, eligibility, values));
      } };
    }
  }
}
const guardDayDomains = new WeakMap<HpsgGuardExpression, boolean>();
const guardMeasurements = new WeakMap<HpsgGuardExpression, boolean>();

/** Whole-day invariance is a compositional predicate type. Observe each
 * immutable edge once, without requesting the full ordered operand list. */
function guardExpressionHasDayDomain(value: HpsgGuardExpression): boolean {
  const known = guardDayDomains.get(value);
  if (known !== undefined) return known;
  let result = false;
  if (value.kind === "predicate") result = value.dayInvariant === true;
  else if (value.kind === "negation") result = guardExpressionHasDayDomain(value.operand);
  else if (value.kind === "coordination") {
    const edge = coordinates.get(value);
    result = edge
      ? (edge.size === 1 || guardExpressionHasDayDomain(edge.first)) && guardExpressionHasDayDomain(edge.last)
      : value.parts.length > 0 && value.parts.every(guardExpressionHasDayDomain);
  }
  guardDayDomains.set(value, result);
  return result;
}

function guardExpressionHasMeasurement(value: HpsgGuardExpression): boolean {
  const known = guardMeasurements.get(value);
  if (known !== undefined) return known;
  let result = false;
  if (value.kind === "predicate") result = value.value.kind === "measurement";
  else if (value.kind === "negation") result = guardExpressionHasMeasurement(value.operand);
  else if (value.kind === "coordination") {
    const edge = coordinates.get(value);
    result = edge
      ? guardExpressionHasMeasurement(edge.first) || guardExpressionHasMeasurement(edge.last)
      : value.parts.some(guardExpressionHasMeasurement);
  }
  guardMeasurements.set(value, result);
  return result;
}

export function guardHasMeasurement(value: MedicationCondition): boolean {
  const expression = guardValueExpressions.get(value);
  if (expression) return guardExpressionHasMeasurement(expression);
  return value.kind === "measurement" ||
    (value.kind === "all" || value.kind === "any") && value.conditions.some(guardHasMeasurement) ||
    value.kind === "not" && guardHasMeasurement(value.condition);
}

/** A recognized finding or a complete observation window can close
 * before a separately marked prospective course. Only the last selected
 * predicate can supply this boundary. Keep an opaque history intact. */
function licensesFollowingCourse(
  scope: MaximumPredicateScope, predicate: HpsgSign | undefined,
  prospective: boolean | undefined, condition: MedicationCondition | undefined
): boolean {
  if (scope === "measurement") return true;
  if (!prospective) return false;
  if (predicate?.synsem.cont.guard?.observationDuration) return true;
  while (condition) {
    if (condition.kind === "not") condition = condition.condition;
    else if (condition.kind === "any" || condition.kind === "all")
      condition = condition.conditions[condition.conditions.length - 1];
    else return condition.kind === "state" && !!condition.finding;
  }
  return false;
}

/** Only the final predicate daughter supplies scope for a following limit or prospective course. */
function guardFinalPredicateScope(value: HpsgGuardExpression, lexicon: MedicationConditionLexicalFeatures, options?: ParseOptions): MaximumPredicateScope {
  if (value.kind === "coordination") {
    const last = finalCoordinate(value);
    return last ? guardFinalPredicateScope(last, lexicon, options) : "unresolved";
  }
  if (value.kind === "negation") return guardFinalPredicateScope(value.operand, lexicon, options);
  if (value.kind !== "predicate") return "unresolved";
  if (value.value.kind === "measurement") return "measurement";
  return value.instruction !== undefined || value.value.kind === "state" && Boolean(resolveSymptomDefinition(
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
  return guardSupport(left, right, rule, { type, synsem, fs,
    span: { start: Math.min(left.span.start, right.span.start), end: Math.max(left.span.end, right.span.end) },
    construction: { kind: type === "head-adjunct-phrase" ? "head-adjunct" :
        type === "guard-predicate-phrase" || type === "coordination-phrase" ? "coordination" :
        type === "guard-coordination-tail" || type === "guard-negation-phrase" ? "head-complement" : "head-marker",
      operation: "unify", headSide, leftType: left.type, rightType: right.type },
    score: left.score + right.score + 1 });
}

/** A Boolean coordinator selects a predicate complement, never a dosage. */
const GUARD_COORDINATOR_COMPLEMENT: HpsgNominatedRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.coordinator-complement",
  admission: "nominated",
  combine(_context, left, right) {
    const operator = left.synsem.cont.guard?.operator;
    const predicate = right.synsem.cont.guard;
    if ((operator !== "all" && operator !== "any") || !predicate?.expression) return undefined;
    return guardMother(left, right, "guard-coordination-tail", {
      head: {}, valence: {}, cont: {
        guard: withGuardNominals({ ...withoutGuardNominals(predicate), operator }, predicate)
      }
    }, this.id, "left");
  }
};

/** A lexical negator selects exactly one predicate daughter. */
const GUARD_NEGATED_PREDICATE: HpsgNominatedRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.negated-predicate",
  admission: "nominated",
  combine(_context, left, right) {
    const predicate = right.synsem.cont.guard;
    if (left.synsem.cont.guard?.operator !== "not" || !predicate?.expression) return undefined;
    return guardMother(left, right, "guard-negation-phrase", {
      head: {}, valence: {}, cont: { guard: withGuardNominals({
        expression: { kind: "negation", operand: predicate.expression },
        ...(predicate.licensesBareIf ? { licensesBareIf: true as const } : {})
      }, predicate) }
    }, this.id, "left");
  }
};

/** A marked second indication contributes its own selected lexical
 * predicate and scope. The administration still needs to select the pair. */
export function indicationMotherSynsem(
  left: Pick<HpsgSign, "synsem">, right: Pick<HpsgSign, "synsem">,
  prn: NonNullable<HpsgSynsem["valence"]["prn"]>, operator: "all" | "any"
): HpsgSynsem | undefined {
  const a = left.synsem.valence.instructionCondition, b = right.synsem.valence.instructionCondition;
  if (!a && !b && !prn.conditional)
    return { head: {}, valence: { prn }, cont: { clauseKind: "administration" } };
  if (!prn.conditional || !prn.lookupRequest?.range || !a?.predicate || !b?.predicate || a.clinicalGuard || b.clinicalGuard ||
      a.restrictive || b.restrictive || a.alternative || b.alternative || a.predicateTiming || b.predicateTiming ||
      a.relation !== b.relation || a.relation === AdviceRelation.Unless || !a.prnExpression || !b.prnExpression ||
      a.clinicalCondition?.kind !== "state" || !a.clinicalCondition.expected ||
      b.clinicalCondition?.kind !== "state" || !b.clinicalCondition.expected) return;
  // An opaque qualification still belongs to its own marked state.
  // It cannot turn two jointly required findings into alternatives.
  for (const daughter of [a, b]) {
    const p = daughter.predicate, range = daughter.prnReading?.lookupRequest?.range;
    if (!p || !("role" in p) || p.measurement || p.quantity || !range ||
        p.span?.start !== range.start || p.span.end !== range.end) return;
  }
  const instructionCondition: HpsgInstructionConditionDaughter = {
    relation: a.relation, text: prn.lookupRequest.inputText.slice(a.sourceStart, b.sourceEnd),
    sourceStart: a.sourceStart, sourceEnd: b.sourceEnd,
    predicate: { operator, operands: [a.predicate, b.predicate], text: prn.reasonText, span: prn.lookupRequest.range },
    clinicalCondition: { kind: operator, conditions: [a.clinicalCondition, b.clinicalCondition] },
    prnExpression: { kind: "coordination", operator, parts: [a.prnExpression, b.prnExpression] },
    prnReading: prn
  };
  return { head: {}, valence: { instructionCondition }, cont: {} };
}

export function indicationMother(left: HpsgSign, right: HpsgSign,
  prn: NonNullable<HpsgSynsem["valence"]["prn"]>, operator: "all" | "any") {
  const synsem = indicationMotherSynsem(left, right, prn, operator);
  return synsem && guardMother(left, right, "coordination-phrase", synsem, "hpsg.cx.prn.coordination");
}

// A selected condition can also be the final need of an earlier
// administration. Retain its actual constituent for that reading.
const needOperands = new WeakMap<CanonicalInstructionCondition, HpsgSign>();
export function selectedNeedOperand(predicate: CanonicalInstructionCondition) {
  return needOperands.get(predicate);
}

/** Overt and list-elliptic coordination share the same typed mother. */
function coordinateGuardPredicates(left: HpsgSign, right: HpsgSign,
  operator: "all" | "any", rule: string): HpsgSign | undefined {
  const first = left.synsem.cont.guard, tail = right.synsem.cont.guard;
  if (!first?.expression || !tail?.expression) return undefined;
  if (first.expression.kind === "predicate" && first.expression.instruction &&
      (first.expression.instruction.condition.conceptId === "needed" ||
       first.expression.value.kind === "state" && first.expression.value.expected &&
       first.expression.instruction.condition.coding && tail.expression.kind === "predicate" &&
       tail.expression.value.kind === "measurement"))
    needOperands.set(first.expression.instruction.condition, left);
  const last = bindGuardMeasurementHead(tail.expression, guardMeasurementHead(first.expression));
  const expression = coordinateExpression(first.expression, last, operator);
  return guardMother(left, right, "guard-predicate-phrase", {
    head: {}, valence: {}, cont: { guard: withGuardNominals({
      expression,
      ...(first.marker && first.marker === tail.marker ? { marker: first.marker } : {}),
      ...(first.licensesBareIf || tail.licensesBareIf ? { licensesBareIf: true as const } : {})
    }, first, tail) }
  }, rule);
}

/** Boolean coordination and measurement-head ellipsis share this construction. */
const GUARD_PREDICATE_COORDINATION: HpsgNominatedRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.predicate-coordination",
  admission: "nominated",
  combine(_context, left, right) {
    const operator = right.synsem.cont.guard?.operator;
    return operator === "all" || operator === "any"
      ? coordinateGuardPredicates(left, right, operator, this.id) : undefined;
  }
};

/** IF/UNLESS selects a complete predicate; bare symptom IF remains PRN syntax. */
const MEDICATION_GUARD_HEAD: HpsgNominatedRule<GuardConstituentContext> = {
  id: "hpsg.cx.guard.head-predicate",
  admission: "nominated",
  combine(context, left, right) {
    const marker = left.synsem.cont.guard?.marker, predicate = right.synsem.cont.guard;
    if (!marker || !predicate?.expression || guardNominalCount(predicate)) return undefined;
    // A selected guard licenses its registered finding in every position.
    // Authored state keys remain the evaluation contract.
    if (marker === "if" && !predicate.licensesBareIf && !guardExpressionHasMeasurement(predicate.expression) &&
        !context.withholdingConsequent) return undefined;
    const positive = guardPredicateValue(predicate.expression, context);
    // Explicit coordinated guard heads have already scoped each exception.
    const negatedByMarker = marker === "unless" && predicate.marker !== "unless";
    const condition: MedicationCondition = negatedByMarker ? { kind: "not", condition: positive } : positive;
    const result = guardMother(left, right, "medication-guard-phrase", {
      head: {}, valence: {}, cont: { clauseKind: "administration",
        // Keep the selected predicate value for an authored alternative scope.
        // This is the same head/predicate derivation, including its negation.
        guard: { marker, expression: negatedByMarker
          ? { kind: "negation", operand: predicate.expression } : predicate.expression,
          ...(negatedByMarker ? { instructionExpression: predicate.expression } : {}) },
        clinicalAdjunct: {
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

/** Bounded predicate grammar driver. AND closes before OR; actual meanings and
 * ellipsis are contributed only by the typed phrase rules above. */
/** Classify the same measurement atom's nominal complement from its actual
 * lexical head/Amount operands. Complete registered names and nonfinite forms
 * retain nominal priority; this never reads a competing chart administration. */
function guardMeasurementNominal(
  context: GuardConstituentContext, members: Token[], from: number, text: string,
  marker: MedicationGuardLeadLexeme, selected?: HpsgInstructionPredicateSelection
): NonNullable<HpsgGuardFeature["nominalComplements"]>[number] | { category: "registered" } | undefined {
  const numeric = text.match(context.lexicon.measurement);
  const nominal = numeric?.[1].trim();
  if (!nominal) return undefined;
  if (selected) return { category: "registered" };
  const name = nominal.replace(context.lexicon.measurementCopula, "").replace(/\s+/gu, " ").toLowerCase();
  if (context.lexicon.measurementNameAliases?.[name] !== undefined ||
      resolveSymptomDefinition(nominal, context.options?.prnReasonMap, context.options?.symptomMap) ||
      resolveMedicationInstructionConcept(nominal, context.options)) return { category: "registered" };
  const markerStart = from + marker.start;
  const markerIndex = members.findIndex(token => token.sourceStart === markerStart);
  if (markerIndex <= 0 || marker.end > numeric![1].length) return undefined;
  return finiteGuardAdministration(context, members, 0, markerIndex, from + marker.end);
}

/** A finite head and its own Amount before another guard are an administration
 * operand. Keep the actual selected tokens for both leading and sequenced heads. */
function finiteGuardAdministration(
  context: Pick<GuardConstituentContext, "options">, members: Token[], start: number, markerIndex: number, markerEnd: number,
  markerStart = members[markerIndex]?.sourceStart
): NonNullable<HpsgGuardFeature["nominalComplements"]>[number] | undefined {
  if (start >= markerIndex || markerStart === undefined) return undefined;
  const head = actionMatchAt(members, start, context.options, false, undefined, false, false, markerIndex);
  const definition = head?.definition;
  if (!head || head.separableParticleIndex !== undefined || !definition?.acceptsAmount ||
      !(definition.primaryAdministrationHead || definition.definesDose && definition.administrationMethod)) return undefined;
  const headTokens = members.slice(start, start + head.length);
  const surface = headTokens.map(key).join(" ");
  if ((definition.activityAliases?.indexOf(surface) ?? -1) >= 0) return undefined;
  const amount = medicationAmountAt({ tokens: members, options: context.options, limit: markerIndex }, start + head.length);
  if (!amount?.unit || amount.end > markerIndex) return undefined;
  const amountTokens = members.slice(start + head.length, amount.end);
  if (!amountTokens.length || amountTokens[amountTokens.length - 1].sourceEnd > markerStart) return undefined;
  return { category: "finite-administration", head: { lexeme: head, tokens: headTokens },
    amount: { lexeme: amount, tokens: amountTokens },
    marker: { start: markerStart, end: markerEnd } };
}

/** An intrinsic medication operand must cover the complete atom. A quantity
 * prefix alone does not exclude an unresolved proposition about that quantity. */
function completeGuardMedicationOperand(tokens: readonly Token[], options?: ParseOptions, start = 0, limit = tokens.length): boolean {
  const context = { tokens, options, limit };
  const amount = medicationAmountAt(context, start);
  if (!amount || amount.end >= limit) return false;
  const clockStart = amount.end +
    (CLOCK_LEAD_TOKENS.has(normalizeTokenLower(tokens[amount.end])) ? 1 : 0);
  const clock = parseClockAt(tokens, clockStart, limit);
  if (!clock) return false;
  const end = clockStart + clock.tokens.length;
  return end === limit || closedCadenceNominalEnd(context, end) === limit;
}

/** Close a sequence of already typed independent medication operands.
 * The next guard marker cannot turn this sequence into a measurement
 * variable name. Each delimiter is visited at most once in this atom. */
function precedingMedicationSeries(members: readonly Token[], end: number, options?: ParseOptions): number | undefined {
  let limit = end, boundary: number | undefined;
  for (let index = end - 1; index > 0; index--) {
    const delimiter = conditionDelimiterSourceStart(members[index]);
    if (delimiter === undefined) continue;
    if (!completeGuardMedicationOperand(members, options, index + 1, limit)) break;
    boundary = delimiter;
    limit = index;
  }
  return boundary;
}

/** A complete independent Maximum is not an opaque Boolean predicate.
 * Use the actual preceding predicate and complete right operand, retaining
 * registered Condition atoms and genuine condition-episode counts. */
function completeGuardMaximumOperand(
  sign: HpsgSign, preceding: HpsgGuardExpression | undefined, context: GuardConstituentContext
): boolean {
  const guard = sign.synsem.cont.guard;
  let expression = guard?.expression;
  while (expression?.kind === "negation") expression = expression.operand;
  if (!preceding || guard?.licensesBareIf || expression?.kind !== "predicate" ||
      expression.instruction || expression.value.kind !== "state") return false;
  const lexical = { tokens: sign.tokens, options: context.options, limit: sign.tokens.length };
  const maximum = maximumConstituentAt(lexical, 0);
  return Boolean(maximum && maximum.tokens.length === sign.tokens.length &&
    isIndependentMaximum(lexical, 0, maximum, guardFinalPredicateScope(preceding, context.lexicon, context.options)));
}

/** Lexical candidate endings come from the exact inventories and their owned
 * morphology. The existing selected predicate still decides every meaning. */
function instructionConditionEndings(
  context: Pick<GuardConstituentContext, "source" | "lexicon" | "options" | "lexicalFacts">,
  from: number, to: number
): number[] {
  const facts = context.lexicalFacts;
  let cache: Map<number, number[]> | undefined;
  if (facts) {
    const lexicons = facts.conditionEndings ??= new WeakMap();
    let starts = lexicons.get(context.lexicon);
    if (!starts) lexicons.set(context.lexicon, starts = new Map());
    cache = starts.get(from);
    if (!cache) starts.set(from, cache = new Map());
    const known = cache.get(to);
    if (known) return known;
  }
  const { source, options } = context;
  const endings = new Set<number>();
  const forms: { start: number; tails: RegExp[] }[] = [];
  const addForm = (form: { start: number; tails: RegExp[] }) => {
    // A shorter selected body can leave an optional part of this actual
    // lexical head as its nominal. Retain origins within that matched head;
    // the existing whole-body selector still proves the chosen reading.
    for (let start = from, end = Math.min(form.start, to); start < end; start++)
      if (!/\s/u.test(source[start])) forms.push({ start, tails: form.tails });
    if (form.start < to) forms.push(form);
  };
  addForm({ start: from, tails: [] });
  // The atom's ordinary state normalization is a separate accepted input to
  // the selected finding, before its registered lexical morphology.
  addForm(conditionNominalForm(source, from, context.lexicon, false));
  const lexicons = new Set<MedicationConditionLexicalFeatures>();
  for (const locale of medicationSourceLocales(options?.locale)) {
    const lexicon = medicationConditionLexicalFeatures(locale);
    if (!lexicons.has(lexicon)) {
      lexicons.add(lexicon);
      const counted = lexicon.countedAdviceSituation?.(source.slice(from, to));
      if (counted) {
        let end = from + counted.end;
        while (end > from && /\s/u.test(source[end - 1])) end--;
        endings.add(end);
      }
      addForm(conditionNominalForm(source, from, lexicon));
    }
    const aspects = getInstructionActionLocaleAdapter(locale).conditionAspects;
    for (const affix of [aspects?.persists, aspects?.worsens]) {
      if (!affix) continue;
      let start = affix.prefix ? conditionAffixEnd(affix.prefix, source, from) : from;
      if (start === undefined || start >= to) continue;
      while (start < to && /\s/u.test(source[start])) start++;
      const tails = affix.suffix ? [affix.suffix] : [];
      addForm({ start, tails });
      const normalized = conditionNominalForm(source, start, lexicon);
      addForm({ start: normalized.start, tails: [...normalized.tails, ...tails] });
    }
  }
  // Morphological alternatives with one nominal origin share its vocabulary
  // traversal. Their possible closing affixes remain independent.
  const byStart = new Map<number, RegExp[][]>();
  for (const form of forms) {
    let tails = byStart.get(form.start);
    if (!tails) byStart.set(form.start, tails = []);
    let present = false;
    for (const other of tails) {
      if (other.length !== form.tails.length) continue;
      let same = true;
      for (let index = 0; index < other.length; index++)
        if (other[index] !== form.tails[index]) { same = false; break; }
      if (same) { present = true; break; }
    }
    if (!present) tails.push(form.tails);
  }
  for (const [start, suffixes] of byStart) {
    for (let end = start + 1; end <= to; end++) {
      const text = source.slice(start, end);
      const concept = medicationInstructionConceptSurfaceState(text, options);
      const finding = symptomSurfaceState(text, options?.symptomMap);
      if (!concept && !finding) break;
      if (concept !== 2 && finding !== 2) continue;
      const candidates = new Set([end]);
      for (const tails of suffixes) {
        const selected = [end];
        for (const tail of tails) {
          const count = selected.length;
          for (let index = 0; index < count; index++) {
            const next = conditionAffixEnd(tail, source, selected[index]);
            if (next !== undefined && next <= to && selected.indexOf(next) < 0) selected.push(next);
          }
        }
        for (const last of selected) candidates.add(last);
      }
      for (const candidate of candidates) {
        endings.add(candidate);
        let last = candidate;
        while (last < to && /[\s,.;]/u.test(source[last])) endings.add(++last);
      }
    }
  }
  const result = Array.from(endings).sort((a, b) => b - a);
  if (cache) cache.set(to, result);
  return result;
}

/** Nominal and numeric predicate endpoints come from the original
 * registered lexical daughters. Walk each Boolean term and comparison
 * once; the complete native Guard still decides every attachment. */
function predicateChainEndings(
  context: Pick<GuardConstituentContext, "source" | "lexicon" | "options" | "lexicalFacts">,
  from: number, to: number
): ReadonlySet<number> | undefined {
  const measurements: { start: number; valueEnd: number; unitEnd?: number }[] = [];
  const terms = conditionSourceLexemes(context.source, from, to, context.lexicon,
    (start, valueEnd, unitEnd) => measurements.push({ start, valueEnd, unitEnd }));
  if (terms.length < 3 && !measurements.length) return;
  let eligible: Set<number> | undefined, measurement = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const term = terms[index];
    if (term.operator) break;
    const endings = instructionConditionEndings(context, term.start, term.end);
    let complete = false;
    for (const end of endings) {
      if (index) (eligible ??= new Set()).add(end);
      if (end === term.end) complete = true;
    }
    // A measurement atom owns one comparison and its value. A following
    // comparison can get a separate operand only through the registered
    // Boolean boundary, not by using the earlier threshold as its name.
    let ownsComparison = false;
    while (measurement < measurements.length && measurements[measurement].start < term.end) {
      const candidate = measurements[measurement++];
      if (candidate.start < term.start || candidate.valueEnd > term.end || ownsComparison) continue;
      ownsComparison = true;
      if (candidate.start === term.start && !index) continue;
      (eligible ??= new Set()).add(candidate.valueEnd);
      if (candidate.unitEnd !== undefined && candidate.unitEnd <= term.end)
        (eligible ??= new Set()).add(candidate.unitEnd);
      if (candidate.valueEnd === term.end || candidate.unitEnd === term.end) complete = true;
    }
    if (!complete || !terms[index + 1]?.operator) break;
  }
  return eligible;
}

function guardPredicateConstituent(
  context: GuardConstituentContext, tokens: Token[], start: number, end: number
): HpsgSign | undefined {
  // Candidate and final predicates share the same lexical extent; the enclosing
  // guard retains its independent source range, including a consequent delimiter.
  while (start < end && /\s/u.test(context.source[start])) start++;
  while (end > start && /[\s.!?;,]/u.test(context.source[end - 1])) end--;
  if (start >= end) return undefined;
  const tokenRange = (from: number, to: number) => {
    const first = tokenBoundaryAtOrAfter(tokens, "sourceEnd", from + 1);
    return tokens.slice(first, tokenBoundaryAtOrAfter(tokens, "sourceStart", to, first));
  };
  let markedPredicates: Set<HpsgGuardExpression> | undefined;
  let whole: HpsgGuardFeature | undefined;
  const atom = (from: number, to: number, coordinated = false,
    selected?: HpsgInstructionPredicateSelection): HpsgSign | undefined => {
    const members = tokenRange(from, to);
    if (!members.length) return undefined;
    if (coordinated) {
      const lead = medicationGuardLeadLexeme(context.source.slice(from, to), true, context.lexicon, "prefix");
      if (lead?.start === 0 && (lead.marker !== "unless" || context.marker === "unless")) {
        let predicateStart = from + lead.end;
        while (predicateStart < to && /\s/u.test(context.source[predicateStart])) predicateStart++;
        const markerTokens = tokenRange(from, from + lead.end), predicate = atom(predicateStart, to);
        if (markerTokens.length && predicate) {
          // A repeated positive lead marks this predicate daughter. Repeated
          // exception heads are scoped separately by the clause driver below.
          const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.guard.marker", tokens: markerTokens,
            synsem: { head: {}, valence: {}, cont: { guard: { marker: lead.marker } } }, score: 1 });
          const marked = guardMother(marker, predicate, "head-marker-phrase", predicate.synsem,
            "hpsg.cx.guard.coordinated-marker", "right");
          const expression = marked?.synsem.cont.guard?.expression;
          if (expression) (markedPredicates ??= new Set()).add(expression);
          return marked;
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
        return nominatedGuard(GUARD_NEGATED_PREDICATE, context, negator, complement);
      }
    }
    // The list analysis already recognized this exact extent. Pass that
    // candidate to its atom once. A new lexical alternative gets a fresh
    // feature object because nominal complements can be selected below.
    const full = from === start && to === end;
    const guard = full && whole ? whole : medicationConditionAtomLexeme(text, context.lexicon);
    if (full) whole = undefined;
    // A leading conditional head is not part of a measurement variable;
    // repeated heads compose above. Interior marker-shaped words remain part
    // of the actual authored nominal.
    if (guard.expression?.kind === "predicate" && guard.expression.value.kind === "measurement") {
      const marker = medicationGuardLeadLexeme(text, true, context.lexicon);
      if (marker?.start === 0) return undefined;
      const nominal = marker && guardMeasurementNominal(context, members, from, text, marker, selected);
      if (nominal?.category === "finite-administration") guard.nominalComplements = [nominal];
      if (marker && !nominal) {
        const prefixEnd = from + marker.start;
        const preceding = atom(from, prefixEnd)?.synsem.cont.guard?.expression;
        const following = atom(from + marker.end, to)?.synsem.cont.guard?.expression;
        // A sequence can contain more than one further command. When the
        // remainder cannot be one predicate, a lexical comparison can still
        // close a prior finite administration. Never select it as the guard.
        const comparison = following ?? medicationConditionAtomLexeme(text.slice(marker.end), context.lexicon).expression;
        // The selected registered Condition (including Needed) and the
        // following marked predicate retain separate scope. No PRN phrase is
        // recognized here; its ordinary lexical construction owns that reading.
        if (comparison?.kind === "predicate" && comparison.value.kind === "measurement" ||
            following && guardFinalPredicateScope(following, context.lexicon, context.options) !== "unresolved") {
          if (preceding && guardFinalPredicateScope(preceding, context.lexicon, context.options) !== "unresolved")
            return undefined;
          // A completed predicate can precede a separate timed Amount or an
          // explicit sequence with a finite administration. Neither operand
          // belongs to the name of the following measurement.
          const markerIndex = members.findIndex(token => token.sourceStart === prefixEnd);
          const priorMemberEnd = precedingMedicationSeries(members, markerIndex, context.options);
          if (priorMemberEnd !== undefined) {
            const earlier = atom(from, priorMemberEnd)?.synsem.cont.guard?.expression;
            if (earlier && guardFinalPredicateScope(earlier, context.lexicon, context.options) !== "unresolved")
              return undefined;
          }
          for (let index = 1; index < markerIndex; index++) {
            const token = members[index];
            const sequence = ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(token));
            const delimiter = sequence ? token.sourceStart : conditionDelimiterSourceStart(token);
            if (delimiter === undefined) continue;
            if (sequence) {
              const next = finiteGuardAdministration(context, members, index + 1, markerIndex, from + marker.end);
              if (next?.amount.lexeme.end !== markerIndex) continue;
            } else if (!completeGuardMedicationOperand(members, context.options, index + 1, markerIndex)) {
              // A measured consequent can have its own Time and Duration.
              // After a selected condition it cannot be part of the next
              // variable name. Registered names were resolved above.
              if (comparison?.kind !== "predicate" || comparison.value.kind !== "measurement" ||
                  !finiteGuardAdministration(context, members, index + 1, markerIndex, from + marker.end)) continue;
            }
            const previous = atom(from, delimiter)?.synsem.cont.guard?.expression;
            if (previous && guardFinalPredicateScope(previous, context.lexicon, context.options) !== "unresolved")
              return undefined;
          }
        }
      }
    }
    // Known predicate coding and aspect are intrinsic lexical facts in both
    // medication guards and procedural conditions. The selected mother owns
    // their scope; neither path needs to reconstruct these facts afterward.
    if (guard.expression?.kind === "predicate" &&
        (guard.expression.value.kind === "state" || guard.expression.value.kind === "text")) {
      const instruction = selected ?? selectInstructionCondition(text, context.options,
        guard.expression.value.kind === "state" ? guard.expression.value.name : undefined);
      if (instruction) guard.expression.instruction = instruction;
      else {
        // State morphology can select a finite clause even when its
        // qualified finding has no complete terminology entry.
        let finite = false;
        for (const lead of context.lexicon.stateLeads) if (lead.test(text)) { finite = true; break; }
        if (!finite) for (const lead of context.lexicon.registeredStateLeads ?? [])
          if (lead.test(text)) { finite = true; break; }
        // Wording alone cannot close a history predicate before its
        // observed count or license a following treatment limit.
        if (finite) guard.expression.finiteWording = true;
      }
    }
    // A comparative number of episodes is a possible modifier of an
    // observation window. It cannot supply a medication cap. Keep the
    // complete selected observation opaque for both guard consumers.
    if (!guard.licensesBareIf && guard.expression?.kind === "predicate" && !guard.expression.instruction) {
      const lexical = { tokens: members, limit: members.length, options: context.options, observation: true as const };
      for (let index = members.length - 1; index > 0; index--) {
        if (!members[index].distributivePeriod &&
            !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(normalizeTokenLower(members[index]))) continue;
        const count = maximumConstituentAt(lexical, index);
        if (count?.kind !== "occurrence" || count.occurrenceScope !== "generic" ||
            count.headStart !== index || index + count.tokens.length !== members.length ||
            isIndependentMaximum(lexical, index, count, "condition")) continue;
        const before = members[index - 1];
        if (conditionDelimiterSourceStart(before) !== undefined) continue;
        const observation = atom(from, before.sourceEnd);
        const head = observation?.synsem.cont.guard;
        if (!observation || !head?.observationDuration) continue;
        const adjunct = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.guard.episode-count",
          tokens: count.tokens, synsem: { head: {}, valence: { maximumBound: {
            sourceRange: { start: members[index].sourceStart, end: to }
          } }, cont: {} } });
        return guardMother(observation, adjunct, "head-adjunct-phrase", {
          head: {}, valence: {}, cont: { guard: withGuardNominals({ ...withoutGuardNominals(head),
            expression: { kind: "predicate", value: { kind: "text", text } } }, head) }
        }, "hpsg.cx.guard.counted-observation", "left");
      }
    }
    // A reference can supply a subject or object, but cannot close a predicate
    // by itself. Preserve registered predicates and full propositions whose
    // subjects are references or coordinated Amount/Clock operands.
    if (!guard.licensesBareIf && guard.expression?.kind === "predicate" &&
        guard.expression.value.kind === "state" && !guard.expression.instruction) {
      // A bare copula still selects its complement. A possible Action
      // reading of the next word cannot turn the subject plus copula into
      // a closed state. Complete registered atoms and measurements bypass
      // this unresolved-state constraint.
      if (context.lexicon.measurementCopula.test(guard.expression.value.text) ||
          members.length === 1 && context.lexicon.medicationTargetReferences?.has(normalizeTokenLower(members[0])) ||
          coordinated && completeGuardMedicationOperand(members, context.options)) return undefined;
    }
    // A complete need predicate may precede a selected cadence and
    // calendar. A weekday list must not turn those Time daughters into
    // Boolean states. An exact registered whole predicate still wins.
    if (members.length > 1 && guard.expression?.kind === "predicate" &&
        !guard.expression.instruction && guard.expression.value.kind === "state" &&
        resolveMedicationInstructionConcept(members[0].original, context.options)?.code === "needed") {
      const lexical = { tokens: members, options: context.options };
      const cadence = cadenceBoundaryNominalAt(lexical, 1, true);
      if (weekdayNominalAt(lexical, cadence?.end ?? 1)?.end === members.length) return undefined;
      // A Repeat head introducing a named task is also separate.
      if (context.proceduralList) {
        const head = actionMatchAt(members, 1, context.options);
        if (head?.definition.semanticClass === "repeat" && head.length + 1 === members.length) return undefined;
      }
    }
    // An opaque predicate is one lexical atom. A clause delimiter or an
    // actual sequence marker and action head belongs to a selected mother,
    // never inside that atom merely because a longer source extent is offered.
    // Exact registered predicates and observation atoms retain their own extent.
    if (context.proceduralList && !guard.licensesBareIf &&
        guard.expression?.kind === "predicate" && !guard.expression.instruction &&
        members.some((token, index) => {
          const delimiter = conditionDelimiterSourceStart(token);
          return delimiter !== undefined && from <= delimiter && delimiter < to ||
            ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(token)) &&
              Boolean(actionMatchAt(members, index + 1, context.options));
        }) && guardFinalPredicateScope(guard.expression, context.lexicon, context.options) !== "condition") return undefined;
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
  whole = medicationConditionAtomLexeme(surface, context.lexicon);
  const terms = conditionSourceLexemes(context.source, start, end, context.lexicon);
  if (whole.licensesBareIf && whole.expression?.kind === "predicate" &&
      whole.expression.value.kind === "text" && !whole.expression.dayInvariant) {
    // A window can qualify just the final observation. Keep the opaque whole
    // unless the ordinary Boolean daughters are independently licensed atoms.
    if (terms.length < 3) return atom(start, end);
    for (const term of terms) {
      if (term.operator) continue;
      const leaf = medicationConditionAtomLexeme(context.source.slice(term.start, term.end), context.lexicon);
      if (!leaf.licensesBareIf) return atom(start, end);
    }
  }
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
    if (members.length < 2) return undefined;
    let cursor = 0, count = 0;
    let result: HpsgSign | undefined;
    while (cursor < members.length) {
      if (members[cursor].original === ",") return undefined;
      let selectedEnd = -1;
      let selectedLeaf: HpsgInstructionPredicateSelection | undefined;
      for (const ending of instructionConditionEndings(context, members[cursor].sourceStart, to)) {
        const last = tokenBoundaryAtOrAfter(members, "sourceEnd", ending, cursor);
        if (last >= members.length || members[last].sourceEnd !== ending) continue;
        const next = members[last + 1];
        if (members[last].original === ",") continue;
        if (next && next.original !== "," &&
            !/^\s+$/u.test(context.source.slice(members[last].sourceEnd, next.sourceStart))) continue;
        const candidate = knownLeaf(members[cursor].sourceStart, ending);
        if (candidate) {
          selectedEnd = last; selectedLeaf = candidate; break;
        }
      }
      if (selectedEnd < 0) return undefined;
      count++;
      const daughter = atom(members[cursor].sourceStart, members[selectedEnd].sourceEnd, false, selectedLeaf);
      if (!daughter) return undefined;
      result = result ? coordinateGuardPredicates(result, daughter, listOperator,
        "hpsg.cx.guard.predicate-list-coordination") : daughter;
      if (!result) return undefined;
      // Each registered daughter advances beyond its actual last token;
      // the finite source interval supplies the construction's bound.
      cursor = selectedEnd + 1;
      if (members[cursor]?.original === ",") cursor++;
    }
    return count > 1 ? result : undefined;
  };
  const nodes: HpsgSign[] = [], operators: HpsgSign[] = [];
  const reduce = (values = nodes, joins = operators): boolean => {
    const operator = joins.pop(), right = values.pop(), left = values.pop();
    if (!operator || !right || !left) return false;
    const tail = nominatedGuard(GUARD_COORDINATOR_COMPLEMENT, context, operator, right);
    const mother = tail && nominatedGuard(GUARD_PREDICATE_COORDINATION, context, left, tail);
    if (!mother) return false;
    values.push(mother); return true;
  };
  // A repeated UNLESS begins another guard clause. Predicate coordinators
  // inside either clause still belong to that clause's single exception.
  let clauses: HpsgSign[] | undefined, clauseJoins: HpsgSign[] | undefined;
  let markerStart = context.range.start, markerEnd = start;
  const closeException = (predicate: HpsgSign): HpsgSign | undefined => {
    const guard = predicate.synsem.cont.guard;
    const markerTokens = tokenRange(markerStart, markerEnd);
    if (!guard?.expression || !markerTokens.length) return undefined;
    const marker = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.guard.marker", tokens: markerTokens,
      synsem: { head: {}, valence: {}, cont: { guard: { marker: "unless" } } }, score: 1 });
    return guardMother(marker, predicate, "head-marker-phrase", {
      head: {}, valence: {}, cont: { guard: withGuardNominals({ ...withoutGuardNominals(guard), marker: "unless",
        expression: { kind: "negation", operand: guard.expression } }, guard) }
    }, "hpsg.cx.guard.coordinated-marker", "right");
  };
  for (const term of terms) {
    if (!term.operator) {
      const repeated = context.marker === "unless" && operators.length
        ? medicationGuardLeadLexeme(context.source.slice(term.start, term.end), true, context.lexicon, "prefix") : undefined;
      if (repeated?.start === 0 && repeated.marker === "unless") {
        const join = operators.pop()!;
        while (operators.length) if (!reduce()) return atom(start, end);
        const previous = nodes.length === 1 ? closeException(nodes.pop()!) : undefined;
        if (!previous) return atom(start, end);
        (clauses ??= []).push(previous);
        clauseJoins ??= [];
        while (clauseJoins.length && (clauseJoins[clauseJoins.length - 1].synsem.cont.guard?.operator === "all" ||
            join.synsem.cont.guard?.operator === "any"))
          if (!reduce(clauses, clauseJoins)) return atom(start, end);
        clauseJoins.push(join);
        markerStart = term.start;
        markerEnd = term.start + repeated.end;
        const sign = atom(markerEnd, term.end);
        if (!sign) return undefined;
        nodes.push(sign);
      } else {
        const sign = listOperator ? listAtom(term.start, term.end, operators.length > 0) ??
          atom(term.start, term.end, operators.length > 0) : atom(term.start, term.end, operators.length > 0);
        if (!sign) return undefined;
        // A repeated measurement may follow a complete command without
        // punctuation. Only a selected finding and its own finite Method
        // and Amount establish that boundary. Keep whole registered names.
        const following = sign.synsem.cont.guard?.expression;
        if (operators.length && following?.kind === "predicate" && following.value.kind === "measurement" &&
            markedPredicates?.has(following)) {
          const prior = nodes[nodes.length - 1], body = prior?.synsem.cont.guard?.expression;
          if (body?.kind === "predicate" && body.value.kind === "state" && !body.instruction &&
              prior.tokens.length >= 3 && guardFinalPredicateScope(body, context.lexicon, context.options) === "unresolved") {
            const from = prior.tokens[0].sourceStart, to = prior.tokens[prior.tokens.length - 1].sourceEnd;
            for (const ending of instructionConditionEndings(context, from, to)) {
              const last = tokenBoundaryAtOrAfter(prior.tokens, "sourceEnd", ending);
              if (last + 2 >= prior.tokens.length || prior.tokens[last].sourceEnd !== ending ||
                  !knownLeaf(from, ending)) continue;
              if (finiteGuardAdministration(context, prior.tokens, last + 1, prior.tokens.length,
                  sign.tokens[0].sourceEnd, sign.tokens[0].sourceStart)) return undefined;
            }
          }
        }
        // A state selected after a weekday may close that position.
        // A second signed weekday can then select its own predicate.
        // Keep coordinated day conditions and registered terms intact.
        if (operators.length && context.proceduralList && context.marker === "if" &&
            !context.withholdingConsequent && sign.synsem.cont.guard?.expression?.kind === "predicate" &&
            !sign.synsem.cont.guard.expression.instruction) {
          const prior = nodes[nodes.length - 1]?.synsem.cont.guard?.expression;
          const day = prior?.kind === "predicate" && prior.value.kind === "state" && !prior.dayInvariant &&
            weekdayNominalAt({ tokens: sign.tokens, options: context.options }, 0);
          if (day && !knownLeaf(term.start, term.end)) {
            const at = tokenBoundaryAtOrAfter(tokens, "sourceStart", context.range.start);
            if (at && weekdayNominalAt({ tokens, options: context.options }, at - 1)?.end === at) {
              const after = sign.tokens[day.end];
              if (!after) return undefined;
              const rest = context.source.slice(after.sourceStart, term.end);
              const lead = medicationGuardLeadLexeme(rest, true, context.lexicon, "prefix");
              if (lead?.start === 0 && lead.marker === "if" && rest.slice(lead.end).trim() &&
                  !knownLeaf(term.start, after.sourceStart)) return undefined;
            }
          }
        }
        if (operators.length && completeGuardMaximumOperand(sign,
            nodes[nodes.length - 1]?.synsem.cont.guard?.expression, context) &&
            !knownLeaf(term.start, term.end)) return undefined;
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
  const expression = shareGuardClosingAspect(guard.expression, context.lexicon, markedPredicates);
  return expression === guard.expression ? result : { ...result,
    synsem: { ...result.synsem, cont: { ...result.synsem.cont, guard: withGuardNominals({ ...withoutGuardNominals(guard), expression }, guard) } } };
}

type InstructionConditionLeaf = Extract<CanonicalInstructionCondition, { text: string }>;
type InstructionConditionSelection = Omit<HpsgInstructionPredicateSelection, "condition">;

function withInstructionConditionAspect(
  leaf: InstructionConditionLeaf, aspect: NonNullable<InstructionConditionLeaf["aspect"]>
): InstructionConditionLeaf {
  // Symptom continuation is an aspect of this finding. A separate finding
  // about the patient's persistence does not qualify the symptom.
  if (aspect !== "worsens") return { ...leaf, aspect };
  const coding = {system:"http://snomed.info/sct", code:"230993007", display:"Worsening (qualifier value)"};
  return {...leaf, aspect, components:[...(leaf.components ?? []),
    {role:"qualifier", text: coding.display, coding}]};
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
      const result: PresentationArgument = { ...leaf, normalized: body, coding: undefined, codings: undefined,
        components, quantity, i18n: { [locale]: body },
        [argumentPresentation]: { kind: "counted-condition", baseLabels: leaf.i18n, sourceLocale: locale, source: body } };
      return result;
    }
  }
  // Exact identity owns the complete wording; lexical morphology separately
  // distinguishes a bare nominal from an already finite proposition.
  const complete = resolveMedicationInstructionConcept(body, options);
  const completeInstruction = complete?.role === AdviceArgumentRole.Condition || complete?.conditionEvent
    ? complete : undefined;
  const completeSymptom = completeInstruction ? undefined : resolveSymptomDefinition(body, options?.symptomMap);
  const completeFinding = completeInstruction ?? completeSymptom;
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
    const symptom = completeSymptom ??
      (surface !== body ? resolveSymptomDefinition(surface, options?.symptomMap) : undefined) ??
      (!persistence.persists && !worsening && normalized && normalized !== surface && normalized !== body
        ? resolveSymptomDefinition(normalized, options?.symptomMap) : undefined);
    if (symptom) {
      leaf = { role: AdviceArgumentRole.Condition, text: body,
        normalized: symptom.text ?? symptom.coding?.display ?? surface,
        ...(symptom.coding ? { coding: symptom.coding, codings: [symptom.coding] } : {}),
        i18n: { ...symptom.i18n, ...symptom.conditionI18n } };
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

/** The selected lexical aspect is fixed before closure. Observe each
 * coordinate edge once without expanding its ordered operand list. */
function guardExpressionHasClosingAspect(expression: HpsgGuardExpression): boolean {
  const known = guardClosingAspects.get(expression);
  if (known !== undefined) return known;
  let result = false;
  if (expression.kind === "predicate")
    result = !!(expression.instruction?.closingAspect && expression.instruction.closingAspectSuffix);
  else if (expression.kind === "negation")
    result = guardExpressionHasClosingAspect(expression.operand);
  else if (expression.kind === "coordination") {
    const edge = coordinates.get(expression);
    result = edge
      ? guardExpressionHasClosingAspect(edge.first) || guardExpressionHasClosingAspect(edge.last)
      : expression.parts.some(guardExpressionHasClosingAspect);
  }
  guardClosingAspects.set(expression, result);
  return result;
}

/** Resolve coordinated observations once on the guard sign. Both the
 * instruction predicate and schedule eligibility consume this expression. */
function shareGuardClosingAspect(expression: HpsgGuardExpression, lexicon: MedicationConditionLexicalFeatures,
  marked?: ReadonlySet<HpsgGuardExpression>): HpsgGuardExpression {
  if (!guardExpressionHasClosingAspect(expression)) return expression;
  if (expression.kind === "negation") {
    const operand = shareGuardClosingAspect(expression.operand, lexicon, marked);
    return operand === expression.operand ? expression : { ...expression, operand };
  }
  if (expression.kind !== "coordination") return expression;
  const parts = expression.parts.map(part => shareGuardClosingAspect(part, lexicon, marked));
  let changed = parts.some((part, index) => part !== expression.parts[index]);
  let trailingNominalStart = 0;
  for (let index = 0; index < parts.length; index++) {
    const member = parts[index];
    const selection = member.kind === "predicate" &&
      !(member.value.kind === "state" && !member.value.expected) ? member.instruction : undefined;
    // An overt conditional head starts its own predicate. A closing
    // aspect may still be shared by bare nominals within that predicate.
    if (marked?.has(expression.parts[index])) trailingNominalStart = index;
    if (index === parts.length - 1 && selection?.closingAspect && selection.closingAspectSuffix) {
      // Each observation has its own subject. A shared plural verb can
      // also need singular agreement on the closing daughter itself.
      const suffix = selection.closingAspectSuffix.replace(/\s+/gu, " ");
      const stateSuffix = suffix.toLowerCase();
      if (trailingNominalStart < index && selection.condition.aspect &&
          member.kind === "predicate" && member.value.kind === "state" && member.value.name.endsWith(stateSuffix)) {
        const subject = member.value.name.slice(0, -stateSuffix.length);
        const name = sharedStateName(lexicon, subject, suffix).toLowerCase();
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
            name: sharedStateName(lexicon, nominal.value.name, suffix).toLowerCase() } : nominal.value,
          instruction: { ...nominal.instruction,
            condition: withInstructionConditionAspect(nominal.instruction.condition, selection.closingAspect) } };
        changed = true;
      }
    }
    if (!selection?.bareNominal) trailingNominalStart = index + 1;
  }
  return changed ? { ...expression, parts } : expression;
}

interface InstructionConditionProjection {
  condition: CanonicalInstructionCondition;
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
    : { condition: leaf };
}

/** Keep source evidence on the selected predicate, including compound joins. */
function instructionConditionFromSign(
  source: string, sign: HpsgSign, start: number, end: number
): CanonicalInstructionCondition | undefined {
  const guard = sign.synsem.cont.guard;
  const expression = guard?.instructionExpression ?? guard?.expression;
  const predicate = expression && instructionConditionValue(expression, { source, cursor: start, end })?.condition;
  if (predicate && "operator" in predicate) {
    retainConditionSyntax(predicate, sign);
    let first = 0, last = sign.tokens.length - 1;
    while (first <= last && sign.tokens[first].sourceStart < start) first++;
    while (last >= first && sign.tokens[last].sourceEnd > end) last--;
    if (first <= last) {
      predicate.span = { start: sign.tokens[first].sourceStart, end: sign.tokens[last].sourceEnd };
      predicate.text = source.slice(predicate.span.start, predicate.span.end);
    }
  }
  return predicate;
}

/** Project the already selected guard predicate into an instruction scope.
 * Alternative branches share this daughter; they do not parse its source again. */
export function selectedGuardInstructionPredicate(
  source: string, guard: ParsedMedicationGuard
): CanonicalInstructionCondition | undefined {
  return instructionConditionFromSign(source, guard.sign, guard.markerEnd, guard.end);
}

/** The same predicate constituent is also the daughter of a procedural
 * advice conditional. It need not license a medication administration guard. */
export function instructionConditionDaughter(
  clause: HpsgClauseContext, start: number, end: number,
  lexicon: MedicationConditionLexicalFeatures, marker?: HpsgSign
): Pick<HpsgInstructionConditionDaughter, "predicate" | "predicateTiming" | "needCourseCandidate"> & { sign?: HpsgSign; clinicalCondition?: MedicationCondition; calendarDayCondition?: MedicationCondition; clinicalGuard?: true } {
  // A terminal, explicitly governed registered activity is the event
  // adjunct of the entire closed predicate. Reuse the action valence's
  // exact lexical resolver; do not infer a time from an unknown phrase.
  let predicateEnd = end;
  let predicateTiming: AdviceArgument | undefined;
  const { tokens, state: { input: source }, options } = clause;
  let last = tokenBoundaryAtOrAfter(tokens, "sourceEnd", end + 1);
  while (last > 0 && /^[,.;!?]$/u.test(tokens[last - 1].original)) last--;
  // The lexical relation is independent of the selected extent. Walk its
  // predecessors in source order from the right. The activity still has
  // to match the exact suffix for this particular predicate.
  const governors = clause.clinicalCache.conditionGovernors ??= [];
  while (governors.length < last - 1) {
    const index = governors.length;
    const relation = resolveActionRelationSurface(normalizeTokenLower(tokens[index]));
    governors.push(relation && relationHasSemanticClass(relation, "temporal") &&
      relationHasGrammarFeature(relation, "conditionScope") &&
      relationHasGrammarFeature(relation, "activityFallback") ? { index, relation } : governors[index - 1]);
  }
  for (let head = governors[last - 2]; head && tokens[head.index].sourceStart > start;
      head = governors[head.index - 1]) {
    const { index, relation } = head;
    const activity = knownTemporalActivity(tokens, index + 1, last, source, options);
    if (!activity?.conceptId) continue;
    predicateEnd = tokens[index].sourceStart;
    predicateTiming = { ...activity, relation,
      span: { start: tokens[index + 1].sourceStart, end: tokens[last - 1].sourceEnd } };
    break;
  }
  const context: GuardConstituentContext = { source, lexicon,
    range: { start: marker?.tokens[0]?.sourceStart ?? start, end: predicateEnd },
    marker: marker?.synsem.cont.guard?.marker, proceduralList: true, options,
    lexicalFacts: clause.clinicalCache };
  const sign = guardPredicateConstituent(context, tokens, start, predicateEnd);
  const expression = guardNominalCount(sign?.synsem.cont.guard) ? undefined : sign?.synsem.cont.guard?.expression;
  const clinicalCondition = expression && guardPredicateValue(expression, context);
  // A state can contain a complete need predicate followed by a
  // Duration. Preserve both readings until the selected consequent
  // and its preceding action can establish their respective scopes.
  let needCourseCandidate: TextRange | undefined;
  if (sign && sign.tokens.length > 1 && expression?.kind === "predicate" &&
      expression.value.kind === "state" && guardFinalPredicateScope(expression, lexicon, options) === "unresolved" &&
      resolveMedicationInstructionConcept(sign.tokens[0].original, options)?.code === "needed") {
    const duration = durationNominalAt(sign.tokens, 1);
    const course = duration?.synsem.valence.temporal?.durations?.[0];
    // A prospective bound has its own course relation. It cannot
    // license the ordinary procedural Duration alternative here.
    if (duration?.synsem.head.schedule?.duration && course && !course.followsCourse &&
        duration.tokens[duration.tokens.length - 1].sourceEnd === predicateEnd) {
      const range = { start: sign.tokens[0].sourceStart, end: predicateEnd };
      const text = source.slice(range.start, range.end);
      // A complete caller selection owns its whole predicate. A
      // selection of only the need head cannot claim this duration.
      const selected = options?.prnReasonSelections && matchPrnReasonSelection(options.prnReasonSelections, {
        originalText: text, text, normalized: text.toLowerCase(), canonical: normalizeSymptomKey(text),
        isProbe: false, inputText: source, sourceText: text, range
      });
      if (!selected) needCourseCandidate = course.sourceRange;
    }
  }
  return expression && clinicalCondition ? { sign,
    ...(needCourseCandidate ? { needCourseCandidate } : {}),
    predicate: instructionConditionFromSign(source, sign!, start, predicateEnd),
    clinicalCondition,
    ...(guardExpressionHasDayDomain(expression) ? { calendarDayCondition: clinicalCondition } : {}),
    ...(sign?.synsem.cont.guard?.licensesBareIf || guardHasMeasurement(clinicalCondition)
      ? { clinicalGuard: true as const } : {}),
    ...(predicateTiming ? { predicateTiming } : {}) } : {};
}

/** A terminal colon may share its source token with a clinical number. The
 * delimiter remains grammatical provenance, outside the predicate daughter. */
function conditionDelimiterSourceStart(token: Token): number | undefined {
  if (/^[,;:]$/u.test(token.original)) return token.sourceStart;
  return (token.sourceText ?? token.original).endsWith(":") ? token.sourceEnd - 1 : undefined;
}

export function conditionTokens(
  context: HpsgClauseContext,
  startSource: number,
  endSource: number
) {
  const first = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", startSource);
  const limit = tokenBoundaryAtOrAfter(context.tokens, "sourceEnd", endSource + 1, first);
  return availableConditionTokens(context, first, limit);
}

function availableConditionTokens(context: HpsgClauseContext, first: number, limit: number): Token[] {
  const tokens: Token[] = [];
  for (let i = first; i < limit; i++) {
    const token = context.tokens[i];
    if (!context.state.consumed.has(token.index)) tokens.push(token);
  }
  return tokens;
}

/** The registered alternative cue is an unbound marker daughter. Its target
 * and antecedent are supplied only by actual chart composition. */
export function otherwiseConditionMarkerAt(context: HpsgClauseContext, start: number): HpsgSign | undefined {
  const separator = context.tokens[start];
  if (!separator) return undefined;
  const marked = separator.original === ";" || separator.original === ",";
  const lead = marked ? context.tokens[start + 1] : separator;
  if (!lead || /^[,;.!?:]$/u.test(lead.original)) return undefined;
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input));
  // Token boundaries license the provider's lexical alternative cue in isolation.
  const cue = lexicon.boundaries.alternative.exec(" " + context.state.input.slice(lead.sourceStart));
  if (!cue || cue.index > 1) return undefined;
  const end = lead.sourceStart + cue.index + cue[0].length - 1;
  const tokens = conditionTokens(context, lead.sourceStart, end);
  if (!tokens.length || tokens[0].index !== lead.index) return undefined;
  const sourceEnd = tokens[tokens.length - 1].sourceEnd;
  return lexicalSign({ type: "connector-sign", rule: "hpsg.lex.condition.alternative",
    tokens: marked ? [separator, ...tokens] : tokens,
    synsem: { head: {}, valence: { instructionCondition: {
      relation: AdviceRelation.Unless, text: context.state.input.slice(lead.sourceStart, sourceEnd),
      sourceStart: lead.sourceStart, sourceEnd, alternative: true
    } }, cont: {} }, score: 12 + tokens.length });
}


/** Keep a predicate's actual typed derivation; target valence remains open. */
interface IndependentMaximumBounds {
  inclusiveEnd?: number;
  exclusiveEnd?: number;
}

/** Every candidate shares this lexical marker. A selected Maximum closes
 * inclusively at its last token, while a cycle cap excludes its own start. */
function includeIndependentMaximum(bounds: IndependentMaximumBounds | undefined, markerEnd: number,
  maximum: NonNullable<ReturnType<typeof maximumConstituentAt>> | CycleSchedule,
  predicate: HpsgSign): IndependentMaximumBounds {
  bounds ??= {};
  if (!predicate.synsem.valence.instructionCondition) return bounds;
  if ("tokens" in maximum) {
    if (markerEnd <= maximum.tokens[0].sourceStart) {
      const end = maximum.tokens[maximum.tokens.length - 1].sourceEnd;
      bounds.inclusiveEnd = Math.min(bounds.inclusiveEnd ?? end, end);
    }
  } else if (markerEnd <= maximum.start) {
    bounds.exclusiveEnd = Math.min(bounds.exclusiveEnd ?? maximum.start, maximum.start);
  }
  return bounds;
}

export interface IntrinsicConditionMarker {
  relation: AdviceRelation;
  markerEnd: number;
  lexical?: MedicationGuardLeadLexeme;
  start: number;
  lexicon: MedicationConditionLexicalFeatures;
  sign?: HpsgSign;
  predicates?: Map<number, {
    selected: ReturnType<typeof instructionConditionDaughter>;
    guard?: HpsgSign;
    directiveBoundary?: boolean;
  }>;
}

function intrinsicConditionSign(
  context: HpsgClauseContext, head: IntrinsicConditionMarker, end: number,
  requiredPredicate?: "measurement" | "prospective-course" | "known" | "known-or-explicit-state",
  followingMaximum?: { start: number; value: Parameters<typeof isIndependentMaximum>[2] },
  independentMaxima?: IndependentMaximumBounds
): HpsgSign | undefined {
  const { start, markerEnd, relation, lexicon, lexical: lead } = head;
  const first = context.tokens[start];
  // Retain the original lexical token even when its terminal delimiter lies
  // just beyond this candidate's predicate extent. Never rebuild that extent
  // from whole-token bounds: the actual predicate daughter owns it.
  const onset = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", first.sourceStart);
  const tokens = availableConditionTokens(context, onset,
    tokenBoundaryAtOrAfter(context.tokens, "sourceStart", end, onset));
  while (tokens.length && /^[,.;!?]$/u.test(tokens[tokens.length - 1].original)) tokens.pop();
  if (!tokens.length || end <= markerEnd) return undefined;
  // The separator before the selected Maximum is not part of the
  // predicate. Preserve subtoken endings already inside the last member.
  const last = tokens[tokens.length - 1], closed = last.closingParenthesis;
  // A marker inside this balanced group cannot own its closing bracket.
  // Retain a bracket that belongs to the predicate's own nested content.
  const sourceEnd = followingMaximum || closed && first.sourceStart >= closed.start
    ? Math.min(end, last.sourceEnd) : end;
  // All extents of this one lexical onset select the same overt
  // marker daughter. Only its actual predicate varies.
  if (!head.sign || head.sign.tokens.length > tokens.length ||
      tokens[head.sign.tokens.length]?.sourceStart < markerEnd) {
    const prefix = tokens.filter(token => token.sourceStart < markerEnd);
    if (!prefix.length) return;
    head.sign = lexicalSign({ type: "guard-marker-sign", rule: "hpsg.lex.condition.marker", tokens: prefix,
      synsem: { head: {}, valence: {}, cont: { guard: {
        marker: lead?.marker ?? (relation === AdviceRelation.Unless ? "unless" : "if"),
        ...(lead?.intervalEligibility ? { intervalEligibility: true as const } : {})
      } } } });
    head.predicates = undefined;
  }
  const marker = head.sign;
  // A lexical head can offer one extent to several later eligibility
  // checks. Its actual predicate daughter is selected once for that end.
  const predicates = head.predicates ??= new Map();
  let cached = predicates.get(sourceEnd);
  if (!cached) {
    cached = { selected: instructionConditionDaughter(context, markerEnd, sourceEnd, lexicon, marker) };
    predicates.set(sourceEnd, cached);
  }
  const selected = cached.selected;
  if (!selected.sign || !selected.predicate) return undefined;
  const expression = selected.sign.synsem.cont.guard?.expression;
  // Reuse the actual Maximum and preceding predicate daughters selected by
  // this lexical driver. A longer unresolved atom cannot absorb that complete
  // complement; registered predicates and genuine episode counts keep priority.
  if (!selected.sign.synsem.cont.guard?.licensesBareIf && expression?.kind === "predicate" &&
      expression.value.kind === "state" && !expression.instruction &&
      (independentMaxima?.inclusiveEnd !== undefined && independentMaxima.inclusiveEnd <= sourceEnd ||
        independentMaxima?.exclusiveEnd !== undefined && independentMaxima.exclusiveEnd < sourceEnd)) return undefined;
  // A complete maximum licenses this boundary only against the actual final
  // predicate daughter. Generic episode counts retain their condition scope.
  if (followingMaximum && !isIndependentMaximum(context, followingMaximum.start,
      followingMaximum.value, expression
        ? guardFinalPredicateScope(expression, lexicon, context.options) : "unresolved")) return undefined;
  let requiresExplicitStateGuard = false;
  if (requiredPredicate) {
    if (!expression) return undefined;
    const scope = guardFinalPredicateScope(expression, lexicon, context.options);
    if (requiredPredicate === "measurement" || requiredPredicate === "prospective-course") {
      if (!licensesFollowingCourse(scope, selected.sign, requiredPredicate === "prospective-course",
          selected.clinicalCondition)) return undefined;
    } else if (scope === "unresolved" &&
        !(expression.kind === "predicate" && expression.instruction)) {
      if (requiredPredicate === "known") return undefined;
      requiresExplicitStateGuard = true;
    }
  }
  // The registered marker composes with this exact predicate daughter through
  // the existing guard head, retaining UNLESS polarity and interval meaning.
  if (!("guard" in cached)) cached.guard = nominatedGuard(MEDICATION_GUARD_HEAD, {
    source: context.state.input, lexicon, options: context.options,
    range: { start: first.sourceStart, end: sourceEnd } }, marker, selected.sign);
  const guard = cached.guard;
  // Generic UNLESS can own an opaque terminal predicate, but does not prove
  // that its shorter prefix is complete before an ambiguous alternative cue.
  // Only the explicit state-guard marker licenses that unresolved prefix.
  if (requiresExplicitStateGuard && guard?.synsem.cont.guard?.marker !== "only-if") return undefined;
  const adjunct = guard?.synsem.cont.clinicalAdjunct;
  const clinicalCondition = adjunct?.condition ?? selected.clinicalCondition;
  const calendarDayCondition = adjunct?.calendarDayCondition ?? selected.calendarDayCondition;
  const daughter: HpsgInstructionConditionDaughter = {
    relation, text: context.state.input.slice(first.sourceStart, sourceEnd),
    sourceStart: first.sourceStart, sourceEnd,
    predicate: selected.predicate,
    ...(selected.needCourseCandidate ? { needCourseCandidate: selected.needCourseCandidate } : {}),
    ...(lead?.marker === "only-if" && !lead.intervalEligibility ? { restrictive: true as const } : {}),
    ...("predicateTiming" in selected && selected.predicateTiming ? { predicateTiming: selected.predicateTiming } : {}),
    ...(clinicalCondition ? { clinicalCondition } : {}),
    ...(guard ? { clinicalGuard: true as const } : {}),
    ...(!guard && relationHasGrammarFeature(relation, "symptomOnsetPrnLead") &&
        hasSymptomOnsetPrnAt(context, start, tokens[tokens.length - 1])
      ? { symptomOnset: true as const } : {}),
    ...(calendarDayCondition ? { calendarDayCondition } : {})
  };
  const synsem = { head: {}, valence: { instructionCondition: daughter }, cont: {} };
  if (!guard && relation === AdviceRelation.If && (clinicalCondition?.kind === "state" && clinicalCondition.expected ||
      clinicalCondition?.kind === "all" || clinicalCondition?.kind === "any"))
    needOperands.set(selected.predicate, selected.sign);
  // The predicate and its overt marker are the two actual daughters.
  // Their mother owns the complete token extent, including any internal
  // punctuation that belongs to neither lexical daughter.
  const fs = combineSignFeatureStructures(marker.fs, selected.sign.fs, "medication-guard-phrase", "left", synsem);
  if (!fs) return;
  const consumedTokenIndices = tokens.map(token => token.index);
  const history = guard ? evidenceHistory(guard) : new EvidenceHistory(marker, selected.sign, []);
  return history.attach({ type: "medication-guard-phrase", fs, synsem, tokens, consumedTokenIndices,
    span: { start: tokens[0].index, end: tokens[tokens.length - 1].index + 1 },
    score: 34 + tokens.length,
    construction: { kind: "head-complement", operation: "unify", headSide: "left",
      leftType: marker.type, rightType: selected.sign.type },
    get evidence() { return history.read(); } });
}

/** Registered marker extent only; no predicate, consequent or branch is selected. */
export function intrinsicConditionMarkerAt(context: HpsgClauseContext, start: number): IntrinsicConditionMarker | undefined {
  const cache = context.clinicalCache.conditionMarkerLookahead ??= new Map();
  if (cache.has(start)) return cache.get(start);
  const lead = context.tokens[start];
  if (!lead || context.state.consumed.has(lead.index)) { cache.set(start, undefined); return undefined; }
  const lexicon = medicationConditionLexicalFeatures(context.options?.locale ?? inferMedicationLocale(context.state.input));
  const source = context.state.input.slice(lead.sourceStart);
  const intrinsic = medicationGuardLeadLexeme(source, true, lexicon, "prefix");
  const lexical = intrinsic?.start === 0 ? intrinsic : medicationConditionalExclusionLead(source, lexicon, relative => {
    const onset = lead.sourceStart + relative;
    const at = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", onset, start);
    const right = context.tokens[at];
    if (right?.sourceStart !== onset || at >= context.limit || context.state.consumed.has(right.index)) return;
    const relation = resolveActionRelationSurface(normalizeTokenLower(right));
    return relation === AdviceRelation.If || relation === AdviceRelation.When
      ? right.sourceEnd - lead.sourceStart : undefined;
  }) ?? intrinsic;
  const selectedRelation = lexical?.start !== 0 && start > 0 && normalizeTokenLower(lead) === "for" &&
      withholdingFindingLead(normalizeTokenLower(context.tokens[start - 1]),
        context.state.input.slice(lead.sourceEnd), context.options?.locale)
    ? AdviceRelation.If : resolveActionRelationSurface(normalizeTokenLower(lead));
  const relation = lexical?.start === 0
    ? lexical.marker === "unless" ? AdviceRelation.Unless
      : lexical.marker === "if" && selectedRelation && relationHasGrammarFeature(selectedRelation, "conditionalTail")
        ? selectedRelation : AdviceRelation.If
    : selectedRelation;
  const marker = relation && relationHasGrammarFeature(relation, "conditionalTail")
    ? { relation, start, lexicon, markerEnd: lexical?.start === 0 ? lead.sourceStart + lexical.end : lead.sourceEnd,
        ...(lexical?.start === 0 ? { lexical } : {}) } : undefined;
  cache.set(start, marker);
  return marker;
}

// The immediately following guard can be requested before its own lexical
// visit. Share that exact unrestricted predicate daughter by marker and end.
// Requests with clinical eligibility or Maximum constraints remain distinct.
const FRONTED_STATE = new WeakMap<IntrinsicConditionMarker, { end: number; sign?: HpsgSign }>();

function frontedState(context: HpsgClauseContext, marker: IntrinsicConditionMarker,
  end: number): HpsgSign | undefined {
  const prior = FRONTED_STATE.get(marker);
  if (prior?.end === end) return prior.sign;
  const sign = intrinsicConditionSign(context, marker, end);
  FRONTED_STATE.set(marker, { end, sign });
  return sign;
}

/** A closed finite directive followed by a second fronted condition
 * cannot be part of an unanalysed state atom. Use the intrinsic Action
 * and its actual nominal complement. A bare verb, subject, modal or
 * dependent Activity supplies no such boundary. */
function simpleDirectiveEnd(context: HpsgClauseContext, at: number): number | undefined {
  const { tokens, limit } = context;
  if (ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(tokens[at - 1]))) return;
  const frames = framesStartingAt(context, tokens[at].sourceStart);
  if (frames.length !== 1) return;
  const frame = frames[0], head = intrinsicActionDirective(frame)?.head;
  if (!head || head.start !== tokens[at].sourceStart || frame.force !== AdviceForce.Sequence ||
      frame.polarity || frame.modality || frame.args.length !== 1) return;
  const arg = frame.args[0];
  if (arg.relation || !arg.span || arg.span.start < head.end || arg.span.end !== frame.span.end ||
      arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Site) return;
  const last = tokenBoundaryAtOrAfter(tokens, "sourceEnd", frame.span.end, at);
  if (last < limit && tokens[last].sourceEnd === frame.span.end) return last + 1;
}

function canExtendRegisteredPredicate(prefix: string, options?: ParseOptions): boolean {
  return !!registeredConceptSurfaceState(prefix, options) || hasSymptomPrefix(prefix, options?.symptomMap) ||
    hasSymptomPrefix(prefix, options?.prnReasonMap);
}

function followingFrontedCondition(context: HpsgClauseContext, head: IntrinsicConditionMarker, at: number): boolean {
  const { tokens, limit, options } = context;
  const start = simpleDirectiveEnd(context, at);
  if (start === undefined || start >= limit) return false;
  const marker = intrinsicConditionMarkerAt(context, start);
  if (marker?.relation !== AdviceRelation.If || marker.lexical?.marker !== "if") return false;
  // A registered condition may itself name an action and an object.
  const prefix = context.state.input.slice(head.markerEnd, tokens[start - 1].sourceEnd).trim();
  if (canExtendRegisteredPredicate(prefix, options)) return false;
  for (let i = start + 1; i < limit; i++) {
    const token = tokens[i];
    if (token.sourceStart < marker.markerEnd) continue;
    if (conditionDelimiterSourceStart(token) !== undefined || /^[.;!?]$/u.test(token.original) ||
        coordinationConnectorKind(normalizeTokenLower(token)) !== "unknown" ||
        intrinsicConditionMarkerAt(context, i)) return false;
    const action = actionMatchAt(tokens, i, options);
    if (!action) continue;
    if (i === start + 1 || actionDirectiveLicenseAt(tokens, i) === false ||
        actionActivityForm(tokens, i, i + action.length, action.definition, options) === "nonfinite" ||
        selectedConsequentPrefixAt(tokens, i, marker.markerEnd, options).start !== i) return false;
    const end = simpleDirectiveEnd(context, i);
    if (end === undefined || end !== limit &&
        (end + 1 >= limit || intrinsicConditionMarkerAt(context, end)?.lexical?.marker !== "if")) return false;
    const second = frontedState(context, marker, tokens[i - 1].sourceEnd);
    return second?.synsem.valence.instructionCondition?.clinicalCondition?.kind === "state";
  }
  return false;
}

/** The list can supply a consequent before its first explicit negative head.
 * Both actual, unembedded Actions must own adjacent source on either side
 * of the coordinator. A modal inside a nominal cannot supply this proof. */
function signedListHeadEnd(context: HpsgClauseContext, start: number, headStart: number, headEnd: number) {
  const candidates = getInstructionActionCandidates(context), tokens = context.tokens;
  const signed = (frame: AdviceFrame) => {
    const d = intrinsicActionDirective(frame);
    return d?.explicit && !d.dependent && !d.complementRelation && !frame.modality &&
      frame.polarity === AdvicePolarity.Negate ? d : undefined;
  };
  for (const id of actionCandidatePositions(candidates, start)) {
    const frame = candidates.frames[id], owner = signed(frame);
    if (!owner || owner.head.start !== headStart || owner.head.end !== headEnd) continue;
    const last = exactSourceTokenIndex(tokens, "ends", frame.span.end);
    if (last < 0 || last + 2 >= context.limit) continue;
    const marker = tokens[last + 1];
    if (marker.original !== "," && coordinationConnectorKind(normalizeTokenLower(marker)) === "unknown") continue;
    for (const peer of actionCandidatePositions(candidates, tokens[last + 2].sourceStart))
      if (signed(candidates.frames[peer])) return frame.span.end;
  }
}


/** An overt connector can introduce another original finite Action and
 * its own postposed predicate. Only that complete lexical witness can
 * close the preceding state before an opaque Boolean suffix is built. */
function independentlyGuardedSuccessor(context: HpsgClauseContext, start: number) {
  const { tokens, limit } = context;
  const a = tokens[start];
  if (!a) return;
  let result: { sourceStart: number; sourceEnd: number } | undefined;
  action: for (const frame of framesStartingAt(context, a.sourceStart)) {
    const directive = intrinsicActionDirective(frame);
    if (!directive || directive.dependent || directive.complementRelation || directive.activityForm ||
        frame.modality) continue;
    for (const argument of frame.args)
      if (argument.quantity && argument.role === AdviceArgumentRole.Amount) continue action;
    const end = exactSourceTokenIndex(tokens, "ends", frame.span.end) + 1;
    if (end <= start || end >= limit) continue;
    const marker = intrinsicConditionMarkerAt(context, end);
    if (!marker?.lexical || marker.relation !== AdviceRelation.If && marker.relation !== AdviceRelation.Unless) continue;
    for (let i = end + 1; i <= limit; i++) {
      const token = i < limit ? tokens[i] : undefined;
      if (token && token.sourceStart < marker.markerEnd) continue;
      if (token && conditionDelimiterSourceStart(token) === undefined &&
          coordinationConnectorKind(normalizeTokenLower(token)) === "unknown" &&
          !/^[.;!?]$/u.test(token.original)) continue;
      const predicate = intrinsicConditionSign(context, marker, tokens[i - 1].sourceEnd);
      const selected = predicate?.synsem.valence.instructionCondition;
      if (!selected?.predicate || selected.alternative || !selected.clinicalCondition ||
          selected.predicateTiming || selected.prnReading) break;
      const sourceEnd = selected.sourceEnd;
      if (result && result.sourceEnd !== sourceEnd) return;
      result = { sourceStart: a.sourceStart, sourceEnd };
      break;
    }
  }
  return result;
}

/** Intrinsic predicate alternatives are shared by lookahead and the same main chart. */
export function intrinsicConditionCandidatesAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  const cache = context.clinicalCache.conditionLookahead ??= new Map();
  const prior = cache.get(start);
  if (prior) return prior;
  const signs: HpsgSign[] = [];
  const lead = context.tokens[start];
  if (!lead || context.state.consumed.has(lead.index)) { cache.set(start, signs); return signs; }
  const marker = intrinsicConditionMarkerAt(context, start);
  if (!marker) { cache.set(start, signs); return signs; }
  const { markerEnd, lexicon } = marker;
  const ends = new Set<number>();
  const head = marker;
  const boundaryAt = (at: number) => conditionalDirectiveBoundaryAt(context, at);
  let independentMaxima: IndependentMaximumBounds | undefined;
  let signedConsequentEnd: number | undefined, measuredConsequentEnd: number | undefined;
  let sequenceAt: number | undefined, sequenceComplete = false;
  let registeredPredicateEnds: ReadonlySet<number> | undefined;
  let modalPredicateEnds: Map<number, IndependentMaximumBounds | undefined> | undefined;
  const cycles = marker.lexical?.intervalEligibility ? cycleSchedulesForContext(context) : undefined;
  const counted = lexicon.countedAdviceSituation?.(context.state.input.slice(markerEnd));
  if (counted) ends.add(markerEnd + counted.end);
  const previous = context.tokens[start - 1];
  const signedRecipient = previous && (head.relation === AdviceRelation.If || head.relation === AdviceRelation.When) &&
    coveringFrames(context, previous.sourceStart, previous.sourceEnd).find(frame => {
      const membership = intrinsicActionDirective(frame);
      return frame.span.end === previous.sourceEnd && frame.polarity === AdvicePolarity.Negate &&
        frame.force === AdviceForce.Warning && !frame.modality &&
        membership?.explicit && !membership.dependent && !membership.complementRelation;
    });
  for (let cursor = start + 1; cursor < context.limit; cursor++) {
    const token = context.tokens[cursor];
    if (token.sourceStart < markerEnd) continue;
    // A following registered Time does not make an exact Need opaque.
    // Only the original signed recipient can discharge this exposed choice.
    if (signedRecipient && cursor > start + 1 && token.sourceStart > markerEnd) {
      const cadence = head.relation === AdviceRelation.If && closedCadenceNominalEnd(context, cursor);
      const elapsed = !cadence && relativeAdministrationIntervalSign(context, cursor, normalizeTokenLower(token));
      const continuation = cadence || elapsed && elapsed.span.end;
      const terminal = /^[.!?]$/u.test(context.tokens[context.limit - 1].original) ? context.limit - 1 : context.limit;
      const bounded = cadence && continuation && continuation < terminal &&
        authoredOccurrenceMaximumAt(context, continuation) &&
        pendingOccurrenceExtent(context, continuation, context.tokens[terminal - 1].sourceEnd);
      // A signed peer in an overt AND/OR must still close its own
      // original operator. Only the actual local adjunct delimiter
      // offers this additional bounded predicate extent.
      const first = bounded ? exactSourceTokenIndex(context.tokens, "starts", signedRecipient.span.start) : -1;
      const delimited = first > 0 && context.tokens[first - 1].kind === LexKind.Separator &&
        connectorLexicalRule().match(context, first - 1).some(s => s.span.end === first && implicitCoordinationDelimiter(s));
      if (continuation && (continuation === context.limit || continuation === terminal || delimited)) {
        const short = intrinsicConditionSign(context, head, context.tokens[cursor - 1].sourceEnd, "known");
        const predicate = short?.synsem.valence.instructionCondition?.predicate;
        if (short && predicate && "conceptId" in predicate && predicate.conceptId === "needed") signs.push(short);
      }
    }
    // A registered state followed by a complete Clock and finite Course
    // can be the predicate of a timed measured Action. An opaque state
    // candidate cannot attest to that attachment; keep the native daughters
    // separate and let the original selected Action resolve their owner.
    if (cursor > start + 1 && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(token))) {
      const clock = parseClockAt(context.tokens, cursor + 1, context.limit);
      const next = clock && cursor + 1 + clock.tokens.length;
      const course = next && durationNominalAt(context.tokens, next, context.limit)?.synsem.valence.temporal?.durations;
      if (course && course.length === 1 && course[0].kind === "duration" && course[0].relation === AdviceRelation.For) {
        const predicate = intrinsicConditionSign(context, head, context.tokens[cursor - 1].sourceEnd, "known",
          undefined, independentMaxima);
        const condition = predicate?.synsem.valence.instructionCondition;
        if (predicate && condition?.clinicalGuard && condition.clinicalCondition?.kind === "state" &&
            condition.clinicalCondition.finding) {
          signs.push(predicate);
          const courseLast = tokenBoundaryAtOrAfter(context.tokens, "sourceEnd", course[0].sourceRange.end, next);
          const afterLink = sequenceConnectorEnd(context.tokens, courseLast + 1);
          const dose = afterLink !== undefined && medicationAmountAt(context, afterLink);
          if (dose && dose.end < context.limit) {
            const clockAt = dose.end + Number(CLOCK_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[dose.end])));
            const later = parseClockAt(context.tokens, clockAt, context.limit);
            if (later) measuredConsequentEnd ??= context.tokens[clockAt + later.tokens.length - 1].sourceEnd;
          }
        }
      }
    }
    // A complete prospective duration licenses an intrinsic predicate extent.
    // Its selected main-chart daughter still owns the course and its scope;
    // a lookback window or unresolved predicate cannot supply this boundary.
    const header = followingCourseDurationHeaderAt(context.tokens, cursor);
    const courseEnd = header?.prospective
      ? clinicalDurationAt(context, header.valueIndex, true, courseDurationUnit)?.end ?? header.tokenEnd
      : courseContinuationDurationAt(context.tokens, cursor, context.limit)?.end;
    if (courseEnd !== undefined && courseEnd <= context.limit) {
      const predicate = intrinsicConditionSign(context, head, token.sourceStart,
        header?.prospective ? "prospective-course" : "measurement", undefined, independentMaxima);
      if (predicate) signs.push(predicate);
    }
    // A complete typed Maximum supplies another intrinsic predicate extent.
    // The main chart selects its Maximum/Amount daughter. Retain this exact
    // prefix proof so later candidates cannot absorb it as unresolved prose.
    const maximum = maximumConstituentAt(context, cursor);
    if (maximum) {
      const predicate = intrinsicConditionSign(context, head, token.sourceStart,
        undefined, { start: cursor, value: maximum }, independentMaxima);
      if (predicate) {
        signs.push(predicate);
        independentMaxima = includeIndependentMaximum(independentMaxima, markerEnd, maximum, predicate);
      }
    }
    // A named treatment-day cap owns its denominator as well as its count.
    // Use the same lexical schedule as the chart, retaining an independent
    // predicate only if the interval head selects a complete known state.
    if (cycles?.size && token.sourceStart > markerEnd &&
        conditionDelimiterSourceStart(context.tokens[cursor - 1]) === undefined) {
      const cap = cycles.get(token.sourceStart);
      if (cap?.cycleConcept && cap.maxTreatmentDays !== undefined &&
          cap.end <= context.tokens[context.limit - 1].sourceEnd) {
        const predicate = intrinsicConditionSign(context, head, context.tokens[cursor - 1].sourceEnd, "known", undefined, independentMaxima);
        if (predicate?.synsem.valence.instructionCondition?.clinicalGuard) {
          signs.push(predicate);
          independentMaxima = includeIndependentMaximum(independentMaxima, markerEnd, cap, predicate);
        }
      }
    }
    // A registered coordinator beside an explicit Amount also licenses a
    // recognized predicate's complete prefix. Retain the longer predicate;
    // only actual chart daughters can make the Amount its successor.
    if (coordinationConnectorKind(normalizeTokenLower(token)) !== "unknown" &&
        medicationAmountAt(context, cursor + 1)) {
      const predicate = intrinsicConditionSign(context, head, context.tokens[cursor - 1].sourceEnd, "known",
        undefined, independentMaxima);
      if (predicate) signs.push(predicate);
    }
    // The actual alternative marker can close a registered predicate or one
    // licensed by its explicit state guard head. Explicit state guards need no
    // symptom code; bare IF keeps its existing eligibility. Longer predicate
    // readings remain available, including a condition's terminal adverb.
    if (otherwiseConditionMarkerAt(context, cursor)) {
      const predicate = intrinsicConditionSign(context, head, token.sourceStart, "known-or-explicit-state",
        undefined, independentMaxima);
      if (predicate) {
        signs.push(predicate);
        // A registered hold closes this predicate. A later instruction
        // cannot turn the alternative into an opaque state.
        const hold = lexicon.boundaries.noDoseConsequent.exec(" " + context.state.input.slice(token.sourceStart));
        if (hold && hold.index <= 1) break;
      }
    }
    if (/^[.;!?]$/u.test(token.original)) { ends.add(token.sourceStart); break; }
    const delimiter = conditionDelimiterSourceStart(token);
    if (delimiter !== undefined) ends.add(delimiter);
    if (!sequenceComplete && cursor > start + 1 && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(token))) sequenceAt = cursor;
    const action = actionMatchAt(context.tokens, cursor, context.options, false, undefined, false, true, context.limit, boundaryAt);
    if (action && token.sourceStart > markerEnd) {
      const consequent = selectedConsequentPrefixAt(context.tokens, cursor, markerEnd, context.options);
      let boundary = consequent.start;
      const directive = consequent.prefix;
      if (actionDirectiveLicenseAt(context.tokens, cursor) === false) {
        // A registered modal can follow a conforming lexical predicate,
        // independently of whether its Action is a lexical advice-clause
        // head. Index the original predicate endings once: later modal
        // heads must not demand a fresh parse of every growing prefix.
        // Whole-predicate alternatives remain available.
        if (directive?.requiresDirectiveBoundary && directive.modality && !directive.polarity &&
            boundary > start + 1) {
          const end = context.tokens[boundary - 1].sourceEnd;
          if (!action.definition.adviceClauseHead && !registeredPredicateEnds) {
            const source = context.state.input, limit = context.tokens[context.limit - 1].sourceEnd;
            let from = markerEnd;
            while (from < limit && /\s/u.test(source[from])) from++;
            registeredPredicateEnds = new Set(instructionConditionEndings({ source, lexicon, options: context.options,
              lexicalFacts: context.clinicalCache }, from, limit));
          }
          if (action.definition.adviceClauseHead || registeredPredicateEnds?.has(end)) {
            const predicate = intrinsicConditionSign(context, head, end, "known", undefined, independentMaxima);
            if (predicate) signs.push(predicate);
          } else {
            const candidates = modalPredicateEnds ??= new Map();
            if (!candidates.has(end)) candidates.set(end, independentMaxima && { ...independentMaxima });
          }
        }
      // A declared nonfinite Activity belongs to this predicate unless an
      // actual directive prefix licenses it as a consequent head.
      } else if (directive || actionActivityForm(context.tokens, cursor,
          cursor + action.length, action.definition, context.options) !== "nonfinite") {
        // A sequenced prohibition owns its head and prefix. An unresolved
        // state cannot absorb it as prose. Keep registered whole predicates
        // and boundary-dependent modal readings available.
        if (directive?.polarity === AdvicePolarity.Negate &&
            !(directive.modality && directive.requiresDirectiveBoundary) && boundary > start + 1) {
          const headEnd = context.tokens[cursor + action.length - 1].sourceEnd;
          if (ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(context.tokens[boundary])))
            signedConsequentEnd ??= headEnd;
          else if (signedConsequentEnd === undefined) {
            // A recognized predicate and a distinct, explicitly signed head
            // need not have a THEN between them. Preserve competing known
            // whole predicates; an opaque state cannot own that imperative.
            const part = intrinsicConditionSign(context, head, context.tokens[boundary - 1].sourceEnd,
              "known", undefined, independentMaxima);
            if (part) signedConsequentEnd = signedListHeadEnd(context, context.tokens[boundary].sourceStart,
              token.sourceStart, headEnd);
          }
        }
        let punctuated = false, coordinated = false;
        while (boundary > start + 1) {
          const preceding = normalizeTokenLower(context.tokens[boundary - 1]);
          const separator = LIST_SEPARATORS.has(preceding);
          const connector = coordinationConnectorKind(preceding) !== "unknown";
          if (!separator && !connector && !ACTION_SEQUENCE_MARKERS.has(preceding)) break;
          punctuated ||= separator; coordinated ||= connector; boundary--;
        }
        // A fully witnessed outgoing Action owns the authored connector,
        // its own predicate, and its original finite source. Longer true
        // registered predicate senses still retain their lexical authority.
        if (coordinated && boundary > start + 1 && boundary < consequent.start && head.lexical &&
            (head.relation === AdviceRelation.If || head.relation === AdviceRelation.Unless)) {
          const previous = context.tokens[start - 1];
          let ownAction = false;
          if (previous) for (const frame of coveringFrames(context, previous.sourceStart, previous.sourceEnd)) {
            if (frame.span.end === previous.sourceEnd && intrinsicActionDirective(frame)) { ownAction = true; break; }
          }
          const next = context.tokens[consequent.start];
          if (ownAction && !canExtendRegisteredPredicate(next.original, context.options) &&
              !canExtendRegisteredPredicate(context.state.input.slice(markerEnd, next.sourceEnd).trim(), context.options) &&
              independentlyGuardedSuccessor(context, consequent.start)) {
            const end = context.tokens[boundary - 1].sourceEnd;
            const prefix = intrinsicConditionSign(context, head, end, "known", undefined, independentMaxima);
            if (prefix?.synsem.valence.instructionCondition?.clinicalCondition) {
              signs.push(prefix);
              break;
            }
          }
        }
        // Close on the final predicate token. Whitespace before the
        // consequent belongs to neither daughter. Its overt delimiter is
        // retained separately by the selected action scope.
        if (head.relation === AdviceRelation.If && head.lexical?.marker === "if" &&
            !directive && boundary === cursor && boundary > start + 1 && !ends.size && !signs.length &&
            followingFrontedCondition(context, head, cursor)) {
          const sign = frontedState(context, marker, context.tokens[boundary - 1].sourceEnd);
          if (sign?.synsem.valence.instructionCondition?.clinicalCondition?.kind === "state") {
            signs.push(sign);
            break;
          }
        }
        if (boundary > start) ends.add(context.tokens[boundary - 1].sourceEnd);
        // An overt sequence before the consequent's fronted material can also
        // close this predicate. The ordinary Action daughter still resolves
        // which reading consumes that material; directly adjacent sequencers
        // retain their existing consequent-marker ownership.
        let registeredContinuation = false;
        if (sequenceAt !== undefined) {
          if (sequenceAt + 1 < boundary) ends.add(context.tokens[sequenceAt - 1].sourceEnd);
          // A selected independent finite dose closes this sequence. Do not
          // manufacture opaque endings across later independent doses. A
          // registered predicate can name that very Action, so preserve it.
          const last = context.tokens[context.limit - 1].sourceEnd;
          const peer = finiteGuardAdministration(context, context.tokens, cursor, context.limit, last, last);
          if (peer?.category === "finite-administration") {
            const amount = peer.amount.tokens;
            const prefix = context.state.input.slice(markerEnd, amount[amount.length - 1].sourceEnd).trim();
            registeredContinuation = canExtendRegisteredPredicate(prefix, context.options);
            sequenceComplete = !registeredContinuation;
          }
          sequenceAt = undefined;
        }
        // A finite independent measured Action is not an unresolved
        // predicate alternative. Keep longer independently typed
        // predicates; only opaque readings need this ownership boundary.
        if (coordinated && !directive && consequent.start === cursor && boundary > start + 1) {
          const maximum = context.tokens[context.limit - 1].sourceEnd;
          const peer = finiteGuardAdministration(context, context.tokens, cursor, context.limit, maximum, maximum);
          const amount = peer?.category === "finite-administration" ? peer.amount.tokens : undefined;
          if (amount?.length) measuredConsequentEnd ??= amount[amount.length - 1].sourceEnd;
        }
        // A declared imperative, or a bare finite Action after a complete
        // punctuated coordinator, starts its own consequent. Keep the shorter
        // predicate and independent Action daughters; do not turn that Action
        // into an unknown Boolean state. Subject/modal and nonfinite readings
        // retain their existing predicate authority.
        if (!registeredContinuation && (consequent.explicitConsequent || punctuated && coordinated && consequent.start === cursor)) break;
      }
    }
    if (cursor === context.limit - 1) ends.add(token.sourceEnd);
  }
  if (modalPredicateEnds) {
    let last = markerEnd;
    for (const end of modalPredicateEnds.keys()) if (end > last) last = end;
    const selected = predicateChainEndings({ source: context.state.input, lexicon, options: context.options,
      lexicalFacts: context.clinicalCache }, markerEnd, last);
    if (selected) for (const [end, maxima] of modalPredicateEnds) {
      if (!selected.has(end)) continue;
      const predicate = intrinsicConditionSign(context, head, end, "known", undefined, maxima);
      if (predicate) signs.push(predicate);
    }
  }
  // Opaque predicates can also close before an actual following head.
  // Keep their intrinsic extents; the selected predicate and action daughters
  // determine whether they form a grammatical mother.
  for (const end of ends) {
    const sign = !independentMaxima && signedConsequentEnd === undefined && measuredConsequentEnd === undefined &&
        FRONTED_STATE.get(marker)?.end === end
      ? frontedState(context, marker, end)
      : intrinsicConditionSign(context, head, end,
      signedConsequentEnd !== undefined && end >= signedConsequentEnd ||
      measuredConsequentEnd !== undefined && end >= measuredConsequentEnd ? "known" : undefined,
      undefined, independentMaxima);
    const condition = sign?.synsem.valence.instructionCondition;
    if (sign && condition)
      signs.push(sign);
  }
  if (counted && signs.some(sign => countedSituationArgument(sign.synsem.valence.instructionCondition?.predicate)))
    (context.clinicalCache.countedAdviceLeads ??= new Set()).add(start);
  if (signs.some(sign => sign.synsem.valence.instructionCondition?.predicate))
    context.clinicalCache.authoredPredicateCandidate = true;
  cache.set(start, signs);
  return signs;
}

const precedingConditionHeads = new WeakMap<HpsgClauseContext,
  { heads: number[]; head: number; markerEnd: number }>();

export function precedingConditionHead(context: HpsgClauseContext, start: number): number {
  let row = precedingConditionHeads.get(context);
  if (!row) {
    row = { heads: [], head: -1, markerEnd: -1 };
    precedingConditionHeads.set(context, row);
  }
  while (row.heads.length < start) {
    const at = row.heads.length, token = context.tokens[at];
    if (conditionDelimiterSourceStart(token) !== undefined) {
      row.head = -1;
      row.markerEnd = -1;
    } else if (token.sourceStart >= row.markerEnd) {
      const marker = intrinsicConditionMarkerAt(context, at);
      if (marker?.lexical) { row.head = at; row.markerEnd = marker.markerEnd; }
    }
    row.heads.push(row.head);
  }
  return row.heads[start - 1] ?? -1;
}

/** A directive-only Action surface can open after the overt marker and its
 * complete, independently registered predicate. Ambiguous or incomplete
 * nominal wording does not supply this boundary. */
export function conditionalDirectiveBoundaryAt(context: HpsgClauseContext, at: number): boolean {
  const start = precedingConditionHead(context, at);
  if (start < 0 || start + 1 >= at) return false;
  const marker = intrinsicConditionMarkerAt(context, start);
  if (!marker) return false;
  const end = context.tokens[at - 1].sourceEnd;
  const cached = marker.predicates?.get(end);
  if (cached?.directiveBoundary !== undefined) return cached.directiveBoundary;
  const sign = intrinsicConditionSign(context, marker, end, "known");
  const selected = marker.predicates?.get(end);
  if (selected) selected.directiveBoundary = !!sign;
  // The stricter proof is also a valid unrestricted candidate. Keep the
  // actual daughter for its ordinary lexical visit; don't synthesize a second.
  if (sign) FRONTED_STATE.set(marker, { end, sign });
  return !!sign;
}

/** A complete registered guard owns its terminal measurement numeral
 * and any opaque proper suffix of its original predicate. A text-valued
 * predicate supplies the same evidence boundary, without making its
 * internal measurement an independently executable condition. */
export function isGuardMeasurementEndpoint(context: HpsgClauseContext, start: number, end: number,
  sourceStart = context.tokens[start].sourceStart, opaqueTail?: TextRange): boolean {
  const head = precedingConditionHead(context, start);
  if (head < 0) return false;
  const first = context.tokens[start].sourceStart, last = context.tokens[end - 1].sourceEnd;
  const value = context.state.input.slice(first, last);
  for (const sign of intrinsicConditionCandidatesAt(context, head)) {
    const guard = sign.synsem.valence.instructionCondition;
    if (!guard?.clinicalGuard || guard.sourceStart > sourceStart || guard.sourceEnd !== last) continue;
    const predicate = guard.predicate?.span;
    if (opaqueTail?.start === sourceStart && opaqueTail.end === last &&
        predicate && predicate.start < opaqueTail.start && predicate.end === last) return true;
    let condition = guard.clinicalCondition;
    while (condition?.kind === "all" || condition?.kind === "any")
      condition = condition.conditions[condition.conditions.length - 1];
    if (condition?.kind === "measurement" && condition.text.endsWith(value)) return true;
  }
  return false;
}

/** An elapsed measure inside a registered fronted predicate observes
 * the condition, not the administration that follows its delimiter. */
export function predicateOwnsElapsedWindow(context: HpsgClauseContext, start: number, end: number): boolean {
  const delimiter = context.tokens[end];
  if (!delimiter || conditionDelimiterSourceStart(delimiter) !== delimiter.sourceStart ||
      !context.tokens[end + 1] || !actionMatchAt(context.tokens, end + 1, context.options)) return false;
  const head = precedingConditionHead(context, start);
  if (head < 0) return false;
  const first = context.tokens[start].sourceStart, last = context.tokens[end - 1].sourceEnd;
  for (const sign of intrinsicConditionCandidatesAt(context, head)) {
    const guard = sign.synsem.valence.instructionCondition, predicate = guard?.predicate?.span;
    if (guard?.clinicalGuard && predicate && predicate.start < first && predicate.end === last &&
        guard.sourceEnd === last) {
      const form = guard.clinicalCondition;
      if (form?.kind === "measurement" || form?.kind === "text") return true;
    }
  }
  return false;
}

/** The registered measurement owns the interior of its source phrase.
 * A complete scalar Action cannot adopt just that interior as a sibling
 * qualifier, even when a marker was grouped with the comparator tail. */
export function scalarCrossesMeasuredGuard(context: HpsgClauseContext, start: number,
  split: number, end: number): boolean {
  const head = precedingConditionHead(context, start);
  if (head < 0) return false;
  const first = context.tokens[start].sourceStart, boundary = context.tokens[split].sourceStart;
  const last = context.tokens[end - 1].sourceEnd;
  for (const sign of intrinsicConditionCandidatesAt(context, head)) {
    const guard = sign.synsem.valence.instructionCondition;
    if (!guard?.clinicalGuard || guard.sourceStart > first || guard.sourceEnd <= first ||
        guard.sourceEnd >= last) continue;
    if (boundary > guard.sourceEnd && context.tokens[split - 1].sourceEnd !== guard.sourceEnd) {
      const lead = selectedConsequentPrefixAt(context.tokens, split, guard.sourceEnd, context.options);
      if (lead.start === split || context.tokens[lead.start - 1]?.sourceEnd !== guard.sourceEnd) continue;
    }
    let predicate = guard.clinicalCondition;
    while (predicate?.kind === "all" || predicate?.kind === "any")
      predicate = predicate.conditions[predicate.conditions.length - 1];
    if (predicate?.kind === "measurement") return true;
  }
  return false;
}

/** An unheaded scalar and its following marker cannot form an
 * independent choice inside one complete, registered Boolean guard. */
export function registeredGuardOwnsScalarLink(context: HpsgClauseContext, start: number, end: number): boolean {
  const head = precedingConditionHead(context, start);
  if (head < 0) return false;
  const first = context.tokens[start].sourceStart, last = context.tokens[end - 1].sourceEnd;
  for (const sign of intrinsicConditionCandidatesAt(context, head)) {
    const guard = sign.synsem.valence.instructionCondition;
    if (!guard?.clinicalGuard || guard.sourceStart >= first || last >= guard.sourceEnd) continue;
    const condition = guard.clinicalCondition;
    if (condition?.kind === "all" || condition?.kind === "any") return true;
  }
  return false;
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
    for (const directive of ACTION_DIRECTIVE_PREFIXES) {
      if (index >= 0 && index + directive.parts.length <= tokens.length &&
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
            guardExpressionHasMeasurement(selected.expression))) {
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
        scopedGuard = predicate && nominatedGuard(MEDICATION_GUARD_HEAD, context, marker, predicate);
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
      const consequent = selectedConsequentPrefixAt(tokens, index, lead.end, options);
      const consequentIndex = consequent.start, directive = consequent.prefix;
      const positiveDirective = Boolean(directive && !directive.polarity && !directive.modality && !directive.complement);
      // An overt procedural directive closes the same complete observation.
      // Its later coordinated withholding daughter owns any medication effect;
      // a Call-only consequent remains under ordinary procedural scope.
      if (!administration && (!match.definition.procedural || !positiveDirective)) continue;
      const doseEnd = contextualDoseLexicalEnd(tokens, index + match.length, options);
      const consequentStart = tokens[consequentIndex].sourceStart;
      const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end: consequentStart },
        ...(withholdingConsequent || match.definition.argumentParserConfig?.medicationConditionEffect
          ? { withholdingConsequent: true as const } : {}) };
      const predicate = guardPredicateConstituent(context, tokens, lead.end, consequentStart);
      const guard = predicate && nominatedGuard(MEDICATION_GUARD_HEAD, context, marker, predicate);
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
      administrationStart = token.sourceStart;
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
          const guard = predicate && nominatedGuard(MEDICATION_GUARD_HEAD, context, marker, predicate);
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
      const maximum = prospectiveCourse ? undefined : maximumConstituentAt(lexicalContext, index);
      if (!prospectiveCourse && !maximum) continue;
      const boundary = token.sourceStart;
      const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end: boundary },
        ...(withholdingConsequent ? { withholdingConsequent } : {}) };
      const predicate = guardPredicateConstituent(context, tokens, lead.end, boundary);
      const guard = predicate && nominatedGuard(MEDICATION_GUARD_HEAD, context, marker, predicate);
      if (!guard?.synsem.cont.clinicalAdjunct?.condition) continue;
      const expression = predicate?.synsem.cont.guard?.expression;
      const predicateScope = expression ? guardFinalPredicateScope(expression, lexicon, options) : "unresolved";
      // An observation window closes its predicate before a separately
      // marked prospective course. Preserve the full observation as text.
      if (maximum ? !isIndependentMaximum(lexicalContext, index, maximum, predicateScope) :
          !licensesFollowingCourse(predicateScope, predicate, header?.prospective,
            guard.synsem.cont.clinicalAdjunct.condition)) continue;
      end = boundary;
      scopedGuard = guard;
      break;
    }
  }
  const context: GuardConstituentContext = { source, lexicon, options, marker: lead.marker, range: { start: lead.start, end },
    ...(withholdingConsequent ? { withholdingConsequent } : {}) };
  const predicate = scopedGuard ? undefined : alternativePredicate?.end === end
    ? alternativePredicate.sign : guardPredicateConstituent(context, tokens, lead.end, end);
  const sign = scopedGuard ?? (predicate && nominatedGuard(MEDICATION_GUARD_HEAD, context, marker, predicate));
  const condition = sign?.synsem.cont.clinicalAdjunct?.condition;
  return sign && condition ? { condition, start: lead.start, markerEnd: lead.end, end, text: source.slice(lead.start, end),
    ...(administrationStart !== undefined ? { administrationStart } : {}),
    ...(consequentWithholdsAdministration ? { withholdingConsequent: true } : {}),
    otherwiseHold: Boolean(otherwise), ...(otherwise ? { otherwise } : {}),
    ...(alternative ? { alternative } : {}),
    ...(alternativeDoseStart !== undefined ? { alternativeDoseStart } : {}), sign } : { markerEnd: lead.end };
}

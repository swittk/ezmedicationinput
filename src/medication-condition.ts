import {preserveStateAffix} from "./condition-state-vocabulary";
import { conditionAffixEnd } from "./condition-morphology";
import { getAdviceLocaleAdapter, guardPredicatesShareBareHead } from "./advice-locale-adapter";
import { MedicationCondition, type FhirDayOfWeek } from "./types";
import type { HpsgGuardExpression, HpsgGuardFeature } from "./hpsg/signature";
import lexicalSource, {
  measurementNameAliases as fixedLexicalMeasurementNameAliases
} from "./hpsg/lexical-classes.json";
import { isSentenceBoundaryChar } from "./lexer/surface";

// One public entry point, implemented by the HPSG constituent grammar. This
// module supplies lexical atoms and pure evaluation, never Boolean attachment.
export type { ParsedMedicationGuard } from "./hpsg/constructions-contracts";

export interface CountedAdviceSituation {
  end: number;
  conceptId: string;
  count: number;
  unit:"tab"|"dose";
  comparator?: ">=";
  consecutive?: true;
}

/** State morphology is declared in removal order. Endings apply in reverse. */
export function conditionNominalForm(source: string, start: number,
  lexicon: MedicationConditionLexicalFeatures, registeredFinding = true): { start: number; tails: RegExp[] } {
  const tails: RegExp[] = [];
  for (const patterns of [registeredFinding ? lexicon.registeredStateLeads ?? [] : [], lexicon.stateLeads]) {
    for (const pattern of patterns) {
      if (pattern.source.startsWith("^")) start = conditionAffixEnd(pattern, source, start) ?? start;
      else tails.push(pattern);
    }
  }
  while (start < source.length && /\s/u.test(source[start])) start++;
  tails.reverse();
  return { start, tails };
}

export interface MedicationConditionLexicalFeatures {
  /** Complete original spellings for providers replacing unbounded regex
   * morphology. The reconstructed grammar never runs arbitrary suffix scans. */
  finiteGuardSurfaces?: readonly import("./condition-guard-vocabulary").ConditionMarkerSurface[];
  /** Original finite affixes that assert absence, including their operand side. */
  stateAbsence?:readonly import("./condition-state-vocabulary").StateSurface[];
  /** Complete object references; medication meaning still requires a selected action and dose target. */
  medicationTargetReferences?: ReadonlyMap<string, Readonly<Record<string, string>>>;
  /** Nominal in a complete negative condition statement. */
  absentStateName?(text: string): string | undefined;
  /** A complete supplied label qualifies this finding rather than merely containing its letters. */
  qualifiesFindingWording?(text: string, finding: string): boolean;
  countedAdviceSituation?(source: string): CountedAdviceSituation | undefined;
  operators: ReadonlyArray<{ operation: "ge" | "le" | "gt" | "lt"; pattern: RegExp }>;
  stateLeads: readonly RegExp[];
  /** Additional morphology only for a completely resolved registered finding. */
  registeredStateLeads?: readonly RegExp[];
  /** A predicate-initial qualifier that selects a registered nonfinite activity. */
  activityConcernLead?: RegExp;
  /** A predicate-final qualifier that selects an administration activity. */
  activityConcernTail?: RegExp;
  connectors: RegExp;
  /** Complete comparison lexemes whose internal connectors are not Boolean operators. */
  comparisonOperator?: RegExp;
  measurementNameAliases?: Readonly<Record<string, string>>;
  boundaries: { frontedLead: RegExp; alternative: RegExp; noDoseConsequent: RegExp };
  measurementCopula: RegExp;
  stateNoise: RegExp;
  approvalPredicate: RegExp;
  negationPrefix: RegExp;
  unlessLead: RegExp;
  disjunction: RegExp;
  tokenCue: RegExp;
  sourceCue: RegExp;
  calendar: {
    cycle: {
      /** Whole-source admission for day, named-cycle and maximum constituents. */
      cue: RegExp; frame: string; startLead: RegExp; repeatCount: RegExp;
      dayPart?: string;
      identifyNamedCycle?(surface: string): { conceptId: string; startsOnDay?: boolean } | undefined;
      treatmentMaximum?: { cue: RegExp; frame: string; governor?: string };
      dayOneDefinitions?: readonly { frame: string; cycleConceptId: string; eventConceptId: string }[];
    };
    cue: RegExp;
    /** Registration-derived views for whole-source search and token-origin admission. */
    sourceCue?: RegExp;
    startCue?: RegExp;
    weekdays: ReadonlyArray<{ day: FhirDayOfWeek; patterns: RegExp[] }>;
    groups: ReadonlyArray<{ pattern: RegExp; days: FhirDayOfWeek[] }>;
    connectors: RegExp;
    universalQuantifiers: ReadonlySet<string>;
    dayHeads: ReadonlySet<string>;
  };
  guardLead: RegExp;
  intervalEligibilityLead?: RegExp;
  numericGuard: RegExp;
  contextDayGuard: RegExp;
  contextDayNominal: RegExp;
  measurement: RegExp;
  headlessMeasurement: RegExp;
  /** Prefix form of the same comparison, value and unit lexical groups.
   * Emits operand endpoints; an actual complete predicate still selects them. */
  measurementOperandPrefix?: RegExp;
  measurementChange: RegExp;
  observationWindow: RegExp;
  circumstantialGuard: RegExp;
  /** Optional token admission for circumstantial leads, separate from ordinary guard markers. */
  circumstantialCue?: RegExp;
  bareLead: RegExp;
}

/** Existing advice providers supply lexical features; HPSG still owns the tree. */
export function medicationConditionLexicalFeatures(locale?: string): MedicationConditionLexicalFeatures {
  return getAdviceLocaleAdapter(locale ?? "en").medicationConditions ??
    getAdviceLocaleAdapter("en").medicationConditions!;
}

const MEASUREMENT_NAME_ALIASES = new Map<string, string>(
  Object.keys(lexicalSource.measurementNameAliases).map(name =>
    [name, (fixedLexicalMeasurementNameAliases as Record<string, string>)[name]])
);
const MEASUREMENT_OBSERVATION_ALIASES = new Map<string, string[]>();
MEASUREMENT_NAME_ALIASES.forEach((name, alias) => {
  const aliases = MEASUREMENT_OBSERVATION_ALIASES.get(name);
  if (aliases) aliases.push(alias);
  else MEASUREMENT_OBSERVATION_ALIASES.set(name, [alias]);
});

/** Finite selected labels. Unknown authored variables are not assigned a
 * standardized code merely for being the subject of a comparison. */
export function registeredMeasurementNames(features:MedicationConditionLexicalFeatures){
 const names=new Map(MEASUREMENT_NAME_ALIASES);
 if(features.measurementNameAliases)for(const alias of Object.keys(features.measurementNameAliases))names.set(alias,features.measurementNameAliases[alias]);
 return names;
}
function canonicalOperator(value: string, lexicon: MedicationConditionLexicalFeatures): "gt" | "ge" | "lt" | "le" | "eq" {
  const term = value.toLowerCase().replace(/\s+/gu, " ").trim();
  for (const entry of lexicon.operators) if (entry.pattern.test(term)) return entry.operation;
  return "eq";
}

/** Remove registered state leads without interpreting the remaining predicate. */
export function normalizeMedicationConditionStateText(value: string, lexicon: MedicationConditionLexicalFeatures,
  registeredFinding = false, preserveMeaningful = false): string {
  let result = value.trim();
  for(const patterns of [registeredFinding?lexicon.registeredStateLeads??[]:[],lexicon.stateLeads])for(const p of patterns){
    result=preserveMeaningful?result.replace(p,m=>preserveStateAffix(p,m)?m:""):result.replace(p,"");
  }
  return result.replace(/[\s,.;]+$/gu, "").trim();
}

export interface MedicationGuardLeadLexeme {
  start: number;
  end: number;
  marker: "if" | "only-if" | "unless";
  circumstantial?: true;
  intervalEligibility?: true;
  /** A registered exclusion cue selects an overt conditional complement. */
  exclusionComplement?: true;
}

const conditionPrefixes = new WeakMap<RegExp, RegExp>();

function matchConditionPrefix(pattern: RegExp, source: string): RegExpExecArray | null {
  let selected = conditionPrefixes.get(pattern);
  if (!selected) {
    selected = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "") + "y");
    conditionPrefixes.set(pattern, selected);
  }
  selected.lastIndex = 0;
  return selected.exec(source);
}

function searchConditionLexeme(pattern: RegExp, source: string): RegExpExecArray | null {
  return pattern.exec(source);
}

/** Recognize a conditional marker's spelling, leaving its predicate licensing
 * and scope to the HPSG guard-head construction. */
export function medicationGuardLeadLexeme(source: string, licensedConsequent = false,
  lexicon = medicationConditionLexicalFeatures(), mode: "search" | "prefix" = "search"): MedicationGuardLeadLexeme | undefined {
  const match = mode === "prefix" ? matchConditionPrefix : searchConditionLexeme;
  const explicit = match(lexicon.guardLead, source);
  const sharedHead = guardPredicatesShareBareHead(lexicon);
  const head = sharedHead ? match(lexicon.bareLead, source) : undefined;
  const qualify = !sharedHead || head;
  const numeric = qualify ? match(lexicon.numericGuard, source) : undefined;
  const day = qualify ? match(lexicon.contextDayGuard, source) : undefined;
  const circumstance = licensedConsequent ? match(lexicon.circumstantialGuard, source) : undefined;
  const bare = licensedConsequent ? (sharedHead ? head : match(lexicon.bareLead, source)) : undefined;
  let lead = explicit ?? numeric ?? day ?? circumstance ?? bare;
  if (!lead) return undefined;
  // Source order owns independent guards; marker precedence only breaks ties.
  if (numeric && numeric.index < lead.index) lead = numeric;
  if (day && day.index < lead.index) lead = day;
  if (circumstance && circumstance.index < lead.index) lead = circumstance;
  if (bare && bare.index < lead.index) lead = bare;
  return { start: lead.index, end: lead.index + lead[0].length,
    marker: lexicon.unlessLead.test(lead[0]) ? "unless" : lead === explicit ? "only-if" : "if",
    ...(lead === explicit && lexicon.intervalEligibilityLead?.test(lead[0]) ? { intervalEligibility: true as const } : {}),
    ...(lead === circumstance ? { circumstantial: true as const } : {}) };

}

/** Compose a registered exclusion lead with its actual conditional
 * complement. Calendar, event and nominal exclusions are not conditions
 * unless this local complement is independently licensed. */
export function medicationConditionalExclusionLead(
  source: string, lexicon: MedicationConditionLexicalFeatures,
  signedConditionalEnd?: (start: number) => number | undefined
): MedicationGuardLeadLexeme | undefined {
  const cue = lexicon.calendar.startCue && matchConditionPrefix(lexicon.calendar.startCue, source);
  if (cue?.index !== 0 || !cue[0].length) return;
  let tail = cue[0].length;
  while (tail < source.length && /\s/u.test(source[tail])) tail++;
  const complement = medicationGuardLeadLexeme(source.slice(tail), true, lexicon, "prefix");
  const end = complement?.start === 0
    ? complement.marker === "if" && !complement.circumstantial ? tail + complement.end : undefined
    : signedConditionalEnd?.(tail);
  if (end === undefined || end <= tail) return;
  return { start: 0, end, marker: "unless", exclusionComplement: true };
}

/** The cycle schedule and adjacent guards use the same provider-owned cap span. */
export function* namedCycleTreatmentMaxima(
  source: string, cycle: MedicationConditionLexicalFeatures["calendar"]["cycle"], start = 0, end = source.length
): IterableIterator<{ start: number; end: number; days: number; conceptId: string }> {
  const maximum = cycle.treatmentMaximum;
  if (!maximum || !cycle.identifyNamedCycle) return;
  const fragment = start === 0 && end === source.length ? source : source.slice(start, end);
  if (!maximum.cue.test(fragment)) return;
  // The complete headed modifier and its independently licensed headless
  // complement occupy different spans. A signed governor may still select
  // the shorter complement even when the positive surface overlaps it.
  const governor = maximum.governor, daysAt = governor ? 2 : 1;
  const pattern = new RegExp(governor ? `(${governor})?${maximum.frame}` : maximum.frame, "giu");
  for (let match = pattern.exec(fragment); match; match = pattern.exec(fragment)) {
    const days = Number(match[daysAt]);
    const named = cycle.identifyNamedCycle(match[daysAt + 1]);
    if (!named || !Number.isInteger(days) || days < 1 || days > 366) continue;
    const begin = start + match.index, end = begin + match[0].length;
    yield { start: begin, end, days, conceptId: named.conceptId };
    if (governor && match[1]) yield { start: begin + match[1].length, end, days, conceptId: named.conceptId };
  }
}

/** Lexical boundary spellings shared with the typed guard phrase. No result
 * from these recognizers is itself a medication condition or administration. */

/** Recognize one predicate atom. Incomplete comparisons remain unsatisfied
 * head requirements, not measurements with a guessed variable name. */
export function medicationConditionAtomLexeme(input: string, lexicon = medicationConditionLexicalFeatures()): HpsgGuardFeature {
  const text = input.trim();
  const observationWindow = text.match(lexicon.observationWindow);
  const observationHead = observationWindow?.[1] ?? text;
  const dayInvariant = lexicon.contextDayNominal.test(text);
  if (lexicon.measurementChange.test(observationHead) ||
      observationWindow && lexicon.measurement.test(observationHead) || dayInvariant) {
    return { expression: { kind: "predicate", value: { kind: "text", text },
      ...(dayInvariant ? { dayInvariant: true as const } : {}) }, licensesBareIf: true,
      ...(observationWindow && !dayInvariant ? { observationDuration: true as const } : {}) };
  }
  const headless = text.match(lexicon.headlessMeasurement);
  if (headless && Number.isFinite(Number(headless[2]))) {
    return { expression: { kind: "measurement-complement", operation: canonicalOperator(headless[1], lexicon),
      value: Number(headless[2]), ...(headless[3] ? { unit: headless[3] } : {}), text } };
  }
  const numeric = text.match(lexicon.measurement);
  if (numeric && numeric[1].trim() && Number.isFinite(Number(numeric[3]))) {
    const rawName = numeric[1].trim().replace(lexicon.measurementCopula, "").replace(/\s+/gu, " ").toLowerCase();
    return { expression: { kind: "predicate", value: {
      kind: "measurement", name: lexicon.measurementNameAliases?.[rawName] ?? MEASUREMENT_NAME_ALIASES.get(rawName) ?? rawName,
      operation: canonicalOperator(numeric[2], lexicon), value: Number(numeric[3]),
      ...(numeric[4] ? { unit: numeric[4] } : {}), text
    } }, licensesBareIf: true };
  }
  const state = normalizeMedicationConditionStateText(text, lexicon);
  const predicate: MedicationCondition = state && !lexicon.stateNoise.test(state) &&
      !lexicon.approvalPredicate.test(state)
    ? { kind: "state", name: state.toLowerCase(), expected: true, text }
    : { kind: "text", text };
  return { expression: { kind: "predicate", value: predicate } };
}

/** Recognize a predicate negator while retaining complete comparison idioms.
 * A comparison prefix alone can also begin a longer negative predicate.
 * @param source One predicate atom before Boolean coordination.
 */
export function conditionNegationPrefixLength(source: string, lexicon = medicationConditionLexicalFeatures()): number | undefined {
  let negator = lexicon.negationPrefix.exec(source);
  if (negator) {
    if (lexicon.headlessMeasurement.test(source)) return undefined;
    return negator[0].length < source.length ? negator[0].length : undefined;
  }
  // An overt finite state lead can select the same negative predicate.
  // Only an initial lead licenses this composition. A trailing state
  // inflection keeps its original position and scope.
  for (const leads of [lexicon.stateLeads, lexicon.registeredStateLeads ?? []]) for (const lead of leads) {
    const prefix = lead.exec(source);
    if (!prefix || prefix.index !== 0 || !prefix[0].length) continue;
    const offset = prefix[0].length, rest = source.slice(offset);
    negator = lexicon.negationPrefix.exec(rest);
    if (!negator || offset + negator[0].length >= source.length ||
        lexicon.headlessMeasurement.test(rest)) continue;
    return offset + negator[0].length;
  }
  return undefined;
}

/** The immediately preceding token belongs to the conditional marker
 * only when its complete surface is a registered predicate negator. */
export function negatesConditionLead(
  source: string, leadStart: number, lexicon: MedicationConditionLexicalFeatures
): boolean {
  const end = conditionNegationPrefixLength(source, lexicon);
  return end !== undefined && end <= leadStart && !source.slice(end, leadStart).trim();
}

export interface ConditionSourceLexeme {
  start: number;
  end: number;
  operator?: "all" | "any";
}

/** Lexicalize Boolean connective surfaces without assigning a tree or scope. */
export function conditionSourceLexemes(
  source: string, start: number, end: number, lexicon = medicationConditionLexicalFeatures(),
  observeMeasurement?: (operatorStart: number, valueEnd: number, unitEnd?: number) => void
): ConditionSourceLexeme[] {
  const result: ConditionSourceLexeme[] = [];
  const text = source.slice(start, end);
  const flags = lexicon.connectors.flags;
  const connectors = new RegExp(lexicon.connectors.source, flags.includes("g") ? flags : flags + "g");
  // Provider classifiers describe each connector independently. A local copy
  // keeps global/sticky cursor state out of the registered lexical facts.
  const disjunction = lexicon.disjunction.global || lexicon.disjunction.sticky
    ? new RegExp(lexicon.disjunction.source, lexicon.disjunction.flags) : lexicon.disjunction;
  const operatorPattern = lexicon.comparisonOperator;
  const comparisonSpans: Array<{ start: number; end: number }> = [];
  if (operatorPattern) {
    const operators = new RegExp(operatorPattern.source,
      operatorPattern.flags.includes("g") ? operatorPattern.flags : operatorPattern.flags + "g");
    const operand = observeMeasurement && lexicon.measurementOperandPrefix;
    for (let operator = operators.exec(text); operator && operator[0].length; operator = operators.exec(text)) {
      comparisonSpans.push({ start: operator.index, end: operator.index + operator[0].length });
      if (!operand) continue;
      const selected = operand.exec(text.slice(operator.index));
      if (selected?.index !== 0 || selected[1].length !== operator[0].length) continue;
      const startOfValue = selected[0].indexOf(selected[2], selected[1].length);
      const sourceStart = start + operator.index;
      observeMeasurement(sourceStart, sourceStart + startOfValue + selected[2].length,
        selected[3] ? sourceStart + selected[0].length : undefined);
    }
  }
  let cursor = 0;
  const appendAtom = (from: number, to: number) => {
    while (from < to && /\s/u.test(text[from])) from++;
    while (to > from && /\s/u.test(text[to - 1])) to--;
    if (to > from) result.push({ start: start + from, end: start + to });
  };
  // Both lexer streams are disjoint and ordered. Each comparison
  // expires once, including when several connectives lie inside it.
  let comparison = 0;
  for (let match = connectors.exec(text); match; match = connectors.exec(text)) {
    while (comparison < comparisonSpans.length && comparisonSpans[comparison].end <= match.index) comparison++;
    const span = comparisonSpans[comparison];
    if (span && span.start <= match.index && match.index + match[0].length <= span.end) continue;
    appendAtom(cursor, match.index);
    if (disjunction !== lexicon.disjunction) disjunction.lastIndex = 0;
    result.push({ start: start + match.index, end: start + match.index + match[0].length,
      operator: disjunction.test(match[0].trim()) ? "any" : "all" });
    cursor = match.index + match[0].length;
  }
  appendAtom(cursor, text.length);
  return result;
}

/** Punctuation boundary excluding decimal points inside lexical quantities. */
export function medicationGuardClauseBoundary(text: string): number {
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (ch === "," || ch === ";" || ch === "!" || ch === "?") return index;
    if (ch === "." && isSentenceBoundaryChar(text, index)) return index;
  }
  return text.length;
}

/**
 * Evaluate a typed Boolean tree if observation values were supplied by the caller.
 * Unknown measurements never evaluate to true and remain unevaluated.
 */
export function evaluateMedicationCondition(
  condition: MedicationCondition,
  observed: Record<string, number | boolean>
): boolean | undefined {
  switch (condition.kind) {
    case "measurement": {
      let value = observed[condition.name];
      // Keep exact caller values authoritative. Only an absent canonical key
      // falls back to that measurement's registered source names.
      if (value === undefined) {
        const aliases = MEASUREMENT_OBSERVATION_ALIASES.get(condition.name);
        if (aliases) for (const alias of aliases) {
          value = observed[alias];
          if (value !== undefined) break;
        }
      }
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      switch (condition.operation) {
        case "gt": return value > condition.value;
        case "ge": return value >= condition.value;
        case "lt": return value < condition.value;
        case "le": return value <= condition.value;
        case "eq": return value === condition.value;
        case "ne": return value !== condition.value;
      }
    }
    case "state": {
      const value = observed[condition.name];
      return typeof value === "boolean" ? value === condition.expected : undefined;
    }
    case "text": return undefined;
    case "not": {
      const value = evaluateMedicationCondition(condition.condition, observed);
      return value === undefined ? undefined : !value;
    }
    case "all": {
      let unresolved = false;
      for (const part of condition.conditions) {
        const value = evaluateMedicationCondition(part, observed);
        if (value === false) return false;
        if (value === undefined) unresolved = true;
      }
      return unresolved ? undefined : true;
    }
    case "any": {
      let unresolved = false;
      for (const part of condition.conditions) {
        const value = evaluateMedicationCondition(part, observed);
        if (value === true) return true;
        if (value === undefined) unresolved = true;
      }
      return unresolved ? undefined : false;
    }
  }
}

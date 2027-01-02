import { admitsMeasurement, getAdviceLocaleAdapter, numericGuardMatch } from "./advice-locale-adapter";
import { MedicationCondition, type FhirDayOfWeek } from "./types";
import type { HpsgGuardExpression, HpsgGuardFeature } from "./hpsg/signature";
import symptoms from "./symptom-terminology.json";
import lexicalSource from "./hpsg/lexical-classes.json";
import { isSentenceBoundaryChar } from "./lexer/surface";

// One public entry point, implemented by the HPSG constituent grammar. This
// module supplies lexical atoms and pure evaluation, never Boolean attachment.

export interface CountedAdviceSituation {
  end: number;
  conceptId: string;
  count: number;
  unit:"tab"|"dose";
  comparator?: ">=";
  consecutive?: true;
}

export interface MedicationConditionLexicalFeatures {
  /** Complete object references; medication meaning still requires a selected action and dose target. */
  medicationTargetReferences?: ReadonlyMap<string, Readonly<Record<string, string>>>;
  sharedAspectName?(subject: string, suffix: string): string;
  /** Nominal in a complete negative condition statement. */
  absentStateName?(text: string): string | undefined;
  /** A complete supplied label qualifies this finding rather than merely containing its letters. */
  qualifiesFindingWording?(text: string, finding: string): boolean;
  countedAdviceSituation?(source: string): CountedAdviceSituation | undefined;
  operators: ReadonlyArray<{ operation: "ge" | "le" | "gt" | "lt"; pattern: RegExp }>;
  stateLeads: readonly RegExp[];
  /** Additional morphology only for a completely resolved registered finding. */
  registeredStateLeads?: readonly RegExp[];
  /** Registered subject/copula forms that do not add a finding qualifier. */
  registeredStatePresenceLeads?: readonly RegExp[];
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
  /** Capture 1 identifies a determiner that can govern coordinated bare findings. */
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
      treatmentMaximum?: { cue: RegExp; frame: string };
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
  /** Complete comparison at the start of qualified wording, without its trailing qualifier. */
  leadingMeasurement?: RegExp;
  headlessMeasurement: RegExp;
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

const MEASUREMENT_UNIT_ALIASES = new Map<string, string>(
  Object.keys(lexicalSource.measurementUnitAliases).map(name =>
    [name.toLowerCase(), (lexicalSource.measurementUnitAliases as Record<string, string>)[name]])
);

/** Preserve authored unit spelling on the wire. Compare localized unit
 * labels only where the stock vocabulary supplies an equivalent symbol. */
export function measurementUnitIdentity(unit: string | undefined): string | undefined {
  return unit ? MEASUREMENT_UNIT_ALIASES.get(unit.toLowerCase()) ?? unit : unit;
}

const MEASUREMENT_NAME_ALIASES = new Map<string, string>(
  Object.keys(lexicalSource.measurementNameAliases).map(name =>
    [name, (lexicalSource.measurementNameAliases as Record<string, string>)[name]])
);
/** Resolve only registered names. Unknown observation keys retain their spelling. */
function registeredMeasurementName(name: string): string | undefined {
  const key = name.toLowerCase();
  return MEASUREMENT_NAME_ALIASES.get(key) ?? (MEASUREMENT_OBSERVATION_ALIASES.has(key) ? key : undefined);
}

export function isMeasurementName(label: string, name: string): boolean {
  const key = label.trim().toLowerCase();
  return key === name.toLowerCase() ||
    (MEASUREMENT_NAME_ALIASES.get(key) ?? key) === registeredMeasurementName(name);
}

const MEASUREMENT_OBSERVATION_ALIASES = new Map<string, string[]>();
MEASUREMENT_NAME_ALIASES.forEach((name, alias) => {
  const aliases = MEASUREMENT_OBSERVATION_ALIASES.get(name);
  if (aliases) aliases.push(alias);
  else MEASUREMENT_OBSERVATION_ALIASES.set(name, [alias]);
});

function canonicalOperator(value: string, lexicon: MedicationConditionLexicalFeatures): "gt" | "ge" | "lt" | "le" | "eq" {
  const term = value.toLowerCase().replace(/\s+/gu, " ").trim();
  for (const entry of lexicon.operators) if (entry.pattern.test(term)) return entry.operation;
  return "eq";
}

/** Remove registered state leads without interpreting the remaining predicate. */
export function normalizeMedicationConditionStateText(value: string, lexicon: MedicationConditionLexicalFeatures,
  registeredFinding = false): string {
  let result = value.trim();
  if (registeredFinding) for (const prefix of lexicon.registeredStateLeads ?? []) result = result.replace(prefix, "");
  for (const prefix of lexicon.stateLeads) result = result.replace(prefix, "");
  return result.replace(/[\s,.;]+$/gu, "").trim();
}

/** Only registered presence grammar is covered by the finding alone. */
export function medicationConditionStateWordingCovered(value: string, nominal: string,
  lexicon: MedicationConditionLexicalFeatures): boolean {
  let result = value.trim();
  for (const prefix of lexicon.registeredStatePresenceLeads ?? []) result = result.replace(prefix, "");
  return result.replace(/[\s,.;]+$/gu, "").trim() === nominal;
}

export interface MedicationGuardLeadLexeme {
  start: number;
  end: number;
  marker: "if" | "only-if" | "unless";
  circumstantial?: true;
  intervalEligibility?: true;
}

/** Recognize a conditional marker's spelling, leaving its predicate licensing
 * and scope to the HPSG guard-head construction. */
export function medicationGuardLeadLexeme(source: string, licensedConsequent = false,
  lexicon = medicationConditionLexicalFeatures()): MedicationGuardLeadLexeme | undefined {
  const explicit = lexicon.guardLead.exec(source);
  const numeric = numericGuardMatch(source, lexicon);
  const day = lexicon.contextDayGuard.exec(source);
  const circumstance = licensedConsequent ? lexicon.circumstantialGuard.exec(source) : undefined;
  const bare = licensedConsequent ? lexicon.bareLead.exec(source) : undefined;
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

/** One ordinal expansion for the schedule recognizer and complete display coverage. */
export function appendCycleDays(
  days: number[], list: string, dayParts: RegExp | "" | undefined
): string | undefined {
  const seen = new Set<number>();
  for (const part of list.match(dayParts || /\d{1,3}(?:\s*[-–]\s*\d{1,3})?/gu) ?? []) {
    const [first, last = first] = (part.match(/\d{1,3}/gu) ?? []).map(Number);
    if (first < 1 || last < first || last > 366) { return 'invalid-cycle-day-range'; }
    for (let d = first; d <= last; d++) if (!seen.has(d)) { seen.add(d); days.push(d); }
  }
  return undefined;
}

/** The cycle schedule and adjacent guards use the same provider-owned cap span. */
export function* namedCycleTreatmentMaxima(
  source: string, cycle: MedicationConditionLexicalFeatures["calendar"]["cycle"], start = 0, end = source.length
): IterableIterator<{ start: number; end: number; days: number; conceptId: string }> {
  const maximum = cycle.treatmentMaximum;
  if (!maximum || !cycle.identifyNamedCycle) return;
  const fragment = start === 0 && end === source.length ? source : source.slice(start, end);
  if (!maximum.cue.test(fragment)) return;
  const pattern = new RegExp(maximum.frame, "giu");
  for (let match = pattern.exec(fragment); match; match = pattern.exec(fragment)) {
    const days = Number(match[1]);
    const named = cycle.identifyNamedCycle(match[2]);
    if (named && Number.isInteger(days) && days >= 1 && days <= 366)
      yield { start: start + match.index, end: start + match.index + match[0].length, days, conceptId: named.conceptId };
  }
}

/** Lexical boundary spellings shared with the typed guard phrase. No result
 * from these recognizers is itself a medication condition or administration. */

// Patient states can restrict use even without "only". Symptom indications
// still license implicit as-needed use.
const BARE_IF_STATES = new Set(symptoms.conditionQualifiers.states.reduce<string[]>((all, term) =>
  term.licensesBareIf ? all.concat(term.names) : all, []));

/** Recognize one predicate atom. Incomplete comparisons remain unsatisfied
 * head requirements, not measurements with a guessed variable name. */
export function medicationConditionAtomLexeme(input: string, lexicon = medicationConditionLexicalFeatures()): HpsgGuardFeature {
  const text = input.trim();
  const measured = admitsMeasurement(text, lexicon);
  const observationWindow = measured ? text.match(lexicon.observationWindow) : null;
  const observationHead = observationWindow?.[1] ?? text;
  const dayInvariant = lexicon.contextDayNominal.test(text);
  if (measured && lexicon.measurementChange.test(observationHead) ||
      observationWindow && lexicon.measurement.test(observationHead) || dayInvariant) {
    return { expression: { kind: "predicate", value: { kind: "text", text },
      ...(dayInvariant ? { dayInvariant: true as const } : {}) }, licensesBareIf: true };
  }
  const headless = measured ? text.match(lexicon.headlessMeasurement) : null;
  if (headless && Number.isFinite(Number(headless[2]))) {
    return { expression: { kind: "measurement-complement", operation: canonicalOperator(headless[1], lexicon),
      value: Number(headless[2]), ...(headless[3] ? { unit: headless[3] } : {}), text } };
  }
  const numeric = measured ? text.match(lexicon.measurement) : null;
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
    ? { kind: "state", name: state.replace(/\s+/gu, " ").toLowerCase(), expected: true, text }
    : { kind: "text", text };
  return { expression: { kind: "predicate", value: predicate },
    ...(predicate.kind === "state" && BARE_IF_STATES.has(predicate.name) ? { licensesBareIf: true as const } : {}) };
}

/** Recognize a predicate negator, not the beginning of a comparison idiom.
 * @param source One predicate atom before Boolean coordination.
 */
export function conditionNegationPrefixLength(source: string, lexicon = medicationConditionLexicalFeatures()): number | undefined {
  if (admitsMeasurement(source, lexicon) && lexicon.headlessMeasurement.test(source)) return undefined;
  const negator = lexicon.negationPrefix.exec(source);
  return negator && negator[0].length < source.length ? negator[0].length : undefined;
}

export interface ConditionSourceLexeme {
  start: number;
  end: number;
  operator?: "all" | "any";
}

/** Lexicalize Boolean connective surfaces without assigning a tree or scope. */
export function conditionSourceLexemes(source: string, start: number, end: number, lexicon = medicationConditionLexicalFeatures()): ConditionSourceLexeme[] {
  const result: ConditionSourceLexeme[] = [];
  const text = source.slice(start, end);
  const flags = lexicon.connectors.flags;
  const connectors = new RegExp(lexicon.connectors.source, flags.includes("g") ? flags : flags + "g");
  let cursor = 0;
  const appendAtom = (from: number, to: number) => {
    while (from < to && /\s/u.test(text[from])) from++;
    while (to > from && /\s/u.test(text[to - 1])) to--;
    if (to > from) result.push({ start: start + from, end: start + to });
  };
  // Only a candidate connective can be internal to a comparison. Retain
  // the first match and its cursor for the same left-to-right scan.
  let match = connectors.exec(text);
  if (!match) {
    appendAtom(0, text.length);
    return result;
  }
  // Provider classifiers describe each connector independently. A local copy
  // keeps global/sticky cursor state out of the registered lexical facts.
  const disjunction = lexicon.disjunction.global || lexicon.disjunction.sticky
    ? new RegExp(lexicon.disjunction.source, lexicon.disjunction.flags) : lexicon.disjunction;
  const operatorPattern = lexicon.comparisonOperator;
  const comparisonSpans: Array<{ start: number; end: number }> = [];
  if (operatorPattern) {
    const operators = new RegExp(operatorPattern.source,
      operatorPattern.flags.includes("g") ? operatorPattern.flags : operatorPattern.flags + "g");
    for (let operator = operators.exec(text); operator && operator[0].length; operator = operators.exec(text)) {
      comparisonSpans.push({ start: operator.index, end: operator.index + operator[0].length });
    }
  }
  nextConnector: for (; match; match = connectors.exec(text)) {
    // A connective inside one registered comparison remains part of that lexeme.
    for (const span of comparisonSpans) {
      if (match.index >= span.start && match.index + match[0].length <= span.end) continue nextConnector;
    }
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
        const key = registeredMeasurementName(condition.name);
        if (key === undefined) return undefined;
        if (key !== condition.name) value = observed[key];
        const aliases = MEASUREMENT_OBSERVATION_ALIASES.get(key);
        if (value === undefined && aliases) for (const alias of aliases) {
          if (alias === condition.name) continue;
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

/** A registered phrase that is nothing but this comparison. A leading
 * comparison with posture or timing wording is not complete. */
export function isCompleteMeasurementComparison(
  text: string, measurement: Extract<MedicationCondition, { kind: "measurement" }>,
  lexicon = medicationConditionLexicalFeatures()
): boolean {
  const complete = lexicon.measurement.exec(text);
  if (complete?.index !== 0 || complete[0].length !== text.length) return false;
  const expression = medicationConditionAtomLexeme(text, lexicon).expression;
  if (expression?.kind !== "predicate" || expression.value.kind !== "measurement") return false;
  const value = expression.value;
  return isMeasurementName(value.name, measurement.name) && value.operation === measurement.operation &&
    value.value === measurement.value && measurementUnitIdentity(value.unit) === measurementUnitIdentity(measurement.unit);
}

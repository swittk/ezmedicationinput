import { methodMannerConcepts } from "./advice-coding";
import { CompactSurfaceTrie, DeclaredSurfacePostings, type DeclaredSurfaceRow } from "./declared-surface-postings";
import type { LexToken } from "./lexer/token-types";
import source from "./instruction-action-terminology.json";
import { cloneLocaleAliases, flattenLocaleAliases, localizedConfig } from "./localization";
import { shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { codingSystemWithSnomedDefault } from "./snomed";
import { isMedicationDosageFormConcept } from "./instruction-concept-terminology";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceRelation,
  AdviceFrame,
  CanonicalMethodExpr,
  FhirCoding,
  FhirPeriodUnit,
  FhirR6Coding,
  MedicationInstructionActionDefinition,
  MedicationInstructionActionInput,
  ParseOptions
} from "./types";

export const ACTION_WORD_SEPARATORS=Object.freeze(["{","}"]);
const actionWordSeparators=new RegExp("[\\s"+ACTION_WORD_SEPARATORS.join("")+"]+","g");

export const MEDICATION_INSTRUCTION_ACTION_SYSTEM = source.system;

export function definitionCanRepresentPrimaryAdministration(
  definition: MedicationInstructionActionDefinition | undefined
): boolean {
  return Boolean(definition && (!definition.procedural || definition.primaryAdministrationHead));
}

/** A test definition without an administration port can own procedure
 * arguments. A scalar dose must still be excluded by the selected sign. */
export function isUndosedTestProcedure(definition: MedicationInstructionActionDefinition | undefined): boolean {
  return !!definition?.procedural && definition.semanticClass === "test" && definition.definesDose !== true &&
    !definition.primaryAdministrationHead && !definition.administrationMethod;
}

/** An open cadence needs the caller's affirmative non-dosing declaration. */
export function isExplicitlyUndosedTest(definition: MedicationInstructionActionDefinition | undefined): boolean {
  return definition?.definesDose === false && isUndosedTestProcedure(definition);
}

/** A provider-owned Object or a purely procedural action cannot
 * receive a medication Amount through Repeat ellipsis. */
export function acceptsElidedRepeatDose(definition: MedicationInstructionActionDefinition | undefined): boolean {
  return definition?.acceptsAmount !== false && definition?.definesDose !== false &&
    !definition?.argumentParserConfig?.directObjectRole && !definition?.argumentParserConfig?.directObjectCategory;
}

/** A registered Repeat operation on an administration head licenses an
 * additional use when the grammar supplies a compatible antecedent. */
export function isRepeatedAdministrationAction(
  definition: MedicationInstructionActionDefinition | undefined
): boolean {
  return Boolean(definition?.primaryAdministrationHead && definition.semanticComponents?.some(component =>
    component.role === "operation" && component.coding.system === "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl" &&
      component.coding.code === "C47886"));
}

/** Lexical candidate capability only. The selected HPSG target/argument must
 * still prove medication withholding; a physical object or ordinary drinking
 * warning cannot become a clinical guard from this preliminary head test. */
export function isMedicationWithholdingHeadCandidate(
  definition: MedicationInstructionActionDefinition | undefined, negated: boolean
): boolean {
  return Boolean(definition && (definition.argumentParserConfig?.medicationConditionEffect ||
    negated && (definition.primaryAdministrationHead || definition.definesDose && definition.administrationMethod)));
}

function selectedMedicationWithholdingNominal(args: readonly AdviceArgument[]): boolean | undefined {
  let medication = false;
  for (const argument of args) {
    if (!argument.relation && argument.role === AdviceArgumentRole.Amount && argument.quantity &&
        isMedicationDosageFormConcept(argument.conceptId)) medication = true;
    if (argument.relation || argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme)
      continue;
    if (argument.conceptId === "medication-dose" || argument.conceptId === "product" ||
        isMedicationDosageFormConcept(argument.conceptId)) medication = true;
    else if (argument.conceptId) return false;
  }
  return medication || undefined;
}

/** A condition-capable physical retention head may instead select
 * a brief local maneuver. The duration must not override a selected
 * medication target. With other arguments, only the selected directional
 * anatomical Site proves retention there. An Object may be part of an
 * existing procedure sequence without qualifying that maneuver here. */
export function briefPhysicalRetentionDuration(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[]
): AdviceArgument | undefined {
  if (definition.semanticClass !== "retain" || definition.argumentParser !== "object-duration" ||
      definition.argumentParserConfig?.medicationConditionEffect !== "withhold") return;
  const nominal = selectedMedicationWithholdingNominal(args);
  if (nominal) return;
  const duration = args.find(argument => argument.role === AdviceArgumentRole.Duration);
  if (!duration || args.some(argument => argument !== duration &&
      argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Site &&
      argument.role !== AdviceArgumentRole.Material && argument.role !== AdviceArgumentRole.Substance) ||
      args.length > 1 && !args.some(argument => argument.role === AdviceArgumentRole.Site &&
        argument.span && argument.relation && (argument.conceptId || argument.coding?.code))) return;
  const quantity = duration.quantity;
  if (duration.role === AdviceArgumentRole.Duration && duration.span &&
      (!duration.relation || duration.relation === AdviceRelation.For) && quantity?.unit === FhirPeriodUnit.Second &&
      typeof quantity.value === "number" && quantity.value > 0 && !quantity.range && !quantity.comparator) return duration;
}

/** The selected nominal owns the medication/physical distinction. Unknown
 * qualifiers still require the condition grammar's source proof; a complete
 * physical noun cannot become a dose merely because its name is also a unit. */
export function medicationInstructionActionTypedWithholdingTarget(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[],
  prohibitedAdministration = false
): boolean | undefined {
  const effect = prohibitedAdministration ? "withhold" : definition.argumentParserConfig?.medicationConditionEffect;
  if (!effect || !prohibitedAdministration && briefPhysicalRetentionDuration(definition, args)) return false;
  const nominal = selectedMedicationWithholdingNominal(args);
  if (nominal !== undefined) return nominal;
  // A selected medication Amount without an explicit food, beverage or other
  // nominal is the administered dose. Keep this proof shared with negated
  // administration coordination; unresolved nominals still need HPSG proof.
  // An explicit medication-withholding head selects a measured dose
  // even when its unit is a classifier rather than a dosage-form noun.
  // A physical retention head still needs its own medication nominal.
  const measuredRestriction = definition.semanticClass === "withhold-administration" &&
    args.every(argument => argument.role === AdviceArgumentRole.Time ||
      argument.role === AdviceArgumentRole.Duration ||
      argument.role === AdviceArgumentRole.Amount && !argument.relation &&
        !!argument.quantity?.value && !!argument.quantity.unit);
  if ((prohibitedAdministration || measuredRestriction) && args.some(argument =>
      argument.role === AdviceArgumentRole.Amount && argument.quantity) &&
      !args.some(argument => !argument.relation &&
        (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
          argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material))) return true;
  return undefined;
}

/** Refine an output-owned selected frame only after its medication target is
 * proved. Stock HOLD has a physical default; custom definitions keep their
 * supplied meaning and wording. Conditional ellipsis is proved by HPSG. */
export function refineMedicationInstructionWithholdingSense(
  frame: AdviceFrame, definition: MedicationInstructionActionDefinition | undefined
): void {
  if (definition?.semanticClass !== "retain" ||
      definition !== getMedicationInstructionAction(definition.code) ||
      frame.predicate.semanticClass === "withhold-administration") return;
  const sense = getMedicationInstructionAction("withhold-administration");
  if (!sense) return;
  frame.predicate.semanticClass = sense.semanticClass;
  frame.predicate.i18n = sense.i18n ? { ...sense.i18n } : undefined;
  frame.predicate.semanticComponents = medicationInstructionActionSemanticComponentsForArgs(sense, frame.args);
}

export interface MedicationInstructionActionCodeSystem {
  resourceType: "CodeSystem";
  url: string;
  name: string;
  title: string;
  status: "active";
  experimental: boolean;
  caseSensitive: boolean;
  content: "complete";
  concept: Array<{
    code: string;
    display: string;
    designation?: Array<{ language: string; value: string }>;
  }>;
}

type ActionSource = MedicationInstructionActionDefinition;

const DEFAULT_ACTIONS = (source.actions as ActionSource[]).map(normalizeDefinition);
const DEFAULT_BY_CODE = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_BY_ALIAS = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_SEPARABLE_BY_LEAD = new Map<string, Map<string, MedicationInstructionActionDefinition>>();
const DEFAULT_SEQUENCE_BY_ALIAS = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_SPAN_BY_LEAD = new Map<string, number>();
const DEFAULT_BY_METHOD = new Map<string, Map<string, MedicationInstructionActionDefinition>>();

/** Wording of the matched stock head, independent of the administration route.
 * A caller-defined action with the same code keeps its own selected wording. */
export function bareProhibitionWording(
  definition: MedicationInstructionActionDefinition, alias: string, args: readonly AdviceArgument[]
): Record<string, string> | undefined {
  if (DEFAULT_BY_CODE.get(definition.code) !== definition) return undefined;
  for (const entry of source.bareProhibitions) {
    if (entry.action !== definition.code || entry.aliases.indexOf(alias) < 0) continue;
    if (args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
        arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Amount || arg.quantity))
      return undefined;
    if (!entry.complement || args.some(arg => arg.role === entry.complement)) return entry.i18n;
  }
  return undefined;
}

function sameMethodCoding(left: FhirR6Coding | undefined, right: FhirR6Coding): boolean {
  const system = left && codingSystemWithSnomedDefault(left);
  return Boolean(left?.code && left.code === right.code && system !== undefined &&
    system === codingSystemWithSnomedDefault(right));
}

/** A shared generic method chooses its canonical action, not a specialized
 * action that merely uses that method (Apply rather than Reapply, for example).
 * Ranking runs only while the existing default vocabulary index is built. */
function methodActionRank(definition: MedicationInstructionActionDefinition, coding: FhirCoding): number {
  const exactName = definition.administrationMethod?.display?.toLowerCase() === definition.display.toLowerCase();
  const ownCoding = sameMethodCoding(definition.coding, coding) ||
    definition.externalCodings?.some(value => sameMethodCoding(value, coding));
  return (exactName ? 2 : 0) + (ownCoding ? 1 : 0);
}

function indexMethodCoding(coding: FhirCoding | undefined, definition: MedicationInstructionActionDefinition): void {
  if (!coding?.code) return;
  const system = codingSystemWithSnomedDefault(coding);
  if (system === undefined) return;
  let byCode = DEFAULT_BY_METHOD.get(system);
  if (!byCode) DEFAULT_BY_METHOD.set(system, (byCode = new Map()));
  const current = byCode.get(coding.code);
  if (!current || methodActionRank(definition, coding) > methodActionRank(current, coding))
    byCode.set(coding.code, definition);
}

let defaultActionSurfaceLength = 0;

// Phrase candidates have canonical, spaced source and contiguous source
// spellings. Index the first word of the two spaced forms at declaration
// time. A sequence alias contributes reach but never a bare imperative.
function indexActionWords(term: string): void {
  const words = term.split(" ");
  if ((DEFAULT_SPAN_BY_LEAD.get(words[0]) ?? 0) < words.length) DEFAULT_SPAN_BY_LEAD.set(words[0], words.length);
}

for (const definition of DEFAULT_ACTIONS) {
  for (const alias of definition.sequenceAliases ?? []) {
    const term = normalizeActionSurface(alias);
    if (!DEFAULT_SEQUENCE_BY_ALIAS.has(term)) DEFAULT_SEQUENCE_BY_ALIAS.set(term, definition);
    indexActionWords(term);
  }
  DEFAULT_BY_CODE.set(definition.code, definition);
  for (const alias of definition.separableAliases ?? []) {
    const lead = normalizeActionSurface(alias.lead);
    const particle = normalizeActionSurface(alias.particle);
    let particles = DEFAULT_SEPARABLE_BY_LEAD.get(lead);
    if (!particles) DEFAULT_SEPARABLE_BY_LEAD.set(lead, (particles = new Map()));
    if (!particles.has(particle)) particles.set(particle, definition);
  }
  if (definition.administrationMethod) {
    indexMethodCoding(definition.administrationMethod, definition);
    indexMethodCoding(definition.coding, definition);
    for (const coding of definition.externalCodings ?? []) indexMethodCoding(coding, definition);
  }
  const aliases = [
    definition.code, definition.display, ...(definition.aliases ?? []),
    ...flattenLocaleAliases(definition.localeAliases)
  ];
  for (const alias of aliases) {
    const normalized = normalizeActionSurface(alias);
    defaultActionSurfaceLength = Math.max(defaultActionSurfaceLength, normalized.length);
    if (normalized && !DEFAULT_BY_ALIAS.has(normalized)) {
      DEFAULT_BY_ALIAS.set(normalized, definition);
      indexActionWords(normalized);
    }
  }
}

type CustomActionMap = NonNullable<ParseOptions["instructionActionMap"]>;
type ActionRow = DeclaredSurfaceRow<MedicationInstructionActionInput>;
interface CustomMethodPostings { explicit?: ActionRow[]; external?: ActionRow[] }
const customActionPostings = new WeakMap<CustomActionMap, {
  ordinary: DeclaredSurfacePostings<MedicationInstructionActionInput>;
  sequence: Map<string, ActionRow>;
  exactCodes: Map<string, ActionRow>;
  normalizedCodes: Map<string, ActionRow>;
  compact: CompactSurfaceTrie;
  methods: Map<string, Map<string, CustomMethodPostings>>;
  maxHeadLength: number;
}>();

/** Index only declared lexical incidence on an immutable dictionary.
 * Match order and the selected definition are resolved afresh per call. */
function actionPostings(map: CustomActionMap) {
  const compiled = customActionPostings.get(map);
  if (compiled) return compiled;
  const ordinary = new DeclaredSurfacePostings<MedicationInstructionActionInput>();
  const compact = new CompactSurfaceTrie();
  const sequence = new Map<string, ActionRow>();
  const exactCodes = new Map<string, ActionRow>(), normalizedCodes = new Map<string, ActionRow>();
  const methods = new Map<string, Map<string, CustomMethodPostings>>();
  const indexMethod = (coding: FhirCoding | undefined, row: ActionRow, field: keyof CustomMethodPostings) => {
    if (!coding?.code) return;
    const system = codingSystemWithSnomedDefault(coding);
    if (system === undefined) return;
    let codes = methods.get(system);
    if (!codes) methods.set(system, codes = new Map());
    let candidates = codes.get(coding.code);
    if (!candidates) codes.set(coding.code, candidates = {});
    const group = candidates[field] ??= [];
    if (group[group.length - 1] !== row) group.push(row);
  };
  let maxHeadLength = 0;
  const add = (value: string, row?: ActionRow, methodHead = true) => {
    const term = normalizeActionSurface(value);
    ordinary.add(term, row);
    compact.add(term);
    if (methodHead && term.length > maxHeadLength) maxHeadLength = term.length;
    return term;
  };
  let ordinal = 0;
  for (const surface of Object.keys(map)) {
    const input = map[surface], row = { surface, input, ordinal: ordinal++ };
    const head = add(surface, row);
    for (const alias of input.aliases ?? []) add(alias, row);
    for (const alias of flattenLocaleAliases(input.localeAliases)) add(alias, row);
    for (const alias of input.sequenceAliases ?? []) {
      const term = add(alias, undefined, false);
      if (!sequence.has(term)) sequence.set(term, row);
    }
    if (input.code) add(input.code);
    const code = input.code?.trim() || head.replace(/\s+/g, "-");
    if (!exactCodes.has(code)) exactCodes.set(code, row);
    const normalized = normalizeActionSurface(code);
    if (!normalizedCodes.has(normalized)) normalizedCodes.set(normalized, row);
    indexMethod(input.administrationMethod, row, "explicit");
    indexMethod(input.coding, row, "explicit");
    for (const coding of input.externalCodings ?? []) indexMethod(coding, row, "external");
  }
  const index = { ordinary, sequence, exactCodes, normalizedCodes, compact, methods, maxHeadLength };
  customActionPostings.set(map, index);
  return index;
}

/** Bound phrase matching by the declared lexicon without widening unrelated scans. */
export function medicationInstructionActionSpanLimit(
  lead: string, options?: ParseOptions, tokens?: readonly LexToken[], start = 0
): number {
  let limit = Math.max(4, DEFAULT_SPAN_BY_LEAD.get(lead) ?? 0);
  const map = options?.instructionActionMap;
  if (!map) return limit;
  const { ordinary, compact } = actionPostings(map);
  const original = tokens?.[start] && normalizeActionSurface(tokens[start].original);
  limit = Math.max(limit, ordinary.maxLead.get(lead) ?? 0, original ? ordinary.maxLead.get(original) ?? 0 : 0);
  if (!tokens || !original || start + limit >= tokens.length) return limit;
  let cursor = compact.step(original);
  for (let i = start + 1; cursor && i < tokens.length; i++) {
    if (tokens[i - 1].sourceEnd !== tokens[i].sourceStart) break;
    cursor = cursor.step(tokens[i].original.toLowerCase());
    if (cursor?.terminal && i + 1 - start > limit) limit = i + 1 - start;
  }
  return limit;
}

/** Intersect the declared search span with what the actual lexer tokens
 * can spell. The authored compact spelling ends at the first source gap.
 * A canonical or spaced candidate needs a declared first word and consumes
 * at least one word per token. Keep the full range for a collapsed word. */
export function actionPhraseSpan(
  lead: string, options: ParseOptions | undefined, tokens: readonly LexToken[], start: number, end: number
): number {
  const limit = Math.min(medicationInstructionActionSpanLimit(lead, options, tokens, start), Math.min(end, tokens.length) - start);
  if (limit < 1 || !tokens[start]) return 0;
  const source = tokens[start].original;
  if (!lead || !source || /[{}\s]/.test(lead) || /[{}\s]/.test(source)) return limit;
  const first = lead.toLowerCase(), authored = source === lead ? first : source.toLowerCase();
  let words = DEFAULT_SPAN_BY_LEAD.get(first) ?? 0;
  if (authored !== first) words = Math.max(words, DEFAULT_SPAN_BY_LEAD.get(authored) ?? 0);
  if (options?.instructionActionMap) {
    const custom = actionPostings(options.instructionActionMap).ordinary.maxLead;
    words = Math.max(words, custom.get(first) ?? 0, custom.get(authored) ?? 0);
  }
  if (words >= limit) return limit;
  let contiguous = 1;
  while (contiguous < limit && tokens[start + contiguous - 1].sourceEnd === tokens[start + contiguous].sourceStart)
    contiguous++;
  if (!words) return contiguous > 1 ? contiguous : 0;
  // A longer spelling would need all of the first words + 1 tokens.
  // Braces, spaces and stripped stops can leave a token with no word.
  for (let i = 1; i <= words; i++) {
    const token = tokens[start + i];
    if (/^[{}\s]*$/.test(token.original) || /^[.{}\s]*$/.test(token.canonical ?? token.lower)) return limit;
  }
  return Math.max(words, contiguous);
}

export function normalizeActionSurface(value: string): string {
  return value
    .toLowerCase()
    .replace(actionWordSeparators, " ")
    .trim();
}

/** These declared aliases denote an activity without licensing its imperative. */
export function isMedicationInstructionActivityOnlyAlias(
  definition: MedicationInstructionActionDefinition,
  surface: string
): boolean {
  if (!definition.activityAliases?.length) return false;
  const alias = normalizeActionSurface(surface);
  return definition.activityAliases.indexOf(alias) >= 0 &&
    (definition.dualUseActivityAliases?.indexOf(alias) ?? -1) < 0;
}

function cloneCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  if (!coding) return undefined;
  const source = coding as FhirCoding & Record<string, unknown>;
  const result: FhirCoding & Record<string, unknown> = {}, fields: Record<string, unknown> = result;
  for (const key in source) {
    const value = source[key];
    switch (key) {
      case "extension": break;
      case "_system": case "_version": case "_code": case "_display": case "_userSelected": case "i18n":
        fields[key] = value ? { ...(value as object) } : value;
        break;
      default: result[key] = value; break;
    }
  }
  const extensions = coding.extension;
  if (extensions !== undefined) result.extension = extensions.map(extension => ({ ...extension }));
  return result;
}

/** Preserve coded constituents separately from equivalent whole-action codings. */
export function cloneMedicationInstructionActionSemanticComponents(
  components: MedicationInstructionActionDefinition["semanticComponents"]
): MedicationInstructionActionDefinition["semanticComponents"] {
  return components?.map(part => ({ ...part, coding: cloneCoding(part.coding)! }));
}

export function cloneMedicationInstructionActionRealizerConfig(
  config: MedicationInstructionActionDefinition["realizerConfig"]
): MedicationInstructionActionDefinition["realizerConfig"] {
  if (!config) return undefined;
  const locales: NonNullable<MedicationInstructionActionDefinition["realizerConfig"]>["locales"] = {};
  for (const locale of Object.keys(config.locales ?? {})) {
    const value = config.locales?.[locale];
    if (!value) continue;
    locales![locale] = {
      ...value,
      suppressActivityConcepts: value.suppressActivityConcepts ? [...value.suppressActivityConcepts] : undefined,
      suppressSiteConcepts: value.suppressSiteConcepts ? [...value.suppressSiteConcepts] : undefined,
      routePhrases: value.routePhrases ? { ...value.routePhrases } : undefined
    };
  }
  return { locales: Object.keys(locales ?? {}).length ? locales : undefined };
}

export function medicationInstructionActionLocaleRealizerConfig(
  config: MedicationInstructionActionDefinition["realizerConfig"],
  locale: string
) {
  return localizedConfig(config?.locales, locale);
}

function cloneContextualCodings(
  rules: MedicationInstructionActionDefinition["contextualCodings"]
): MedicationInstructionActionDefinition["contextualCodings"] {
  return rules?.map((rule) => ({
    whenArgument: { ...rule.whenArgument },
    coding: cloneCoding(rule.coding)!
  }));
}

function cloneContextualSemanticComponents(
  rules: MedicationInstructionActionDefinition["contextualSemanticComponents"]
): MedicationInstructionActionDefinition["contextualSemanticComponents"] {
  return rules?.map(rule => ({
    whenArgument: { ...rule.whenArgument },
    component: { ...rule.component, coding: cloneCoding(rule.component.coding)! }
  }));
}

/** Shared typed-argument matcher for both equivalent context codings and
 * independent standards-coded constituents. No new language interpretation. */
export function matchesMedicationInstructionActionContextArgument(
  expected: NonNullable<MedicationInstructionActionDefinition["contextualCodings"]>[number]["whenArgument"],
  args: readonly AdviceArgument[]
): boolean {
  return args.some(arg =>
    (expected.role === undefined || arg.role === expected.role) &&
    (expected.conceptId === undefined || arg.conceptId === expected.conceptId) &&
    (expected.codingCode === undefined || arg.coding?.code === expected.codingCode) &&
    (expected.normalized === undefined || arg.normalized === expected.normalized)
  );
}

/** Resolve exact whole-action mappings licensed by typed argument semantics.
 * Shared by the primary HPSG graph and optional semantic-resolver graph. */
export function medicationInstructionActionContextualCodings(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[]
): FhirCoding[] {
  const codings: FhirCoding[] = [];
  for (const rule of definition.contextualCodings ?? []) {
    if (!matchesMedicationInstructionActionContextArgument(rule.whenArgument, args) ||
        codings.some(coding =>
          coding.code === rule.coding.code && coding.system === rule.coding.system)) continue;
    codings.push(cloneCoding(rule.coding)!);
  }
  return codings;
}

/** Combine only constituents justified by this action's actual typed arguments.
 * Do not place fragment/finding/qualifier codes in whole-predicate Codings. */
export function medicationInstructionActionSemanticComponentsForArgs(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[]
): MedicationInstructionActionDefinition["semanticComponents"] {
  const fixed = cloneMedicationInstructionActionSemanticComponents(definition.semanticComponents);
  if (!definition.contextualSemanticComponents?.length) return fixed;
  const combined = fixed ?? [];
  for (const rule of definition.contextualSemanticComponents) {
    if (!matchesMedicationInstructionActionContextArgument(rule.whenArgument, args)) continue;
    if (combined.some(part => part.role === rule.component.role &&
      part.coding.system === rule.component.coding.system &&
      part.coding.code === rule.component.coding.code)) continue;
    combined.push({
      ...rule.component, coding: cloneCoding(rule.component.coding)!
    });
  }
  return combined.length ? combined : undefined;
}

function cloneContinuationLicenses(
  rules: MedicationInstructionActionDefinition["continuationLicenses"]
): MedicationInstructionActionDefinition["continuationLicenses"] {
  return rules?.map((rule) => ({
    ...rule,
    previousConcepts: rule.previousConcepts ? [...rule.previousConcepts] : undefined,
    previousKinds: rule.previousKinds ? [...rule.previousKinds] : undefined,
    nextConcepts: rule.nextConcepts ? [...rule.nextConcepts] : undefined
  }));
}

/** The selected action owns occurrence duration; a unit restriction never grants a new introducer. */
export function licensesAdministrationDuration(
  definition: Pick<MedicationInstructionActionDefinition,
    "administrationDurationIntroducers" | "administrationDurationUnitsByIntroducer"> | undefined,
  introducer: string,
  unit?: FhirPeriodUnit
): boolean {
  if (!definition?.administrationDurationIntroducers ||
      definition.administrationDurationIntroducers.indexOf(introducer) < 0) return false;
  const units = definition.administrationDurationUnitsByIntroducer?.[introducer];
  return !units || unit !== undefined && units.indexOf(unit) >= 0;
}

function cloneObjectLicenses(licenses: Record<string, readonly string[]> | undefined): Record<string, readonly string[]> | undefined {
  if (!licenses) return undefined;
  const result: Record<string, readonly string[]> = Object.create(null);
  for (const alias of Object.keys(licenses)) result[normalizeActionSurface(alias)] = licenses[alias].slice();
  return result;
}

function normalizeDefinition(sourceDefinition: ActionSource): MedicationInstructionActionDefinition {
  return {
    code: sourceDefinition.code,
    semanticClass: sourceDefinition.semanticClass,
    display: sourceDefinition.display,
    i18n: sourceDefinition.i18n ? { ...sourceDefinition.i18n } : undefined,
    roundtripI18n: sourceDefinition.roundtripI18n ? { ...sourceDefinition.roundtripI18n } : undefined,
    aliases: sourceDefinition.aliases ? [...sourceDefinition.aliases] : undefined,
    ...(sourceDefinition.activityI18n ? { activityI18n: { ...sourceDefinition.activityI18n } } : {}),
    activityAliases: sourceDefinition.activityAliases?.map(normalizeActionSurface),
    dualUseActivityAliases: sourceDefinition.dualUseActivityAliases?.map(normalizeActionSurface),
    directiveOnlyAliases: sourceDefinition.directiveOnlyAliases ? [...sourceDefinition.directiveOnlyAliases] : undefined,
    objectLicensedAliases: cloneObjectLicenses(sourceDefinition.objectLicensedAliases),
    sequenceAliases: sourceDefinition.sequenceAliases ? [...sourceDefinition.sequenceAliases] : undefined,
    localeAliases: cloneLocaleAliases(sourceDefinition.localeAliases),
    separableAliases: sourceDefinition.separableAliases?.map((alias) => ({ ...alias })),
    procedural: sourceDefinition.procedural,
    adviceClauseHead: sourceDefinition.adviceClauseHead,
    defaultForce: sourceDefinition.defaultForce,
    argumentParser: sourceDefinition.argumentParser,
    realizer: sourceDefinition.realizer,
    argumentParserConfig: sourceDefinition.argumentParserConfig ? {
      ...sourceDefinition.argumentParserConfig,
      primaryConcepts: sourceDefinition.argumentParserConfig.primaryConcepts ? [...sourceDefinition.argumentParserConfig.primaryConcepts] : undefined,
      secondaryConcepts: sourceDefinition.argumentParserConfig.secondaryConcepts ? [...sourceDefinition.argumentParserConfig.secondaryConcepts] : undefined
    } : undefined,
    realizerConfig: cloneMedicationInstructionActionRealizerConfig(sourceDefinition.realizerConfig),
    methodBoundMannerConcepts: methodMannerConcepts(sourceDefinition.semanticClass, sourceDefinition.methodBoundMannerConcepts),
    continuationLicenses: cloneContinuationLicenses(sourceDefinition.continuationLicenses),
    continuationAfterRelations: sourceDefinition.continuationAfterRelations ? [...sourceDefinition.continuationAfterRelations] : undefined,
    administrationDurationIntroducers: sourceDefinition.administrationDurationIntroducers ? [...sourceDefinition.administrationDurationIntroducers] : undefined,
    administrationDurationUnitsByIntroducer: sourceDefinition.administrationDurationUnitsByIntroducer,
    preferredRelationSemanticClasses: sourceDefinition.preferredRelationSemanticClasses ? [...sourceDefinition.preferredRelationSemanticClasses] : undefined,
    contextualCodings: cloneContextualCodings(sourceDefinition.contextualCodings),
    contextualSemanticComponents: cloneContextualSemanticComponents(sourceDefinition.contextualSemanticComponents),
    administrationMethod: cloneCoding(sourceDefinition.administrationMethod),
    verbRouteHint: sourceDefinition.verbRouteHint,
    methodRouteOverride: sourceDefinition.methodRouteOverride,
    suppressMethodRouteHint: sourceDefinition.suppressMethodRouteHint,
    applicationVerb: sourceDefinition.applicationVerb,
    defaultGroupedDoseAllocation: sourceDefinition.defaultGroupedDoseAllocation,
    primaryAdministrationHead: sourceDefinition.primaryAdministrationHead,
    ...(sourceDefinition.materialModifier ? { materialModifier: true } : {}),
    supportVerb: sourceDefinition.supportVerb,
    safetyScopeTarget: sourceDefinition.safetyScopeTarget,
    acceptsAmount: sourceDefinition.acceptsAmount,
    definesDose: sourceDefinition.definesDose,
    coding: cloneCoding(sourceDefinition.coding),
    externalCodings: sourceDefinition.externalCodings?.map((coding) => cloneCoding(coding)!),
    semanticComponents: cloneMedicationInstructionActionSemanticComponents(sourceDefinition.semanticComponents)
  };
}

function normalizeCustomDefinition(
  surface: string,
  input: MedicationInstructionActionInput
): MedicationInstructionActionDefinition {
  const normalizedSurface = normalizeActionSurface(surface);
  const code = input.code?.trim() || normalizedSurface.replace(/\s+/g, "-");
  return {
    code,
    semanticClass: input.semanticClass?.trim() || "procedure",
    display: input.display?.trim() || surface.trim() || code,
    i18n: input.i18n ? { ...input.i18n } : undefined,
    roundtripI18n: input.roundtripI18n ? { ...input.roundtripI18n } : undefined,
    aliases: Array.from(new Set([surface, ...(input.aliases ?? [])])),
    ...(input.activityI18n ? { activityI18n: { ...input.activityI18n } } : {}),
    activityAliases: input.activityAliases?.map(normalizeActionSurface),
    dualUseActivityAliases: input.dualUseActivityAliases?.map(normalizeActionSurface),
    directiveOnlyAliases: input.directiveOnlyAliases ? [...input.directiveOnlyAliases] : undefined,
    objectLicensedAliases: cloneObjectLicenses(input.objectLicensedAliases),
    sequenceAliases: input.sequenceAliases ? [...input.sequenceAliases] : undefined,
    localeAliases: cloneLocaleAliases(input.localeAliases),
    separableAliases: input.separableAliases?.map((alias) => ({ ...alias })),
    procedural: input.procedural ?? true,
    adviceClauseHead: input.adviceClauseHead,
    defaultForce: input.defaultForce,
    argumentParser: input.argumentParser,
    realizer: input.realizer,
    argumentParserConfig: input.argumentParserConfig ? {
      ...input.argumentParserConfig,
      primaryConcepts: input.argumentParserConfig.primaryConcepts ? [...input.argumentParserConfig.primaryConcepts] : undefined,
      secondaryConcepts: input.argumentParserConfig.secondaryConcepts ? [...input.argumentParserConfig.secondaryConcepts] : undefined
    } : undefined,
    realizerConfig: cloneMedicationInstructionActionRealizerConfig(input.realizerConfig),
    methodBoundMannerConcepts: input.methodBoundMannerConcepts?.slice() ?? methodMannerConcepts(input.semanticClass),
    continuationLicenses: cloneContinuationLicenses(input.continuationLicenses),
    continuationAfterRelations: input.continuationAfterRelations ? [...input.continuationAfterRelations] : undefined,
    administrationDurationIntroducers: input.administrationDurationIntroducers ? [...input.administrationDurationIntroducers] : undefined,
    administrationDurationUnitsByIntroducer: input.administrationDurationUnitsByIntroducer,
    preferredRelationSemanticClasses: input.preferredRelationSemanticClasses ? [...input.preferredRelationSemanticClasses] : undefined,
    contextualCodings: cloneContextualCodings(input.contextualCodings),
    contextualSemanticComponents: cloneContextualSemanticComponents(input.contextualSemanticComponents),
    administrationMethod: cloneCoding(input.administrationMethod),
    verbRouteHint: input.verbRouteHint,
    methodRouteOverride: input.methodRouteOverride,
    suppressMethodRouteHint: input.suppressMethodRouteHint,
    applicationVerb: input.applicationVerb,
    defaultGroupedDoseAllocation: input.defaultGroupedDoseAllocation === "total" ? "total" : undefined,
    primaryAdministrationHead: input.primaryAdministrationHead,
    ...(input.materialModifier ? { materialModifier: true } : {}),
    supportVerb: input.supportVerb,
    safetyScopeTarget: input.safetyScopeTarget,
    acceptsAmount: input.acceptsAmount,
    definesDose: input.definesDose,
    coding: cloneCoding(input.coding),
    externalCodings: input.externalCodings?.map((coding) => cloneCoding(coding)!),
    semanticComponents: cloneMedicationInstructionActionSemanticComponents(input.semanticComponents)
  };
}

// Method coding selects a specific declaration first. A different row
// can share its alias, so the first lexical posting cannot decide this tie.
function customDefinitionMatchesSurface(
  surface: string, input: MedicationInstructionActionInput, normalized: string
): boolean {
  if (normalizeActionSurface(surface) === normalized) return true;
  for (const alias of input.aliases ?? [])
    if (normalizeActionSurface(alias) === normalized) return true;
  for (const locale of Object.keys(input.localeAliases ?? {}))
    for (const alias of input.localeAliases![locale])
      if (normalizeActionSurface(alias) === normalized) return true;
  return false;
}

/** Candidate order precedes dictionary order except for the two forms
 * of a separable single head. There the first configured spelling wins,
 * with the canonical spelling first within the same declaration. */
export function resolveMedicationInstructionActionCandidates(
  surfaces: readonly string[],
  map: CustomActionMap,
  includeSequence = false,
  singleHead = false
): { surface: string; definition: MedicationInstructionActionDefinition; authoredLead?: true } | undefined {
  const { ordinary, sequence } = actionPostings(map);
  if (singleHead && !includeSequence && surfaces.length === 2) {
    const authored = normalizeActionSurface(surfaces[1]);
    if (DEFAULT_SEPARABLE_BY_LEAD.has(authored) && DEFAULT_BY_ALIAS.has(authored)) {
      const canonical = normalizeActionSurface(surfaces[0]);
      const first = ordinary.exact.get(canonical), second = ordinary.exact.get(authored);
      if (second && (!first || second.ordinal < first.ordinal) &&
          DEFAULT_BY_ALIAS.get(authored) === DEFAULT_BY_ALIAS.get(canonical)) {
        return { surface: surfaces[1], definition: normalizeCustomDefinition(second.surface, second.input), authoredLead: true };
      }
    }
  }
  for (let i = 0; i < surfaces.length; i++) {
    const surface = surfaces[i], target = normalizeActionSurface(surface);
    const alias = includeSequence && sequence.get(target);
    if (alias) return { surface, definition: normalizeCustomDefinition(alias.surface, alias.input) };
    // Candidate order precedes dictionary fallback. A configured sequence
    // wins within this candidate, never over an earlier stock candidate.
    const stock = includeSequence && resolveMedicationInstructionSequenceAction(surface);
    if (stock) return { surface, definition: stock };
    const row = ordinary.exact.get(target);
    if (row) return { surface, definition: normalizeCustomDefinition(row.surface, row.input) };
  }
  return undefined;
}

export function resolveMedicationInstructionSequenceAction(
  surface: string,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  const target = normalizeActionSurface(surface);
  const map = options?.instructionActionMap;
  const row = map && actionPostings(map).sequence.get(target);
  if (row) return normalizeCustomDefinition(row.surface, row.input);
  return DEFAULT_SEQUENCE_BY_ALIAS.get(target);
}

type CustomSeparableActionIndex = Map<string, Map<string, {
  surface: string;
  input: MedicationInstructionActionInput;
}>>;
const CUSTOM_SEPARABLE_BY_MAP = new WeakMap<
  NonNullable<ParseOptions["instructionActionMap"]>, CustomSeparableActionIndex
>();

/** Immutable dictionaries share only selected lookup facts; each resolution
 * still normalizes the selected definition and retains its existing copies. */
function customSeparableActionIndex(
  map: NonNullable<ParseOptions["instructionActionMap"]>
): CustomSeparableActionIndex {
  let index = CUSTOM_SEPARABLE_BY_MAP.get(map);
  if (index) return index;
  index = new Map();
  for (const surface of Object.keys(map)) {
    const input = map[surface];
    for (const alias of input.separableAliases ?? []) {
      const lead = normalizeActionSurface(alias.lead);
      const particle = normalizeActionSurface(alias.particle);
      let particles = index.get(lead);
      if (!particles) index.set(lead, (particles = new Map()));
      if (!particles.has(particle)) particles.set(particle, { surface, input });
    }
  }
  CUSTOM_SEPARABLE_BY_MAP.set(map, index);
  return index;
}

export function hasMedicationInstructionSeparableActionLead(
  surface: string,
  options?: ParseOptions
): boolean {
  const lead = normalizeActionSurface(surface);
  if (DEFAULT_SEPARABLE_BY_LEAD.has(lead)) return true;
  const map = options?.instructionActionMap;
  return map ? customSeparableActionIndex(map).has(lead) : false;
}

export function resolveMedicationInstructionSeparableAction(
  lead: string,
  particle: string,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  const normalizedLead = normalizeActionSurface(lead);
  const map = options?.instructionActionMap;
  const builtin = DEFAULT_SEPARABLE_BY_LEAD.get(normalizedLead);
  if (!map && !builtin) return undefined;
  const normalizedParticle = normalizeActionSurface(particle);
  if (map) {
    const selected = customSeparableActionIndex(map).get(normalizedLead)?.get(normalizedParticle);
    if (selected) return normalizeCustomDefinition(selected.surface, selected.input);
  }
  return builtin?.get(normalizedParticle);
}

export function medicationInstructionActionIsSafetyScopeTarget(
  surface: string,
  options?: ParseOptions
): boolean {
  return resolveMedicationInstructionAction(surface, options)?.safetyScopeTarget === true;
}

/* Dictionary definitions are immutable by caller contract. Lexical source
 * surfaces do not implicitly include saved predicate codes. The semantic
 * proposal boundary explicitly opts into its declared surface/code contract.
 * Explicit frame construction copies only the fields it later edits. */
export function resolveMedicationInstructionAction(
  surface: string,
  options?: ParseOptions,
  includeCode = false
): MedicationInstructionActionDefinition | undefined {
  const target = normalizeActionSurface(surface);
  const candidate = findActionCandidate(surface, target, options, includeCode);
  return candidate?.objectLicensedAliases?.[target] ? undefined : candidate;
}

/** Original exact configured lexical entries, including aliases whose
 * actual definition requires an object and must not be bypassed by a
 * canonical stock head. Does not include saved codes or sequence-only names. */
export function configuredInstructionActionSurfaces(map:CustomActionMap){
 return actionPostings(map).ordinary.exact.keys();
}

/** The exact bare lexical vocabulary, using the same built-in and configured
 * postings as direct lexical lookup. Sequence-only/object-licensed aliases
 * and saved caller codes are intentionally not independent head entries. */
export function* bareInstructionActionVocabulary(options?:ParseOptions){
  const custom=options?.instructionActionMap&&actionPostings(options.instructionActionMap).ordinary.exact;
  for(const [surface,stock] of DEFAULT_BY_ALIAS){
    const row=custom?.get(surface);
    const definition=row?normalizeCustomDefinition(row.surface,row.input):stock;
    if(!definition.objectLicensedAliases?.[surface])yield {surface,definition};
  }
  if(custom)for(const [surface,row] of custom){
    if(DEFAULT_BY_ALIAS.has(surface))continue;
    const definition=normalizeCustomDefinition(row.surface,row.input);
    if(!definition.objectLicensedAliases?.[surface])yield {surface,definition};
  }
}

/** Noun-form valence belongs to the original Action declaration. A configured
 * spelling shadows a stock reading even when the replacement is not an
 * activity. Activity-only spellings never become ordinary imperatives. */
export function* instructionActivityVocabulary(options?:ParseOptions){
  const map=options?.instructionActionMap,ordinary=map&&actionPostings(map).ordinary.exact;
  const supplied=new Set<string>();
  if(map)for(const key of Object.keys(map)){
    const d=normalizeCustomDefinition(key,map[key]);
    for(const surface of d.activityAliases??[]){
      const winner=ordinary?.get(surface);
      if(winner && winner.input!==map[key])continue;
      supplied.add(surface);yield {surface,definition:d};
    }
  }
  for(const d of DEFAULT_ACTIONS)for(const surface of d.activityAliases??[])
    if(!supplied.has(surface)&&!ordinary?.has(surface))yield {surface,definition:d};
}

/** Only the finite lexical production with the following typed nominal
 * can admit an object-licensed alias. Other lookups must not create a bare
 * Action, including the opaque instruction fallback and renderer. */
export function resolveMedicationInstructionActionCandidate(surface: string): MedicationInstructionActionDefinition | undefined {
  return DEFAULT_BY_ALIAS.get(normalizeActionSurface(surface));
}

function findActionCandidate(surface: string, target: string, options: ParseOptions | undefined,
  includeCode: boolean): MedicationInstructionActionDefinition | undefined {
  const builtin = DEFAULT_BY_ALIAS.get(target);
  const map = options?.instructionActionMap;
  if (!map) return builtin;
  const index = actionPostings(map);
  const row = index.ordinary.exact.get(target);
  if (row) return normalizeCustomDefinition(row.surface, row.input);
  if (builtin || !includeCode) return builtin;
  const code = index.exactCodes.get(surface.trim()) ?? index.normalizedCodes.get(target);
  return code && normalizeCustomDefinition(code.surface, code.input);
}

/** The package lookup accepts saved codes as well as registered surfaces.
 * Internal lexical callers retain the surface-only default above. */
export function resolveMedicationInstructionActionWithCodeFallback(
  surface: string,
  options?: ParseOptions,
  includeCode = true
): MedicationInstructionActionDefinition | undefined {
  return resolveMedicationInstructionAction(surface, options, includeCode);
}

/** Resolve a declared administration method by exact code identity. Known
 * codings own the verb even when an external edit leaves stale display text.
 * Unknown identities return undefined for the caller's existing text fallback. */
export function resolveMedicationInstructionActionByMethod(
  coding: FhirR6Coding | undefined,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  if (!coding?.code) return undefined;
  const system = codingSystemWithSnomedDefault(coding);
  if (system === undefined) return undefined;
  const custom = options?.instructionActionMap;
  const methods = custom && actionPostings(custom).methods.get(system)?.get(coding.code);
  // Explicit mappings outrank external ones, regardless of their displays.
  const candidates = methods?.explicit ?? methods?.external;
  if (candidates?.length) {
    const display = coding.display ? normalizeActionSurface(coding.display) : undefined;
    if (display) for (const { surface, input } of candidates) {
      if (input.display && normalizeActionSurface(input.display) === display ||
          customDefinitionMatchesSurface(surface, input, display)) return normalizeCustomDefinition(surface, input);
    }
    const { surface, input } = candidates[0];
    return normalizeCustomDefinition(surface, input);
  }
  return DEFAULT_BY_METHOD.get(system)?.get(coding.code);
}

/** A translated coding can precede the known method in a CodeableConcept.
 * Select its recognized identity in one pass and retain the first code as
 * the fallback for wholly unfamiliar concepts. A display-only Coding remains
 * a text fallback when no identity is supplied. The source array is untouched. */
export function selectMedicationInstructionMethodCoding<TCoding extends FhirR6Coding>(
  codings: readonly TCoding[] | undefined,
  options?: ParseOptions
): TCoding | undefined {
  if (!codings?.length) return undefined;
  if (codings.length === 1) return codings[0].code || codings[0].display ? codings[0] : undefined;
  let fallback: TCoding | undefined;
  let displayFallback: TCoding | undefined;
  let recognized: TCoding | undefined;
  for (const coding of codings) {
    if (!coding.code) {
      if (!displayFallback && coding.display) displayFallback = coding;
      continue;
    }
    if (!fallback) fallback = coding;
    const action = resolveMedicationInstructionActionByMethod(coding, options);
    if (action) {
      if (!options?.instructionActionMap || action !== getMedicationInstructionAction(action.code)) return coding;
      recognized ??= coding;
    }
  }
  return recognized ?? fallback ?? displayFallback;
}

/** An exact registered method label is compatible only with its supplied identity. */
export function matchesMedicationInstructionMethodDisplay(
  definition: MedicationInstructionActionDefinition, coding: FhirR6Coding | undefined, text: string
): boolean {
  if (!coding?.code) return false;
  const surface = normalizeActionSurface(text);
  const matches = (candidate: FhirCoding | undefined) => Boolean(candidate?.display &&
    sameMethodCoding(candidate, coding) && normalizeActionSurface(candidate.display) === surface);
  return matches(definition.administrationMethod) || matches(definition.coding) ||
    Boolean(definition.externalCodings?.some(matches));
}

/** Keep compatible authored verbs (Drink and Swallow share a method), while
 * a recognized edited code replaces an incompatible retained verb. */
export function resolveMedicationInstructionActionForMethod(
  method: (Omit<CanonicalMethodExpr, "coding"> & { coding?: FhirR6Coding }) | undefined,
  options?: ParseOptions,
  // Identity comparison may inspect a declared head without replacing its qualified label.
  includeQualifiedHead = false
): MedicationInstructionActionDefinition | undefined {
  if (!method) return undefined;
  let authored = method.text ? resolveMedicationInstructionAction(method.text, options) : undefined;
  const coding = method.coding;
  let coded: MedicationInstructionActionDefinition | undefined;
  let qualified = false;
  if (!authored && method.text?.trim() && method.text.trim() !== coding?.code) {
    coded = resolveMedicationInstructionActionByMethod(coding, options);
    if (!coded) return undefined;
    // Resolve only a declared lexical head, bounded by the existing vocabulary.
    // Compatible qualified text remains whole; unfamiliar text stays source.
    const surface = normalizeActionSurface(method.text);
    // An exact configured display is a coded label, not a qualified phrase or
    // a new parser alias. Keep its selected identity for locale realization.
    if (surface === normalizeActionSurface(coded.display) ||
        matchesMedicationInstructionMethodDisplay(coded, coding, method.text)) return coded;
    let end = surface.indexOf(" ");
    // Joined scripts use the registered locale boundary policy and the same
    // declared aliases. No language literals or second action vocabulary.
    if (shouldJoinAdjacentSourceTokens(surface, surface)) {
      const custom = options?.instructionActionMap;
      const surfaceLimit = Math.max(defaultActionSurfaceLength, custom ? actionPostings(custom).maxHeadLength : 0);
      // A suffix cannot introduce a longer lexical action than the declared
      // vocabulary. Bound prefix lookups even for arbitrarily long source text.
      const wordEnd = Math.min((end < 0 ? surface.length : end) - 1, surfaceLimit);
      for (let boundary = 1; boundary <= wordEnd; boundary++) {
        const prefix = surface.slice(0, boundary);
        const head = resolveMedicationInstructionAction(prefix, options);
        if (head && shouldJoinAdjacentSourceTokens(prefix, surface.slice(boundary))) authored = head;
      }
    }
    const limit = medicationInstructionActionSpanLimit(surface.slice(0, end < 0 ? surface.length : end), options);
    for (let count = 0; count < limit && end >= 0; count++) {
      const head = resolveMedicationInstructionAction(surface.slice(0, end), options);
      if (head) authored = head;
      end = surface.indexOf(" ", end + 1);
    }
    if (!authored) return undefined;
    qualified = true;
  }
  if (authored && (!coding?.code || sameMethodCoding(authored.administrationMethod, coding) ||
      sameMethodCoding(authored.coding, coding) ||
      authored.externalCodings?.some(value => sameMethodCoding(value, coding)) ||
      // The declared generic Administer method does not contradict a specific
      // authored administration method. Specific coded methods retain precedence.
      authored.administrationMethod && (coded ??= resolveMedicationInstructionActionByMethod(coding, options))?.code === "administer"))
    return qualified && !includeQualifiedHead ? undefined : authored;
  return coded ?? resolveMedicationInstructionActionByMethod(coding, options) ??
    (qualified && !includeQualifiedHead ? undefined : authored);
}

export function getMedicationInstructionAction(
  code: string,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  const map = options?.instructionActionMap;
  const match = map && actionPostings(map).exactCodes.get(code);
  return match ? normalizeCustomDefinition(match.surface, match.input) : DEFAULT_BY_CODE.get(code);
}

export function listMedicationInstructionActions(): MedicationInstructionActionDefinition[] {
  return DEFAULT_ACTIONS;
}

/** A CodeSystem snapshot is a public value, not mutable global schema.
 * Build it with one definition walk and one language-key walk per published
 * action; avoid filter→map and map→filter pipelines on every public call. */
export function buildMedicationInstructionActionCodeSystem(): MedicationInstructionActionCodeSystem {
  const concepts: MedicationInstructionActionCodeSystem["concept"] = [];
  for (const definition of DEFAULT_ACTIONS) {
    // A local action remains part of the published CodeSystem even when
    // extra NLM/HL7/SNOMED codings are provided for the same instruction.
    if (definition.coding?.system !== MEDICATION_INSTRUCTION_ACTION_SYSTEM &&
        (definition.coding || definition.externalCodings?.length)) continue;
    const designations: NonNullable<MedicationInstructionActionCodeSystem["concept"]>[number]["designation"] = [];
    const translations = definition.i18n;
    if (translations) for (const language in translations) {
      if (!Object.prototype.hasOwnProperty.call(translations, language)) continue;
      const value = translations[language];
      if (value) designations.push({ language, value });
    }
    concepts.push({ code: definition.code, display: definition.display, designation: designations });
  }
  return {
    resourceType: "CodeSystem",
    url: MEDICATION_INSTRUCTION_ACTION_SYSTEM,
    name: "MedicationInstructionAction",
    title: "Medication Instruction Action",
    status: "active",
    experimental: false,
    caseSensitive: true,
    content: "complete",
    concept: concepts
  };
}

export function medicationInstructionActionCoding(
  definition: MedicationInstructionActionDefinition
): FhirCoding {
  const coding = definition.coding ?? definition.externalCodings?.[0];
  return coding
    ? cloneCoding(coding)!
    : {
      system: MEDICATION_INSTRUCTION_ACTION_SYSTEM,
      code: definition.code,
      display: definition.display,
      i18n: definition.i18n ? { ...definition.i18n } : undefined
    };
}

export function medicationInstructionActionCodings(
  definition: MedicationInstructionActionDefinition
): FhirCoding[] {
  if (definition.coding) return [
    cloneCoding(definition.coding)!,
    ...(definition.externalCodings ?? []).map((coding) => cloneCoding(coding)!)
  ];
  if (definition.externalCodings?.length) {
    return definition.externalCodings.map((coding) => cloneCoding(coding)!);
  }
  return [medicationInstructionActionCoding(definition)];
}

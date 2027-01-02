import source from "./instruction-action-terminology.json";
import type { LexToken } from "./lexer/token-types";
import { cloneLocaleAliases, flattenLocaleAliases, localizedConfig } from "./localization";
import { shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { codingSystemWithSnomedDefault } from "./snomed";
import { isMedicationDosageFormConcept } from "./instruction-concept-terminology";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceFrame,
  CanonicalMethodExpr,
  FhirCoding,
  FhirPeriodUnit,
  FhirR6Coding,
  MedicationInstructionActionDefinition,
  MedicationInstructionActionInput,
  ParseOptions
} from "./types";

export const MEDICATION_INSTRUCTION_ACTION_SYSTEM = source.system;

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

/** The selected nominal owns the medication/physical distinction. Unknown
 * qualifiers still require the condition grammar's source proof; a complete
 * physical noun cannot become a dose merely because its name is also a unit. */
export function medicationInstructionActionTypedWithholdingTarget(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[],
  prohibitedAdministration = false
): boolean | undefined {
  const effect = prohibitedAdministration ? "withhold" : definition.argumentParserConfig?.medicationConditionEffect;
  if (!effect) return false;
  let medication = false;
  for (const argument of args) {
    if (argument.relation || argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme)
      continue;
    if (argument.conceptId === "medication-dose" || argument.conceptId === "product" ||
        isMedicationDosageFormConcept(argument.conceptId)) medication = true;
    else if (argument.conceptId) return false;
  }
  if (medication) return true;
  // A selected medication Amount without an explicit food, beverage or other
  // nominal is the administered dose. Keep this proof shared with negated
  // administration coordination; unresolved nominals still need HPSG proof.
  if (prohibitedAdministration && args.some(argument =>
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

type ActionSource = MedicationInstructionActionDefinition & {
  aliasI18n?: Record<string, Record<string, string>>;
  implicitObjectAliases?: string[];
  directObjects?: Record<string, Record<string, string>>;
};

// A verb can select a meaning different from the anatomical one, e.g. chewing gum.
const DIRECT_OBJECTS = new Map((source.actions as ActionSource[]).filter(row => row.directObjects)
  .map(row => [row.code, row.directObjects!] as const));
export function directObjectWording(action: string, noun: string) {
  const entries = DIRECT_OBJECTS.get(action);
  return entries && Object.prototype.hasOwnProperty.call(entries, noun) ? entries[noun] : undefined;
}

const ALIAS_LABELS = new Map((source.actions as ActionSource[]).filter(row => row.aliasI18n).map(row => [row.code, row] as const));

export function stockAliasLabels(definition: MedicationInstructionActionDefinition) {
  return DEFAULT_BY_CODE.get(definition.code) === definition ? ALIAS_LABELS.get(definition.code) : undefined;
}

const DEFAULT_ACTIONS = (source.actions as ActionSource[]).map(normalizeDefinition);
const DEFAULT_SEQUENCE_BY_ALIAS = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_BY_CODE = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_BY_ALIAS = new Map<string, MedicationInstructionActionDefinition>();
const DEFAULT_SEPARABLE_BY_LEAD = new Map<string, Map<string, MedicationInstructionActionDefinition>>();
const DEFAULT_SPAN_BY_LEAD = new Map<string, number>();
const DEFAULT_BY_METHOD = new Map<string, Map<string, MedicationInstructionActionDefinition>>();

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
  DEFAULT_BY_CODE.set(definition.code, definition);
  for (const alias of definition.sequenceAliases ?? []) {
    const term = normalizeActionSurface(alias);
    if (!DEFAULT_SEQUENCE_BY_ALIAS.has(term)) DEFAULT_SEQUENCE_BY_ALIAS.set(term, definition);
    indexActionWords(term);
  }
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

function canLeadDefaultAction(surface: string): boolean {
  const normalized = normalizeActionSurface(surface);
  // An empty surface can disappear before a later word. A token may
  // itself contain more than one word of a registered phrase.
  if (!normalized) return true;
  const space = normalized.indexOf(" ");
  return DEFAULT_SPAN_BY_LEAD.has(space < 0 ? normalized : normalized.slice(0, space));
}

/** Bound phrase matching by the declared lexicon without widening unrelated scans.
 * Supply the original token only when the two spaced forms exhaust the candidates.
 */
export function medicationInstructionActionSpanLimit(
  lead: string, customMap?: ParseOptions["instructionActionMap"], spacedOriginal?: string
): number {
  const declared = DEFAULT_SPAN_BY_LEAD.get(lead);
  if (!customMap && declared === undefined && spacedOriginal !== undefined &&
      !canLeadDefaultAction(lead) && (spacedOriginal === lead || !canLeadDefaultAction(spacedOriginal)))
    return 0;
  let limit = Math.max(4, declared ?? 0);
  if (!customMap) return limit;
  for (const surface of Object.keys(customMap)) {
    const input = customMap[surface];
    for (const alias of [
      surface, input.code ?? "", ...(input.aliases ?? []),
      ...(input.sequenceAliases ?? []), ...flattenLocaleAliases(input.localeAliases)
    ]) {
      const normalized = normalizeActionSurface(alias);
      if (!normalized) continue;
      const words = normalized.split(" ");
      if (words[0] === lead) limit = Math.max(limit, words.length);
    }
  }
  return limit;
}

/** Intersect the declared search span with what the actual lexer tokens
 * can spell. The authored compact spelling ends at the first source gap.
 * A canonical or spaced candidate needs a declared first word and consumes
 * at least one word per token. Keep the full range for a collapsed word. */
export function actionPhraseSpan(
  lead: string, options: ParseOptions | undefined, tokens: readonly LexToken[], start: number, end: number, afterSequence: boolean
): number {
  const token = tokens[start];
  if (!token || start >= end) return 0;
  const source = token.original;
  const next = tokens[start + 1];
  const spaced = !afterSequence && (!next || token.sourceEnd !== next.sourceStart);
  const customMap = options?.instructionActionMap;
  const limit = Math.min(medicationInstructionActionSpanLimit(lead, customMap, spaced ? source : undefined),
    Math.min(end, tokens.length) - start);
  // Configured aliases and their getter order belong to the live map.
  if (limit < 2 || customMap) return limit;
  if (!lead || !source || /[{}\s]/.test(lead) || /[{}\s]/.test(source)) return limit;
  const first = lead.toLowerCase(), authored = source === lead ? first : source.toLowerCase();
  let words = DEFAULT_SPAN_BY_LEAD.get(first) ?? 0;
  if (authored !== first) words = Math.max(words, DEFAULT_SPAN_BY_LEAD.get(authored) ?? 0);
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
    .replace(/[{}\s]+/g, " ")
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

/** A resolver can choose the action, but an alias-specific constituent
 * needs a registered head in the covered text, before any arguments. */
export function coveredInstructionActionHead(
  definition: MedicationInstructionActionDefinition, source: string
): string | undefined {
  if (!definition.aliasSemanticComponents?.length) return;
  const surface = normalizeActionSurface(source);
  let head: string | undefined;
  for (const rule of definition.aliasSemanticComponents) for (const alias of rule.aliases) {
    if (!alias || alias.length <= (head?.length ?? 0) || !surface.startsWith(alias)) continue;
    if (alias.length === surface.length || surface[alias.length] === " " ||
        shouldJoinAdjacentSourceTokens(alias, surface.slice(alias.length))) head = alias;
  }
  return head;
}

/** Combine only constituents justified by this action's actual typed arguments.
 * Do not place fragment/finding/qualifier codes in whole-predicate Codings. */
export function medicationInstructionActionSemanticComponentsForArgs(
  definition: MedicationInstructionActionDefinition,
  args: readonly AdviceArgument[], head?: string
): MedicationInstructionActionDefinition["semanticComponents"] {
  let fixed = cloneMedicationInstructionActionSemanticComponents(definition.semanticComponents);
  if (head && definition.aliasSemanticComponents) {
    const selected = normalizeActionSurface(head);
    for (const rule of definition.aliasSemanticComponents) {
      if (rule.aliases.indexOf(selected) < 0) continue;
      (fixed ??= []).push(rule.component);
    }
  }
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
  definition: MedicationInstructionActionDefinition | undefined,
  introducer: string,
  unit?: FhirPeriodUnit
): boolean {
  if (!definition?.administrationDurationIntroducers ||
      definition.administrationDurationIntroducers.indexOf(introducer) < 0) return false;
  const units = definition.administrationDurationUnitsByIntroducer?.[introducer];
  return !units || unit !== undefined && units.indexOf(unit) >= 0;
}

function normalizeDefinition(sourceDefinition: ActionSource): MedicationInstructionActionDefinition {
  return {
    code: sourceDefinition.code,
    semanticClass: sourceDefinition.semanticClass,
    display: sourceDefinition.display,
    i18n: sourceDefinition.i18n ? { ...sourceDefinition.i18n } : undefined,
    roundtripI18n: sourceDefinition.roundtripI18n ? { ...sourceDefinition.roundtripI18n } : undefined,
    aliases: sourceDefinition.aliases ? [...sourceDefinition.aliases] : undefined,
    activityAliases: sourceDefinition.activityAliases?.map(normalizeActionSurface),
    dualUseActivityAliases: sourceDefinition.dualUseActivityAliases?.map(normalizeActionSurface),
    directiveOnlyAliases: sourceDefinition.directiveOnlyAliases ? [...sourceDefinition.directiveOnlyAliases] : undefined,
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
    methodBoundMannerConcepts: sourceDefinition.methodBoundMannerConcepts ? [...sourceDefinition.methodBoundMannerConcepts] : undefined,
    continuationLicenses: cloneContinuationLicenses(sourceDefinition.continuationLicenses),
    continuationAfterRelations: sourceDefinition.continuationAfterRelations ? [...sourceDefinition.continuationAfterRelations] : undefined,
    administrationDurationIntroducers: sourceDefinition.administrationDurationIntroducers ? [...sourceDefinition.administrationDurationIntroducers] : undefined,
    administrationDurationUnitsByIntroducer: sourceDefinition.administrationDurationUnitsByIntroducer,
    preferredRelationSemanticClasses: sourceDefinition.preferredRelationSemanticClasses ? [...sourceDefinition.preferredRelationSemanticClasses] : undefined,
    contextualCodings: cloneContextualCodings(sourceDefinition.contextualCodings),
    contextualSemanticComponents: cloneContextualSemanticComponents(sourceDefinition.contextualSemanticComponents),
    aliasSemanticComponents: sourceDefinition.aliasSemanticComponents?.map(rule => ({
      aliases: rule.aliases.map(normalizeActionSurface),
      component: rule.component
    })),
    administrationMethod: cloneCoding(sourceDefinition.administrationMethod),
    verbRouteHint: sourceDefinition.verbRouteHint,
    methodRouteOverride: sourceDefinition.methodRouteOverride,
    suppressMethodRouteHint: sourceDefinition.suppressMethodRouteHint,
    applicationVerb: sourceDefinition.applicationVerb,
    primaryAdministrationHead: sourceDefinition.primaryAdministrationHead,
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
    activityAliases: input.activityAliases?.map(normalizeActionSurface),
    dualUseActivityAliases: input.dualUseActivityAliases?.map(normalizeActionSurface),
    directiveOnlyAliases: input.directiveOnlyAliases ? [...input.directiveOnlyAliases] : undefined,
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
    methodBoundMannerConcepts: input.methodBoundMannerConcepts ? [...input.methodBoundMannerConcepts] : undefined,
    continuationLicenses: cloneContinuationLicenses(input.continuationLicenses),
    continuationAfterRelations: input.continuationAfterRelations ? [...input.continuationAfterRelations] : undefined,
    administrationDurationIntroducers: input.administrationDurationIntroducers ? [...input.administrationDurationIntroducers] : undefined,
    administrationDurationUnitsByIntroducer: input.administrationDurationUnitsByIntroducer,
    preferredRelationSemanticClasses: input.preferredRelationSemanticClasses ? [...input.preferredRelationSemanticClasses] : undefined,
    contextualCodings: cloneContextualCodings(input.contextualCodings),
    contextualSemanticComponents: cloneContextualSemanticComponents(input.contextualSemanticComponents),
    aliasSemanticComponents: input.aliasSemanticComponents?.map(rule => ({
      aliases: rule.aliases.map(normalizeActionSurface),
      component: rule.component
    })),
    administrationMethod: cloneCoding(input.administrationMethod),
    verbRouteHint: input.verbRouteHint,
    methodRouteOverride: input.methodRouteOverride,
    suppressMethodRouteHint: input.suppressMethodRouteHint,
    applicationVerb: input.applicationVerb,
    primaryAdministrationHead: input.primaryAdministrationHead,
    supportVerb: input.supportVerb,
    safetyScopeTarget: input.safetyScopeTarget,
    acceptsAmount: input.acceptsAmount,
    definesDose: input.definesDose,
    coding: cloneCoding(input.coding),
    externalCodings: input.externalCodings?.map((coding) => cloneCoding(coding)!),
    semanticComponents: cloneMedicationInstructionActionSemanticComponents(input.semanticComponents)
  };
}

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

/** Select a configured candidate in one map traversal. A sequence alias
 * has priority within a candidate, including the stock sequence fallback. */
export function resolveMedicationInstructionActionCandidates(
  surfaces: readonly string[],
  map: NonNullable<ParseOptions["instructionActionMap"]>,
  includeSequence = false,
  singleHead = false
): { surface: string; definition: MedicationInstructionActionDefinition; authoredLead?: true } | undefined {
  const targets = surfaces.map(normalizeActionSurface);
  let ordinary: { index: number; configuredSurface: string; input: MedicationInstructionActionInput } | undefined;
  let sequence: { index: number; configuredSurface: string; input: MedicationInstructionActionInput } | undefined;
  for (const configuredSurface of Object.keys(map)) {
    const input = map[configuredSurface];
    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      if (includeSequence && (sequence === undefined || index < sequence.index) &&
          (input.sequenceAliases ?? []).some(alias => normalizeActionSurface(alias) === target)) {
        // Candidate order owns canonical versus authored selection; map order
        // breaks ties only after the same candidate has matched.
        if (index === 0)
          return { surface: surfaces[index], definition: normalizeCustomDefinition(configuredSurface, input) };
        sequence = { index, configuredSurface, input };
      }
      if ((!ordinary || index < ordinary.index) && customDefinitionMatchesSurface(configuredSurface, input, target)) {
        if (!includeSequence && index === 0)
          return { surface: surfaces[index], definition: normalizeCustomDefinition(configuredSurface, input) };
        // A separable lead can choose a different action when a particle follows.
        // Its override owns that decision, including a bare use. Tie only the
        // two spellings of the same registered head, in configured map order.
        if (!includeSequence && singleHead && index === 1 && targets.length === 2 &&
            DEFAULT_SEPARABLE_BY_LEAD.has(target) && DEFAULT_BY_ALIAS.has(target) &&
            DEFAULT_BY_ALIAS.get(target) === DEFAULT_BY_ALIAS.get(targets[0]))
          return { surface: surfaces[index], definition: normalizeCustomDefinition(configuredSurface, input), authoredLead: true };
        ordinary = { index, configuredSurface, input };
      }
    }
  }
  const last = ordinary?.index ?? surfaces.length - 1;
  if (includeSequence) {
    // An earlier canonical candidate owns its stock sequence action before
    // a configured sequence alias on a later authored spelling.
    const stockLast = sequence ? Math.min(last, sequence.index - 1) : last;
    for (let index = 0; index <= stockLast; index++) {
      const surface = surfaces[index];
      const definition = resolveMedicationInstructionSequenceAction(surface);
      if (definition) return { surface, definition };
    }
  }
  if (sequence && sequence.index <= last) return {
    surface: surfaces[sequence.index],
    definition: normalizeCustomDefinition(sequence.configuredSurface, sequence.input)
  };
  return ordinary && {
    surface: surfaces[ordinary.index],
    definition: normalizeCustomDefinition(ordinary.configuredSurface, ordinary.input)
  };
}

export function resolveMedicationInstructionSequenceAction(
  surface: string,
  options?: ParseOptions
): MedicationInstructionActionDefinition | undefined {
  const target = normalizeActionSurface(surface);
  const map = options?.instructionActionMap;
  if (map) {
    for (const configuredSurface of Object.keys(map)) {
      const input = map[configuredSurface];
      if ((input.sequenceAliases ?? []).some((alias) => normalizeActionSurface(alias) === target)) {
        return normalizeCustomDefinition(configuredSurface, input);
      }
    }
  }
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
  const builtin = DEFAULT_BY_ALIAS.get(target);
  const map = options?.instructionActionMap;
  let exactCode: string | undefined, codeFallback: string | undefined;
  if (map) {
    // A proposal may name either a surface or a saved code. Surfaces keep
    // their lexical meaning across the complete vocabulary; a code match
    // is only a fallback. Both custom candidates share this one map walk.
    for (const configuredSurface of Object.keys(map)) {
      const input = map[configuredSurface];
      if (customDefinitionMatchesSurface(configuredSurface, input, target))
        return normalizeCustomDefinition(configuredSurface, input);
      if (includeCode && !builtin) {
        const code = input.code?.trim() || normalizeActionSurface(configuredSurface).replace(/\s+/g, "-");
        if (code === surface.trim()) exactCode ??= configuredSurface;
        else if (normalizeActionSurface(code) === target) codeFallback ??= configuredSurface;
      }
    }
  }
  const savedCode = exactCode ?? codeFallback;
  return builtin ?? (savedCode !== undefined ? normalizeCustomDefinition(savedCode, map![savedCode]) : undefined);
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
  const customMap = options?.instructionActionMap;
  if (customMap) {
    const display = coding.display ? normalizeActionSurface(coding.display) : undefined;
    let fallback: string | undefined, external: string | undefined, externalFallback: string | undefined;
    // An explicit method keeps precedence over an external mapping. Within
    // each group prefer a matching display, then the first exact code match.
    for (const surface of Object.keys(customMap)) {
      const input = customMap[surface];
      const method = sameMethodCoding(input.administrationMethod, coding) || sameMethodCoding(input.coding, coding);
      if (!method && !input.externalCodings?.some(item => sameMethodCoding(item, coding))) continue;
      const matchesDisplay = !display || input.display && normalizeActionSurface(input.display) === display ||
        customDefinitionMatchesSurface(surface, input, display);
      if (method) {
        if (matchesDisplay) return normalizeCustomDefinition(surface, input);
        fallback ??= surface;
      } else {
        if (matchesDisplay) external ??= surface;
        externalFallback ??= surface;
      }
    }
    const selected = fallback ?? external ?? externalFallback;
    if (selected !== undefined) return normalizeCustomDefinition(selected, customMap[selected]);
  }
  const system = codingSystemWithSnomedDefault(coding);
  return system === undefined ? undefined : DEFAULT_BY_METHOD.get(system)?.get(coding.code);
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
      let surfaceLimit = defaultActionSurfaceLength;
      const custom = options?.instructionActionMap;
      if (custom) for (const key of Object.keys(custom)) {
        const input = custom[key];
        for (const alias of [key, input.code ?? "", ...(input.aliases ?? []),
          ...flattenLocaleAliases(input.localeAliases)])
          surfaceLimit = Math.max(surfaceLimit, normalizeActionSurface(alias).length);
      }
      // A suffix cannot introduce a longer lexical action than the declared
      // vocabulary. Bound prefix lookups even for arbitrarily long source text.
      const wordEnd = Math.min((end < 0 ? surface.length : end) - 1, surfaceLimit);
      for (let boundary = 1; boundary <= wordEnd; boundary++) {
        const prefix = surface.slice(0, boundary);
        const head = resolveMedicationInstructionAction(prefix, options);
        if (head && shouldJoinAdjacentSourceTokens(prefix, surface.slice(boundary))) authored = head;
      }
    }
    const limit = medicationInstructionActionSpanLimit(surface.slice(0, end < 0 ? surface.length : end), options?.instructionActionMap);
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
  if (map) for (const surface of Object.keys(map)) {
    const input = map[surface];
    const identity = input.code?.trim() || normalizeActionSurface(surface).replace(/\s+/g, "-");
    if (identity === code) return normalizeCustomDefinition(surface, input);
  }
  return DEFAULT_BY_CODE.get(code);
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

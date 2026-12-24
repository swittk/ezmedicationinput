import { adviceMethodMannerNouns } from "./advice-coding";
import { objectValues } from "./utils/object";
import { DeclaredSurfacePostings, DeclaredWordSuffix, type DeclaredSurfaceRow } from "./declared-surface-postings";
import { getPrimitiveTranslation } from "./fhir-translations";
import source from "./instruction-concept-terminology.json";
import { cloneLocaleAliases, flattenLocaleAliases, localizedValue } from "./localization";
import { cloneStructuredValue } from "./stable-structure";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdvicePolarity,
  type AdviceFrame,
  AdviceRelation,
  FhirCoding,
  type CanonicalInstructionCondition,
  MedicationInstructionConceptDefinition,
  MedicationInstructionConceptInput,
  ParseOptions
} from "./types";

export const MEDICATION_INSTRUCTION_CONCEPT_SYSTEM = source.system;

/** Reciprocal Manner belongs to the registered concept, regardless of the surface language. */
export function isReciprocalManner(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Manner && !argument.relation &&
    argument.coding?.system === MEDICATION_INSTRUCTION_CONCEPT_SYSTEM && argument.coding.code === "together";
}

/** A single registered Event qualifies this medication-dose noun, not the action's timetable. */
export function medicationDoseSlotQualifier(target: AdviceArgument) {
  if (target.conceptId !== "medication-dose" || target.relation || target.quantity ||
      target.components?.length !== 1) return;
  const qualifier = target.components[0], coding = qualifier.coding;
  const term = qualifier.role === "qualifier" && coding?.code && getMedicationInstructionConcept(coding.code, coding.system);
  return term && term.role === AdviceArgumentRole.Time ? term.eventTiming : undefined;
}

export function isAuthoredMeasuredTime(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Time && argument.relation === AdviceRelation.After &&
    argument.quantity !== undefined && argument.conceptId === undefined &&
    argument.normalized === undefined && argument.text.length > 0;
}

/** Both resolved and unresolved relative instruction times remain review-only. */
export function isFirstAdministrationReference(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Time &&
    (argument.conceptId === "after-first-administration" || isAuthoredMeasuredTime(argument));
}

/** A measured elapsed interval, distinct from a named event or course. */
export function isElapsedRepeatReference(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Duration && argument.quantity !== undefined &&
    (argument.relation === AdviceRelation.After || argument.relation === AdviceRelation.In);
}

/** After an explicit need marker a recipient head can also start an
 * indication. An opaque noun alone does not choose that head. An actual
 * elapsed complement can disambiguate a locally named recipient. */
export function hasNeedRecipient(frame: AdviceFrame): boolean {
  const recipient = frame.args.find(arg => arg.role === AdviceArgumentRole.Object);
  return !!recipient && !!(recipient.conceptId || recipient.coding?.code || frame.args.some(isElapsedRepeatReference));
}

/** A Repeat can name a medication by its dose, product or dosage form.
 * A reference leaves its amount open. Even an explicit form supplies
 * neither a number nor a conversion from a different earlier form. */
export function repeatMedicationReference(nominal: AdviceArgument): boolean {
  const id = nominal.conceptId;
  if (!id || nominal.relation) return false;
  if (nominal.role === AdviceArgumentRole.Object && id === "medication-dose") return true;
  if (!(nominal.role === AdviceArgumentRole.Object && isMedicationDosageFormConcept(id) ||
        nominal.role === AdviceArgumentRole.Theme && id === "product")) return false;
  const coding = nominal.coding;
  return !!coding?.code && getMedicationInstructionConcept(coding.code, coding.system) === getMedicationInstructionConcept(id);
}

export function selectsRepeatDose(
  action: AdviceFrame, measured: boolean, interval = action.args[action.args.length - 1]
): boolean {
  if (measured) return true;
  if (!interval) return false;
  const nominal = action.args[0];
  return nominal === interval || action.args[1] === interval &&
    (repeatMedicationReference(nominal) ||
     nominal.role === AdviceArgumentRole.Amount && !!nominal.quantity);
}

/** Both quantities must be arguments of this exact selected administration.
 * A course duration, caution, or undosed instruction is not a second dose. */
export function isMeasuredFollowUpAdministration(action: AdviceFrame): boolean {
  if (action.force !== AdviceForce.Sequence || action.polarity === AdvicePolarity.Negate ||
      (action.predicate.semanticClass !== "administration" && action.predicate.semanticClass !== "repeat")) return false;
  let amount = false, reference = false;
  for (const arg of action.args) {
    if (!arg.quantity) continue;
    if (arg.role === AdviceArgumentRole.Amount) amount = true;
    else if (isFirstAdministrationReference(arg) || action.predicate.semanticClass === "repeat" &&
        isElapsedRepeatReference(arg)) reference = true;
  }
  return amount && reference;
}

/** The product of a Repeat can be a complete registered nominal.
 * A lexical Theme or Substance keeps its role when a Time follows. */
export function repeatObject(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Object || !!argument.coding &&
    (argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Substance);
}

/** A non-command modal Repeat owns its own timing, independently
 * of a standing schedule on the preceding measured dose. */
export function modalRepeat(frame: AdviceFrame): boolean {
  return Boolean(frame.modality && frame.predicate.semanticClass === "repeat" &&
    (frame.force === AdviceForce.Warning || frame.force === AdviceForce.Instruction) &&
    frame.polarity !== AdvicePolarity.Negate);
}

/** A modal Repeat can be saturated by its measured nominal alone.
 * The amount remains local even when a provider gives it a Dose. */
export function measuredModalRepeat(frame: AdviceFrame): boolean {
  const arg = frame.args[0];
  return frame.args.length === 1 && arg.role === AdviceArgumentRole.Amount &&
    !!arg.quantity?.unit && modalRepeat(frame);
}

/** The modal head can select this whole nominal without a following cadence. */
export function modalRepeatNominal(frame: AdviceFrame): boolean {
  return frame.args.length === 1 && (measuredModalRepeat(frame) ||
    modalRepeat(frame) && repeatMedicationReference(frame.args[0]));
}

/** The Amount and the elapsed complement exhaust this Repeat's
 * valence. A measured Object or another activity stays independent. */
export function isDirectElapsedRepeat(action: AdviceFrame): boolean {
  return action.predicate.semanticClass === "repeat" && action.args.length === 2 &&
    (action.modality ? modalRepeat(action) : action.force === AdviceForce.Sequence && action.polarity !== AdvicePolarity.Negate) &&
    action.args[0].role === AdviceArgumentRole.Amount && !!action.args[0].quantity?.unit &&
    isElapsedRepeatReference(action.args[1]);
}

/** A reference to use of a prepared dose must retain the registered
 * identity, including a caller's distinction between homonymous labels. */
export function isPreparedProductUse(argument: AdviceArgument): boolean {
  const id = argument.conceptId;
  if (id !== "medication-administration" && id !== "drinking-activity" && id !== "use") return false;
  const coding = argument.coding;
  return !!coding?.code && getMedicationInstructionConcept(coding.code, coding.system) === getMedicationInstructionConcept(id);
}

export function isMedicationDosageFormConcept(conceptId: string | undefined): boolean {
  return conceptId === "medication-tablet" || conceptId === "medication-capsule";
}

export interface MedicationInstructionConceptCodeSystem {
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

interface ConceptSource {
  doseFormUnit?: string;
  quantifiedLabels?: MedicationInstructionConceptDefinition["quantifiedLabels"];
  measuredProductForm?: true | "liquid";
  operationalObject?: true;
  infusionMaterial?: true;
  dietaryMaterial?: true;
  localInstructionObject?: true;
  clinicalContact?: true;
  code: string;
  role: AdviceArgumentRole;
  eventTiming?: MedicationInstructionConceptDefinition["eventTiming"];
  conditionEvent?: true;
  conditionDomain?: AdviceArgument["conditionDomain"];
  indicationNoun?: MedicationInstructionConceptDefinition["indicationNoun"];
  measuredActivity?: true;
  administrationSiteReference?: true;
  impliedArgument?: MedicationInstructionConceptDefinition["impliedArgument"];
  display: string;
  i18n?: Record<string, string>;
  aliases?: string[];
  verbalAliases?: MedicationInstructionConceptDefinition["verbalAliases"];
  localeAliases?: Record<string, string[]>;
  coding?: FhirCoding;
  externalCodings?: FhirCoding[];
  components?: MedicationInstructionConceptDefinition["components"];
}

const CLINICAL_CONTACTS = new Set<string>();
const DEFAULT_CONCEPTS = (source.concepts as ConceptSource[]).map(normalizeDefinition).concat(adviceMethodMannerNouns);

/** Only a registered recipient with the corresponding Coding disambiguates
 * communication from physical contact with a material or device. */
export function isClinicalContact(argument: AdviceArgument): boolean {
  const code = argument.conceptId, coding = argument.coding;
  return argument.role === AdviceArgumentRole.Object && !!code && CLINICAL_CONTACTS.has(code) &&
    !!coding?.code && getMedicationInstructionConcept(coding.code, coding.system) === getMedicationInstructionConcept(code);
}

const DEFAULT_BY_CODE = new Map<string, MedicationInstructionConceptDefinition>();
const DEFAULT_BY_CODING = new Map<string, MedicationInstructionConceptDefinition>();
const DEFAULT_BY_ALIAS = new Map<string, MedicationInstructionConceptDefinition>();
const DEFAULT_SURFACES_BY_ROLE = new Map<AdviceArgumentRole, string[]>();
const DEFAULT_SPAN_BY_LEAD = new Map<string, number>();
const DEFAULT_SPAN_BY_END = new Map<string, number>();

for (const definition of DEFAULT_CONCEPTS) {
  DEFAULT_BY_CODE.set(definition.code, definition);
  for (const coding of [definition.coding, ...(definition.externalCodings ?? [])]) {
    if (!coding?.system || !coding.code) continue;
    const key = coding.system + "|" + coding.code;
    if (!DEFAULT_BY_CODING.has(key)) DEFAULT_BY_CODING.set(key, definition);
  }
  for (const alias of [
    definition.code, definition.display, ...(definition.aliases ?? []),
    ...flattenLocaleAliases(definition.localeAliases)
  ]) {
    const normalized = normalizeConceptSurface(alias);
    if (normalized && !DEFAULT_BY_ALIAS.has(normalized)) {
      DEFAULT_BY_ALIAS.set(normalized, definition);
      let terms = DEFAULT_SURFACES_BY_ROLE.get(definition.role);
      if (!terms) DEFAULT_SURFACES_BY_ROLE.set(definition.role, terms = []);
      terms.push(normalized);
      const words = normalized.split(" ");
      // Both edges already default to one for an absent stock anchor.
      if (words.length === 1) continue;
      DEFAULT_SPAN_BY_LEAD.set(words[0], Math.max(DEFAULT_SPAN_BY_LEAD.get(words[0]) ?? 1, words.length));
      const last = words[words.length - 1];
      DEFAULT_SPAN_BY_END.set(last, Math.max(DEFAULT_SPAN_BY_END.get(last) ?? 1, words.length));
    }
  }
}

for (const terms of DEFAULT_SURFACES_BY_ROLE.values()) terms.sort();

export function normalizeConceptSurface(value: string): string {
  return value.trim().toLowerCase().replace(/[{}]/g, " ").replace(/\s+/g, " ").trim();
}

type CustomConceptMap = NonNullable<ParseOptions["instructionConceptMap"]>;
const customConceptPostings = new WeakMap<CustomConceptMap, DeclaredSurfacePostings<CustomConceptMap[string]>>();

function conceptPostings(map: CustomConceptMap) {
  const compiled = customConceptPostings.get(map);
  if (compiled) return compiled;
  const index = new DeclaredSurfacePostings<CustomConceptMap[string]>();
  // A localized output label can reopen the selected concept only when it
  // identifies one configured reading and is not another explicit spelling.
  const labels = new Map<string, DeclaredSurfaceRow<CustomConceptMap[string]> | null>();
  let ordinal = 0;
  for (const surface of Object.keys(map)) {
    const input = map[surface], row = { surface, input, ordinal: ordinal++ };
    index.add(normalizeConceptSurface(surface), row);
    index.add(normalizeConceptSurface(input.code ?? ""), row);
    for (const alias of input.aliases ?? []) index.add(normalizeConceptSurface(alias), row);
    for (const alias of flattenLocaleAliases(input.localeAliases)) index.add(normalizeConceptSurface(alias), row);
    for (const label of [input.display, ...objectValues(input.i18n ?? {}),...objectValues(input.indicationNoun ?? {})]) {
      if (!label) continue;
      const key = normalizeConceptSurface(label);
      if (key) labels.set(key, !labels.has(key) || labels.get(key)?.input === input ? row : null);
    }
  }
  for (const [label, row] of labels) {
    if (!row || index.exact.has(label)) continue;
    const stock = DEFAULT_BY_ALIAS.get(label);
    // A caller can replace a stock concept in both languages by declaring
    // its actual stock key and that same stock noun's translated spelling.
    // An unrelated caller label still cannot take another stock noun.
    if (!stock || stock === DEFAULT_BY_ALIAS.get(normalizeConceptSurface(row.surface)))
      index.add(label, row);
  }
  customConceptPostings.set(map, index);
  return index;
}

let stockResultSuffix: DeclaredWordSuffix | undefined;
const configuredResultSuffixes = new WeakMap<CustomConceptMap, DeclaredWordSuffix>();

/** Stock and caller Results expose the same exact lexical declarations as
 * nominal resolution. Shadowed entries never become a second spelling. */
export function longestDeclaredResultSuffix(start: number, end: number,
  keyAt: (index: number) => string, options?: ParseOptions): number | undefined {
  if (!stockResultSuffix) {
    stockResultSuffix = new DeclaredWordSuffix();
    for (const [surface, definition] of DEFAULT_BY_ALIAS)
      if (definition.role === AdviceArgumentRole.Result) stockResultSuffix.add(surface);
  }
  const stock = stockResultSuffix.longest(start, end, keyAt);
  const map = options?.instructionConceptMap;
  if (!map) return stock;
  let configured = configuredResultSuffixes.get(map);
  if (!configured) {
    configured = new DeclaredWordSuffix();
    for (const [surface, row] of conceptPostings(map).exact)
      if (row.input.role === AdviceArgumentRole.Result) configured.add(surface);
    configuredResultSuffixes.set(map, configured);
  }
  const supplied = configured.longest(start, end, keyAt);
  return stock === undefined ? supplied : supplied === undefined ? stock : Math.min(stock, supplied);
}

/** Bound complete nominal arbitration by the same registered surfaces as exact lookup. */
export function medicationInstructionConceptSpanLimit(
  anchor: string, options?: ParseOptions, edge: "start" | "end" = "start"
): number {
  const limit = (edge === "start" ? DEFAULT_SPAN_BY_LEAD : DEFAULT_SPAN_BY_END).get(anchor) ?? 1;
  const map = options?.instructionConceptMap;
  if (!map) return limit;
  const index = conceptPostings(map);
  return Math.max(limit, (edge === "start" ? index.maxLead : index.maxEnd).get(anchor) ?? 0);
}

function cloneCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  if (!coding) return undefined;
  const copy = Object.assign({}, coding);
  copy.extension = cloneStructuredValue(coding.extension);
  copy._code = cloneStructuredValue(coding._code);
  copy._userSelected = cloneStructuredValue(coding._userSelected);
  copy._display = cloneStructuredValue(coding._display);
  copy.i18n = coding.i18n ? { ...coding.i18n } : undefined;
  return copy;
}

// The bundled catalog has a closed Coding schema. Copy its known fields
// directly; caller-supplied codings retain all metadata through cloneCoding.
function cloneCatalogCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  return coding ? {
    system: coding.system,
    version: coding.version,
    code: coding.code,
    display: coding.display,
    extension: coding.extension?.map(extension => ({ ...extension })),
    _display: coding._display ? { ...coding._display } : undefined,
    i18n: coding.i18n ? { ...coding.i18n } : undefined
  } : undefined;
}

function cloneCatalogComponents(
  components: MedicationInstructionConceptDefinition["components"]
): MedicationInstructionConceptDefinition["components"] {
  return components?.map(component => ({
    role: component.role, text: component.text,
    ...(component.coding ? { coding: cloneCatalogCoding(component.coding) } : {})
  }));
}

export function cloneMedicationInstructionConceptComponents(
  components: MedicationInstructionConceptDefinition["components"]
): MedicationInstructionConceptDefinition["components"] {
  return components?.map(component => ({
    role: component.role, text: component.text,
    ...(component.coding ? { coding: cloneCoding(component.coding) } : {}),
    ...(component.sourceId !== undefined ? { sourceId: component.sourceId } : {}),
    ...(component.sourceExtensions ? { sourceExtensions: component.sourceExtensions } : {})
  }));
}

function normalizeDefinition(sourceDefinition: ConceptSource): MedicationInstructionConceptDefinition {
  if (sourceDefinition.clinicalContact) CLINICAL_CONTACTS.add(sourceDefinition.code);
  return {
    code: sourceDefinition.code,
    quantifiedLabels: sourceDefinition.quantifiedLabels,
    role: sourceDefinition.role,
    doseFormUnit: sourceDefinition.doseFormUnit,
    measuredProductForm: sourceDefinition.measuredProductForm,
    infusionMaterial: sourceDefinition.infusionMaterial,
    operationalObject: sourceDefinition.operationalObject,
    dietaryMaterial: sourceDefinition.dietaryMaterial,
    localInstructionObject: sourceDefinition.localInstructionObject,
    eventTiming: sourceDefinition.eventTiming,
    conditionEvent: sourceDefinition.conditionEvent,
    conditionDomain: sourceDefinition.conditionDomain,
    indicationNoun: sourceDefinition.indicationNoun,
    measuredActivity: sourceDefinition.measuredActivity,
    administrationSiteReference: sourceDefinition.administrationSiteReference,
    impliedArgument: sourceDefinition.impliedArgument ? { ...sourceDefinition.impliedArgument } : undefined,
    display: sourceDefinition.display,
    i18n: sourceDefinition.i18n ? { ...sourceDefinition.i18n } : undefined,
    aliases: sourceDefinition.aliases ? [...sourceDefinition.aliases] : undefined,
    verbalAliases: sourceDefinition.verbalAliases?.map(normalizeConceptSurface),
    localeAliases: cloneLocaleAliases(sourceDefinition.localeAliases),
    coding: cloneCatalogCoding(sourceDefinition.coding),
    components: cloneCatalogComponents(sourceDefinition.components),
    externalCodings: sourceDefinition.externalCodings?.map((coding) => cloneCatalogCoding(coding)!)
  };
}

function normalizeCustomDefinition(
  surface: string,
  input: MedicationInstructionConceptInput
): MedicationInstructionConceptDefinition {
  const normalizedSurface = normalizeConceptSurface(surface);
  return {
    code: input.code?.trim() || normalizedSurface.replace(/\s+/g, "-"),
    role: input.role ?? AdviceArgumentRole.Free,
    quantifiedLabels: input.quantifiedLabels,
    doseFormUnit: input.doseFormUnit,
    measuredProductForm: input.measuredProductForm,
    infusionMaterial: input.infusionMaterial,
    operationalObject: input.operationalObject,
    dietaryMaterial: input.dietaryMaterial,
    localInstructionObject: input.localInstructionObject,
    eventTiming: input.eventTiming,
    conditionEvent: input.conditionEvent,
    conditionDomain: input.conditionDomain,
    indicationNoun: input.indicationNoun,
    measuredActivity: input.measuredActivity,
    administrationSiteReference: input.administrationSiteReference,
    impliedArgument: input.impliedArgument ? { ...input.impliedArgument } : undefined,
    display: input.display?.trim() || surface.trim() || normalizedSurface,
    i18n: input.i18n ? { ...input.i18n } : undefined,
    aliases: Array.from(new Set([surface, ...(input.aliases ?? [])])),
    verbalAliases: input.verbalAliases?.map(normalizeConceptSurface),
    localeAliases: cloneLocaleAliases(input.localeAliases),
    coding: cloneCoding(input.coding),
    components: cloneMedicationInstructionConceptComponents(input.components),
    externalCodings: input.externalCodings?.map((coding) => cloneCoding(coding)!)
  };
}

const customConceptSurfaces = new WeakMap<CustomConceptMap, string[]>();
const customConceptSurfacesByRole = new WeakMap<CustomConceptMap, ReadonlyMap<AdviceArgumentRole, readonly string[]>>();

/** Reachability and exact selection observe the same winning rows. A
 * caller's unshadowed unique display is reachable, but an overridden stock role
 * cannot nominate the caller's occurrence. */
export function hasRegisteredConceptRolePrefix(surface: string, role: AdviceArgumentRole,
  options?: ParseOptions): boolean {
  const prefix = normalizeConceptSurface(surface);
  if (!prefix) return false;
  const map = options?.instructionConceptMap, supplied = map && conceptPostings(map);
  if (map && supplied) {
    let compiled = customConceptSurfacesByRole.get(map);
    if (!compiled) {
      const roles = new Map<AdviceArgumentRole, string[]>();
      for (const [key, row] of supplied.exact) {
        if (!key) continue;
        const role = row.input.role ?? AdviceArgumentRole.Free;
        let terms = roles.get(role);
        if (!terms) roles.set(role, terms = []);
        terms.push(key);
      }
      for (const terms of roles.values()) terms.sort();
      customConceptSurfacesByRole.set(map, compiled = roles);
    }
    const terms = compiled.get(role);
    if (terms?.[conceptSurfaceLowerBound(terms, prefix)]?.startsWith(prefix)) return true;
  }
  const stock = DEFAULT_SURFACES_BY_ROLE.get(role);
  if (stock) for (let i = conceptSurfaceLowerBound(stock, prefix); stock[i]?.startsWith(prefix); i++)
    if (!supplied?.exact.has(stock[i])) return true;
  return false;
}

function conceptSurfaceLowerBound(ordered: readonly string[], key: string): number {
  let low = 0, high = ordered.length;
  while (low < high) {
    const mid = low + ((high - low) >>> 1);
    if (ordered[mid] < key) low = mid + 1;
    else high = mid;
  }
  return low;
}


let stockConceptSurfaces: string[] | undefined;

/** Reachable spellings come from the same exact stock and configured inventory. */
export function medicationInstructionConceptSurfaceState(surface: string, options?: ParseOptions): 0 | 1 | 2 {
  const key = normalizeConceptSurface(surface);
  const configured = registeredConceptSurfaceState(surface, options);
  if (configured === 2 || DEFAULT_BY_ALIAS.has(key)) return 2;
  let ordered = stockConceptSurfaces;
  if (!ordered) {
    ordered = [];
    for (const term of DEFAULT_BY_ALIAS.keys()) ordered.push(term.toUpperCase());
    ordered.sort(); stockConceptSurfaces = ordered;
  }
  const prefix = key.toUpperCase();
  return configured || (ordered[conceptSurfaceLowerBound(ordered, prefix)]?.startsWith(prefix) ? 1 : 0);
}

/** Exact, proper-prefix or absent in the registered concept inventory.
 * Prefix checks retrieve only reachable surfaces, not unrelated definitions. */
export function registeredConceptSurfaceState(surface: string, options?: ParseOptions): 0 | 1 | 2 {
  const map = options?.instructionConceptMap;
  const key = normalizeConceptSurface(surface);
  if (!map || !key) return 0;
  const index = conceptPostings(map);
  if (index.exact.has(key)) return 2;
  let ordered = customConceptSurfaces.get(map);
  if (!ordered) {
    ordered = [];
    for (const term of index.exact.keys()) ordered.push(term.toUpperCase());
    ordered.sort(); customConceptSurfaces.set(map, ordered);
  }
  // Reachability ignores context-sensitive casing; exact identity above does not.
  const prefix = key.toUpperCase();
  return ordered[conceptSurfaceLowerBound(ordered, prefix)]?.startsWith(prefix) ? 1 : 0;
}

export function configuredInstructionConcept(
  surface: string,
  options?: ParseOptions
): MedicationInstructionConceptDefinition | undefined {
  const map = options?.instructionConceptMap;
  if (!map) return undefined;
  const row = conceptPostings(map).exact.get(normalizeConceptSurface(surface));
  return row && normalizeCustomDefinition(row.surface, row.input);
}

/** Dictionary definitions are immutable by caller contract. Repeated
 * lexical resolution must not recursively clone the same vocabulary tree.
 * Explicit frame construction still copies only the fields it later edits. */
export function resolveMedicationInstructionConcept(
  surface: string,
  options?: ParseOptions
): MedicationInstructionConceptDefinition | undefined {
  const custom = configuredInstructionConcept(surface, options);
  if (custom) return custom;
  const definition = DEFAULT_BY_ALIAS.get(normalizeConceptSurface(surface));
  return definition;
}

export function argumentFromConceptDefinition(
  definition: MedicationInstructionConceptDefinition,
  sourceText: string
): AdviceArgument {
  const codings = medicationInstructionConceptCodings(definition);
  return {
    role: definition.role,
    text: sourceText,
    normalized: definition.display,
    conceptId: definition.code,
    ...(definition.conditionDomain ? { conditionDomain: definition.conditionDomain } : {}),
    ...(definition.administrationSiteReference && !definition.components?.length
      ? { administrationSiteReference: true as const } : {}),
    ...(definition.components?.length ? { components: cloneMedicationInstructionConceptComponents(definition.components) } : {}),
    coding: codings[0],
    codings,
    i18n: { en: definition.display, ...(definition.i18n ?? {}) }
  };
}

export function getMedicationInstructionConcept(
  code: string, system?: string
): MedicationInstructionConceptDefinition | undefined {
  const definition = !system || system === MEDICATION_INSTRUCTION_CONCEPT_SYSTEM
    ? DEFAULT_BY_CODE.get(code)
    : DEFAULT_BY_CODING.get(system + "|" + code);
  return definition;
}

/** Read the selected registered predicate, never its rendered wording.
 * Counted situation operands can retain only their canonical concept id. */
export function isMedicationOccurrenceCondition(predicate: CanonicalInstructionCondition | undefined): boolean {
  if (!predicate || !("role" in predicate) || predicate.role !== AdviceArgumentRole.Condition) return false;
  return predicate.conditionDomain === "medication-occurrence" || !!predicate.conceptId &&
    getMedicationInstructionConcept(predicate.conceptId)?.conditionDomain === "medication-occurrence";
}

/** The same authoritative exact aliases as direct public term resolution.
 * A caller override of any role shadows that stock spelling first. */
export function* originalInstructionConceptForms(options?:ParseOptions){
 const custom=options?.instructionConceptMap,postings=custom&&conceptPostings(custom).exact;
 if(postings)for(const [surface,r] of postings){
   const definition=normalizeCustomDefinition(r.surface,r.input);
   // The resource display remains verbatim. For directions use a named
   // spelling of THIS reading: a homonymous display/translation cannot
   // send a normalized prescription back through another registered noun.
   const labels={en:definition.display,...definition.i18n} as Record<string,string>;
   for(const locale of Object.keys(labels)){
     if(postings.get(normalizeConceptSurface(labels[locale]))?.input===r.input)continue;
     (definition.i18n??={})[locale]=surface;
   }
   yield {surface,definition,configured:true};
 }
 for(const [surface,definition] of DEFAULT_BY_ALIAS)if(!postings?.has(surface))yield {surface,definition,configured:false};
}
export function listMedicationInstructionConcepts(): MedicationInstructionConceptDefinition[] {
  return DEFAULT_CONCEPTS;
}

/** The public CodeSystem is freshly returned, but its published concepts
 * require only one source-definition walk and one designation walk each.
 * This avoids filter->map and map->filter intermediary arrays per call. */
export function buildMedicationInstructionConceptCodeSystem(): MedicationInstructionConceptCodeSystem {
  const concepts: MedicationInstructionConceptCodeSystem["concept"] = [];
  for (const definition of DEFAULT_CONCEPTS) {
    // An explicit local whole-phrase code remains part of this CodeSystem
    // even when its standard-coded constituents are also available.
    if (definition.coding?.system !== MEDICATION_INSTRUCTION_CONCEPT_SYSTEM &&
        (definition.coding || definition.externalCodings?.length || definition.components?.length)) continue;
    const designations: NonNullable<MedicationInstructionConceptCodeSystem["concept"]>[number]["designation"] = [];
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
    url: MEDICATION_INSTRUCTION_CONCEPT_SYSTEM,
    name: "MedicationInstructionConcept",
    title: "Medication Instruction Concept",
    status: "active",
    experimental: false,
    caseSensitive: true,
    content: "complete",
    concept: concepts
  };
}

export function medicationInstructionConceptCodings(
  definition: MedicationInstructionConceptDefinition
): FhirCoding[] {
  if (definition.coding) return [
    cloneCoding(definition.coding)!,
    ...(definition.externalCodings ?? []).map((coding) => cloneCoding(coding)!)
  ];
  if (definition.externalCodings?.length) {
    return definition.externalCodings.map((coding) => cloneCoding(coding)!);
  }
  if (definition.components?.length) return [];
  return [{
    system: MEDICATION_INSTRUCTION_CONCEPT_SYSTEM,
    code: definition.code,
    display: definition.display,
    i18n: definition.i18n ? { ...definition.i18n } : undefined
  }];
}

/** The selected Coding owns concept identity; a text match cannot replace an independent code. */
export function instructionConceptDefinitionForWording(
  text: string | undefined, coding: Pick<FhirCoding, "code" | "system"> | undefined
): MedicationInstructionConceptDefinition | undefined {
  const authored = text ? resolveMedicationInstructionConcept(text) : undefined;
  const definition = coding?.code ? getMedicationInstructionConcept(coding.code, coding.system) : authored;
  if (!text || authored?.code === definition?.code) return definition;
  // An external result can omit what was used up or completed. Only the
  // registered wording above or the concept's own display licenses that detail.
  const normalized = normalizeConceptSurface(text);
  if (definition?.coding?.display && normalizeConceptSurface(definition.coding.display) === normalized ||
      definition?.role !== AdviceArgumentRole.Result &&
      definition?.externalCodings?.some(item => item.display && normalizeConceptSurface(item.display) === normalized))
    return definition;
  return undefined;
}

/** Keep a selected qualifier while translating only registered whole-concept labels. */
export function localizedInstructionConceptText(
  value: { text?: string; coding?: FhirCoding; i18n?: Record<string, string> },
  locale: string
): string | undefined {
  const translated = localizedValue(value.i18n, locale);
  if (translated !== undefined) return translated;
  const text = value.text?.trim();
  if (!text || value.coding?.display !== undefined &&
      normalizeConceptSurface(text) === normalizeConceptSurface(value.coding.display)) {
    const codingTranslation = localizedValue(value.coding?.i18n, locale) ??
      getPrimitiveTranslation(value.coding?._display, locale);
    if (codingTranslation !== undefined) return codingTranslation;
  }
  // An external result display can be less specific than the local
  // concept. Keep that label when the sender supplied no narrower text.
  const definition = instructionConceptDefinitionForWording(text, value.coding);
  if (!text && definition?.role === AdviceArgumentRole.Result) {
    const display = value.coding?.display?.trim();
    if (display && !instructionConceptDefinitionForWording(display, value.coding)) return display;
  }
  return localizedValue(definition?.i18n, locale) ?? definition?.display ?? text;
}

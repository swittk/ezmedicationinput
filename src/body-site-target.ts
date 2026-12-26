import { getDoseUnitKind } from "./unit-lexicon";
import { coordinationConnectorKind, BODY_SITE_ATTRIBUTIVE_LATERALITY, BODY_SITE_PARTITIVE_CONNECTORS, BODY_SITE_SINGULAR_SELECTORS, DOSE_NUMBER_WORDS, directivesStartingWith } from "./hpsg/lexical-classes";
import { AdvicePolarity } from "./types";
import { getPrimitiveTranslation } from "./fhir-translations";
import { hasCustomLocaleDetector } from "./locale-detection";
import { hasCustomSiteCoordination } from "./advice-locale-adapter";
import { hasCustomSiteWording, type InstructionActionLocaleAdapter } from "./instruction-action-locale-adapter";
import { composeBodySiteNominalModifiers, lookupBodySiteDefinition, resolveBodySitePhrase, type ResolvedBodySitePhrase } from "./body-site-grammar";
import { bilateralBodySiteSourceBaseText, bodySiteTextWithLaterality, getBodySiteText } from "./body-site-lookup";
import { BODY_SITE_LATERALITIES, BODY_SITE_LATERALITY_WORD_BOUNDARIES, DEFAULT_BODY_SITE_SNOMED, DEFAULT_BODY_SITE_SNOMED_SOURCE, normalizeBodySiteKey, splitBodySiteLaterality } from "./maps";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM, SNOMED_CT_BILATERAL_QUALIFIER_CODE, SNOMED_CT_LEFT_QUALIFIER_CODE, SNOMED_CT_RIGHT_QUALIFIER_CODE } from "./snomed";
import { buildSnomedBodySiteLateralityPostcoordinationCode, parseSnomedBodySiteLateralityPostcoordinationCode } from "./snomed-postcoordination";
import { selectPreferredSiteCoding } from "./body-site-spatial";
import {
  BodySiteCode,
  BodySiteDefinition,
  BodySiteSpatialRelation,
  CanonicalSiteExpr,
  CanonicalDoseExpr,
  FormatOptions,
  FhirR6CodeableConcept,
  FhirCoding,
  FhirR6Coding,
  FhirExtension
} from "./types";

export const BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL =
  "urn:ezmedicationinput:body-site-administration-target-count";

type SiteLike =
  | CanonicalSiteExpr
  | {
      text?: string;
      coding?: BodySiteCode;
      administrationTargetCount?: number;
      extension?: FhirExtension[];
    };

interface BodySiteTargetCountOptions {
  siteCodeMap?: Record<string, BodySiteDefinition>;
  bodySiteContext?: string;
}

export function normalizeAdministrationTargetCount(value: number | undefined): number | undefined {
  // Counts 0/1 do not require a multiplicity marker. Avoid a conversion for
  // the overwhelmingly common absent/single-target values.
  return value !== undefined && value >= 2 && Number.isFinite(value)
    ? Math.trunc(value) : undefined;
}

/** Declared anatomical refinements, independent of their localized labels. */
const BODY_SITE_REFINEMENTS: Readonly<Record<string, {
  broader: string; lateralized?: true; unqualified?: string; lateralityCode?: string;
  /** Registered administration wording can share a selector while retaining distinct anatomy. */
  selectionEquivalentToBroader?: true;
}>> = {
  "40983000": { broader: "53120007" }, // Upper arm -> upper limb.
  "362793004": { broader: "61685007" }, // Lower leg -> lower limb.
  "66480008": { broader: "14975008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left forearm -> forearm.
  "64262003": { broader: "14975008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right forearm -> forearm.
  "5951000": { broader: "8205005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left wrist -> wrist.
  "9736006": { broader: "8205005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right wrist -> wrist.
  "287679003": { broader: "29836001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left hip -> hip.
  "287579007": { broader: "29836001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right hip -> hip.
  "85151006": { broader: "85562004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left hand -> hand.
  "78791008": { broader: "85562004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right hand -> hand.
  // The stock otic terminology uses ear/inside ear for the canal administration region.
  "181178004": { broader: "117590005", selectionEquivalentToBroader: true }, // External auditory canal -> ear-related structure.
  "368148009": { broader: "127949000", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left elbow -> elbow.
  "368149001": { broader: "127949000", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right elbow -> elbow.
  "91775009": { broader: "16982005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left shoulder -> shoulder.
  "91774008": { broader: "16982005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right shoulder -> shoulder.
  "36701003": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both knees -> knee.
  "82169009": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left knee -> knee.
  "6757004": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right knee -> knee.
  "69948000": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both ankles -> ankle.
  "51636004": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left ankle -> ankle.
  "6685009": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right ankle -> ankle.
  "722011002": { broader: "392262008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left eyebrow -> eyebrow.
  "722012009": { broader: "392262008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right eyebrow -> eyebrow.
  "40927001": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both lower legs.
  "213384005": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Entire left lower leg.
  "213289002": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Entire right lower leg.
  "63762007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both breasts.
  "80248007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left breast structure.
  "73056007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right breast structure.
  "69273007": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both upper arms.
  "368208006": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left upper arm structure.
  "368209003": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right upper arm structure.
  "34338003": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both ears.
  "40638003": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both eyes.
  "1290031003": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left eye.
  "1290032005": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right eye.
  "89644007": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left ear.
  "25577004": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right ear.
  "368588007": { broader: "89644007", lateralized: true, unqualified: "181178004", lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left auditory canal -> left ear.
  "368566007": { broader: "25577004", lateralized: true, unqualified: "181178004", lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right auditory canal -> right ear.
  "723608007": { broader: "1797002", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left anterior naris -> naris.
  "723609004": { broader: "1797002", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right anterior naris -> naris.
  "244506005": { broader: "1797002", lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Anterior nares -> naris.
  "1797002": { broader: "181195007" }, // Naris -> entire nose.
  "68426009": { broader: "181195007" }, // Nasal septum -> entire nose.
  "22335008": { broader: "56459004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left foot -> foot.
  "7769000": { broader: "56459004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right foot -> foot.
  "731075006": { broader: "56459004" }, // Entire sole of foot -> foot.
  "362804005": { broader: "56459004" }, // Heel -> foot.
  "723606006": { broader: "22335008", lateralized: true, unqualified: "362804005", lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left heel -> left foot.
  "723607002": { broader: "7769000", lateralized: true, unqualified: "362804005", lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right heel -> right foot.
};

/** Resolve existing anatomical identities, never a rendered direction or source phrase. */
function bodySiteSelectionIdentity(site: {
  coding?: FhirCoding; administrationTargetCount?: number
}): { siteCode: string; lateralityCode: string } | undefined {
  const coding = site.coding;
  if (!coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return undefined;
  const postcoordinated = parseSnomedBodySiteLateralityPostcoordinationCode(coding.code);
  if (postcoordinated) return postcoordinated;
  if (site.administrationTargetCount === 2 &&
      UNILATERAL_SITE_CODES.has(coding.code + "\0" + SNOMED_CT_LEFT_QUALIFIER_CODE) &&
      UNILATERAL_SITE_CODES.has(coding.code + "\0" + SNOMED_CT_RIGHT_QUALIFIER_CODE))
    return { siteCode: coding.code, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE };
  const refinement = BODY_SITE_REFINEMENTS[coding.code];
  return refinement?.lateralityCode
    ? { siteCode: refinement.unqualified ?? refinement.broader, lateralityCode: refinement.lateralityCode }
    : undefined;
}

/** Intrinsic multiplicity of a registered anatomical identity, independent of
 * an additionally supplied count or its provider-owned surface. */
export function bodySiteCodingTargetCount(coding: Pick<FhirCoding, "system" | "code"> | undefined): number | undefined {
  return bodySiteSelectionIdentity({ coding })?.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE
    ? 2 : undefined;
}

/** A bilateral identity states its count even without a declared one. */
export function registeredTargetCount(definition: BodySiteDefinition | undefined,
  coding: Pick<FhirCoding, "system" | "code"> | undefined = definition?.coding): number | undefined {
  return definition?.administrationTargetCount ?? bodySiteCodingTargetCount(coding);
}

/** Discrete doses distribute across paired targets; metric amounts are totals. */
export function doseUnitUsesTargetScope(
  unit: string | undefined, allocation?: CanonicalDoseExpr["allocation"]
): boolean {
  if (allocation === "total") return false;
  const kind = getDoseUnitKind(unit);
  return kind !== undefined && kind !== "metric" && kind !== "biologic_unit";
}

/** Resolve the existing discrete/metric policy only for a typed dose/site
 * composition. An imported explicit allocation always owns its meaning. */
export function doseAllocationForTargets(
  unit: string | undefined, targetCount: number | undefined,
  allocation?: CanonicalDoseExpr["allocation"]
): CanonicalDoseExpr["allocation"] {
  if (allocation !== undefined) return allocation;
  if (targetCount === undefined || targetCount <= 1) return undefined;
  return doseUnitUsesTargetScope(unit) ? "per-target" : "total";
}

export function usesExplicitPairedSiteWording(
  options?: Pick<FormatOptions, "pairedSiteWording" | "realizationMode">
): boolean {
  return options?.pairedSiteWording === "both" && options.realizationMode !== "roundtrip";
}

/** Optional wording for a recognized paired site whose dose already uses per-target text. */
export function pairedSiteDoseScope(
  count: number | undefined, site: ResolvedBodySitePhrase | undefined, locale: string
): string | undefined {
  const wording = site?.definition?.pairedDoseScopeI18n?.[locale];
  if (!wording || (count !== undefined && count !== 2)) return undefined;
  const intrinsicCount = site?.definition?.administrationTargetCount ?? bodySiteCodingTargetCount(site?.coding);
  return intrinsicCount === 2 ? wording : undefined;
}

/** Count qualifiers for the location actually selected by a renderer. The
 * caller supplies its resolved visible site and existing per-target wording;
 * independently supplied coding does not replace that wording's identity. */
export function bodySiteTargetScope(
  count: number | undefined,
  resolvedSite: Pick<ResolvedBodySitePhrase, "coding" | "definition"> | undefined,
  unit: string | undefined,
  perTargetWording: boolean,
  allocation?: CanonicalDoseExpr["allocation"]
): { count?: number; perTarget: boolean } | undefined {
  if (count !== undefined && count <= 1) return undefined;
  const intrinsicCount = bodySiteCodingTargetCount(resolvedSite?.coding);
  const definitionCount = resolvedSite?.definition?.administrationTargetCount ?? intrinsicCount;
  count ??= definitionCount;
  if (count === undefined || count <= 1) return undefined;
  const perTarget = !perTargetWording && doseUnitUsesTargetScope(unit, allocation);
  const explicitCount = count !== definitionCount ? count : undefined;
  return explicitCount !== undefined || perTarget ? { count: explicitCount, perTarget } : undefined;
}

function bodySiteSelectionBase(code: string): string {
  const refinement = BODY_SITE_REFINEMENTS[code];
  return refinement?.selectionEquivalentToBroader ? refinement.broader : code;
}

/** Anatomical selection is containment; it does not weaken exact site identity. */
export function bodySiteSelectionIncludes(target: CanonicalSiteExpr, member: CanonicalSiteExpr): boolean {
  const targetIdentity = bodySiteSelectionIdentity(target), memberIdentity = bodySiteSelectionIdentity(member);
  if (!targetIdentity || !memberIdentity ||
      bodySiteSelectionBase(targetIdentity.siteCode) !== bodySiteSelectionBase(memberIdentity.siteCode)) return false;
  if (targetIdentity.lateralityCode === memberIdentity.lateralityCode) {
    const omittedCount = targetIdentity.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE ? 2 : undefined;
    return normalizeAdministrationTargetCount(target.administrationTargetCount ?? omittedCount) ===
      normalizeAdministrationTargetCount(member.administrationTargetCount ?? omittedCount);
  }
  return targetIdentity.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE &&
    (target.administrationTargetCount === undefined || target.administrationTargetCount === 2) &&
    (memberIdentity.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE ||
      memberIdentity.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE) &&
    (member.administrationTargetCount === undefined || member.administrationTargetCount === 1);
}

const UNILATERAL_SITE_CODES = new Map<string, string>();
for (const code of Object.keys(BODY_SITE_REFINEMENTS)) {
  const definition = BODY_SITE_REFINEMENTS[code];
  if (definition.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE ||
      definition.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE)
    UNILATERAL_SITE_CODES.set((definition.unqualified ?? definition.broader) + "\0" + definition.lateralityCode, code);
}

const REGISTERED_BILATERAL_DEFINITIONS = new Map<string, BodySiteDefinition>();
for (const key of Object.keys(DEFAULT_BODY_SITE_SNOMED)) {
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  const coding = definition.coding;
  if (!coding?.code) continue;
  const identity = bodySiteSelectionIdentity(definition);
  const headCode = identity?.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE
    ? identity.siteCode : definition.administrationTargetCount === 2 ? coding.code : undefined;
  if (headCode) REGISTERED_BILATERAL_DEFINITIONS.set(
    (coding.system ?? SNOMED_SYSTEM) + "\0" + headCode, {
      ...definition, administrationTargetCount: registeredTargetCount(definition) });
}

/** Select paired anatomy from registered identity; provider wording is not a lookup key. */
export function registeredBilateralBodySiteDefinition(
  coding: BodySiteCode | undefined
): BodySiteDefinition | undefined {
  return coding?.code
    ? REGISTERED_BILATERAL_DEFINITIONS.get((coding.system ?? SNOMED_SYSTEM) + "\0" + coding.code)
    : undefined;
}

/** Only a complete registered unilateral nominal establishes an uncoded head.
 * An opaque custom definition or a differently scoped site stays independent. */
export function uncodedLateralSiteHead(
  site: CanonicalSiteExpr, configured?: Record<string, BodySiteDefinition>
): string | undefined {
  if (site.coding || site.source !== "text" || !site.text ||
      site.restrictions?.length || site.administrationTargetCount) return undefined;
  const key = normalizeBodySiteKey(site.text);
  const side = splitBodySiteLaterality(key);
  if (!side || side.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
  const spatial = site.spatialRelation;
  if (spatial) {
    // A registered attributive side can also be projected as a partitive.
    // Only its exact uncoded decomposition restates this same nominal.
    if (spatial.sourceText !== site.text || spatial.targetText !== side.baseText ||
        spatial.relationText !== BODY_SITE_ATTRIBUTIVE_LATERALITY.get(key.slice(0, key.indexOf(" "))) ||
        spatial.relationCoding || spatial.targetCoding || spatial.targetConcept ||
        spatial.relationSource || spatial.targetSource || spatial.relationTextSource ||
        spatial.targetTextSource || spatial.sourceTextSource || spatial.retainedExtension) return undefined;
  }
  const selected = DEFAULT_BODY_SITE_SNOMED[key], head = DEFAULT_BODY_SITE_SNOMED[side.baseText];
  return selected?.text === key && !selected.coding && head?.text === side.baseText &&
    !lookupBodySiteDefinition(configured, key) && !lookupBodySiteDefinition(configured, side.baseText)
    ? side.baseText : undefined;
}

/** A coordinated lateral daughter inherits the already selected anatomical head.
 * Prefer the registered unilateral code, then the same postcoordination as
 * the bilateral splitter. The inherited anatomy must resolve; source stays local. */
export function lateralBodySiteDefinition(
  site: CanonicalSiteExpr, lateralityCode: string, configured?: Record<string, BodySiteDefinition>
): (BodySiteDefinition & { lookupKey?: string }) | undefined {
  if ((site.coding && site.spatialRelation) || site.restrictions?.length) return undefined;
  let identity = bodySiteSelectionIdentity(site);
  // An exact local Coding of a registered unilateral nominal still
  // establishes its anatomical head. Opaque provider labels do not.
  if (!identity && site.coding?.code && site.text && configured && !site.administrationTargetCount) {
    const key = normalizeBodySiteKey(site.text);
    const local = lookupBodySiteDefinition(configured, key)?.coding;
    const stock = DEFAULT_BODY_SITE_SNOMED[key];
    if (stock && local?.code === site.coding.code && codingSystemWithSnomedDefault(local) === codingSystemWithSnomedDefault(site.coding))
      identity = bodySiteSelectionIdentity(stock);
  }
  // Some registered pairs ("left thigh"/"right thigh") have their own codes
  // without a laterality table entry. Select the registered opposite nominal.
  if (!identity && site.coding?.code && site.text) {
    const key = normalizeBodySiteKey(site.text);
    const side = BODY_SITE_LATERALITIES.find(entry => entry.code === lateralityCode);
    const own = BODY_SITE_LATERALITIES.find(entry => key.indexOf(entry.textPrefix + " ") === 0);
    const stock = own && DEFAULT_BODY_SITE_SNOMED[key];
    const local = configured && lookupBodySiteDefinition(configured, key)?.coding;
    // An exact configured Coding also identifies a registered uncoded side.
    if (side && own && stock && (stock.coding?.code === site.coding.code ||
        local?.code === site.coding.code && codingSystemWithSnomedDefault(local) === codingSystemWithSnomedDefault(site.coding))) {
      const paired = side.textPrefix + key.slice(own.textPrefix.length);
      const target = lookupBodySiteDefinition(configured, paired) ?? DEFAULT_BODY_SITE_SNOMED[paired];
      if (target?.coding?.code) return { ...target, text: target.text ?? paired, lookupKey: paired };
    }
  }
  if (!identity) {
    const head = uncodedLateralSiteHead(site, configured);
    if (!head || lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
    const side = BODY_SITE_LATERALITIES.find(entry => entry.code === lateralityCode);
    if (!side) return undefined;
    const key = side.textPrefix + " " + head;
    if (key === normalizeBodySiteKey(site.text!)) return undefined;
    const local = lookupBodySiteDefinition(configured, key);
    // A coding-only entry is named by the side it was selected for.
    if (local) return { ...local, text: local.text ?? key, lookupKey: key };
    const target = DEFAULT_BODY_SITE_SNOMED[key];
    return target?.text === key && !target.coding ? target : undefined;
  }
  const code = UNILATERAL_SITE_CODES.get(identity.siteCode + "\0" + lateralityCode) ??
    buildSnomedBodySiteLateralityPostcoordinationCode(identity.siteCode, lateralityCode);
  const coding = { system: SNOMED_SYSTEM, code };
  const text = getBodySiteText(coding);
  if (!text) return undefined;
  const key = normalizeBodySiteKey(text);
  const local = lookupBodySiteDefinition(configured, key);
  if (local) return { ...local, text: local.text ?? key, lookupKey: key };
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  return { ...definition, text, coding: { ...definition?.coding, ...coding } };
}

/** Split a typed bilateral administration only when a selective adjunct requires it. */
export function bilateralBodySiteTargets(site: CanonicalSiteExpr): CanonicalSiteExpr[] | undefined {
  const identity = bodySiteSelectionIdentity(site);
  if (identity?.lateralityCode !== SNOMED_CT_BILATERAL_QUALIFIER_CODE ||
      site.administrationTargetCount !== undefined && site.administrationTargetCount !== 2) return undefined;
  const targets: CanonicalSiteExpr[] = [];
  const authoredBase = bilateralBodySiteSourceBaseText(site.text,
    { system: site.coding?.system ?? SNOMED_SYSTEM, code: identity.siteCode });
  for (const laterality of [SNOMED_CT_LEFT_QUALIFIER_CODE, SNOMED_CT_RIGHT_QUALIFIER_CODE]) {
    const code = UNILATERAL_SITE_CODES.get(identity.siteCode + "\0" + laterality) ??
      buildSnomedBodySiteLateralityPostcoordinationCode(identity.siteCode, laterality);
    const coding = { system: site.coding?.system ?? SNOMED_SYSTEM, code };
    const text = (authoredBase ? bodySiteTextWithLaterality(authoredBase, laterality) : undefined) ??
      getBodySiteText(coding);
    if (!text) return undefined;
    const definition = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)];
    targets.push({ ...site, text, coding: { ...definition?.coding, ...coding },
      i18n: definition?.i18n, administrationTargetCount: undefined });
  }
  return targets;
}

function refinesBodySite(code: string, broader: string): boolean {
  for (let parent = BODY_SITE_REFINEMENTS[code]; parent; parent = BODY_SITE_REFINEMENTS[parent.broader]) {
    if (parent.broader === broader || parent.unqualified === broader) return true;
    if (parent.unqualified && refinesBodySite(parent.unqualified, broader)) return true;
  }
  return false;
}

function combinedBodySiteRefinement(textCode: string, codedCode: string | undefined): string | undefined {
  for (const code in BODY_SITE_REFINEMENTS) {
    const refinement = BODY_SITE_REFINEMENTS[code];
    if (refinement.unqualified && (
      refinement.unqualified === textCode && refinement.broader === codedCode ||
      refinement.unqualified === codedCode && refinement.broader === textCode
    )) return code;
  }
  return undefined;
}

/** Compare exact stock site labels only. A lateralized label can refine its
 * registered unqualified anatomy; a different code alone is not a conflict. */
function compatibleBodySiteText(text: string, coding: Pick<FhirCoding | FhirR6Coding, "system" | "_system" | "code"> | undefined): string | undefined {
  const key = normalizeBodySiteKey(text);
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  const textCode = definition?.coding;
  if (definition && !textCode?.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM) {
    const lateralized = parseSnomedBodySiteLateralityPostcoordinationCode(coding?.code);
    if (lateralized) {
      const refined = resolveBodySitePhrase(definition.text ?? text);
      const features = refined?.features;
      if (refined && features?.kind === "partitive" && features.attributive &&
          features.whole.coding?.code === lateralized.siteCode &&
          (features.whole.coding.system ?? SNOMED_SYSTEM) === SNOMED_SYSTEM) {
        const combined = bodySiteTextWithLaterality(refined.displayText, lateralized.lateralityCode, features);
        if (combined) return combined;
      }
    }
  }
  if (!textCode?.code || !coding?.code || textCode.code === coding.code ||
      codingSystemWithSnomedDefault(textCode) !== codingSystemWithSnomedDefault(coding)) return text;
  const codedIdentity = parseSnomedBodySiteLateralityPostcoordinationCode(coding.code);
  const codedCode = codedIdentity?.siteCode ?? coding.code;
  const canonical = definition.text ?? key;
  const textLaterality = splitBodySiteLaterality(canonical);
  // A declared refinement of an unqualified parent already preserves the
  // authored anatomy. It needs no rendered label or vocabulary lookup.
  if (!codedIdentity && !BODY_SITE_REFINEMENTS[codedCode]?.lateralityCode &&
      refinesBodySite(textCode.code, codedCode)) return text;
  const codedText = getBodySiteText(coding as BodySiteCode);
  // A postcoordinated identity supplies anatomy and laterality directly;
  // provider wording is only used to present the selected site.
  const registeredLaterality = !codedIdentity && codedText ? splitBodySiteLaterality(codedText) : undefined;
  const codedLaterality = codedIdentity?.lateralityCode ?? registeredLaterality?.lateralityCode;
  if (textLaterality && codedLaterality &&
      textLaterality.lateralityCode !== codedLaterality) return undefined;
  if (textCode.code === codedCode) return codedLaterality && !textLaterality ? codedText : text;
  const combined = combinedBodySiteRefinement(textCode.code, codedCode);
  if (combined) return getBodySiteText({ code: combined, system: coding.system }) ?? text;
  const textRefinement = BODY_SITE_REFINEMENTS[textCode.code];
  const codedRefinement = BODY_SITE_REFINEMENTS[codedCode];
  if (refinesBodySite(textCode.code, codedCode)) {
    return codedLaterality && !textLaterality
      ? bodySiteTextWithLaterality(definition.text ?? text, codedLaterality) ?? text : text;
  }
  if (refinesBodySite(codedCode, textCode.code)) {
    // A pure laterality refinement keeps the authored anatomical label.
    // A finer anatomical part still uses its own registered wording.
    const sameAnatomy = codedRefinement?.lateralized &&
      (codedRefinement.unqualified ?? codedRefinement.broader) === textCode.code;
    return sameAnatomy && codedLaterality && !textLaterality
      ? bodySiteTextWithLaterality(definition.text ?? text, codedLaterality) ?? codedText ?? text
      : codedText ?? text;
  }
  if (!textRefinement?.lateralized && !textLaterality && codedLaterality) {
    const parentCode = codedIdentity?.siteCode ?? (registeredLaterality
      ? DEFAULT_BODY_SITE_SNOMED[registeredLaterality.baseText]?.coding?.code : undefined);
    // Registered display labels can share an unqualified name while their
    // entire-part and structure codes remain distinct selection identities.
    if (parentCode && (parentCode === textCode.code || refinesBodySite(textCode.code, parentCode))) {
      const refined = bodySiteTextWithLaterality(definition.text ?? text, codedLaterality);
      if (refined) return refined;
    }
  }
  if (textRefinement && codedRefinement && textRefinement.broader === codedRefinement.broader) {
    if (!codedRefinement.lateralized) {
      const laterality = textRefinement.lateralityCode;
      return laterality && codedText
        ? codedLaterality ? codedText : bodySiteTextWithLaterality(codedText, laterality) ?? text
        : text;
    }
    // A paired refinement can agree with the registered paired broader site.
    const count = definition.administrationTargetCount;
    const codedCount = getBodySiteAdministrationTargetCount({ coding: { ...coding, code: coding.code } });
    if (count !== undefined && count > 1 && count === codedCount) return definition.text ?? text;
    if (!textRefinement.lateralized && codedCount === 2) {
      const pairedText = bodySiteTextWithLaterality(definition.text ?? text, SNOMED_CT_BILATERAL_QUALIFIER_CODE);
      const paired = pairedText ? DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(pairedText)] : undefined;
      if (paired?.coding?.code === textCode.code && paired.administrationTargetCount === codedCount) {
        return paired.text ?? pairedText;
      }
    }
  }
  const unqualified = textLaterality?.baseText;
  if (unqualified && unqualified !== canonical) {
    const baseCode = DEFAULT_BODY_SITE_SNOMED[unqualified]?.coding;
    if (baseCode?.code && codingSystemWithSnomedDefault(baseCode) === codingSystemWithSnomedDefault(coding)) {
      if (!codedRefinement?.lateralized && refinesBodySite(codedCode, baseCode.code) && codedText) {
        return codedLaterality ? codedText : bodySiteTextWithLaterality(codedText, textLaterality.lateralityCode);
      }
      if (baseCode.code === codedCode || refinesBodySite(baseCode.code, codedCode)) return text;
    }
  }
  // An incomplete refinement registry cannot establish a contradiction.
  // Proven laterality conflicts have already returned above.
  return text;
}

/** The side a source head names, by its sided wording or, for a local-language
 * name, by the registered identity of its anatomy. */
function sourceSiteSide(head: string): {
  prefix: "left" | "right" | "both"; baseCode: string | undefined; lateralityCode: string;
  localeWords: Readonly<Record<string, readonly string[]>>;
} | undefined {
  const key = normalizeBodySiteKey(head);
  const spelled = splitBodySiteLaterality(key);
  const spelledBase = spelled ? DEFAULT_BODY_SITE_SNOMED[spelled.baseText]?.coding?.code : undefined;
  // A registered alias can name sided anatomy whose unsided remainder is unregistered.
  const coding = spelledBase ? undefined : DEFAULT_BODY_SITE_SNOMED[key]?.coding;
  const identity = coding && bodySiteSelectionIdentity({ coding });
  const lateralityCode = spelled?.lateralityCode ?? identity?.lateralityCode;
  const side = BODY_SITE_LATERALITIES.find(entry => entry.code === lateralityCode);
  return side && { prefix: side.textPrefix, lateralityCode: side.code, localeWords: side.localeWords,
    baseCode: spelledBase ?? identity?.siteCode };
}

/** A broader selected anatomy may omit a side already owned by its source head.
 * Explicit selected laterality and unrelated anatomy retain their own authority. */
export function siteLabelKeepingSource(
  source: string, label: string, locale: string,
  wording?: Pick<InstructionActionLocaleAdapter, "bodySiteLaterality">
): string {
  const full = source.trim().toLowerCase(), short = label.trim().toLowerCase();
  if (!full || !short || full === short) return label;
  // A label that is only part of its own source omits a restriction or side.
  const at = full.indexOf(short);
  if (at >= 0 && (!at || full[at - 1] === " ") &&
      (at + short.length === full.length || full[at + short.length] === " ")) return source;
  // A translated nominal without the source's side keeps the source beside it.
  const side = sourceSiteSide(full);
  if (!side) return label;
  const language = locale.toLowerCase().split("-")[0];
  const prefix = side.prefix;
  const words = side.localeWords[language];
  if (words?.length) {
    const headShort = short.replace(/\([^)]*\)/g, " ");
    const requiresBoundary = BODY_SITE_LATERALITY_WORD_BOUNDARIES[language] === true;
    const hasWord = (word: string) => {
      if (!requiresBoundary) return headShort.indexOf(word) >= 0;
      let pos = headShort.indexOf(word);
      while (pos >= 0) {
        const before = pos === 0 || !/[\p{L}\p{N}]/u.test(headShort[pos - 1]);
        const after = pos + word.length === headShort.length || !/[\p{L}\p{N}]/u.test(headShort[pos + word.length]);
        if (before && after) return true;
        pos = headShort.indexOf(word, pos + 1);
      }
      return false;
    };
    if (words.some(hasWord)) return label;
  } else {
    // A registered provider can add its side; silence does not prove coverage.
    const sided = wording?.bodySiteLaterality?.(label, prefix);
    if (sided && sided !== label) return sided;
  }
  return label + " (" + source + ")";
}

export function bodySiteTextWithInheritedLaterality(
  text: BodySiteDefinition["text"], selectedCoding: BodySiteDefinition["coding"],
  sourceHead: string | undefined,
  wording?: Pick<InstructionActionLocaleAdapter, "bodySiteLaterality" | "bodySiteNominalModifiers">
): string | undefined {
  const inherited = sourceHead && sourceSiteSide(sourceHead);
  if (!text || !inherited || normalizeBodySiteKey(text) === sourceHead) return text;
  const resolved = resolveBodySitePhrase(text, undefined, { allowTerminalModifierInheritance: true });
  const selectedHead = resolved?.resolutionCanonical ?? normalizeBodySiteKey(text);
  // Registered aliases can have a different lookup key from their sided anatomy.
  if (splitBodySiteLaterality(selectedHead) ||
      resolved && splitBodySiteLaterality(resolved.canonical)) return text;
  const coding = selectedCoding ?? resolved?.coding;
  if (!coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return text;
  const selectedIdentity = bodySiteSelectionIdentity({ coding });
  // A coded side still belongs in a broader registered whole label. Opaque
  // or independently lateralized wording keeps its complete selected authority.
  if (selectedIdentity && (!resolved?.coding?.code ||
      codingSystemWithSnomedDefault(resolved.coding) !== SNOMED_SYSTEM ||
      !(resolved.coding.code === selectedIdentity.siteCode ||
        refinesBodySite(resolved.coding.code, selectedIdentity.siteCode)))) return text;
  // A recognized whole label for an unrelated anatomy cannot inherit this
  // side, even if the supplied generic Coding itself is compatible.
  if (!selectedIdentity && resolved?.coding?.code && resolved.coding.code !== coding.code &&
      !refinesBodySite(resolved.coding.code, coding.code) && !refinesBodySite(coding.code, resolved.coding.code)) return text;
  const codedText = !selectedIdentity && getBodySiteText(coding);
  if (codedText && splitBodySiteLaterality(codedText)) return text;
  const sourceBase = inherited.baseCode;
  const selectedBase = selectedIdentity?.siteCode ?? coding.code;
  if (!sourceBase || !(sourceBase === selectedBase ||
      refinesBodySite(sourceBase, selectedBase) || refinesBodySite(selectedBase, sourceBase))) return text;
  const laterality = selectedIdentity?.lateralityCode ?? inherited.lateralityCode;
  const lateralized = bodySiteTextWithLaterality(
    resolved?.nominalModifiers?.length ? resolved.resolutionCanonical : text,
    laterality, undefined, wording
  );
  return lateralized && resolved?.nominalModifiers?.length
    ? (wording ? wording.bodySiteNominalModifiers?.(lateralized, resolved.nominalModifiers)
      : composeBodySiteNominalModifiers(lateralized, resolved.nominalModifiers)) ||
      // The optional modifier hook must not discard a side already established
      // for the selected anatomy. Retain its complete label through the side owner.
      bodySiteTextWithLaterality(text, laterality, undefined, wording) || lateralized
    : lateralized ?? text;
}

function codingCoversWordingTarget(
  candidate: FhirCoding, targetCode: string,
  targetIdentity: ReturnType<typeof bodySiteSelectionIdentity>
): boolean {
  if (!candidate.code || codingSystemWithSnomedDefault(candidate) !== SNOMED_SYSTEM) return false;
  if (candidate.code === targetCode) return true;
  const candidateIdentity = bodySiteSelectionIdentity({ coding: candidate });
  if (targetIdentity && candidateIdentity &&
      targetIdentity.lateralityCode === candidateIdentity.lateralityCode &&
      (targetIdentity.siteCode === candidateIdentity.siteCode ||
        refinesBodySite(candidateIdentity.siteCode, targetIdentity.siteCode))) return true;
  return !targetIdentity && refinesBodySite(candidate.code, targetCode);
}

// Compile the immutable counted declarations once. These indexes contain
// only stock aliases and their declared refinement/laterality identities;
// they do not cache patient input or provider results.
const COUNTED_BODY_SITE_WORDING = (() => {
  type Index = { code: Map<string, string[]>; laterality: Map<string, Map<string, string[]>> };
  const counts = new Map<number, Index>();
  const ancestors = (code: string): Set<string> => {
    const result = new Set<string>([code]);
    for (const current of result) {
      const refinement = BODY_SITE_REFINEMENTS[current];
      if (refinement) {
        result.add(refinement.broader);
        if (refinement.unqualified) result.add(refinement.unqualified);
      }
    }
    return result;
  };
  const append = (index: Map<string, string[]>, code: string, aliases: string[]) => {
    const existing = index.get(code);
    if (existing) existing.push(...aliases);
    else index.set(code, aliases.slice());
  };
  for (const source of DEFAULT_BODY_SITE_SNOMED_SOURCE) {
    const definition = source.definition, coding = definition.coding;
    const count = registeredTargetCount(definition);
    if (!count || !coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) continue;
    const aliases: string[] = [];
    for (const name of source.names) {
      const alias = normalizeBodySiteKey(name);
      // The dictionary's last declaration still owns a repeated name.
      if (alias && DEFAULT_BODY_SITE_SNOMED[alias] === definition) aliases.push(" " + alias + " ");
    }
    if (!aliases.length) continue;
    let index = counts.get(count);
    if (!index) counts.set(count, index = { code: new Map(), laterality: new Map() });
    for (const code of ancestors(coding.code)) append(index.code, code, aliases);
    const identity = bodySiteSelectionIdentity({ coding });
    if (identity) {
      let lateralized = index.laterality.get(identity.lateralityCode);
      if (!lateralized) index.laterality.set(identity.lateralityCode, lateralized = new Map());
      for (const code of ancestors(identity.siteCode)) append(lateralized, code, aliases);
    }
  }
  return counts;
})();

function containsNegation(wording: string): boolean {
  const words = wording.trim().split(" ");
  return words.some((word, index) => directivesStartingWith(word, true).some(prefix =>
    prefix.polarity === AdvicePolarity.Negate && prefix.parts.every((part, offset) => words[index + offset] === part)));
}

/** A complete label or independently realized registered anatomy can retain
 * its coded target once. wordingCoding describes recognized rendered words,
 * never the separately supplied site coding. Broader wording retains laterality. */
export function bodySiteWordingIncludesTarget(
  text: string, coding: FhirCoding, wordingCoding?: FhirCoding, targetCount?: number
): boolean {
  if (!coding.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return false;
  const targetIdentity = bodySiteSelectionIdentity({ coding });
  if (!targetCount && wordingCoding && codingCoversWordingTarget(wordingCoding, coding.code, targetIdentity)) return true;
  const wording = " " + normalizeBodySiteKey(text) + " ";
  if (targetCount) {
    const index = COUNTED_BODY_SITE_WORDING.get(targetCount);
    const aliases = targetIdentity
      ? index?.laterality.get(targetIdentity.lateralityCode)?.get(targetIdentity.siteCode)
      : index?.code.get(coding.code);
    // A negated mention ("left heel only, not both heels") selects no pair,
    // while a separate clause ("not the neck; both knees") stays affirmative.
    if (aliases) {
      const clauses = text.split(/[;.]+/u).map(part => " " + normalizeBodySiteKey(part) + " ");
      for (const clause of clauses) {
        for (const alias of aliases) {
          const at = clause.indexOf(alias);
          if (at >= 0 && !containsNegation(clause.slice(0, at))) return true;
        }
      }
    }
    return false;
  }
  const codedText = !targetCount && getBodySiteText(coding);
  if (codedText && wording.includes(" " + normalizeBodySiteKey(codedText) + " ")) return true;
  for (const alias in DEFAULT_BODY_SITE_SNOMED) {
    if (!wording.includes(" " + alias + " ")) continue;
    const definition = DEFAULT_BODY_SITE_SNOMED[alias];
    if (targetCount && definition.administrationTargetCount !== targetCount) continue;
    const candidate = definition.coding;
    if (candidate && codingCoversWordingTarget(candidate, coding.code, targetIdentity)) return true;
  }
  return false;
}

export function bodySiteTextConflictsWithCoding(text: string, coding: Pick<FhirCoding | FhirR6Coding, "system" | "_system" | "code"> | undefined): boolean {
  return compatibleBodySiteText(text, coding) === undefined;
}

/** A registered anatomy supplies its stock translation. It cannot stand
 * for additional placement instructions in a display-only target. */
export function qualifiedBodySiteDisplay(
  coding: FhirCoding | FhirR6Coding | undefined, anatomy: string | undefined
): string | undefined {
  const display = coding?.display?.trim();
  if (!display || !anatomy || !coding?.code) return undefined;
  const key = normalizeBodySiteKey(anatomy);
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  if (!definition) {
    // A composed anatomy can be known without having a dictionary entry.
    const wording = normalizeBodySiteKey(display);
    return key && wording !== key && (" " + wording + " ").includes(" " + key + " ") ? display : undefined;
  }
  if (definition.coding?.display === display) return undefined;
  const wording = normalizeBodySiteKey(display);
  const named = DEFAULT_BODY_SITE_SNOMED[wording];
  if (key === wording) return undefined;
  if (named?.coding?.code === coding.code) {
    // A single code can cover either sole or both. Retain a registered
    // pair when the preferred anatomical name alone lacks that count.
    // A registered placement on the same code is a distinct site too.
    return named.administrationTargetCount && !definition.administrationTargetCount ||
      named.spatialRelation && !definition.spatialRelation ? display : undefined;
  }
  const stock = normalizeBodySiteKey(definition.coding?.display ?? "");
  if (stock === wording || wording.endsWith(" " + key) && stock.startsWith(wording + " ")) return undefined;
  // The terminology has already accounted for stock names and aliases.
  // Placement can precede or follow the anatomy, in any source language.
  return display;
}

/** A translated anatomy alone does not cover an independent placement.
 * A registered label for a pair is anatomy, not a placement. */
export function bodySitePlacement(coding: FhirCoding | FhirR6Coding | undefined): string | undefined {
  if (!coding?.display || !coding.code) return undefined;
  const display = qualifiedBodySiteDisplay(coding, getBodySiteText(coding as BodySiteCode));
  return display && DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(display)]?.coding?.code !== coding.code
    ? display : undefined;
}

/** Placement may qualify an anatomical target without naming its side. */
function placedBodySite(coding: FhirCoding | FhirR6Coding, anatomy: string, placementOverride?: string): string {
  const display = placementOverride ?? qualifiedBodySiteDisplay(coding, anatomy);
  if (!display) return anatomy;
  const selected = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(anatomy)];
  const target = { code: selected?.coding?.code ?? coding.code, system: codingSystemWithSnomedDefault(coding) };
  // A single anatomy code can name one site or a pair. Placement
  // replaces the selected label only if it also names the pair.
  const stock = getBodySiteText(coding as BodySiteCode);
  if (stock && normalizeBodySiteKey(stock) !== normalizeBodySiteKey(anatomy) &&
      display.toLowerCase().startsWith(stock.toLowerCase() + " (") && display.endsWith(")"))
    return anatomy + display.slice(stock.length);
  if ((!stock || normalizeBodySiteKey(stock) === normalizeBodySiteKey(anatomy) ||
      normalizeBodySiteKey(display).includes(normalizeBodySiteKey(anatomy)) || selected?.administrationTargetCount) &&
      bodySiteWordingIncludesTarget(display, target, undefined, selected?.administrationTargetCount)) return display;
  return anatomy + " (" + display + ")";
}

export function resolveBodySiteTargetText(
  site: string | SiteLike | FhirR6CodeableConcept | undefined,
  options?: BodySiteTargetCountOptions
): string | undefined {
  if (!site) {
    return undefined;
  }
  if (typeof site === "string") {
    return site;
  }
  const codings = "coding" in site ? site.coding : undefined;
  const coding = Array.isArray(codings)
    ? selectPreferredSiteCoding(site as FhirR6CodeableConcept)
    : codings;
  const text = "text" in site ? site.text : undefined;
  if (text) {
    const compatible = compatibleBodySiteText(text, coding);
    if (compatible !== undefined) {
      if (coding?.display && coding.code) {
        // A compatible refinement can supply the side missing from a
        // placement display. Stock wording of the broader code adds nothing.
        const selected = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(compatible)]?.coding?.code;
        if (selected === coding.code || selected && refinesBodySite(selected, coding.code) &&
            qualifiedBodySiteDisplay(coding, getBodySiteText(coding as BodySiteCode)))
          return placedBodySite(coding, compatible);
      }
      return compatible;
    }
  }
  if (coding?.code) {
    const cacheKey = !nativeTargetVocabulary(options) ? undefined :
      (codingSystemWithSnomedDefault(coding) ?? "") + "\0" + coding.code;
    let resolved: string | undefined;
    if (cacheKey !== undefined && defaultCodedSiteTexts.has(cacheKey)) {
      resolved = defaultCodedSiteTexts.get(cacheKey);
    } else {
      resolved = getBodySiteText(coding as BodySiteCode, { siteCodeMap: options?.siteCodeMap });
      if (cacheKey !== undefined) {
        if (defaultCodedSiteTexts.size >= TARGET_COUNT_CACHE_LIMIT) defaultCodedSiteTexts.clear();
        defaultCodedSiteTexts.set(cacheKey, resolved);
      }
    }
    if (resolved) return text ? resolved : placedBodySite(coding, resolved);
  }
  return text ?? coding?.display ?? (Array.isArray(codings) ? codings.find(value => value.display)?.display : undefined);
}

/** Realization may use a retained equivalent Coding's label without changing
 * the selected anatomical identity or materializing text into its wire carrier. */
export function resolveBodySiteSpatialTargetText(
  relation: BodySiteSpatialRelation, locale?: string
): string | undefined {
  let targetText = relation.targetText;
  const conceptText = relation.targetConcept?.text;
  if (targetText && conceptText && targetText !== conceptText) {
    const authored = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(targetText)];
    const retained = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(conceptText)];
    const authoredCode = authored?.coding, retainedCode = retained?.coding;
    if (authoredCode?.code && retainedCode?.code &&
        (authoredCode.system ?? SNOMED_SYSTEM) === (retainedCode.system ?? SNOMED_SYSTEM)) {
      const laterality = splitBodySiteLaterality(retained.text ?? conceptText);
      const unqualified = laterality && !splitBodySiteLaterality(authored.text ?? targetText)
        ? DEFAULT_BODY_SITE_SNOMED[laterality.baseText]?.coding?.code : undefined;
      if (refinesBodySite(retainedCode.code, authoredCode.code) ||
          unqualified && (unqualified === authoredCode.code || refinesBodySite(unqualified, authoredCode.code)))
        targetText = conceptText;
    }
  }
  const targetOrCoding = (targetText !== undefined && relation.targetCoding
    ? resolveBodySiteTargetText({ text: targetText, coding: relation.targetCoding })
    : targetText) ?? relation.targetCoding?.display ??
    resolveBodySiteTargetText({ coding: relation.targetCoding });
  const targetPlacement = targetText !== undefined && relation.targetCoding
    ? qualifiedBodySiteDisplay(relation.targetCoding, targetText) : undefined;
  const placedTarget = Boolean(
    targetPlacement && targetOrCoding !== undefined && targetOrCoding !== targetText &&
    targetOrCoding === placedBodySite(relation.targetCoding!, targetText!, targetPlacement)
  );
  const resolved = targetOrCoding ?? conceptText ??
    relation.targetConcept?.coding?.find(coding => coding.display)?.display;
  // A translation labels its own selected primitive, never a different
  // independently authored target or a coding-conflicting source label.
  const selectedConcept = resolved === conceptText &&
    (targetText === conceptText || targetOrCoding === undefined) ||
    targetText === undefined && conceptText === undefined &&
      (relation.targetCoding === undefined || !relation.targetCoding.display &&
        relation.targetConcept?.coding?.some(coding => coding.code !== undefined &&
          coding.code === relation.targetCoding?.code &&
          codingSystemWithSnomedDefault(coding) === codingSystemWithSnomedDefault(relation.targetCoding) &&
          coding.version === (relation.targetCoding as FhirCoding | undefined)?.version));
  if (locale && (resolved === targetText || placedTarget || selectedConcept)) {
    const translated = ((resolved === targetText || placedTarget) && targetText === relation.targetText
      ? getPrimitiveTranslation(relation.targetTextSource?._valueString, locale) : undefined) ??
      ((selectedConcept || (placedTarget && targetText === conceptText))
        ? getPrimitiveTranslation(relation.targetConcept?._text, locale) : undefined);
    const translatedPlacement = targetPlacement !== undefined
      ? getPrimitiveTranslation((relation.targetCoding as FhirCoding | undefined)?._display, locale)
      : undefined;
    if (translated !== undefined || (placedTarget && translatedPlacement !== undefined)) return placedTarget
      ? placedBodySite(relation.targetCoding!, translated ?? targetText!, translatedPlacement ?? targetPlacement)
      : translated;
  }
  if (locale && resolved !== undefined && targetText === undefined && conceptText === undefined) {
    const selectedCoding = resolved === relation.targetCoding?.display ? relation.targetCoding
      : targetOrCoding === undefined ? relation.targetConcept?.coding?.find(coding => coding.display === resolved) : undefined;
    const translated = getPrimitiveTranslation((selectedCoding as FhirCoding | undefined)?._display, locale);
    if (translated !== undefined) return translated;
  }
  return resolved;
}

export function buildBodySiteAdministrationTargetCountExtension(
  targetCount: number | undefined
): FhirExtension | undefined {
  const normalized = normalizeAdministrationTargetCount(targetCount);
  if (normalized === undefined) {
    return undefined;
  }
  return {
    url: BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL,
    valueInteger: normalized
  };
}

export function parseBodySiteAdministrationTargetCountExtension(
  concept: FhirR6CodeableConcept | { extension?: FhirExtension[] } | undefined
): number | undefined {
  const extensions = concept?.extension;
  if (!extensions?.length) return undefined;
  // Most sites have at most one extension. Inspect it directly without an
  // iterator/allocation; preserve first-match semantics for longer lists.
  if (extensions[0].url === BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL)
    return normalizeAdministrationTargetCount(extensions[0].valueInteger);
  for (let index = 1; index < extensions.length; index++) {
    const extension = extensions[index];
    if (extension.url === BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL)
      return normalizeAdministrationTargetCount(extension.valueInteger);
  }
  return undefined;
}

/** Both decoding a spatial label and inferring multiplicity may invoke
 * registered callbacks. Only retain and consult the stock vocabulary.
 * A provider can re-register itself during a lookup, so decide at entry. */
export function nativeTargetVocabulary(options?: BodySiteTargetCountOptions): boolean {
  return !options?.siteCodeMap && !hasCustomLocaleDetector && !hasCustomSiteCoordination && !hasCustomSiteWording;
}
const defaultTargetCounts = new Map<string, number>();
const defaultCodedSiteTexts = new Map<string, string | undefined>();
const TARGET_COUNT_CACHE_LIMIT=2048;
export function getBodySiteAdministrationTargetCount(
  site: string | SiteLike | FhirR6CodeableConcept | undefined,
  options?: BodySiteTargetCountOptions
): number | undefined {
  if (!site) {
    return undefined;
  }
  if(typeof site!=="string") {
    const fact=site as {administrationTargetCount?:number;extension?:FhirExtension[]};
    const explicitCount=fact.administrationTargetCount;
    // Ordinary FHIR concepts carry only the extension. Do not normalize an
    // absent internal count before reading that known final field.
    if(explicitCount!==undefined){
      const direct=normalizeAdministrationTargetCount(explicitCount);
      if(direct!==undefined)return direct;
    }
    const markers = fact.extension;
    if (markers?.length) {
      const first = markers[0];
      if (first.url === BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL) {
        // The single-extension path dominates ordinary clinical lookups.
        // Skip a helper call and iteration on that already-known final field.
        const value = first.valueInteger;
        if (value !== undefined && value >= 2 && Number.isFinite(value))
          return Math.trunc(value);
      } else for (let index = 1; index < markers.length; index++) {
        const marker = markers[index];
        if (marker.url !== BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL) continue;
        const count = normalizeAdministrationTargetCount(marker.valueInteger);
        if (count !== undefined) return count;
        break;
      }
    }
  }
  return inferredBodySiteTargetCount(site,options);
}

/** Only uncoded/unmarked inputs need text lookup and the bounded vocabulary
 * cache. Keep this heavier path out of the direct typed-count reader so
 * repeated explicit-count queries do not carry its parsing/cache machinery. */
function inferredBodySiteTargetCount(
  site:string|SiteLike|FhirR6CodeableConcept,options?:BodySiteTargetCountOptions
):number|undefined {
  const codings = typeof site === "string" ? undefined : site.coding;
  const coding = Array.isArray(codings)
    ? selectPreferredSiteCoding(site as FhirR6CodeableConcept)
    : codings;
  // A more specific paired anatomy can refine a broad code. A same-code
  // alias or placement alone cannot override an authored singular site.
  const authored = typeof site === "string" ? site : site.text && compatibleBodySiteText(site.text, coding);
  const paired = coding?.display && DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(coding.display)];
  const pairedCount = paired && (paired.administrationTargetCount ?? bodySiteCodingTargetCount(paired.coding));
  const refined = authored && paired && pairedCount && paired.coding?.code &&
    paired.coding.code !== coding?.code && resolveBodySiteTargetText(site, options) === coding?.display;
  const text = refined ? coding?.display : authored || resolveBodySiteTargetText(site, options);
  const key = text && nativeTargetVocabulary(options) ? (options?.bodySiteContext ?? "") + "\u0000" + text : undefined;
  const known = key === undefined ? undefined : defaultTargetCounts.get(key);
  let count: number | undefined;
  if (known !== undefined) count = known || undefined;
  else if (text) {
    const resolved = resolveBodySitePhrase(text, options?.siteCodeMap, {
      bodySiteContext: options?.bodySiteContext
    });
    count = normalizeAdministrationTargetCount(resolved?.definition?.administrationTargetCount);
    if (count === undefined) count = bodySiteCodingTargetCount(resolved?.definition?.coding);
    if (key !== undefined) {
      if (defaultTargetCounts.size >= TARGET_COUNT_CACHE_LIMIT)
        defaultTargetCounts.delete(defaultTargetCounts.keys().next().value!);
      defaultTargetCounts.set(key, count ?? 0);
    }
  }
  if (count !== undefined || typeof site === "string") return count;
  // A compatible anatomical refinement can retain the selected coding's
  // laterality even when its more specific label has no vocabulary count.
  const intrinsic = bodySiteCodingTargetCount(coding);
  // A repeated display is still one anatomical label. Distinct authored
  // text retains precedence over the selected coding's display.
  if (intrinsic || !text || site.text && site.text.trim() !== text.trim()) return intrinsic;
  // A paired alias can share a singular code. Its placement wording is
  // not part of the registered anatomy but must stay in the visible label.
  if (!coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return undefined;
  if (!bodySiteWordingIncludesTarget(text, { code: coding.code }, undefined, 2)) return undefined;
  // A singular selection from a paired anatomy does not prescribe both sides.
  const words = normalizeBodySiteKey(text).split(" ");
  for (let i = 1; i < words.length; i++) {
    const selector = words[i - 1];
    if (selector !== "1" && !BODY_SITE_SINGULAR_SELECTORS.has(selector) && DOSE_NUMBER_WORDS.get(selector) !== 1) continue;
    if (coordinationConnectorKind(words[i]) === "disjunction" || BODY_SITE_PARTITIVE_CONNECTORS.has(words[i])) return undefined;
    for (let len = 1; len <= 3 && i + len <= words.length; len++) {
      if (DEFAULT_BODY_SITE_SNOMED[words.slice(i, i + len).join(" ")]?.coding?.code === coding.code) return undefined;
    }
  }
  return 2;
}

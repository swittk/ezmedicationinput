import {
  BODY_SITE_REFINEMENTS, UNILATERAL_SITE_CODES, bodySiteCodingTargetCount,
  bodySiteSelectionIdentity, doseUnitUsesTargetScope, normalizeAdministrationTargetCount
} from "./body-site-selection";
import { BODY_SITE_ATTRIBUTIVE_LATERALITY } from "./hpsg/lexical-classes";
import { getPrimitiveTranslation, getPrimitiveTranslations } from "./fhir-translations";
import {isLocalizedLabel,localizedValue} from "./localization";
import { providerRevision } from "./native-callbacks";
import type { InstructionActionLocaleAdapter } from "./instruction-action-locale-adapter";
import { composeBodySiteNominalModifiers, lookupBodySiteDefinition, resolveBodySitePhraseMeaning, type ResolvedBodySitePhrase } from "./body-site-grammar";
import { bilateralBodySiteSourceBaseText, bodySiteTextWithLaterality, getBodySiteText, registeredBodySiteCoding } from "./body-site-lookup";
import { BODY_SITE_LATERALITIES, DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, splitBodySiteLaterality } from "./maps";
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

const REGISTERED_BILATERAL_DEFINITIONS = new Map<string, BodySiteDefinition>();
for (const key of Object.keys(DEFAULT_BODY_SITE_SNOMED)) {
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  const coding = definition.coding;
  if (!coding?.code) continue;
  const identity = bodySiteSelectionIdentity(definition);
  const headCode = identity?.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE
    ? identity.siteCode : definition.administrationTargetCount === 2 ? coding.code : undefined;
  if (headCode) REGISTERED_BILATERAL_DEFINITIONS.set(
    (coding.system ?? SNOMED_SYSTEM) + "\0" + headCode, definition);
}

/** Select paired anatomy from registered identity; provider wording is not a lookup key. */
export function registeredBilateralBodySiteDefinition(
  coding: BodySiteCode | undefined
): BodySiteDefinition | undefined {
  return coding?.code
    ? REGISTERED_BILATERAL_DEFINITIONS.get((coding.system ?? SNOMED_SYSTEM) + "\0" + coding.code)
    : undefined;
}

type LateralSiteSource = Pick<CanonicalSiteExpr,
  "source" | "text" | "spatialRelation" | "restrictions" | "administrationTargetCount"> & {
    coding?: FhirCoding;
    lookupRequest?: import("./types").SiteCodeLookupRequest;
  };

/** Only a complete registered unilateral nominal establishes an uncoded head.
 * An opaque custom definition or a differently scoped site stays independent. */
function uncodedLateralSiteHead(
  site: LateralSiteSource, configured?: Record<string, BodySiteDefinition>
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
  if (selected?.text !== key || selected.coding || head?.text !== side.baseText) return undefined;
  const label = lookupBodySiteDefinition(configured, key);
  if (label) {
    // A local translation of the same selected nominal preserves its head.
    // A display string alone cannot establish the anatomical identity.
    const request = site.lookupRequest;
    if (!request || request.isProbe || request.nominalModifiers?.length ||
        request.canonical !== key || normalizeBodySiteKey(request.text) !== key ||
        label.text !== site.text || label.routeHint && label.routeHint !== selected.routeHint ||
        Object.keys(label).some(k => k !== "text" && k !== "i18n" && k !== "routeHint" && k !== "aliases"))
      return undefined;
  }
  return lookupBodySiteDefinition(configured, side.baseText) ? undefined : side.baseText;
}

/** An exact configured coding can still select a registered nominal.
 * Match both the authored request and the resolved coding. Neither a
 * provider label nor an unrelated anatomical code can supply this head. */
function locallyCodedSite(
  site: LateralSiteSource, configured?: Record<string, BodySiteDefinition>
): BodySiteDefinition | undefined {
  const request = site.lookupRequest, coding = site.coding;
  if (!configured || !coding?.code || !site.text || site.source !== "text" || site.administrationTargetCount ||
      !request || request.isProbe || request.nominalModifiers?.length) return undefined;
  const stock = DEFAULT_BODY_SITE_SNOMED[request.canonical];
  if (!stock || DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(site.text)] !== stock ||
      normalizeBodySiteKey(request.text) !== request.canonical) return undefined;
  const system = codingSystemWithSnomedDefault(coding);
  const local = lookupBodySiteDefinition(configured, request.canonical);
  if (!system || local?.coding?.code !== coding.code || codingSystemWithSnomedDefault(local.coding) !== system ||
      local.routeHint && local.routeHint !== stock.routeHint ||
      registeredBodySiteCoding({ system, code: coding.code })) return undefined;
  return stock;
}

export function unilateralBodySiteComplement(word: string) {
  return BODY_SITE_LATERALITIES.find(value =>
    value.textPrefix === word && value.code !== SNOMED_CT_BILATERAL_QUALIFIER_CODE);
}

/** A coordinated lateral daughter inherits the already selected anatomical head.
 * Only registered plain unilateral anatomy supplies a target; source stays local. */
export function lateralBodySiteDefinition(
  site: LateralSiteSource, lateralityCode: string, configured?: Record<string, BodySiteDefinition>
): BodySiteDefinition | undefined {
  if ((site.coding && site.spatialRelation) || site.restrictions?.length) return undefined;
  let identity = bodySiteSelectionIdentity(site);
  const nominal = !identity && locallyCodedSite(site, configured);
  if (nominal) {
    identity = bodySiteSelectionIdentity(nominal);
    if (identity?.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
  }
  if (!identity) {
    const head = nominal ? uncodedLateralSiteHead({ ...nominal, source: "text" })
      : uncodedLateralSiteHead(site, configured);
    if (nominal && head && lookupBodySiteDefinition(configured, head)) return undefined;
    if (!head || lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
    const side = BODY_SITE_LATERALITIES.find(entry => entry.code === lateralityCode);
    if (!side) return undefined;
    const key = side.textPrefix + " " + head;
    const target = DEFAULT_BODY_SITE_SNOMED[key];
    return key !== normalizeBodySiteKey(site.text!) && target?.text === key && !target.coding
      ? target : undefined;
  }
  const code = identity && UNILATERAL_SITE_CODES.get(identity.siteCode + "\0" + lateralityCode);
  if (!code) {
    // A registered postcoordinated side can have a registered partner
    // without an additional precoordinated equivalent.
    const side = BODY_SITE_LATERALITIES.find(entry => entry.code === lateralityCode);
    const selected = site.text && splitBodySiteLaterality(normalizeBodySiteKey(site.text));
    if (!side || !selected || selected.lateralityCode !== identity.lateralityCode) return undefined;
    const target = DEFAULT_BODY_SITE_SNOMED[side.textPrefix + " " + selected.baseText];
    const other = target && bodySiteSelectionIdentity(target);
    return other?.siteCode === identity.siteCode && other.lateralityCode === lateralityCode ? target : undefined;
  }
  const coding = { system: SNOMED_SYSTEM, code };
  const text = getBodySiteText(coding);
  if (!text) return undefined;
  const definition = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)];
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
      const refined = resolveBodySitePhraseMeaning(definition.text ?? text);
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

/** A broader selected anatomy may omit a side already owned by its source head.
 * Explicit selected laterality and unrelated anatomy retain their own authority. */
export function bodySiteTextWithInheritedLaterality(
  text: BodySiteDefinition["text"], selectedCoding: BodySiteDefinition["coding"],
  sourceHead: string | undefined,
  wording?: Pick<InstructionActionLocaleAdapter, "bodySiteLaterality" | "bodySiteNominalModifiers">
): string | undefined {
  const inherited = sourceHead && splitBodySiteLaterality(sourceHead);
  if (!text || !inherited || normalizeBodySiteKey(text) === sourceHead) return text;
  const resolved = resolveBodySitePhraseMeaning(text, undefined, { allowTerminalModifierInheritance: true });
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
  const sourceBase = DEFAULT_BODY_SITE_SNOMED[inherited.baseText]?.coding;
  const selectedBase = selectedIdentity?.siteCode ?? coding.code;
  if (!sourceBase?.code || !(sourceBase.code === selectedBase ||
      refinesBodySite(sourceBase.code, selectedBase) || refinesBodySite(selectedBase, sourceBase.code))) return text;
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

/** A complete label or independently realized registered anatomy can retain
 * its coded target once. wordingCoding describes recognized rendered words,
 * never the separately supplied site coding. Broader wording retains laterality. */
export function bodySiteWordingIncludesTarget(
  text: string, coding: FhirCoding, wordingCoding?: FhirCoding
): boolean {
  if (!coding.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return false;
  const targetIdentity = bodySiteSelectionIdentity({ coding });
  if (wordingCoding && codingCoversWordingTarget(wordingCoding, coding.code, targetIdentity)) return true;
  const wording = " " + normalizeBodySiteKey(text) + " ";
  const codedText = getBodySiteText(coding);
  return includesSelectedAnatomy(wording, coding.code, targetIdentity, codedText);
}

function includesSelectedAnatomy(
  wording: string, code: string, targetIdentity: ReturnType<typeof bodySiteSelectionIdentity>,
  codedText: string | undefined, targetCount?: number
): boolean {
  if (codedText && wording.includes(" " + normalizeBodySiteKey(codedText) + " ")) return true;
  for (const alias in DEFAULT_BODY_SITE_SNOMED) {
    if (!wording.includes(" " + alias + " ")) continue;
    const definition = DEFAULT_BODY_SITE_SNOMED[alias];
    if (targetCount !== undefined && definition.administrationTargetCount !== targetCount) continue;
    const candidate = definition.coding;
    if (candidate && codingCoversWordingTarget(candidate, code, targetIdentity)) return true;
  }
  return false;
}

export function bodySiteTextConflictsWithCoding(text: string, coding: Pick<FhirCoding | FhirR6Coding, "system" | "_system" | "code"> | undefined): boolean {
  return compatibleBodySiteText(text, coding) === undefined;
}

/** Retain a display that qualifies the selected anatomy. The anatomical
 * target and its count still come from the original concept. */
export function qualifiedSiteDisplay(
  coding: FhirCoding | FhirR6Coding | undefined, anatomy: string | undefined, authored?: string
): string | undefined {
  const display = coding?.display?.trim();
  if (!display || !anatomy || !coding?.code) return undefined;
  // An explicit qualified label owns its modifiers. A bare registered
  // synonym of this very same site still needs its display's placement.
  if (authored?.trim()) {
    const named = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(authored)];
    if (named?.coding?.code !== coding.code || named.administrationTargetCount ||
        codingSystemWithSnomedDefault(coding) !== codingSystemWithSnomedDefault(named.coding)) return undefined;
  }
  const key = normalizeBodySiteKey(anatomy);
  const definition = DEFAULT_BODY_SITE_SNOMED[key];
  if (!definition || definition.coding?.display === display) return undefined;
  const wording = normalizeBodySiteKey(display);
  if (key === wording || DEFAULT_BODY_SITE_SNOMED[wording]?.coding?.code === coding.code) return undefined;
  const stock = normalizeBodySiteKey(definition.coding?.display ?? "");
  if (stock === wording || wording.endsWith(" " + key) && stock.startsWith(wording + " ")) return undefined;
  // A qualifier can also precede the selected anatomy or surround it.
  // Reuse the resolved label without asking the renderer to identify it.
  if (wording.startsWith(key + " ")) return display;
  if (codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return undefined;
  const target = bodySiteSelectionIdentity({ coding: { system: SNOMED_SYSTEM, code: coding.code } });
  if (includesSelectedAnatomy(" " + wording + " ", coding.code, target, anatomy)) return display;
  // A placement alone cannot replace the selected anatomy or its side.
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
    if (compatible !== undefined) return compatible;
  }
  if (coding?.code) {
    refreshTargetVocabulary();
    const cacheKey = options?.siteCodeMap ? undefined :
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
    if (resolved) return resolved;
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
  if (locale && (resolved === targetText || selectedConcept)) {
    const translated = (resolved === targetText && targetText === relation.targetText
      ? getPrimitiveTranslation(relation.targetTextSource?._valueString, locale) : undefined) ??
      (selectedConcept
        ? getPrimitiveTranslation(relation.targetConcept?._text, locale) : undefined);
    if (translated !== undefined) return translated;
    const labels=relation.targetCoding?.i18n ?? getPrimitiveTranslations((relation.targetCoding as FhirCoding | undefined)?._display);
    if (isLocalizedLabel(labels,resolved)) {
      const nominal=localizedValue(labels,locale);
      if(nominal!==undefined)return nominal;
    }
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

/** Default body-site grammar is stable between registrations; keyed text/context results are
 * inexpensive immutable facts. Custom maps deliberately bypass this cache,
 * and changing an imported object's text creates a different key (no stale
 * object-identity memoization). Limit memory to a small bounded vocabulary. */
const defaultTargetCounts=new Map<string,number>();
const defaultCodedSiteTexts = new Map<string, string | undefined>();
let targetRevision = -1;
const TARGET_COUNT_CACHE_LIMIT=2048;
// Both terminology and target inference may consult registered wording.
// Registration between calls changes the vocabulary for both caches.
function refreshTargetVocabulary(): void {
  if (targetRevision !== providerRevision) {
    defaultCodedSiteTexts.clear();
    defaultTargetCounts.clear();
    targetRevision = providerRevision;
  }
}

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
  const text = resolveBodySiteTargetText(site, options);
  const key=text && !options?.siteCodeMap?(options?.bodySiteContext??"")+"\u0000"+text:undefined;
  refreshTargetVocabulary();
  const known = key === undefined ? undefined : defaultTargetCounts.get(key);
  let count: number | undefined;
  if (known !== undefined) count = known || undefined;
  else if (text) {
    const resolved = resolveBodySitePhraseMeaning(text, options?.siteCodeMap, {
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
  const codings = site.coding;
  const coding = Array.isArray(codings)
    ? selectPreferredSiteCoding(site as FhirR6CodeableConcept)
    : codings;
  const intrinsic = bodySiteCodingTargetCount(coding);
  const display = coding?.display?.trim();
  if (intrinsic || site.text || !display || !coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM)
    return intrinsic;
  // A paired alias and its singular anatomy may share a code. A qualified
  // display must name a registered pair compatible with this selected site.
  const target = bodySiteSelectionIdentity({ coding: { code: coding.code } });
  return includesSelectedAnatomy(" " + normalizeBodySiteKey(display) + " ", coding.code, target, undefined, 2)
    ? 2 : undefined;
}

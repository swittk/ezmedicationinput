import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { CanonicalPrnReasonExpr, type BodySiteSpatialRelation, type SymptomDefinition, type FhirCoding } from "./types";
import { baseLanguageTag, localizedValue } from "./localization";
import { inferMedicationLocale } from "./locale-detection";
import { joinLocalizedTokens, localeRealizationProfile } from "./locale-realization";
import { ACTION_COORDINATION_CONNECTORS, ACTION_COORDINATION_CONNECTOR_I18N, PRN_REASON_SITE_CONNECTORS } from "./hpsg/lexical-classes";
import { lexInput } from "./lexer/lex";
import { DEFAULT_SYMPTOM_ENTRIES, defaultSymptomForWording, defaultSymptomTextTranslations, matchesDefaultSymptomWording, normalizeSymptomKey, readDefaultSymptomDefinition, resolveSymptomDefinition } from "./symptom-terminology";
import { resolveBodySitePhrase, withoutBodySiteNominalArticles, type ResolvedBodySitePhrase } from "./body-site-grammar";
import { bodySiteWordingIncludesTarget, resolveBodySiteSpatialTargetText } from "./body-site-target";
import { getBodySiteText } from "./body-site-lookup";
import { parseSnomedFindingSitePostcoordinationCode } from "./snomed-postcoordination";
import { getBodySiteRelationRealization, getRelationLocaleLexemeAliases, normalizeBodySiteRelation } from "./relation-terminology";
import { medicationConditionLexicalFeatures, normalizeMedicationConditionStateText } from "./medication-condition";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { equalStructuredValues } from "./stable-structure";


export function getCanonicalPrnReasonText(reason: CanonicalPrnReasonExpr | undefined): string | undefined {
  return reason?.text ?? reason?.coding?.display;
}

export function joinCanonicalPrnReasonTexts(
  reasons: CanonicalPrnReasonExpr[] | undefined,
  conjunction = "or"
): string | undefined {
  if (!reasons?.length) {
    return undefined;
  }
  const texts: string[] = [];
  for (const reason of reasons) {
    const text = getCanonicalPrnReasonText(reason)?.trim();
    if (!text) {
      continue;
    }
    texts.push(text);
  }
  switch (texts.length) {
    case 0:
      return undefined;
    case 1:
      return texts[0];
    case 2:
      return `${texts[0]} ${conjunction} ${texts[1]}`;
    default: {
      let combined = "";
      for (let index = 0; index < texts.length; index += 1) {
        if (index === 0) {
          combined = texts[index];
          continue;
        }
        if (index === texts.length - 1) {
          combined += ` ${conjunction} ${texts[index]}`;
          continue;
        }
        combined += `, ${texts[index]}`;
      }
      return combined;
    }
  }
}

export function getPreferredCanonicalPrnReasonText(
  reason: CanonicalPrnReasonExpr | undefined,
  reasons: CanonicalPrnReasonExpr[] | undefined,
  conjunction = "or"
): string | undefined {
  const direct = getCanonicalPrnReasonText(reason)?.trim();
  if (!reasons?.length) {
    return direct;
  }
  if (!direct) {
    return joinCanonicalPrnReasonTexts(reasons, conjunction);
  }
  const coordinated = /[,/;]/.test(direct) || lexInput(direct).some((token) =>
    ACTION_COORDINATION_CONNECTORS.has(token.canonical ?? token.lower)
  );
  return coordinated ? joinCanonicalPrnReasonTexts(reasons, conjunction) : direct;
}

/** A registered finding can supply only the noun of a finite state.
 * Keep that distinction when deciding which selected clause owns wording. */
export function conditionFindingSelection(
  system: string, code: string, name: string, sourceLanguage?: string
): { definition: Readonly<SymptomDefinition>; predicateLanguage?: string } | undefined {
  const exact = defaultSymptomForWording(system, code, name);
  if (exact) return { definition: exact };
  if (!name) return undefined;
  const language = sourceLanguage ?? inferMedicationLocale(name, "en");
  const nominal = normalizeMedicationConditionStateText(name, medicationConditionLexicalFeatures(language), true);
  if (!nominal || nominal === name) return undefined;
  const definition = defaultSymptomForWording(system, code, nominal);
  if (!definition) return undefined;
  return name.startsWith(nominal) ? { definition, predicateLanguage: language } : { definition };
}

/** A term can translate the finding, but must not shorten a complete
 * predicate in its own language when no other owner supplies it. */
export function resolveConditionFindingWording(
  system: string, code: string, name: string, locale?: string
): Readonly<SymptomDefinition> | undefined {
  const selected = conditionFindingSelection(system, code, name);
  return locale && selected?.predicateLanguage === baseLanguageTag(locale) ? undefined : selected?.definition;
}

/** A finding translation does not cover independently supplied state wording.
 * A complete same-finding absent sentence can cover the negative wording;
 * an absent sentence about another finding remains independent. */
export function retainedStateQualifier(
  name: string, text: string, coding: FhirCoding | undefined,
  definition: Readonly<SymptomDefinition>, expected: boolean
): { text: string; coversAbsence: boolean; qualifiesSameFinding:boolean } | undefined {
  const source = text?.trim();
  if (!source || source === name) return undefined;
  const locale = inferMedicationLocale(source);
  const absent = medicationConditionLexicalFeatures(locale).absentStateName?.(source);
  const system = codingSystemWithSnomedDefault(coding);
  const body=absent||source,features=medicationConditionLexicalFeatures(locale);
  const unqualified=normalizeMedicationConditionStateText(body,features,true,true);
  const covered=defaultSymptomForWording(system,coding?.code,unqualified);
  if(covered&&covered.text===definition.text)return undefined;
  const selected=system&&coding?.code&&conditionFindingSelection(system,coding.code,body,locale)?.definition;
  const qualifiesSameFinding=!!selected&&selected.text===definition.text;
  // A supported Boolean edit can invalidate the old external sentence's
  // polarity without invalidating its condition qualifier (e.g. severity).
  // The normalized direction follows the typed Boolean, never the stale sign.
  return {text:expected&&absent&&qualifiesSameFinding?body:source,qualifiesSameFinding,coversAbsence:!expected&&!!absent&&(qualifiesSameFinding||
    hasQualifiedPrnWording(absent,definition.text,definition.i18n??{},locale))};
}

/** Match the complete registered symptom, allowing only its existing predicative state lead. */
export function resolveWholePrnSymptom(
  text: string | undefined,
  lookup: (surface: string) => Readonly<SymptomDefinition> | undefined = resolveSymptomDefinition
): SymptomDefinition | undefined {
  if (!text) return undefined;
  let definition = lookup(text);
  if (!definition) {
    // A registered state lead can wrap the same complete symptom label.
    const stateText = normalizeMedicationConditionStateText(text,
      medicationConditionLexicalFeatures(inferMedicationLocale(text, "en")));
    if (stateText !== text) definition = lookup(stateText);
  }
  return definition;
}

/** A Coding label describes its focus, not an independently authored
 * complete reason. Only the same complete display/stock label can provide
 * fallback wording or translation. */
export function prnReasonCodingCoversText(
  reason: CanonicalPrnReasonExpr, wholeSymptom?: Readonly<SymptomDefinition> | null
): boolean {
  const coding = reason.coding;
  if (!coding) return false;
  const text = reason.text?.trim();
  if (!text || coding.display && normalizeSymptomKey(text) === normalizeSymptomKey(coding.display))
    return true;
  const definition = wholeSymptom === undefined
    ? resolveWholePrnSymptom(text, readDefaultSymptomDefinition) : wholeSymptom;
  return wholeSymptomMatchesStockCoding(coding, definition);
}

function wholeSymptomMatchesStockCoding(
  coding: NonNullable<CanonicalPrnReasonExpr["coding"]>, definition: Readonly<SymptomDefinition> | null | undefined
): boolean {
  const system = codingSystemWithSnomedDefault(coding);
  return Boolean(definition?.coding?.code && definition.coding.code === coding.code &&
    codingSystemWithSnomedDefault(definition.coding) === system &&
    system && coding.code && matchesDefaultSymptomWording(system, coding.code,
      definition.text ?? definition.coding.display ?? ""));
}

/** Only this selected nominal proof licenses the same presentation after export. */
export function hasCurrentNominalPrnWording(reason: CanonicalPrnReasonExpr): boolean {
  const proof = reason.nominalWording;
  return Boolean(proof && equalStructuredValues(reason.predicate, proof.predicate) &&
    reason.text === proof.text && equalStructuredValues(reason.coding, proof.coding) &&
    equalStructuredValues(reason.i18n, proof.i18n));
}

/** Reconcile the selected nominal's derived fields with its current predicate.
 * Independently edited reason fields remain independent. Source text and the
 * original proof stay on the caller's syntax; this is only the current view. */
export function currentNominalPrnReason(reason: CanonicalPrnReasonExpr | undefined): CanonicalPrnReasonExpr | undefined {
  const proof = reason?.nominalWording;
  if (!reason || !proof || hasCurrentNominalPrnWording(reason)) return reason;
  const current = { ...reason };
  delete current.nominalWording;
  const predicate = reason.predicate;
  if (predicate && reason.text === proof.text && equalStructuredValues(reason.coding, proof.coding) &&
      equalStructuredValues(reason.i18n, proof.i18n)) {
    current.text = predicate.text;
    current.coding = "role" in predicate ? predicate.coding : undefined;
    current.i18n = undefined;
  }
  return current;
}

/** A text-only indication has an explicit Need owner, not an inferred IF.
 * For a jointly stated nominal, retain each uncoded operand exactly; a
 * sibling's code or translation is never a code/translation of the whole. */
export function hasLiteralNominalReason(reason:CanonicalPrnReasonExpr):boolean {
  if(reason.predicate || reason.triggerPhase || reason.spatialRelation || reason.coding?.code) return false;
  const group=reason.conjunction;
  if(!group) return !!reason.text && !reason.i18n;
  let literal=false;
  for(const part of group.operands){
    if(!("role" in part) || part.aspect || part.measurement || part.quantity || !part.text) return false;
    if(!part.coding?.code && !part.i18n) literal=true;
  }
  return literal;
}

export function literalNominalGroupWording(reason:CanonicalPrnReasonExpr,locale:string):string|undefined {
  if(!reason.conjunction || !hasLiteralNominalReason(reason) || reason.text!==reason.conjunction.text) return;
  const supplied=localizedValue(reason.i18n,locale);if(supplied)return supplied;
  const parts:string[]=[];
  for(const leaf of reason.conjunction.operands){
    if(!("role" in leaf))return;
    parts.push(getLocalizedCanonicalPrnReasonText({text:leaf.text,coding:leaf.coding,i18n:leaf.i18n},undefined,locale)??leaf.text);
  }
  return getInstructionActionLocaleAdapter(locale).joinConditionOperands?.("all",parts);
}

/** Inflect only the typed selected predicate of this same finding.
 * An independent concept label cannot supply an aspect or a finite form. */
export function prnPredicateWording(reason: CanonicalPrnReasonExpr, locale: string, repeatedLead?: string): string | undefined {
  const p = reason.predicate ?? reason.conjunction;
  if (!p || hasCurrentNominalPrnWording(reason) || reason.triggerPhase || reason.spatialRelation || reason.text !== p.text) return undefined;
  const adapter = getInstructionActionLocaleAdapter(locale);
  if (baseLanguageTag(adapter.locale) !== baseLanguageTag(locale)) return undefined;
  if ("operator" in p) {
    // A resolved whole indication (including a provider translation)
    // already owns the complete wording. Do not inflect its parts again.
    if (p.operator !== "all" || p.operands.length < 2 || reason.coding || reason.i18n ||
        !adapter.joinConditionOperands) return undefined;
    const parts: string[] = [];
    for (const leaf of p.operands) {
      if (!("role" in leaf) || !leaf.coding?.code || leaf.measurement || leaf.quantity) return undefined;
      const member = { text: leaf.text, coding: leaf.coding };
      const nominal = !leaf.aspect && resolveWholePrnSymptom(leaf.text, readDefaultSymptomDefinition);
      const body = nominal && prnReasonCodingCoversText(member, nominal)
        ? localizedValue(nominal.i18n, locale) && localizedValue(nominal.conditionI18n, locale) ||
          getLocalizedCanonicalPrnReasonText(member, undefined, locale)
        : prnPredicateWording({ ...member, predicate: leaf }, locale);
      if (!body) return undefined;
      // An overt lead prevents a closing aspect from extending to an
      // earlier unqualified finding on the next reading.
      parts.push(parts.length && repeatedLead ? adapter.joinConditionLead(repeatedLead, body) : body);
    }
    return adapter.joinConditionOperands("all", parts);
  }
  if (p.measurement || p.quantity || !p.coding?.code || p.coding.code !== reason.coding?.code ||
      codingSystemWithSnomedDefault(p.coding) !== codingSystemWithSnomedDefault(reason.coding)) return undefined;
  const definition = defaultSymptomForWording(codingSystemWithSnomedDefault(p.coding), p.coding.code, p.normalized ?? p.text);
  const label = localizedValue(definition?.i18n, locale);
  const form = localizedValue(p.i18n, locale);
  const supplied = localizedValue(reason.i18n, locale);
  if (supplied && supplied !== label && supplied !== form) return supplied;
  if (!p.aspect && inferMedicationLocale(p.text) === baseLanguageTag(locale)) return p.text;
  // A translated noun alone cannot supply a finite complement.
  if (!p.aspect && !form) return undefined;
  const base = label ?? (p.normalized && adapter.fallbackConceptDisplay?.(p.normalized)) ?? form;
  if (!base) return undefined;
  const body = adapter.renderConditionBody(base, p.aspect === "worsens" ? undefined : form, p.aspect === "persists");
  return p.aspect === "worsens" ? adapter.renderConditionWorsening?.(body) : body;
}

export function getPrnReasonTextFallbackI18n(
  reason: CanonicalPrnReasonExpr, locale?: string
): Record<string, string> | undefined {
  if (locale && (reason.predicate || reason.conjunction)) {
    const predicate = prnPredicateWording(reason, locale);
    if (predicate) return { [locale]: predicate };
  }
  const i18n = reason.coding?.i18n;
  // Consult stock labels only after the requested locale has missed the
  // supplied wording. A US label can satisfy en without blocking en-GB.
  if (locale && reason.coding?.code && !localizedValue(i18n, locale)) {
    const labels = defaultSymptomTextTranslations(codingSystemWithSnomedDefault(reason.coding),
      reason.coding.code, reason.text?.trim() || reason.coding.display?.trim());
    if (localizedValue(labels, locale)) return labels;
  }
  const text = reason.text?.trim(), display = reason.coding?.display;
  if (i18n && (!text || display && normalizeSymptomKey(text) === normalizeSymptomKey(display))) return i18n;
  // Resolve only after the direct display fast path, then reuse this actual
  // definition for stock coverage, whole wording and inherited-site fallback.
  const registered = resolveWholePrnSymptom(reason.text, readDefaultSymptomDefinition);
  if (i18n && reason.coding && wholeSymptomMatchesStockCoding(reason.coding, registered)) return i18n;
  if (reason.text) {
    if (registered?.i18n && (!reason.coding?.code ||
        registered.coding?.code === reason.coding.code &&
        codingSystemWithSnomedDefault(registered.coding) === codingSystemWithSnomedDefault(reason.coding))) return {
      ...registered.i18n, [inferMedicationLocale(reason.text, "en")]: reason.text
    };
  }
  // An inherited site qualifies the finding, not the authored focus label.
  // Recover only that complete registered label's text translation.
  const finding = codingSystemWithSnomedDefault(reason.coding) === SNOMED_SYSTEM
    ? parseSnomedFindingSitePostcoordinationCode(reason.coding?.code) : undefined;
  if (!reason.text || !registered?.i18n || registered.coding?.code !== finding?.focusCode ||
      codingSystemWithSnomedDefault(registered.coding) !== SNOMED_SYSTEM) return undefined;
  // This is fallback translation of the authored focus, not permission to
  // replace its selected wording with another same-language registered alias.
  return { ...registered.i18n, [inferMedicationLocale(reason.text, "en")]: reason.text };
}

/** Whole supplied finding wording is qualified by its language owner.
 * Import and realization use the same decision; a stock noun translation
 * cannot replace a complete qualified label. Callers exclude whole aliases. */
export function hasQualifiedPrnWording(label: string, scalar: string | undefined,
  translations: Readonly<Record<string, string>>, locale?: string): boolean {
  const qualifies = medicationConditionLexicalFeatures(locale ?? inferMedicationLocale(label, "en")).qualifiesFindingWording;
  if (!qualifies) return false;
  if (scalar && qualifies(label, scalar)) return true;
  for (const key in translations)
    if (qualifies(label, translations[key])) return true;
  return false;
}

/** Normalized metadata has a scalar label and no translation map.
 * Keep locale-specific alternatives on the canonical reason. Promote
 * only an unambiguous qualification of the same stock finding. */
export function normalizedPrnReasonText(reason?: CanonicalPrnReasonExpr): string | undefined {
  if (!reason?.text || !reason.i18n) return reason?.text;
  const finding = resolveWholePrnSymptom(reason.text, readDefaultSymptomDefinition);
  if (!finding?.i18n || reason.coding?.code && !wholeSymptomMatchesStockCoding(reason.coding, finding))
    return reason.text;
  let qualified: string | undefined;
  for (const locale in reason.i18n) {
    const label = reason.i18n[locale];
    if (!label || label === reason.text || label === qualified ||
        resolveWholePrnSymptom(label, readDefaultSymptomDefinition)?.i18n === finding.i18n) continue;
    if (qualified || !hasQualifiedPrnWording(label, reason.text, finding.i18n, locale)) return reason.text;
    qualified = label;
  }
  return qualified ?? reason.text;
}

/** A supplied regional name can qualify a stock symptom. Prefer a
 * complete requested translation. When only the stock noun is available,
 * keep the authored qualifier without rewriting the source or its Coding. */
export function selectedPrnReasonTranslation(reason: CanonicalPrnReasonExpr, locale: string): string | undefined {
  const selected = localizedValue(reason.i18n, locale);
  if (!reason.i18n || !reason.text) return selected;
  const finding = resolveWholePrnSymptom(reason.text, readDefaultSymptomDefinition);
  if (!finding?.i18n || reason.coding?.code && !wholeSymptomMatchesStockCoding(reason.coding, finding))
    return selected;
  const same = (name: string) => resolveWholePrnSymptom(name, readDefaultSymptomDefinition)?.i18n === finding.i18n;
  if (selected && !same(selected)) return selected;
  // A complete Coding label in the requested language remains available
  // when the concept's own regional label does not cover that request.
  if (!selected && reason.coding?.i18n) {
    const label = localizedValue(reason.coding.i18n, locale);
    if (label && !same(label) && label === localizedValue(getPrnReasonTextFallbackI18n(reason, locale), locale))
      return undefined;
  }
  for (const key in reason.i18n) {
    const name = reason.i18n[key];
    if (!name || name === selected || same(name)) continue;
    if (hasQualifiedPrnWording(name, reason.text, finding.i18n, key)) return name;
  }
  return selected;
}

export function getLocalizedCanonicalPrnReasonText(
  reason: CanonicalPrnReasonExpr | undefined,
  reasons: CanonicalPrnReasonExpr[] | undefined,
  locale: string,
  conjunction?: string,
  realizeReason?: (reason: CanonicalPrnReasonExpr, localizedText: string | undefined) => string | undefined
): string | undefined {
  const targetLocale = baseLanguageTag(locale) ?? locale.toLowerCase();
  const localized = (item: CanonicalPrnReasonExpr | undefined): string | undefined => {
    if (!item) return undefined;
    const translated = literalNominalGroupWording(item, locale) ?? prnPredicateWording(item, locale) ?? selectedPrnReasonTranslation(item, locale) ??
      localizedValue(getPrnReasonTextFallbackI18n(item, locale), locale);
    if (translated) return translated;
    const text = item.text?.trim();
    if (text && inferMedicationLocale(text, "en") === targetLocale) return text;
    const display = item.coding?.display?.trim();
    const complete = resolveCompletePrnWording(item);
    if (complete && !complete.site) {
      const translated = localizedValue(complete.symptom.i18n, locale);
      if (translated) return translated;
      if (display && inferMedicationLocale(display, "en") === targetLocale && prnReasonCodingCoversText(item))
        return getInstructionActionLocaleAdapter(locale).fallbackConceptDisplay?.(display) ?? display;
      const wording = targetLocale === "en" ? complete.symptom.text ?? complete.symptom.coding?.display : undefined;
      if (wording) return getInstructionActionLocaleAdapter(locale).fallbackConceptDisplay?.(wording) ?? wording;
    }
    if (display && prnReasonCodingCoversText(item))
      return getInstructionActionLocaleAdapter(locale).fallbackConceptDisplay?.(display) ?? display;
    return text;
  };
  const list = reasons?.length ? reasons : reason ? [reason] : [];
  if (!list.length) return undefined;
  const texts = list.map(realizeReason ? item => realizeReason(item, localized(item)) : localized)
    .filter((value): value is string => Boolean(value?.trim()));
  if (!texts.length) return undefined;
  if (texts.length === 1) return texts[0];
  const joiner = conjunction ?? localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
  if (texts.length === 2) return joinLocalizedTokens(locale, [texts[0], joiner, texts[1]]);
  const head = texts.slice(0, -1).join(", ");
  return joinLocalizedTokens(locale, [head, joiner, texts[texts.length - 1]]);
}


export interface LocatedPrnWording {
  symptom?: SymptomDefinition;
  site: ResolvedBodySitePhrase;
  spatialRelation?: BodySiteSpatialRelation;
  coversSpatialRelation: boolean;
}

/** Check complete constituent wording against typed finding facts. Unknown
 * heads remain authored text; a Coding alone never proves that text's meaning. */
export function resolveLocatedPrnWording(
  reason: CanonicalPrnReasonExpr, text: string | undefined
): LocatedPrnWording | undefined {
  if (!text) return undefined;
  const coding = reason.coding;
  const finding = codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
    ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  const targetCoding = finding ? { system: SNOMED_SYSTEM, code: finding.siteCode }
    : reason.spatialRelation?.targetCoding;
  if (!targetCoding?.code || codingSystemWithSnomedDefault(targetCoding) !== SNOMED_SYSTEM) return undefined;
  const focusCode = finding?.focusCode ?? coding?.code;
  const focusSystem = codingSystemWithSnomedDefault(coding);
  const locale = inferMedicationLocale(text, "en");
  const adapter = getInstructionActionLocaleAdapter(locale);
  const separator = localeRealizationProfile(locale).tokenSeparator;
  const source = normalizeSymptomKey(text);
  const stateText = (value: string): string => {
    for (const prefix of medicationConditionLexicalFeatures(locale).stateLeads)
      value = value.replace(prefix, "").trim();
    return value;
  };
  const symptom = (head: string): SymptomDefinition | undefined => {
    const definition = resolveSymptomDefinition(head) ?? resolveSymptomDefinition(stateText(head));
    return definition?.coding?.code && definition.coding.code === focusCode &&
      (definition.coding.system ?? SNOMED_SYSTEM) === focusSystem ? definition : undefined;
  };
  const remainder = (value: string, part: string, first: boolean): string | undefined => {
    const edge = first ? part + separator : separator + part;
    return first ? value.startsWith(edge) ? value.slice(edge.length).trim() : undefined
      : value.endsWith(edge) ? value.slice(0, value.length - edge.length).trim() : undefined;
  };
  const knownTargetText = getBodySiteText(targetCoding);
  const knownTarget = knownTargetText ? resolveBodySitePhrase(knownTargetText) : undefined;
  const translatedTarget = knownTarget && adapter.bodySiteTranslation?.(knownTarget.displayText, knownTarget.coding?.code);
  const connectors = new Set(PRN_REASON_SITE_CONNECTORS);
  for (const [surface, canonical] of getRelationLocaleLexemeAliases(locale))
    if (PRN_REASON_SITE_CONNECTORS.has(canonical)) connectors.add(surface);
  const targetMatches = (site: ResolvedBodySitePhrase): boolean => {
    const actual = site.coding ?? site.spatialRelation?.targetCoding;
    return Boolean(actual?.code && bodySiteWordingIncludesTarget(site.displayText, targetCoding, actual));
  };
  const location = (value: string): ResolvedBodySitePhrase | undefined => {
    for (const connector of connectors) {
      const rest = remainder(value, connector, true);
      if (rest) { value = rest; break; }
    }
    const resolved = resolveBodySitePhrase(value, undefined, { allowTerminalModifierInheritance: true });
    if (resolved && targetMatches(resolved)) return resolved;
    // A registered output label can prove supplied wire wording without
    // adding that label to the SIG input vocabulary.
    return knownTarget && targetMatches(knownTarget) && translatedTarget &&
      normalizeSymptomKey(translatedTarget) === withoutBodySiteNominalArticles(value) ? knownTarget : undefined;
  };
  const result = (head: string, site: ResolvedBodySitePhrase, spatial = site.spatialRelation): LocatedPrnWording => {
    const supplied = reason.spatialRelation;
    // The existing target owner reconciles selected coding with compatible
    // finer wording. Raw generic text cannot erase selected laterality, and
    // a broader code cannot erase an independently authored refinement.
    const suppliedTargetText = supplied && resolveBodySiteSpatialTargetText(supplied);
    const suppliedTarget = suppliedTargetText ? location(normalizeSymptomKey(suppliedTargetText)) : undefined;
    const suppliedTargetCoding = suppliedTarget?.coding ?? suppliedTarget?.spatialRelation?.targetCoding ??
      (!suppliedTargetText ? supplied?.targetCoding : undefined);
    const relationKey = (value: string) => normalizeBodySiteRelation(value) ?? normalizeSymptomKey(value);
    const covers = !supplied || Boolean(spatial && suppliedTargetCoding?.code &&
      relationKey(spatial.relationText) === relationKey(supplied.relationText) &&
      bodySiteWordingIncludesTarget(site.displayText, suppliedTargetCoding, site.coding ?? spatial.targetCoding));
    return { symptom: symptom(head), site, spatialRelation: spatial, coversSpatialRelation: covers };
  };
  const entry = DEFAULT_SYMPTOM_ENTRIES.find(value =>
    value.definition.coding?.code === focusCode &&
    (value.definition.coding?.system ?? SNOMED_SYSTEM) === focusSystem);
  if (entry) {
    const predicate = stateText(source);
    for (const term of entry.terms) {
      const key = normalizeSymptomKey(term);
      for (const first of [true, false]) {
        const rest = remainder(predicate, key, first);
        if (!rest) continue;
        const site = location(rest);
        if (site) return result(key, site);
      }
    }
  }
  if (!knownTarget || !targetMatches(knownTarget)) return undefined;
  // The complementary direction covers a qualified/opaque head and a complete
  // registered location. It proves only location coverage, never that head.
  const targets = new Map<string, ResolvedBodySitePhrase>();
  const addTarget = (site: ResolvedBodySitePhrase): void => {
    targets.set(site.displayText, site); targets.set(site.englishObjectText, site);
    const translated = adapter.bodySiteTranslation?.(site.displayText, site.coding?.code);
    if (translated) targets.set(translated, site);
  };
  addTarget(knownTarget);
  const supplied = reason.spatialRelation;
  if (supplied?.targetText) {
    const selected = location(normalizeSymptomKey(supplied.targetText));
    if (selected) addTarget(selected);
  }
  const spans: Array<{ text: string; site: ResolvedBodySitePhrase; spatial?: BodySiteSpatialRelation }> = [];
  if (supplied) {
    const realization = getBodySiteRelationRealization(supplied.relationText, locale);
    if (realization) for (const [target, site] of targets) {
      const value = realization.strategy === "suffix"
        ? joinLocalizedTokens(locale, [target, realization.surface])
        : realization.strategy === "partitive"
          ? adapter.bodySiteSpatialText?.(realization.surface, target, "modifier")
          : joinLocalizedTokens(locale, [realization.surface, target]);
      if (value) spans.push({ text: value, site, spatial: {
        relationText: supplied.relationText, relationCoding: supplied.relationCoding,
        targetText: site.displayText, targetCoding: site.coding?.code ? {
          code: site.coding.code, system: site.coding.system, display: site.coding.display
        } : undefined
      } });
    }
  } else for (const [target, site] of targets) {
    for (const connector of connectors) spans.push({ text: joinLocalizedTokens(locale, [connector, target]), site });
    spans.push({ text: target, site });
  }
  for (const span of spans) for (const first of [true, false]) {
    const rest = remainder(source, normalizeSymptomKey(span.text), first);
    if (rest) return result(rest, span.site, span.spatial);
  }
  return undefined;
}

/** Complete registered symptom and anatomy, without an independent qualifier. */
export function resolveCompletePrnWording(
  reason: CanonicalPrnReasonExpr, wholeSymptom?: Readonly<SymptomDefinition> | null
): { symptom: SymptomDefinition; site?: ResolvedBodySitePhrase } | undefined {
  const coding = reason.coding;
  const text = reason.text?.trim() || coding?.display?.trim();
  const registered = wholeSymptom === undefined ? resolveWholePrnSymptom(text) : wholeSymptom;
  if (registered && (!coding?.code || registered.coding?.code === coding.code &&
      codingSystemWithSnomedDefault(registered.coding) === codingSystemWithSnomedDefault(coding)))
    return { symptom: registered };
  const located = resolveLocatedPrnWording(reason, text);
  if (!located?.symptom || !located.coversSpatialRelation || located.spatialRelation || reason.spatialRelation)
    return undefined;
  const finding = codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
    ? parseSnomedFindingSitePostcoordinationCode(coding?.code) : undefined;
  // Broader/finer anatomy cannot silently make separately authored sides equal.
  if (!finding || located.site.coding?.code !== finding.siteCode) return undefined;
  return { symptom: located.symptom, site: located.site };
}

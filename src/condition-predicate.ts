import source from "./symptom-terminology.json";
import { AS_NEEDED_LEAD_PHRASES, INSTRUCTION_QUANTITY_UNIT_LABELS, mapIntervalUnit, resolveEventTimingExpression } from "./hpsg/lexical-classes";
import { getInstructionActionLocaleAdapter, realizeTimeArgument } from "./instruction-action-locale-adapter";
import { joinLocalizedTokens, localizedTimeArgument, registeredDayLabel } from "./locale-realization";
import { resolveMedicationInstructionConcept } from "./instruction-concept-terminology";
import { inferMedicationLocale } from "./locale-detection";
import { baseLanguageTag, localizedConfig, localizedValue } from "./localization";
import { conditionSourceLexemes, medicationConditionLexicalFeatures } from "./medication-condition";
import { getAdviceRelationSurfaceForms, localizeAdviceRelation } from "./relation-terminology";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM } from "./snomed";
import { parseSnomedFindingSitePostcoordinationCode } from "./snomed-postcoordination";
import { normalizeSymptomKey, resolveSymptomDefinition } from "./symptom-terminology";
import { AdviceArgumentRole, AdviceRelation, type CanonicalPrnReasonExpr, type MedicationCondition, type SymptomDefinition } from "./types";

interface ConditionTerm extends Pick<SymptomDefinition, "i18n" | "conditionI18n"> { names: readonly string[]; text: string }

const STATES = new Map<string, ConditionTerm>();
for (const term of source.conditionQualifiers.states as unknown as ConditionTerm[]) {
  for (const name of term.names) STATES.set(normalizeSymptomKey(name), term);
  for (const labels of [term.i18n, term.conditionI18n])
    for (const locale in labels) STATES.set(normalizeSymptomKey(labels[locale]), term);
}

const CIRCUMSTANCES = new Map<string, Readonly<Record<string, string>>>();
for (const names of source.conditionQualifiers.circumstances as ReadonlyArray<Record<string, string[]>>) {
  const labels: Record<string, string> = {};
  for (const locale in names) labels[locale] = names[locale][0];
  for (const locale in names) for (const name of names[locale]) CIRCUMSTANCES.set(normalizeSymptomKey(name), labels);
}

/** "Awake" or "sitting" describes the patient, so it follows "if", not "for". */
export function describesPatientState(text: string): boolean {
  const key = normalizeSymptomKey(text), state = STATES.get(key);
  return state ? state.conditionI18n?.en === state.text : /ing(?: |$)/u.test(key) && CIRCUMSTANCES.has(key);
}

/** As a reason, "sleeping" asks for help to sleep. As a state it means asleep,
 * so it never borrows the wording of insomnia. */
export function namesSleepingState(text: string): boolean {
  return /^sleep(?:ing)?$/u.test(normalizeSymptomKey(text));
}

const POSTURE = /^\s+(?:on|upon|while|when|during)\s+([a-z]+(?:\s+down)?)(?=$|\s)/iu;
const TIMED_TAIL = /^(?:$|\s+(?:after|before|at|within|in|for|on|\d))/iu;

/** "if dizziness" names a finding without an event. Give the bare English
 * nominal its verb, before any Time; a stated verb stays as authored. */
export function occurringFinding(body: string): string | undefined {
  const text = body.trim();
  // "if no relief" already states the whole event.
  if (/^(?:no|not)\s/iu.test(text)) return undefined;
  const nominal = /^(.+?)(?=$|\s+(?:on|upon|while|when|after|before|at|during|within|in|for|\d))/iu.exec(text)?.[1];
  const key = nominal?.toLowerCase();
  // A verbal noun ("vomiting", "itching") already reads as the event.
  if (!key || /ing$/u.test(key) || resolveSymptomDefinition(key)?.text?.toLowerCase() !== key) return undefined;
  const posture = POSTURE.exec(text.slice(key.length));
  const end = key.length + (posture && CIRCUMSTANCES.has(normalizeSymptomKey(posture[1])) ? posture[0].length : 0);
  const tail = text.slice(end);
  if (!TIMED_TAIL.test(tail) || /\s(?:occurs?|happens?|begins?|starts?|develops?|returns?|persists?|continues?|worsens?|improves?|is|are|gets?)\b/iu
    .test(tail)) return undefined;
  return text.slice(0, end) + " occurs" + tail;
}

/** A registered day nominal states when the guard holds, not a finding. */
export function translatedConditionTime(text: string, locale: string): string | undefined {
  // "Physiotherapy days" already names its days in English.
  const day = registeredDayLabel(text, locale) ??
    (baseLanguageTag(locale) === "en" && /^[a-z][a-z-]*(?: [a-z-]+)? days$/iu.test(text.trim()) ? text.trim() : undefined);
  return day && getInstructionActionLocaleAdapter(locale).directTime?.(day, undefined, AdviceRelation.On, locale);
}

/** A finding already selected for this predicate, with its wording in the target language. */
export interface SelectedFindingWording { text: string; label: string | undefined }

function findingForms(text: string, sourceLocale: string, targetLocale: string, selected: readonly SelectedFindingWording[]) {
  const key = normalizeSymptomKey(text);
  if (namesSleepingState(text)) return undefined;
  for (const finding of selected) if (finding.label && normalizeSymptomKey(finding.text) === key) return { base: finding.label };
  let definition: Pick<SymptomDefinition, "i18n" | "conditionI18n" | "text" | "coding"> | undefined =
    STATES.get(key) ?? resolveSymptomDefinition(text);
  // An article adds nothing either: "a rash develops" is "rash develops".
  const bare = key.replace(/^(?:an?|the)\s+/u, "");
  if (!definition && bare !== key) definition = STATES.get(bare) ?? resolveSymptomDefinition(bare);
  if (!definition) {
    // Presence wording adds nothing to the finding; onset and change do.
    let nominal = text;
    for (const lead of medicationConditionLexicalFeatures(sourceLocale).registeredStatePresenceLeads ?? [])
      nominal = nominal.replace(lead, "").trim();
    if (nominal && nominal !== text) definition = STATES.get(normalizeSymptomKey(nominal)) ?? resolveSymptomDefinition(nominal);
  }
  const base = definition && (localizedValue(definition.i18n, targetLocale) ??
    (baseLanguageTag(targetLocale) === "en" ? definition.text ?? definition.coding?.display : undefined));
  return base ? { base, form: localizedValue(definition!.conditionI18n, targetLocale) } : undefined;
}

/** Separate "dizzy" from a closing "30 minutes after breakfast" whose anchor is
 * a registered event, and word that Time in the target language. */
export function closingEventTime(text: string, targetLocale: string): { body: string; time: string } | undefined {
  const lower = text.toLowerCase();
  for (const relation of [AdviceRelation.Before, AdviceRelation.After]) {
    for (const surface of getAdviceRelationSurfaceForms(relation)) {
      const at = lower.lastIndexOf(surface.toLowerCase());
      const latin = /^[a-z]/iu.test(surface);
      if (at <= 0 || latin && !(/\s/u.test(text[at - 1]) && /\s/u.test(text[at + surface.length] ?? ""))) continue;
      const anchor = lower.slice(at + surface.length).trim().split(/\s+/u);
      const event = resolveEventTimingExpression(anchor);
      if (!event || event.length !== anchor.length) continue;
      let body = text.slice(0, at).trim(), offset: { value: number; unit: string } | undefined;
      const measure = /\s*(\d+(?:\.\d+)?)\s*([^\d\s]+)$/u.exec(body), unit = measure && mapIntervalUnit(measure[2]);
      if (measure && unit) {
        offset = { value: Number(measure[1]), unit };
        body = body.slice(0, measure.index);
      }
      const label = localizedTimeArgument(event.timing, targetLocale);
      const time = body && label && realizeTimeArgument({ locale: targetLocale, time: label, timeRelation: relation,
        selectedTime: { role: AdviceArgumentRole.Time, text: text.slice(at), normalized: event.timing, relation } });
      const units = offset && localizedConfig(INSTRUCTION_QUANTITY_UNIT_LABELS.get(offset.unit)?.locales, targetLocale, "en");
      if (time && (!offset || units)) return { body, time: joinLocalizedTokens(targetLocale, [
        offset && `${offset.value} ${offset.value === 1 ? units!.one : units!.other}`, time]) };
    }
  }
  return undefined;
}

function translateOnePredicate(body: string, sourceLocale: string, targetLocale: string,
  selected: readonly SelectedFindingWording[]): string | undefined {
  const source = getInstructionActionLocaleAdapter(sourceLocale), target = getInstructionActionLocaleAdapter(targetLocale);
  const complete = findingForms(body, sourceLocale, targetLocale, selected);
  if (complete) return target.renderConditionBody(complete.base, complete.form, false);
  const persistence = source.parseConditionPersistence(body);
  const worsening = persistence.persists ? undefined : source.parseConditionWorsening?.(body);
  const course = persistence.persists || worsening ? undefined : source.parseConditionCourse?.(body);
  const predicate = worsening ?? course?.body ?? persistence.body;
  let finding = findingForms(predicate, sourceLocale, targetLocale, selected), circumstance: string | undefined;
  if (!finding) {
    // "When driving" names only what the patient is doing.
    const activity = localizedValue(CIRCUMSTANCES.get(normalizeSymptomKey(body)), targetLocale);
    if (activity) return activity;
    const qualified = source.parseConditionCircumstance?.(predicate);
    circumstance = qualified && localizedValue(CIRCUMSTANCES.get(normalizeSymptomKey(qualified.circumstance)), targetLocale);
    finding = circumstance ? findingForms(qualified!.body, sourceLocale, targetLocale, selected) : undefined;
    if (!finding || !target.renderConditionCircumstance) {
      const timed = closingEventTime(body, targetLocale);
      const untimed = timed && translateOnePredicate(timed.body, sourceLocale, targetLocale, selected);
      return untimed ? joinLocalizedTokens(targetLocale, [untimed, timed!.time]) : undefined;
    }
  }
  const qualify = (text: string) => circumstance ? target.renderConditionCircumstance!(text, circumstance) : text;
  if (worsening) return target.renderConditionWorsening?.(qualify(finding.base));
  if (course) return target.renderConditionCourse?.(qualify(finding.base), finding.form && qualify(finding.form), course.change);
  return target.renderConditionBody(qualify(finding.base), finding.form && qualify(finding.form), persistence.persists);
}

/** Compose an authored finding predicate from its registered finding, posture
 * and change. One unknown word leaves the complete authored predicate alone. */
export function translateFindingPredicate(body: string, sourceLocale: string, targetLocale: string,
  selected: readonly SelectedFindingWording[] = []): string | undefined {
  const text = body.trim();
  if (!text || baseLanguageTag(sourceLocale) === baseLanguageTag(targetLocale)) return undefined;
  const whole = translateOnePredicate(text, sourceLocale, targetLocale, selected);
  if (whole) return whole;
  const terms = conditionSourceLexemes(text, 0, text.length, medicationConditionLexicalFeatures(sourceLocale));
  const operator = terms[1]?.operator;
  const join = getInstructionActionLocaleAdapter(targetLocale).joinConditionOperands;
  // A mixed "and"/"or" sentence does not state its own grouping.
  if (!operator || !join || terms.length % 2 === 0) return undefined;
  const parts: string[] = [];
  const last = terms[terms.length - 1];
  // "Blurred or double vision": the closing noun heads every modifier before it.
  const tail = text.slice(last.start, last.end);
  // "Nausea or dizziness worsens after breakfast": the time follows the shared predicate.
  const untimed = closingEventTime(tail, targetLocale)?.body ?? tail;
  const course = getInstructionActionLocaleAdapter(sourceLocale).parseConditionCourse?.(untimed);
  const nominal = course?.body ?? untimed.replace(/\s+(?:occurs?|develops?|begins?)$/iu, "");
  const head = /\s(\S+)$/u.exec(nominal)?.[1];
  // "Fever or rash develops": the closing predicate also belongs to each bare finding before it.
  const adapter = getInstructionActionLocaleAdapter(sourceLocale);
  const own = (term: string): string => {
    const persistence = adapter.parseConditionPersistence(term);
    return persistence.persists ? persistence.body : adapter.parseConditionWorsening?.(term) ??
      adapter.parseConditionCourse?.(term)?.body ?? term;
  };
  const subject = own(untimed), shared = subject !== untimed && tail.startsWith(subject) ? tail.slice(subject.length) : "";
  if (subject !== untimed && !shared) return undefined;
  // "You develop nausea or dizziness": the opening predicate also belongs to each bare finding after it.
  const opening = text.slice(terms[0].start, terms[0].end), begun = adapter.parseConditionCourse?.(opening);
  const onset = begun?.change === "begins" && opening.endsWith(begun.body) ? opening.slice(0, -begun.body.length) : "";
  // A closing time may belong to every finding it follows, so the sentence stays whole.
  if (onset && untimed !== tail) return undefined;
  for (let index = 0; index < terms.length; index++) {
    if (index % 2) { if (terms[index].operator !== operator) return undefined; continue; }
    const stated = text.slice(terms[index].start, terms[index].end);
    const term = index && own(stated) === stated ? onset + stated : stated;
    const predicate = index < terms.length - 1 && own(stated) === stated ? shared : "";
    const part = terms[index].operator ? undefined
      : translateOnePredicate(term + predicate, sourceLocale, targetLocale, selected) ??
        (head && index < terms.length - 1 ? translateOnePredicate(term + " " + head + predicate, sourceLocale, targetLocale, selected) : undefined);
    if (!part) return undefined;
    parts.push(part);
  }
  return join(operator, parts);
}

/** Wording that only repeats the authored state, without typed facts of its own. */
export function stateWordingIsRetained(wording: Extract<MedicationCondition, { kind: "state" }>["wording"]): boolean {
  return Boolean(wording && !wording.aspect && !wording.coding && !wording.i18n &&
    wording.normalized === undefined && !wording.measurement && !wording.quantity);
}

/** The complete translation of an authored state, covering onset, posture and
 * time. Separate wording under a negated finding states its own polarity. */
export function composedStateWording(
  condition: Extract<MedicationCondition, { kind: "state" }>, locale: string
): string | undefined {
  if (condition.wording && !stateWordingIsRetained(condition.wording)) return undefined;
  const authored = condition.text?.trim() || condition.name;
  if (!condition.expected && authored.toLowerCase() !== condition.name.toLowerCase()) return undefined;
  return translateFindingPredicate(authored, inferMedicationLocale(condition.name, "en"), locale);
}

/** An authored as-needed predicate the terminology cannot name whole ("rash
 * develops"). A coded finding site needs its own wording beside it. */
export function composedReasonWording(reason: CanonicalPrnReasonExpr, locale: string): string | undefined {
  const text = reason.text?.trim() || reason.coding?.display?.trim();
  if (!text || codingSystemWithSnomedDefault(reason.coding) === SNOMED_SYSTEM &&
      parseSnomedFindingSitePostcoordinationCode(reason.coding?.code)) return undefined;
  return translateFindingPredicate(text, inferMedicationLocale(text, "en"), locale);
}

/** "As needed for pain" limiting another action: its need and its finding.
 * An unknown reason leaves the authored words alone. */
export function translatedNeed(text: string, locale: string): string | undefined {
  const match = /^(\S+\s+\S+)(?:\s+for\s+(.+))?$/iu.exec(text.trim());
  if (!match || !AS_NEEDED_LEAD_PHRASES.has(match[1].toLowerCase().replace(/\s+/gu, " "))) return undefined;
  const body = match[2] ? translateFindingPredicate(match[2], "en", locale)
    : localizedValue(resolveMedicationInstructionConcept("needed")?.i18n, locale);
  const lead = localizeAdviceRelation(AdviceRelation.When, locale);
  return body && lead ? getInstructionActionLocaleAdapter(locale).joinConditionLead(lead, body) : undefined;
}

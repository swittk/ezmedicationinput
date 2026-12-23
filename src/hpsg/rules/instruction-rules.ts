import { AUTHORED_QUALIFIED_MATERIAL_RULE } from "../instruction-occurrences";
import { retainSiteNominalWording } from "../argument-presentation";
import { measuredWordingTargets, selectNativeAdditionalInstruction } from "../instruction-wording";
import { isSelectedProductPurpose, preserveSelectedActionOrigin, selectedActionOrigin } from "../../action-origin";
import { mapIntervalUnit } from "../../timing-period";
import { occurrenceCountLabels, recurringEventLabels } from "../../locale-realization";
import { canPlanNativeUnification } from "../native-unification-context";
import { unboundConjunctiveClockPositions, affirmativeSequenceRepeat, selectedDirectionalStop, selectDirectEventAnchors, selectEventDaughters } from "../action-scope";
import { directActionNominalSign, phaseAdjustmentAt } from "./core-rules";
import { ingredientUnitPeriod } from "./product-strength";
import { hasOpenInstructionDirective } from "../action-directives";
import { intrinsicConditionCandidatesAt, intrinsicConditionMarkerAt, otherwiseConditionMarkerAt } from "../constructions";
import { adjacentMedicationAmountStart, precedingMedicationAmountEnd, quantityTokenAvailable, plainClinicalNumberAt, doseUnitIndexAfter, dottedDoseUnitAt } from "../quantity-lexicon";
import { completeNominalCadence, eventComplementCandidatesAt, eventConstituentLexicalRule, opaqueNominalWord, unownedQuantifiedDirectionalEvent } from "../event-constituents";
import { isMedicationDosageFormConcept } from "../../instruction-concept-terminology";
import { completeWithholdingCalendar, postposedLimitWeekday, publishLexicalWithholdingDaughters, selectedWithholdingDaughter, terminalWithholdingClock } from "./condition-rules";
import { isFirstAdministrationReference } from "../../instruction-concept-terminology";
import { isInstructionSeparator, registeredStyleAtSpan } from "./advice-nominal-rules";
import { measuredWordingObject, selectedProcedureAmount, selectedActionOccurrences, selectedWarningSite, bindSelectedActionEvents, selectActionArguments, extendLocalDuration, selectedActionOwnsMethod, selectedActionDoseArgument, registerIntrinsicActionDirective, intrinsicActionDirective, publishSelectedActionOccurrences, refineSelectedAction, selectedCalendarArgument } from "../action-binding";
import { observedOwners, sourceDaughterPort } from "../native-relation-admission";
import { unificationDaughterPorts, combineSigns, directRepeatAmount, unifySynsem, positiveModalAdvice, selectedWithholdingOccurrence } from "../unification";
import { completeWithholdingSign, registerMeasuredTargetClock, withholdingSenseOwner } from "../withholding-source";
import { isCadenceArgument, isLocalRepeatEvent } from "../cadence-argument";
import { exactSourceTokenIndex } from "../source-ranges";
import { countedProcedureObject, durationArgumentAt, nativeDeclaredMaterial, negativeLocativeAt, preposedActionDaughters, referenceClockNominal, repeatPositionTail, signedLocalIndicationAlternative } from "../../instruction-action-parser";
import { actionArgumentsAt, soleActionArgumentOwner, selectedActionDose, selectedActionValenceAt, terminalPreparedUse, widerResultValence } from "../procedural-context";
import { MEDICATION_PURPOSE_RULE, medicationPurposeEnd, measuredRepeatEventContinuation, prnAt, prnNominalOwnsUnresolvedToken } from "./prn-rules";
import { bareSiteLexicalRule, directArticleSite, selectedAnchoredSites, bareSiteHasSign, siteModifierHasSign, siteRelativeHasSign, siteLexicalRule } from "./site-rules";
import { isAccompanimentClauseBoundary, isExplicitPrnClauseLead } from "../../event-timing-expression";
import { frameActionDefinition, isMedicationAdministrationAdvice, isSupplementalHydrationInstruction } from "../../instruction-graph-ownership";
import { actionMatchAt } from "../../instruction-action-parser";
import { clinicalQuantityAt } from "./clinical-quantity-rules";
import { EVENT_TIMING_TOKENS } from "../../maps";
import { hasAdviceArgumentFacts, adviceTemplateRepresentedActions, selectedWarningWording, resolveRegisteredAdditionalInstruction, resolveAdviceStyleAt, realizeAdviceFramesText, composedCodedAdviceActions, resolveCompoundAdviceNominalAt } from "../../advice";
import { resolveBodySiteLexemeMeaning } from "../../body-site-grammar";
import { resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { medicationInstructionConceptCodings, medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import {
  resolveActionRelationSurface,
  resolveAdviceRelationSurface,
  relationHasGrammarFeature,
  relationHasSemanticClass
} from "../../relation-terminology";
import { composeLocalizedRecords, localeKeys } from "../../localization";
import { inferMedicationLocale, withMedicationSourceI18n } from "../../locale-detection";
import { getMedicationLexerLocalePack } from "../../lexer/locale";
import { sourceTextCoversFrameMeaning } from "../../instruction-graph-ownership";
import { joinLocalizedTokens } from "../../locale-realization";
import { coveringFrames, framesStartingAt, actionCandidatePositions, getInstructionActionCandidates, getProceduralFrames, actionArgumentSpan } from "../procedural-context";
import { LexKind } from "../../lexer/token-types";
import { tokenBoundaryAtOrAfter } from "../../lexer/lex";
import { getRouteMeaning } from "../../lexer/meaning";
import { Token } from "../../parser-state";
import { normalizeUnit } from "../../unit-lexicon";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdviceFrame,
  AdvicePolarity,
  AdviceRelation,
  CanonicalAdditionalInstructionExpr
} from "../../types";
import { interiorFollowingCourseHeader } from "../timing-lexicon";
import {
  coordinatedProhibitionAt,
  DIRECTIVES_BY_FIRST,
  NEGATIVE_COORDINATION_MARKERS,
  ACTION_DIRECTIVE_SUBJECTS,
  coordinationConnectorKind,
  ACTION_SEQUENCE_MARKERS, sequenceConnectorEnd,
  DOSE_NUMBER_WORDS,
  DOSE_FRACTION_WORDS,
  clinicalDurationAt,
  RELATIVE_INTERVAL_TRAILING_RELATIONS,
  EVENT_ARTICLE_TOKENS,
  EVENT_PREPOSITIONS,
  FREE_TEXT_DIRECTIVE_STARTS,
  CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS,
  PRODUCT_METHOD_REALIZATIONS,
  PRN_STANDALONE_REASON_LEADS,
  COUNT_CONNECTOR_WORDS_DATA,
  COMPACT_LIST_SEPARATORS,
  INSTRUCTION_DURATION_UNITS,
  INSTRUCTION_LEADING_SEPARATORS,
  INSTRUCTION_NOMINAL_ARTICLES,
  INSTRUCTION_START_WORDS,
  LIST_SEPARATORS,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION,
  RELATIVE_TIME_END_LEADS,
  SITE_ANCHORS,
  SITE_TRAILING_INSTRUCTION_WORDS,
  WORKFLOW_ACTION_RELATION_LEADS,
  WORKFLOW_CONTINUATION_LICENSES,
  WORKFLOW_NOUNS,
  WORKFLOW_START_WORDS
} from "../lexical-classes";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import {
  HpsgClauseContext,
  registeredActivityDayNominalAt,
  activityEventNominalAt,
  timedActivityNominalAt,
  administrationWindowTemplateAt,
  maximumCountLeadAt,
  medicationAmountAt,
  hasPrecedingMedicationAmount,
  sourceRangeOverlapsContextDate,
  joinTokenText,
  isPunctuation,
  lexicalRule,
  normalizeTokenLower,
  rangeFromTokens,
  tokensAvailable,
  startsMedicationGuard
} from "../rule-context";
import { HpsgLexicalRule, type HpsgInstructionDirective, type HpsgInstructionWithholdingDaughter, type HpsgInstructionFeature, type HpsgNativePhraseRule, type HpsgSign, type HpsgSynsem, type HpsgSelectedScheduleDaughter, lexicalSign } from "../signature";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "../feature-structure";
import { calendarDateListRule, CLOCK_WINDOW_HEADS, coordinatedTimedDuration, weekdayNominalAt, pendingClockRange, timeOfDayRule, independentActivityMaximumAt, cadenceNominalEnd, closedCadenceNominalEnd, authoredMarkedOccurrenceAt, durationNominalAt, prefixOfSelectedTreatmentIndex, finiteTreatmentPauseAt, isScheduleLead, eventOffsetQuantityAt, semanticActivityWindowAt, openEndedScheduleRule, countAndDurationRule, eventTimingPhraseRule, timingLexicalRule, cadenceFirstFrequencyRule, countFrequencyRule, separatedIntervalRule, compactIntervalRule } from "./timing-rules";
import { ACTION_DISCOURSE_CONNECTORS, CLOCK_LEAD_TOKENS } from "../lexical-classes";
import { connectorLexicalRule, doseLexicalRule, methodLexicalRule, productLexicalRule, routeLexicalRule } from "./core-rules";

const OPAQUE_COORDINATION_RULE = connectorLexicalRule();
const PRODUCT_COMPLEMENT_RULE = productLexicalRule(true);
const MODAL_METHOD_HEAD_RULE = methodLexicalRule();
const DOSE_COMPLEMENT_RULE = doseLexicalRule();
const ROUTE_COMPLEMENT_RULE = routeLexicalRule();
const CLOCK_COMPLEMENT_RULE = timeOfDayRule();
const SCHEDULE_COMPLEMENT_RULES = [countAndDurationRule(), compactIntervalRule()];
const COURSE_END_COMPLEMENT_RULE = openEndedScheduleRule();
const CALENDAR_COMPLEMENT_RULE = calendarDateListRule();
const EVENT_COMPLEMENT_RULE = eventTimingPhraseRule();
const DIRECT_TIME_COMPLEMENT_RULE = timingLexicalRule();
const CADENCE_COMPLEMENT_RULES = [
  DIRECT_TIME_COMPLEMENT_RULE, cadenceFirstFrequencyRule(), countFrequencyRule(),
  separatedIntervalRule(), compactIntervalRule()
];

/** A counted cadence can select a resolved calendar restriction
 * before either combines with the measured administration. Keep
 * the two actual daughters and their separate source ranges. */
export function completeIndicatedCadence(context: HpsgClauseContext, cadence: HpsgSign): HpsgSign | undefined {
  const edge = cadence.span.end, before = context.tokens[cadence.span.start - 1];
  if (!before || !context.dateSpans?.length || edge >= context.limit ||
      !cadence.synsem.head.schedule?.period || !context.dateSpans.some(date =>
        date.start === context.tokens[edge].sourceStart && date.explicitLead &&
        date.relation === "event" && !date.unresolved)) return;
  const action = selectedActionValenceAt(context, before.sourceStart, before.sourceEnd);
  // A procedure may accept an Amount without defining a Dose.
  // Such an action selects the cadence, date and manner separately.
  const dose = action?.dose;
  if (!action || action.frame.span.end !== before.sourceEnd || !dose?.unit ||
      dose.attachmentClass !== "administration" ||
      dose.actionBinding?.argument.span?.end !== before.sourceEnd) return;
  const dates = CALENDAR_COMPLEMENT_RULE.match(context, edge);
  if (dates.length !== 1 || !dates[0].synsem.head.schedule?.calendarEvents?.length ||
      !isExplicitPrnClauseLead(context.tokens, dates[0].span.end, context.state.consumed)) return;
  const indications = prnAt(context, dates[0].span.end);
  const prn = indications.length === 1 && indications[0].synsem.valence.prn;
  if (!prn || !prn.enabled || prn.conditional) return;
  const dated = combineSigns(cadence, dates[0], context.deps, "hpsg.cx.schedule.dated-cadence");
  return dated && combineSigns(dated, indications[0], context.deps, "hpsg.cx.schedule.indicated-cadence");
}

/** A coordinated negative location has an omitted governor. The actual Site
 * daughter is retained while its prior selected action remains an obligation. */
export function negativeSiteEllipsisLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction-site-ellipsis", (context, start) => {
    const first = context.tokens[start], previous = context.tokens[start - 1];
    if (!first || !previous || context.state.consumed.has(first.index) ||
        !isInstructionSeparator(context, start - 1) &&
        coordinationConnectorKind(normalizeTokenLower(previous)) !== "conjunction") return [];
    const locative = negativeLocativeAt(context.tokens, start);
    if (!locative) return [];
    const { relation, relationStart } = locative;
    const heads = tokensAvailable(context, start, relationStart - start);
    if (!heads) return [];
    const result: HpsgSign[] = [];
    for (const daughter of siteLexicalRule(start).match(context, relationStart)) {
      const site = daughter.synsem.valence.site;
      if (!site?.range || !site.text || daughter.span.start !== relationStart) continue;
      const tokens = heads.concat(daughter.tokens), range = rangeFromTokens(tokens)!;
      const text = context.state.input.slice(site.range.start, site.range.end);
      const argument: AdviceArgument = { role: AdviceArgumentRole.Site, text,
        normalized: site.text, relation, coding: site.coding,
        ...(site.coding ? { codings: [site.coding] } : {}),
        i18n: { [inferMedicationLocale(text, "en")]: text, ...site.i18n },
        administrationTargetCount: site.administrationTargetCount, span: site.range };
      retainSiteNominalWording(argument, site.nominalWording);
      const synsem: HpsgSynsem = { head: {}, valence: { instructionSiteEllipsis: {
        argument, span: range,
        text: context.state.input.slice(range.start, range.end)
      } }, cont: {} };
      const head = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction-negative-head", tokens: heads,
        synsem: { head: {}, valence: {}, cont: {} } });
      const fs = combineSignFeatureStructures(head.fs, daughter.fs, "head-complement-phrase", "left", synsem);
      if (!fs) continue;
      context.clinicalCache.hasSiteEllipsis = true;
      result.push({ ...lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction-site-ellipsis", tokens,
        synsem, score: daughter.score + heads.length }), type: "head-complement-phrase", fs,
        construction: { kind: "head-complement", operation: "unify", headSide: "left",
          leftType: head.type, rightType: daughter.type }, evidence: [...head.evidence, ...daughter.evidence] });
    }
    return result;
  });
}

type SiteEllipsis = NonNullable<HpsgSynsem["valence"]["instructionSiteEllipsis"]>;
type SiteGovernor = { owner: AdviceFrame; end: number };
const siteGovernors = new WeakMap<HpsgSynsem, SiteGovernor | null>();
function siteEllipsisGovernor(sign: HpsgSign): SiteGovernor | null {
  const known = siteGovernors.get(sign.synsem);
  if (known !== undefined) return known;
  const { head, valence, cont } = sign.synsem;
  const site = valence.site, method = head.method, connector = cont.coordinationMarker;
  let selected: SiteGovernor | null = null;
  if (site?.range && site.attachmentClass !== "procedure" && method &&
      !valence.instructionSiteEllipsis && connector?.coordination === "conjunction" &&
      connector.sourceRange && site.range.end <= connector.sourceRange.start) {
    const owner = valence.instructionActions?.find(action => selectedActionOwnsMethod(action, method));
    if (owner && owner.polarity !== AdvicePolarity.Negate && !owner.modality &&
        (site.actionOwner ? selectedActionOrigin(site.actionOwner) === selectedActionOrigin(owner) :
          owner.span.end === site.range.end) && owner.span.end <= connector.sourceRange.start)
      selected = { owner, end: connector.sourceRange.end };
  }
  siteGovernors.set(sign.synsem, selected);
  return selected;
}

const siteEllipsisFrames = new WeakMap<HpsgClauseContext,
  WeakMap<SiteEllipsis, WeakMap<AdviceFrame["predicate"], Map<number, AdviceFrame>>>>();
function siteEllipsisFrame(context: HpsgClauseContext, owner: AdviceFrame, ellipsis: SiteEllipsis) {
  const sequence = (owner.sequenceIndex ?? 0) + 1;
  let frames: Map<number, AdviceFrame> | undefined;
  if (canPlanNativeUnification(context.deps)) {
    let sources = siteEllipsisFrames.get(context);
    if (!sources) siteEllipsisFrames.set(context, sources = new WeakMap());
    let predicates = sources.get(ellipsis);
    if (!predicates) sources.set(ellipsis, predicates = new WeakMap());
    frames = predicates.get(owner.predicate);
    if (!frames) predicates.set(owner.predicate, frames = new Map());
    const known = frames.get(sequence);
    if (known) return known;
  }
  // The omission observes its predicate and sequence position. Other
  // antecedent refinements remain on the current licensed FS witness.
  const frame: AdviceFrame = {
    force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, predicate: owner.predicate,
    relation: ellipsis.argument.relation, args: [ellipsis.argument], span: ellipsis.span,
    sourceText: ellipsis.text, sequenceIndex: sequence, origin: "grammar"
  };
  frames?.set(sequence, frame);
  return frame;
}

/** Close the omitted head only against its selected affirmative action and Site.
 * The negative marker/target is a separate authored occurrence from that head. */
export const NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.instruction-site-ellipsis",
  daughterPorts: context => unificationDaughterPorts(context.deps, !!context.options?.routeMap),
  admission: "join",
  daughterRelation() {
    // Preserve the ordered Site, explicit conjunction, ellipsis sources.
    return {
      left: sign => siteEllipsisGovernor(sign)?.end ?? -1,
      right: sign => sign.synsem.valence.instructionSiteEllipsis?.span.start ?? -1,
      admits: (end, start) => end !== -1 && (end as number) <= (start as number)
    };
  },
  daughterKeys: [{
    left: sign => Boolean(sign.synsem.valence.site?.range && sign.synsem.head.method &&
      sign.synsem.cont.coordinationMarker?.coordination === "conjunction"),
    right: sign => Boolean(sign.synsem.valence.instructionSiteEllipsis)
  }],
  combine(context, left, right) {
    const ellipsis = right.synsem.valence.instructionSiteEllipsis, governor = siteEllipsisGovernor(left);
    if (!ellipsis || !governor || left.span.end !== right.span.start || governor.end > ellipsis.span.start) return;
    const { owner } = governor;
    const frame = siteEllipsisFrame(context, owner, ellipsis);
    const row: HpsgInstructionFeature = {
      ...selectNativeAdditionalInstruction(ellipsis.text, [frame], ellipsis.text), frames: [frame],
      wordingIntent: "selected-action", attachment: "independent"
    };
    // Project the selected negative frame in the requested locale.
    // A generated translation here would freeze provider wording into
    // an authored fact before a display locale was selected.
    const synsem: HpsgSynsem = { ...right.synsem,
      valence: { instructionActions: [frame], instructions: [row] },
      cont: { ...right.synsem.cont, clauseKind: "administration" } };
    const closed = { ...right, synsem, fs: { ...right.fs,
      features: { ...right.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } };
    const result = combineSigns(left, closed, context.deps, "hpsg.cx.instruction-site-ellipsis");
    if (!result) return undefined;
    const licensed = { ...right.synsem,
      valence: { instructionSiteEllipsis: { ...ellipsis, governor: owner } } };
    const daughter = { ...right.fs, features: { ...right.fs.features, SYNSEM: synsemFeatureStructure(licensed) } };
    const fs = combineSignFeatureStructures(left.fs, daughter, result.type, "left", result.synsem);
    return fs ? { ...result, fs } : undefined;
  }
};

function startsEventTimingPhrase(context: HpsgClauseContext, index: number): boolean {
  const lead = context.tokens[index];
  if (!lead || !EVENT_PREPOSITIONS.has(normalizeTokenLower(lead))) return false;
  const second = context.tokens[index + 1];
  const secondLower = second ? normalizeTokenLower(second) : "";
  if (EVENT_TIMING_TOKENS[secondLower]) return true;
  if (!EVENT_ARTICLE_TOKENS.has(secondLower)) return false;
  const third = context.tokens[index + 2];
  return Boolean(third && EVENT_TIMING_TOKENS[normalizeTokenLower(third)]);
}

function isExplicitDoseLead(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens.slice(index, index + 1)[0];
  const unitToken = context.tokens[index + 1];
  if (
    !token ||
    !unitToken ||
    context.state.consumed.has(token.index) ||
    context.state.consumed.has(unitToken.index)
  ) {
    return false;
  }
  if (token.kind !== LexKind.Number && token.kind !== LexKind.NumberRange) {
    return false;
  }
  return Boolean(normalizeUnit(normalizeTokenLower(unitToken), context.options));
}

function startsTypedAdministrationComplement(context: HpsgClauseContext, start: number): boolean {
  if (isExplicitDoseLead(context, start)) return true;
  // The same measured nominal owns its span with or without a leading
  // count connector. In particular, a fractional numeral and its optional
  // article must not become free advice between two timed administrations.
  let amountStart = start;
  while (amountStart < context.limit) {
    const token = context.tokens[amountStart];
    if (!token || context.state.consumed.has(token.index) ||
        !COUNT_CONNECTOR_WORDS_DATA.has(normalizeTokenLower(token))) break;
    amountStart++;
  }
  const amountToken = context.tokens[amountStart];
  if (amountStart < context.limit && amountToken &&
      !context.state.consumed.has(amountToken.index) && medicationAmountAt(context, amountStart)) return true;
  let cursor = start;
  const first = context.tokens[cursor];
  if (!first || context.state.consumed.has(first.index)) return false;
  const lower = normalizeTokenLower(first);
  // Quantification and determiners precede the product daughter. Do not
  // search beyond this complement into a condition or locative adjunct.
  if (first.kind === LexKind.Number || first.kind === LexKind.NumberRange ||
    DOSE_NUMBER_WORDS.has(lower) || EVENT_ARTICLE_TOKENS.has(lower)) cursor += 1;
  // A complete standalone quantity at the clause boundary has no product
  // daughter. Do not invoke the product lexical rule beyond the chart limit:
  // otherwise ordinary "an extra half tablet ..." can crash during boundary
  // probing rather than preserving its valid medication instruction.
  if (cursor >= context.limit || !context.tokens[cursor]) return false;
  return PRODUCT_COMPLEMENT_RULE.match(context, cursor).length > 0;
}

function startsScheduledAdministration(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens.slice(index, index + 1)[0];
  if (!token || context.state.consumed.has(token.index)) {
    return false;
  }
  return Boolean(
    isMedicationAdministrationMethod(normalizeTokenLower(token), context.options) &&
    isScheduleLead(context, index + 1)
  );
}

/** A complete nominal keeps its registered role when its actual head selects
 * an independent directive. Container is not an untyped Object or an Amount. */
function isDirectInstructionNominal(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
    argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Container ||
    // A declared Material under WITH can close the same explicit
    // directive. An unresolved medium still needs its governor.
    argument.relation === AdviceRelation.With && !!argument.span && nativeDeclaredMaterial(argument);
}

export function isProceduralInstructionFrame(context: HpsgClauseContext, frame: AdviceFrame): boolean {
  const definition = frameActionDefinition(frame, context.options);
  const scopedDirective = frame.polarity === AdvicePolarity.Negate ||
    definition?.safetyScopeTarget === true || definition?.adviceClauseHead === true ||
    frame.force === AdviceForce.Warning || frame.force === AdviceForce.Caution;
  return !(
    (!definition?.procedural && !scopedDirective) ||
    (definition?.primaryAdministrationHead && !scopedDirective)
  );
}

function proceduralFrames(context: HpsgClauseContext): AdviceFrame[] {
  // Argument coordination belongs to the selected procedural head. Unknown
  // nominal members remain editable in that typed argument slot.
  return getProceduralFrames(context).filter((frame) =>
    isProceduralInstructionFrame(context, frame)
  );
}

const orderedActionTokens = new WeakMap<readonly Token[], boolean>();
function frameTokens(context: HpsgClauseContext, frame: Pick<AdviceFrame, "span">): Token[] {
  const tokens = context.tokens, { start, end } = frame.span;
  let ordered = orderedActionTokens.get(tokens);
  if (ordered === undefined) {
    ordered = true;
    for (let i = 1; i < tokens.length; i++) if (tokens[i - 1].sourceStart > tokens[i].sourceStart) {
      ordered = false;
      break;
    }
    orderedActionTokens.set(tokens, ordered);
  }
  const result: Token[] = [];
  if (!ordered) {
    for (const token of tokens) if (token.sourceStart >= start && token.sourceEnd <= end) result.push(token);
    return result;
  }
  let from = 0, to = tokens.length;
  while (from < to) {
    const i = (from + to) >>> 1;
    if (tokens[i].sourceStart < start) from = i + 1;
    else to = i;
  }
  for (let i = from; i < tokens.length && tokens[i].sourceStart <= end; i++) {
    const token = tokens[i];
    if (token.sourceEnd <= end) result.push(token);
  }
  return result;
}

/** The target records the time at each position separately. Its lexical
 * Clock daughter may own all those positions in a single conjunction. */
function selectedWithholdingClockEnd(context: HpsgClauseContext, start: number, frame: AdviceFrame,
  first: AdviceArgument, withholding: HpsgInstructionWithholdingDaughter): number | undefined {
  const target = withholding.target, times = target.timeOfDay;
  if (withholding.requiresNegation || withholding.adviceOnly || target.hasUnconsumedSource ||
      !target.dose || !target.site || !times || times.length < 2 || first.relation !== AdviceRelation.On ||
      selectedActionOrigin(withholding.frame) !== selectedActionOrigin(frame)) return;
  const firstIndex = frame.args.indexOf(first);
  candidates: for (const clock of CLOCK_COMPLEMENT_RULE.match(context, start)) {
    const positions = unboundConjunctiveClockPositions(clock.synsem);
    if (!positions) continue;
    let n = 0;
    for (const position of positions) for (const point of position.arguments!) {
      const own = frame.args[firstIndex + n];
      if (!own || !point.span || !own.span || own.role !== point.role || own.relation !== point.relation ||
          own.span.start !== point.span.start || own.span.end !== point.span.end ||
          own.normalized !== point.normalized || times[n] !== point.normalized) continue candidates;
      n++;
    }
    if (n === times.length) {
      registerMeasuredTargetClock(withholding, frame);
      return context.tokens[clock.span.end - 1].sourceEnd;
    }
  }
}

/** A withholding instruction that stands alone or after a semicolon and closes the authored
 * input has no following constituent to receive a detached Time daughter.
 * Its local clock, weekday or interval stays on the selected instruction. */
function terminalSentenceWithholding(context: HpsgClauseContext, frame: AdviceFrame,
  withholding: HpsgInstructionWithholdingDaughter | undefined): boolean {
  const members = frameTokens(context, frame);
  const first = members[0], last = members[members.length - 1];
  if (!first || !last) return false;
  const preceding = first.index > 0 ? context.tokens[first.index - 1] : undefined;
  if (preceding && preceding.original !== ";") return false;
  const coordinated = members.filter(member => /^(?:and|และ)$/u.test(normalizeTokenLower(member)));
  if (coordinated.length) {
    // A selected anatomical nominal may contain its own conjunction.
    // A list of actual clocks can also be worded as an Object, but those
    // selected clock daughters still need to receive their own weekday.
    const target = withholding?.target;
    if (!target || target.timeOfDay?.length || target.members?.some(member => member.timeOfDay?.length) ||
        !target.site?.coding?.code && !target.members?.some(member => member.site?.coding?.code)) return false;
    const calendar = frame.args[frame.args.length - 1], range = calendar?.span;
    if (!withholding || withholding.requiresNegation || withholding.adviceOnly ||
        withholding.calendarAdviceOnly || withholding.target.hasUnconsumedSource ||
        withholdingSenseOwner(withholding.frame) !== frame ||
        calendar?.role !== AdviceArgumentRole.Time || !range || range.end !== last.sourceEnd ||
        calendar.relation !== AdviceRelation.On && calendar.relation !== AdviceRelation.In ||
        frame.args.some(argument => argument !== calendar && argument.role === AdviceArgumentRole.Time) ||
        !completeWithholdingCalendar(context,
          members.filter(token => range.start <= token.sourceStart && token.sourceEnd <= range.end), calendar.relation) ||
        coordinated.some(token => !frame.args.some(argument => argument.span &&
          argument.span.start <= token.sourceStart && token.sourceEnd <= argument.span.end &&
          (argument === calendar || argument.role === AdviceArgumentRole.Site ||
            argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme)))) return false;
  }
  for (let index = last.index + 1; index < context.limit; index++) {
    const token = context.tokens[index];
    if (!isPunctuation(normalizeTokenLower(token)) && !context.state.consumed.has(token.index)) return false;
  }
  return true;
}

type SelectedScheduleDaughterBuilder = Omit<HpsgSelectedScheduleDaughter, "tokenIndices"> & {
  tokenIndices: number[];
};

/** Record only tokens removed by an already-selected schedule omission. */
function appendSelectedScheduleDaughterToken(
  daughter: SelectedScheduleDaughterBuilder | undefined,
  token: Token
): SelectedScheduleDaughterBuilder {
  if (daughter) {
    daughter.span.end = token.index + 1;
    daughter.sourceRange.end = token.sourceEnd;
    daughter.tokenIndices.push(token.index);
    return daughter;
  }
  return {
    role: "administration-schedule",
    span: { start: token.index, end: token.index + 1 },
    sourceRange: { start: token.sourceStart, end: token.sourceEnd },
    tokenIndices: [token.index]
  };
}

/** The known head, registered coordinator and unresolved nominal are actual
 * daughters. Keep the nominal opaque while closing only this local list tail. */
function opaqueCoordinationTail(context: HpsgClauseContext, head: HpsgSign): HpsgSign | undefined {
  const actions = head.synsem.valence.instructionActions;
  if (actions?.length !== 1) return undefined;
  const directive = head.synsem.valence.instructionDirectives?.find(value => value.frame === actions[0]);
  const originalTail = directive?.unresolvedCoordinationTail;
  let tail = originalTail, argument = tail?.argument;
  if (!directive || !tail || tail.closed || !argument?.span ||
      head.tokens[head.tokens.length - 1].sourceEnd !== actions[0].span.end) return undefined;
  const coordination = tail.coordination, coordinateStart = tail.sourceRange.start;
  const argumentSpan = argument.span;
  const marker = OPAQUE_COORDINATION_RULE.match(context, head.span.end).find(sign =>
    sign.synsem.cont.coordinationMarker?.coordination === coordination &&
    sign.tokens[0].sourceStart === coordinateStart &&
    sign.tokens[sign.tokens.length - 1].sourceEnd <= argumentSpan.start);
  if (!marker) return undefined;
  let tokens = context.tokens.slice(marker.span.end).filter(token => token.index < context.limit &&
    token.sourceStart >= argumentSpan.start && token.sourceEnd <= argumentSpan.end);
  if (!tokens.length || tokens[0].index !== marker.span.end ||
      tokens[0].sourceStart !== argument.span.start || tokens[tokens.length - 1].sourceEnd !== argument.span.end ||
      tokens.some(token => context.state.consumed.has(token.index))) return undefined;
  // A complete selected condition is an external daughter of this warning,
  // rather than text inside its unresolved coordinate. Retain its own tokens
  // for ordinary scope composition and close only the preceding opaque nominal.
  for (let index = 0; index < tokens.length; index++) {
    const start = tokens[index].index;
    if (!intrinsicConditionMarkerAt(context, start) ||
        !intrinsicConditionCandidatesAt(context, start).some(sign => {
          const condition = sign.synsem.valence.instructionCondition;
          return condition?.predicate && condition.sourceStart === tokens[index].sourceStart &&
            condition.sourceEnd === argumentSpan.end;
        })) continue;
    // If the entire putative operand is a selected predicate daughter,
    // no opaque nominal remains. The marker still awaits its right operand.
    if (!index) return undefined;
    tokens = tokens.slice(0, index);
    const end = tokens[tokens.length - 1].sourceEnd;
    argument = { ...argument, text: context.state.input.slice(argument.span.start, end),
      normalized: tokens.map(normalizeTokenLower).join(" "),
      span: { start: argument.span.start, end } };
    tail = { ...tail, argument, sourceRange: { ...tail.sourceRange, end } };
    break;
  }
  const sourceRange = { ...tail.sourceRange, text: context.state.input.slice(tail.sourceRange.start, tail.sourceRange.end) };
  const instruction: CanonicalAdditionalInstructionExpr = {
    text: sourceRange.text, frames: [], attachment: "administration",
    evidence: [{ rule: "hpsg.lex.instruction.opaque-coordinate", lexicalCategory: "instruction",
      clinicalKind: "unresolved", spans: [sourceRange] }]
  };
  const nominal = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.instruction.opaque-coordinate", tokens,
    synsem: { head: {}, valence: { nominalArgument: argument },
      cont: { clauseKind: "administration" } } });
  const markedSynsem = { ...head.synsem, cont: { ...head.synsem.cont,
    coordinationMarker: marker.synsem.cont.coordinationMarker } };
  const markedFs = combineSignFeatureStructures(head.fs, marker.fs, "head-marker-phrase", "left", markedSynsem);
  if (!markedFs) return undefined;
  // An explicit directive scopes this complete coordinate constituent. Its
  // source remains available to the direct Action API, while the unknown
  // nominal stays opaque rather than becoming an argument or another Action.
  const original = actions[0];
  // This lexical constructor can also select a complete coordinated Object.
  // Both operands are the actual borrowed values from that same valence;
  // a shared head origin or overlapping source is not nominal ownership.
  const object = directive.directObjectCoordinations?.find(value =>
    value.right === argument && value.coordination === coordination &&
    original.args.indexOf(value.left) >= 0 && value.argument.span?.end === argument.span!.end);
  // Only a selected coordinated Object extends the Action. The explicit
  // directive can still scope a separate opaque row. Keep the complete
  // directive source for its wording without claiming that row as understood.
  const span = { start: original.span.start, end: tail.sourceRange.end };
  const scope = object || directive.explicit ? {
    span, sourceText: context.state.input.slice(span.start, span.end)
  } : undefined;
  const frame = object ? preserveSelectedActionOrigin(original, { ...original, ...scope,
    args: original.args.map(value => value === object.left ? object.argument : value)
  }) : original;
  const selected = frame === original ? head.synsem
    : publishSelectedActionOccurrences(head.synsem, head.synsem.head.method, [frame]);
  let instructions = selected.valence.instructions;
  // The unknown predicate remains opaque. Its own overt prohibition
  // already carries the force that a bare operand would have inherited.
  const explicitProhibition = !object && coordinatedProhibitionAt(tokens, 0, tokens.length);
  // The marker and its nominal can select an overt elapsed complement.
  // Preserve an actual terminal measure, never an interior number, as a
  // daughter of the closed tail. Its wording still belongs to the same row.
  let duration: AdviceArgument | undefined;
  if (!object && !explicitProhibition && frame.force === AdviceForce.Warning) {
    for (let index = 1; index + 1 < tokens.length; index++) {
      const relation = resolveActionRelationSurface(normalizeTokenLower(tokens[index]));
      if (!relationHasGrammarFeature(relation, "includeDuration")) continue;
      const bound = durationArgumentAt(tokens, index, tokens.length, context.state.input, 0);
      if (bound?.quantity && bound.span?.end === sourceRange.end) duration = bound;
      if (bound) break;
    }
  }
  const scopedInstruction = object ? undefined : instruction;
  if (object) {
    // Replace only this constructor's own lexical row. The unknown nominal
    // stays in the Action argument; it has no independent directive wording.
    instructions = instructions?.map(row => row.frames?.length === 1 && row.frames[0] === frame
      ? { ...row, text: frame.sourceText, frames: [frame] } : row);
  } else instructions = [...(instructions ?? []), scopedInstruction!];
  const synsem: HpsgSynsem = { ...selected, valence: { ...selected.valence,
    instructionDirectives: selected.valence.instructionDirectives?.map(value =>
      value.frame === frame && value.unresolvedCoordinationTail === originalTail
        ? { ...value, unresolvedCoordinationTail: { ...tail, closed: true,
          ...(duration ? { duration } : {}),
          ...(explicitProhibition ? { explicitProhibition: true as const } : {}),
          ...(scopedInstruction ? { instruction: scopedInstruction, ...(scope ? { wordingScope: scope } : {}) } : {}) } } : value),
    ...(instructions ? { instructions } : {})
  } };
  const fs = combineSignFeatureStructures(markedFs, nominal.fs, "coordination-phrase", "left", synsem);
  if (!fs) return undefined;
  return { ...head, type: "coordination-phrase", fs, synsem,
    tokens: [...head.tokens, ...marker.tokens, ...tokens],
    consumedTokenIndices: [...head.consumedTokenIndices, ...marker.consumedTokenIndices, ...nominal.consumedTokenIndices],
    span: { start: head.span.start, end: nominal.span.end },
    evidence: [...head.evidence, ...marker.evidence, ...nominal.evidence,
      // The selected unframed row owns its marker and operand together.
      // The known head and a discharged Object are not opaque source.
      ...(scopedInstruction ? [{ rule: "hpsg.cx.unresolved-directive", lexicalCategory: "instruction" as const,
        tokenIndices: [...marker.consumedTokenIndices, ...nominal.consumedTokenIndices] }] : []),
      { rule: object ? "hpsg.cx.action.nominal-coordinate" : "hpsg.cx.action.opaque-coordinate", tokenIndices: [...head.consumedTokenIndices,
        ...marker.consumedTokenIndices, ...nominal.consumedTokenIndices] }],
    score: head.score + marker.score + nominal.score,
    construction: { kind: "coordination", operation: object ? "unify" : "coordinate-actions", headSide: "left",
      leftType: "head-marker-phrase", rightType: nominal.type }
  };
}

/** A completed finite pause preserves earlier clinical facts on its recipient.
 * The lexical whole and the selected head/complement mother publish one fact. */
function withTreatmentPause(
  synsem: HpsgSynsem, pause: NonNullable<ReturnType<typeof finiteTreatmentPauseAt>>["pause"]
): HpsgSynsem | undefined {
  const prior = synsem.cont.clinicalAdjunct, existing = prior?.treatmentPause;
  if (existing) return existing.durationDays === pause.durationDays &&
    existing.range.start === pause.range.start && existing.range.end === pause.range.end ? synsem : undefined;
  return { ...synsem, cont: { ...synsem.cont, clinicalAdjunct: {
    ...prior, treatmentPause: pause,
    localRanges: [...prior?.localRanges ?? [], pause.range],
    evidence: [...prior?.evidence ?? [], {
      rule: "hpsg.cx.treatmentPause", kind: "treatment-pause", ranges: [pause.range]
    }]
  } } };
}

// A duration is either an actual argument of this selected head, or
// a local complement of one final Material. The latter case still needs
// the provider's definition when a real Duration is supplied.
function durationExtension(sign: HpsgSign) {
  const { head, valence, cont } = sign.synsem;
  const method = head.method, actions = valence.instructionActions, events = cont.eventSelections;
  if (method?.headClass !== "procedure" || !method.procedureHead || actions?.length !== 1 ||
      events?.length !== 1 || head.dose || head.schedule) return;
  const owner = actions[0], event = events[0], daughter = event.daughters[0];
  const material = event.arguments?.[0];
  if (event.owner !== owner || event.representation !== "instruction" || event.daughters.length !== 1 ||
      daughter.relation !== AdviceRelation.With || daughter.nominal.action ||
      (daughter.nominal.kind !== "substance" && daughter.nominal.kind !== "material" && daughter.nominal.kind !== "opaque") ||
      event.arguments?.length !== 1 || !material || owner.args.indexOf(material) < 0 ||
      event.source.end !== owner.span.end || event.source.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !selectedActionOwnsMethod(owner, method) || owner.polarity === AdvicePolarity.Negate || owner.modality ||
      owner.args.some(argument => argument.role === AdviceArgumentRole.Duration)) return;
  return { owner, event };
}

// Both the postings and direct grammar joins ask the same question.
// Index each origin once. An intrinsic directive licenses its own
// arguments even if its selected occurrence is a later refinement.
function durationLicenses(sign: HpsgSign) {
  const { head, valence } = sign.synsem;
  const args = new Map<AdviceArgument, boolean>();
  for (const arg of head.dose?.actionBinding?.frame.args ?? []) {
    if (arg.quantity && arg.span) args.set(arg, false);
  }
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  if (actions?.length && directives?.length) {
    const origins = selectedActionOccurrences(actions).origins;
    const seen = new Set<AdviceFrame>();
    for (const { frame } of directives) {
      if (seen.has(frame) || !origins.has(selectedActionOrigin(frame))) continue;
      seen.add(frame);
      for (const arg of frame.args) if (arg.quantity && arg.span) args.set(arg, true);
    }
  }
  return { args, extension: durationExtension(sign) };
}

// Preserve the first directive for each exact Action and the authored
// order of Actions. Only actual argument incidences can supply a pause.
function durationHeads(sign: HpsgSign) {
  const { valence } = sign.synsem;
  const heads = new Map<AdviceFrame, HpsgInstructionDirective["head"]>();
  for (const d of valence.instructionDirectives ?? []) if (!heads.has(d.frame)) heads.set(d.frame, d.head);
  const starts = new Map<number, number>(), ends = new Set<number>();
  for (const token of sign.tokens) {
    if (!starts.has(token.sourceStart)) starts.set(token.sourceStart, token.index);
    ends.add(token.sourceEnd);
  }
  const candidates = new Map<AdviceArgument, { owner: AdviceFrame; start: number }[]>();
  for (const owner of valence.instructionActions ?? []) {
    const range = heads.get(owner);
    if (!range || !ends.has(range.end) || owner.polarity === AdvicePolarity.Negate) continue;
    heads.delete(owner);
    const start = starts.get(range.start);
    if (start === undefined) continue;
    for (const arg of owner.args) if (arg.quantity && arg.span) {
      const prior = candidates.get(arg);
      if (prior) prior.push({ owner, start });
      else candidates.set(arg, [{ owner, start }]);
    }
  }
  return candidates;
}

type DurationLicenses = ReturnType<typeof durationLicenses> & {
  heads?: ReturnType<typeof durationHeads>;
  permitted?: boolean;
};
type Pause = NonNullable<ReturnType<typeof finiteTreatmentPauseAt>>;
class DurationPlan {
  private readonly inputs = new WeakMap<HpsgSign, DurationLicenses>();
  private readonly pauses = new WeakMap<AdviceFrame, Map<number, Pause | false>>();
  input(sign: HpsgSign) {
    let input = this.inputs.get(sign);
    if (!input) this.inputs.set(sign, input = durationLicenses(sign));
    return input;
  }
  pause(context: HpsgClauseContext, owner: AdviceFrame, start: number) {
    let row = this.pauses.get(owner);
    if (!row) this.pauses.set(owner, row = new Map());
    let result = row.get(start);
    if (result === undefined) {
      result = finiteTreatmentPauseAt(context, owner, start) ?? false;
      row.set(start, result);
    }
    return result;
  }
}
const durationPlans = new WeakMap<HpsgClauseContext, DurationPlan>();
function durationPlan(context: HpsgClauseContext) {
  let plan = durationPlans.get(context);
  if (!plan) durationPlans.set(context, plan = new DurationPlan());
  return plan;
}

function selectedDurationPause(context: HpsgClauseContext, plan: DurationPlan, input: DurationLicenses,
  left: HpsgSign, right: HpsgSign, duration: AdviceArgument): Pause | undefined {
  const heads = input.heads ??= durationHeads(left);
  for (const { owner, start } of heads.get(duration) ?? []) {
    const pause = plan.pause(context, owner, start);
    if (pause && pause.duration.span.start === right.span.start && pause.duration.span.end === right.span.end) return pause;
  }
}
function selectedMeasuredCourseDuration(target: HpsgSynsem, duration: AdviceArgument, intrinsic: boolean | undefined): boolean {
  const method = target.head.method, binding = target.head.dose?.actionBinding;
  return !!binding && !binding.preparation && !binding.administration &&
    method?.headClass === "administration" && !method.procedureHead && !method.doseReference &&
    intrinsic !== undefined && duration.role === AdviceArgumentRole.Duration &&
    duration.relation === AdviceRelation.For && !target.head.schedule?.duration;
}

/** Does this lexical Duration introduce a clinical operation on the
 * original owner, or only expose argument source already carried by it?
 * Source certification uses exactly the same native effects as the rule. */
export function procedureDurationTransportsOnly(context: HpsgClauseContext, owner: HpsgSign, reading: HpsgSign): boolean {
  const duration = reading.synsem.valence.nominalArgument;
  if (!duration?.quantity || !duration.span || owner.synsem.valence.instructionWithholding?.length) return false;
  const plan = durationPlan(context), input = plan.input(owner), intrinsic = input.args.get(duration);
  if (intrinsic === undefined) return !input.extension;
  return !selectedMeasuredCourseDuration(owner.synsem, duration, intrinsic) &&
    !(intrinsic && selectedDurationPause(context, plan, input, owner, reading, duration));
}

/** A Duration following a governed nominal is a daughter in its own right.
 * Its lexical supplier may also be a verb inside that nominal. Only an actual
 * selected head can assert a predicate when the phrase closes. */
export const PROCEDURE_DURATION_RULE: HpsgNativePhraseRule<HpsgClauseContext> = {
  id: "hpsg.cx.procedure.elapsed-complement",
  daughterPorts: context => ({
    // The next rule can still inspect the inherited left semantics.
    // The current one replaces the construction and the FS SYNSEM.
    // Preserve the exact links used to substitute the selected Event.
    left: sourceDaughterPort(context.tokens, sign => ({ kind: "synsem", synsem: sign.synsem }), (sign, ports) => {
      const { cont } = sign.synsem;
      const event = cont.eventSelections?.[0];
      const material = event?.arguments?.[0];
      ports.push({ kind: "value", value: [sign.ownedScheduleDaughterStart, sign.selectedScheduleDaughters,
        sign.choiceClockStops, sign.siteTokenIndices, sign.warnings,
        !!event && cont.eventSyntax?.kind === "phrase" && cont.eventSyntax.selection === event] });
      if (sign.prohibitedAlternative) ports.push({ kind: "nominal", origin: sign.prohibitedAlternative });
      if (material) ports.push({ kind: "nominal", origin: material });
      for (const clock of sign.choiceClockStops ?? [])
        ports.push(clock.owner ? { kind: "nominal", origin: clock.owner } : { kind: "absent" });
      observedOwners(sign.synsem, ports);
    }),
    right: sourceDaughterPort(context.tokens, sign => {
      const origin = sign.synsem.valence.nominalArgument;
      return origin ? { kind: "nominal", origin } : { kind: "absent" };
    })
  }),
  admission: "join",
  daughterRelation(context) {
    const extension = {};
    return {
      left: sign => durationPlan(context).input(sign),
      right(sign) {
        const argument = sign.synsem.valence.nominalArgument;
        return argument?.quantity && argument.span ? argument : 0;
      },
      keys(term, left, emit) {
        if (left) {
          const input = term as DurationLicenses;
          for (const arg of input.args.keys()) emit(arg);
          if (input.extension) emit(extension);
        } else if (term) { emit(term); emit(extension); }
      },
      admits(term, argument) {
        const input = term as DurationLicenses;
        return !!argument && (!!input.extension || input.args.has(argument as AdviceArgument));
      }
    };
  },
  right: "procedure-duration-sign",
  // The selected Duration belongs to an Amount, a directive, or
  // the single procedural Action whose material Event it extends.
  daughterKeys: [{ left: sign => {
    const { head, valence, cont } = sign.synsem;
    return !!(head.dose?.actionBinding || valence.instructionActions?.length &&
      (valence.instructionDirectives?.length ||
        head.method?.procedureHead && cont.eventSelections?.length));
  } }],
  combine(context, left, right) {
    const duration = right.synsem.valence.nominalArgument;
    if (!duration?.quantity || !duration.span || left.span.end !== right.span.start) return undefined;
    const target = left.synsem, plan = durationPlan(context), input = plan.input(left);
    const intrinsic = input.args.get(duration);
    let synsem = target;
    if (intrinsic === undefined) {
      if (!input.extension) return;
      const { owner, event } = input.extension;
      if (input.permitted === undefined) {
        const definition = frameActionDefinition(owner, context.options);
        input.permitted = !!definition?.procedural && !definition.administrationDurationIntroducers?.length &&
          (definition.argumentParser === "site-relation" || definition.argumentParser === "amount-duration");
      }
      if (!input.permitted) return;
      const text = context.state.input.slice(owner.span.start, duration.span.end);
      const { frame, selected } = extendLocalDuration(owner, event, duration, text);
      const replace = (value: AdviceFrame) => value === owner ? frame : value;
      synsem = { ...target, valence: { ...target.valence, instructionActions: [frame],
        instructionDirectives: target.valence.instructionDirectives?.map(directive =>
          directive.frame === owner ? { ...directive, frame } : directive),
        instructions: target.valence.instructions?.map(row =>
          row.frames && row.frames.indexOf(owner) >= 0 ? { ...row, frames: row.frames.map(replace) } : row) },
        cont: { ...target.cont, eventSelections: [selected],
          ...(target.cont.eventSyntax?.kind === "phrase" && target.cont.eventSyntax.selection === event ?
            { eventSyntax: { ...target.cont.eventSyntax, selection: selected } } : {}) } };
    }
    const pause = intrinsic && selectedDurationPause(context, plan, input, left, right, duration);
    if (pause) {
      const completed = withTreatmentPause(synsem, pause.pause);
      if (!completed) return undefined;
      synsem = completed;
    }
    // The elapsed lexical alternative can also expose the exact
    // selected Course of a measured administration. Use the same
    // registered Schedule daughter and native equation as an overt
    // dose followed by that Course; consuming its text alone is not
    // equivalent to closing the Schedule slot.
    if (synsem === target && selectedMeasuredCourseDuration(target, duration, intrinsic)) {
      const course = durationNominalAt(context.tokens, right.span.start, context.limit);
      const bound = course?.synsem.head.schedule;
      const proof = course?.synsem.valence.temporal?.durations;
      if (course?.span.end === right.span.end && bound?.duration !== undefined &&
          bound.duration === duration.quantity.value && bound.durationUnit === duration.quantity.unit &&
          bound.durationComparator === undefined && bound.durationMax === undefined &&
          proof?.length === 1 && proof[0].kind === "duration" &&
          // A bare measure ("7 วัน") carries no relation marker of its own;
          // the Amount's argument supplies the default For relation.
          (proof[0].relation === duration.relation || proof[0].relation === undefined) &&
          proof[0].sourceRange.start === duration.span.start && proof[0].sourceRange.end === duration.span.end) {
        const selected = combineSigns(left, course, context.deps, this.id);
        if (selected?.synsem.head.schedule?.duration === bound.duration && selected.synsem.head.dose === target.head.dose)
          return selected;
      }
    }
    const fs = combineSignFeatureStructures(left.fs, right.fs, "head-complement-phrase", "left", synsem);
    if (!fs) return undefined;
    const consumedTokenIndices = left.consumedTokenIndices.concat(right.consumedTokenIndices);
    const tokens = left.tokens.concat(right.tokens);
    const completed = completeWithholdingSign({ synsem, tokens });
    return { ...left, type: "head-complement-phrase", fs, synsem: completed.synsem,
      span: { start: left.span.start, end: right.span.end }, tokens,
      consumedTokenIndices, score: left.score + right.score,
      evidence: [...left.evidence, ...right.evidence, { rule: this.id, tokenIndices: consumedTokenIndices }],
      construction: { kind: "head-complement", operation: "unify", headSide: "left",
        leftType: left.type, rightType: right.type } };
  }
};

/** An already selected Duration argument may follow the governed Event.
 * Its actual bound must discharge that exact argument once. Unifying it as
 * a new administration schedule would donate the bound to the initial dose. */
function closeReferenceBound(
  context: HpsgClauseContext, phrase: HpsgSign, duration: AdviceArgument, end: number
): HpsgSign[] {
  const results: HpsgSign[] = [], start = phrase.span.end;
  if (!duration.span || duration.span.start !== context.tokens[start]?.sourceStart ||
      duration.span.end !== context.tokens[end - 1]?.sourceEnd || !duration.quantity ||
      duration.quantity.value === undefined || duration.quantity.comparator || duration.quantity.range) return results;
  for (const rule of SCHEDULE_COMPLEMENT_RULES) for (const bound of rule.match(context, start)) {
    const schedule = bound.synsem.head.schedule, ranges = bound.synsem.valence.temporal?.durations;
    if (bound.span.end !== end || !schedule || ranges?.length !== 1 || ranges[0].kind !== "duration" ||
        ranges[0].relation !== duration.relation || ranges[0].sourceRange.start !== duration.span.start ||
        ranges[0].sourceRange.end !== duration.span.end || schedule.duration !== duration.quantity.value ||
        schedule.durationUnit !== duration.quantity.unit || schedule.durationMax !== undefined ||
        schedule.durationComparator || !phrase.synsem.valence.instructionActions?.some(owner =>
          owner.args.indexOf(duration) >= 0)) continue;
    const fs = combineSignFeatureStructures(phrase.fs, bound.fs, "head-complement-phrase", "left", phrase.synsem);
    if (!fs) continue;
    const consumedTokenIndices = phrase.consumedTokenIndices.concat(bound.consumedTokenIndices);
    const tokens = phrase.tokens.concat(bound.tokens);
    const completed = completeWithholdingSign({ synsem: phrase.synsem, tokens });
    results.push({ ...phrase, type: "head-complement-phrase", fs, synsem: completed.synsem,
      span: { start: phrase.span.start, end }, tokens,
      consumedTokenIndices, score: phrase.score + bound.score,
      evidence: [...phrase.evidence, ...bound.evidence, { rule: "hpsg.cx.action.reference-bound", tokenIndices: consumedTokenIndices }],
      construction: { kind: "head-complement", operation: "scope", headSide: "left",
        leftType: phrase.type, rightType: bound.type } });
  }
  return results;
}

/** An overt recurring Event must select the same complete Time argument.
 * Its period and anchor stay on the selected instruction occurrence. */
function selectedReferenceEvents(
  context: HpsgClauseContext, sign: HpsgSign, frame: AdviceFrame, anchorEnd: number
): HpsgSign[] | undefined {
  const time = frame.args.find(value => value.authoredPhrase && value.role === AdviceArgumentRole.Time &&
    value.normalized && value.span && value.span.start >= anchorEnd);
  if (!time?.span) return undefined;
  const edge = sign.tokens.findIndex(token => token.sourceStart === time.span!.start);
  if (edge <= 0) return undefined;
  const results: HpsgSign[] = [];
  for (const daughter of EVENT_COMPLEMENT_RULE.match(context, sign.tokens[edge].index)) {
    const schedule = daughter.synsem.head.schedule;
    if (schedule?.when?.length !== 1 || schedule.when[0] !== time.normalized ||
        !schedule.period || !schedule.periodUnit || context.tokens[daughter.span.end - 1].sourceEnd !== time.span.end) continue;
    const start = daughter.span.end;
    const duration = frame.args.find(value => value.role === AdviceArgumentRole.Duration &&
      value.span && value.span.start >= time.span!.end);
    const clocks = start < sign.span.end && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[start]))
      ? CLOCK_COMPLEMENT_RULE.match(context, start) : [undefined];
    const tokens = sign.tokens.slice(0, edge);
    for (const clock of clocks) {
      let synsem = sign.synsem;
      if (clock) {
        const values = clock.synsem.valence.temporal?.clocks?.[0].arguments;
        if (clock.span.end > sign.span.end || !values?.length ||
            (duration ? context.tokens[clock.span.end]?.sourceStart !== duration.span!.start
              : clock.span.end !== sign.span.end)) continue;
        // The Clock daughter must discharge the exact lexical values and
        // spans. Reuse its actual arguments in every view of this occurrence.
        const args = frame.args.slice();
        let matched = 0;
        for (let i = 0; i < args.length && matched < values.length; i++) {
          const prior = args[i], value = values[matched];
          if (prior.role !== AdviceArgumentRole.Time || !prior.span || !value.span ||
              prior.span.start !== value.span.start || prior.span.end !== value.span.end ||
              prior.normalized !== value.normalized || prior.relation !== value.relation ||
              prior.text !== value.text || prior.conceptId || prior.coding || prior.components) continue;
          args[i] = value;
          matched++;
        }
        if (matched !== values.length) continue;
        const owner = preserveSelectedActionOrigin(frame, { ...frame, args });
        synsem = publishSelectedActionOccurrences(synsem, synsem.head.method, [owner]);
      }
      const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
        synsem, score: sign.score - (sign.tokens.length - tokens.length) });
      let complete = combineSigns(head, daughter, context.deps, "hpsg.cx.action.reference-event");
      if (complete && clock)
        complete = combineSigns(complete, clock, context.deps, "hpsg.cx.action.reference-clock");
      if (!complete) continue;
      const selected = complete.synsem.valence.instructionActions?.[0];
      if (!selected || selected.args.indexOf(time) < 0 ||
          clock && !complete.synsem.valence.temporal?.clocks?.some(value =>
            value.owner === selected && value.selectedScope === "procedure") ||
          !(complete.synsem.valence.temporal?.constraints?.some(value => value.owner === selected &&
            value.argument === time && value.selectedScope === "procedure") ||
            complete.synsem.cont.eventSelections?.some(event => event.owner === selected &&
              event.arguments?.[0] === time && event.daughters[0].recurring))) continue;
      if (complete.span.end === sign.span.end) results.push(complete);
      else if (duration) results.push(...closeReferenceBound(context, complete, duration, sign.span.end));
    }
  }
  return results;
}

/** A governed Time nominal and a Clock are independent daughters. A single
 * event projection over both would lose the authored clock, and an open
 * clock could migrate to either surrounding administration. */
function selectedReferenceClocks(
  context: HpsgClauseContext, sign: HpsgSign, frame: AdviceFrame,
  edge: number, duration: AdviceArgument | undefined
): HpsgSign[] | undefined {
  const nominal = referenceClockNominal(context.tokens, sign.tokens[edge + 1].index, sign.span.end, context.options);
  if (!nominal) return undefined;
  const { relation, first, calendar, event, boundary } = nominal;
  const start = context.tokens[first].sourceStart;
  const nominalEnd = context.tokens[boundary - 1].sourceEnd;
  const text = context.state.input.slice(start, nominalEnd);
  const results: HpsgSign[] = [];
  for (const daughter of CLOCK_COMPLEMENT_RULE.match(context, boundary)) {
    const clock = daughter.synsem.valence.temporal?.clocks?.[0];
    if (!clock?.arguments?.length || clock.relation || daughter.span.end > sign.span.end ||
        (duration ? context.tokens[daughter.span.end]?.sourceStart !== duration.span!.start
          : daughter.span.end !== sign.span.end)) continue;
    const end = context.tokens[daughter.span.end - 1].sourceEnd;
    if (context.options?.instructionConceptMap) {
      const words = context.tokens.slice(first, daughter.span.end).map(normalizeTokenLower).join(" ");
      if (resolveMedicationInstructionConcept(words, context.options) ||
          resolveMedicationInstructionConcept(context.state.input.slice(start, end), context.options) ||
          resolveMedicationInstructionConcept(text, context.options) !== resolveMedicationInstructionConcept(text)) continue;
    }
    const overlap = frame.args.filter(value => !value.span || value.span.start < end && start < value.span.end);
    const args = frame.args.slice();
    if (calendar && !overlap.length && calendar.dayOfWeek.length === 1) {
      args.push({ role: AdviceArgumentRole.Time, text, normalized: calendar.dayOfWeek[0],
        relation, span: { start, end: nominalEnd } });
    } else if (calendar && overlap.length && overlap.length === calendar.dayOfWeek.length &&
        overlap[0].span?.start === start && overlap[overlap.length - 1].span?.end === nominalEnd &&
        overlap.every((value, index) => value.role === AdviceArgumentRole.Time &&
          value.relation === relation && value.normalized === calendar.dayOfWeek[index])) {
      // The lexical head already selected these exact weekday arguments.
    } else if (event && overlap.length === 1 && overlap[0].span?.start === start &&
        overlap[0].span.end === end && overlap[0].role === AdviceArgumentRole.Time &&
        overlap[0].normalized === event.timing && overlap[0].relation === relation &&
        Object.keys(overlap[0]).every(key => key === "role" || key === "text" ||
          key === "normalized" || key === "relation" || key === "span")) {
      // Narrow only this unannotated projection of the same registered Event.
      args[args.indexOf(overlap[0])] = { ...overlap[0], text, span: { start, end: nominalEnd } };
    } else continue;
    args.push(...clock.arguments);
    const owner = preserveSelectedActionOrigin(frame, { ...frame, args });
    const synsem = publishSelectedActionOccurrences(sign.synsem, sign.synsem.head.method, [owner]);
    const tokens = sign.tokens.slice(0, boundary - sign.span.start);
    const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
      synsem, score: sign.score - (sign.tokens.length - tokens.length) });
    const complete = combineSigns(head, daughter, context.deps, "hpsg.cx.action.reference-clock");
    if (!complete?.synsem.valence.temporal?.clocks?.some(value => value.owner === owner &&
        value.selectedScope === "procedure")) continue;
    if (duration) results.push(...closeReferenceBound(context, complete, duration, sign.span.end));
    else results.push(complete);
  }
  return results;
}

/** An explicit anatomical daughter belongs to the referenced action.
 * Its route hint and target count must not schedule the earlier dose. */
function selectedReferenceSites(
  context: HpsgClauseContext, sign: HpsgSign, frame: AdviceFrame,
  edge: number, duration: AdviceArgument | undefined
): HpsgSign[] | undefined {
  const governor = sign.tokens[edge + 1];
  const lower = normalizeTokenLower(governor);
  if (!SITE_ANCHORS.has(lower)) return undefined;
  const relation = resolveActionRelationSurface(lower);
  if (!relation || !relationHasSemanticClass(relation, "locative")) return undefined;
  const end = duration ? sign.tokens.find(token => token.sourceStart === duration.span!.start)?.index : sign.span.end;
  if (end === undefined || end <= governor.index + 1) return undefined;
  const last = context.tokens[end - 1].sourceEnd;
  const overlap = frame.args.filter(value => !value.span ||
    value.span.end > governor.sourceStart && value.span.start < last);
  const prior = overlap[0];
  // An unresolved Time projection can cover the anatomical noun and
  // its following Event. Never replace registered or qualified content.
  if (overlap.length && (overlap.length !== 1 || prior.role !== AdviceArgumentRole.Time ||
      prior.relation !== relation || !prior.normalized || prior.span?.start !== sign.tokens[edge + 2].sourceStart ||
      prior.span.end !== last || Object.keys(prior).some(key => key !== "role" && key !== "text" &&
        key !== "normalized" && key !== "relation" && key !== "span"))) return undefined;
  const results: HpsgSign[] = [];
  for (const daughter of selectedAnchoredSites(context, governor.index)) {
    const site = daughter.synsem.valence.site;
    const boundary = daughter.span.end;
    if (boundary > end || !site?.range || !site.text ||
        site.range.end !== context.tokens[boundary - 1].sourceEnd || !site.coding?.code && !site.i18n && !site.nominalWording) continue;
    const argument: AdviceArgument = { role: AdviceArgumentRole.Site, text: site.text, normalized: site.text,
      relation, span: site.range, i18n: site.i18n, administrationTargetCount: site.administrationTargetCount,
      ...(site.coding ? { coding: site.coding, codings: [site.coding] } : {}) };
    retainSiteNominalWording(argument, site.nominalWording);
    const tokens = sign.tokens.slice(0, edge + 1);
    const finish = (timing?: HpsgSign, times?: readonly AdviceArgument[]) => {
      const args = prior ? frame.args.filter(value => value !== prior) : frame.args.slice();
      args.push(argument);
      if (times) args.push(...times);
      const owner = preserveSelectedActionOrigin(frame, { ...frame, args });
      const synsem = publishSelectedActionOccurrences(sign.synsem, sign.synsem.head.method, [owner]);
      const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
        synsem, score: sign.score - (sign.tokens.length - tokens.length) });
      let complete = combineSigns(head, daughter, context.deps, "hpsg.cx.action.reference-site");
      if (!complete) return;
      if (timing) complete = combineSigns(complete, timing, context.deps, "hpsg.cx.action.reference-time");
      // Event unification may refine the frame. All three daughters
      // must now belong to that same current occurrence.
      const valence = complete?.synsem.valence, current = valence?.instructionActions?.[0];
      if (!complete || !current || selectedActionOrigin(current) !== selectedActionOrigin(owner) ||
          valence?.site?.actionOwner !== current || valence.site.attachmentClass !== "procedure" ||
          !valence.instructionReferences?.some(value => value.frame === current)) return;
      if (timing && !valence.temporal?.clocks?.some(value =>
          value.owner === current && value.selectedScope === "procedure") &&
          !complete.synsem.cont.eventSelections?.some(event => event.owner === current &&
            event.representation === "instruction" && event.arguments?.every(value => current.args.indexOf(value) >= 0)))
        return;
      if (!duration) results.push(complete);
      else results.push(...closeReferenceBound(context, complete, duration, sign.span.end));
    };
    if (boundary === end) {
      if (!prior) finish();
      continue;
    }
    if (!prior && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(context.tokens[boundary]))) {
      for (const clock of CLOCK_COMPLEMENT_RULE.match(context, boundary)) {
        const value = clock.synsem.valence.temporal?.clocks?.[0];
        if (clock.span.end === end && !value?.relation && value?.arguments?.length) finish(clock, value.arguments);
      }
    }
    for (const timing of EVENT_COMPLEMENT_RULE.match(context, boundary)) {
      const event = timing.synsem.cont.eventSelections?.[0];
      if (timing.span.end !== end || event?.daughters.length !== 1 || event.timing?.arguments.length !== 1) continue;
      const nominal = event.daughters[0], code = nominal.nominal.event?.timing;
      if (!code || prior && code !== prior.normalized || nominal.quantity || nominal.unresolved) continue;
      const time = nominal.recurring ? { role: AdviceArgumentRole.Time, text: event.sourceText,
        span: event.source, normalized: code, authoredPhrase: true as const, i18n: recurringEventLabels(code) }
        : event.timing.arguments[0];
      finish(timing, [time]);
    }
  }
  return results;
}

/** Only the actual Event head and its complete, registered nominal can
 * close an uncovered material complement. Preserve every derivation. */
function selectedReferenceMaterials(
  context: HpsgClauseContext, sign: HpsgSign, frame: AdviceFrame,
  edge: number, duration: AdviceArgument | undefined
): HpsgSign[] | undefined {
  const governor = sign.tokens[edge + 1];
  const relation = resolveAdviceRelationSurface(normalizeTokenLower(governor));
  if (relation !== AdviceRelation.Without) return undefined;
  const results: HpsgSign[] = [];
  const end = duration ? sign.tokens.find(token => token.sourceStart === duration.span!.start)?.index : sign.span.end;
  if (end === undefined || end <= governor.index + 1) return undefined;
  const last = context.tokens[end - 1].sourceEnd;
  // The unfilled lexical span has no alternative fact to discharge. A
  // selected argument, even an opaque enclosing one, keeps its own reading.
  if (frame.args.some(value => !value.span ||
      value.span.end > governor.sourceStart && value.span.start < last)) return undefined;
  for (const candidate of eventComplementCandidatesAt(context, governor.index, undefined, end)) {
    const event = candidate.synsem.cont.eventSelections?.[0];
    if (!event || event.representation !== "instruction" || event.source.start !== governor.sourceStart ||
        event.source.end !== last || event.daughters.length !== 1 || event.daughters[0].relation !== relation ||
        !event.daughters[0].nominal.argument?.conceptId) continue;
    const tokens = sign.tokens.slice(0, edge + 1);
    const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
      synsem: sign.synsem, score: sign.score - (sign.tokens.length - tokens.length) });
    const complete = combineSigns(head, candidate, context.deps, "hpsg.cx.action.material-complement");
    if (!complete?.synsem.cont.eventSelections?.some(selected => selected.owner &&
        selected.daughters[0] === event.daughters[0] &&
        complete.synsem.valence.instructionActions?.indexOf(selected.owner) === 0)) continue;
    if (!duration) results.push(complete);
    else results.push(...closeReferenceBound(context, complete, duration, sign.span.end));
  }
  return results;
}

/** A lexical Action still selects its complete governed Event daughter.
 * Compose that actual nominal through the ordinary Event rule rather than
 * consuming its source solely inside a flat instruction word. */
function completeLexicalGovernedArgument(context: HpsgClauseContext, sign: HpsgSign): HpsgSign[] {
  const actions = sign.synsem.valence.instructionActions;
  if (actions?.length !== 1 || !sign.tokens.length ||
      sign.tokens.some((token, index) => token.index !== sign.span.start + index)) return [sign];
  const frame = actions[0], last = sign.tokens[sign.tokens.length - 1];
  // Resolve the actual reference once. Only an adjacent, already selected
  // Duration can advance its boundary before the next governed daughter.
  const reference = sign.synsem.valence.instructionReferences?.find(value =>
    value.frame === frame && frame.args.indexOf(value.argument) >= 0);
  const anchorEnd = reference?.argument.span?.end;
  // Each licensed construction supplies its own complete readings. A
  // successful derivation for one sense cannot close another sense's slot.
  let readings: HpsgSign[] | undefined;
  if (anchorEnd !== undefined && anchorEnd < frame.span.end && !sign.synsem.cont.eventSelections?.length) {
    readings = selectedReferenceEvents(context, sign, frame, anchorEnd);
    let edge = sign.tokens.findIndex(token => token.sourceEnd === anchorEnd);
    let duration = frame.args.find(value => value.role === AdviceArgumentRole.Duration &&
      value.span && value.span.start >= anchorEnd);
    if (edge >= 0 && duration?.span && duration.span.start === sign.tokens[edge + 1]?.sourceStart) {
      const bound = duration.span;
      edge = sign.tokens.findIndex(token => token.sourceEnd === bound.end);
      duration = undefined;
    }
    if (edge >= 0 && edge + 2 < sign.tokens.length) {
      const clocks = selectedReferenceClocks(context, sign, frame, edge, duration);
      if (clocks?.length) (readings ??= []).push(...clocks);
      const sites = selectedReferenceSites(context, sign, frame, edge, duration);
      if (sites?.length) (readings ??= []).push(...sites);
      const governed = selectedReferenceMaterials(context, sign, frame, edge, duration);
      if (governed?.length) (readings ??= []).push(...governed);
    }
  }
  for (const argument of frame.args) {
    if ((argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material) ||
        argument.relation !== AdviceRelation.With || !argument.span || argument.span.end !== last.sourceEnd) continue;
    const nominalStart = sign.tokens.findIndex(token => token.sourceStart === argument.span!.start);
    const governor = sign.tokens[nominalStart - 1];
    if (nominalStart < 2 || !governor ||
        resolveAdviceRelationSurface(normalizeTokenLower(governor)) !== AdviceRelation.With) continue;
    const daughters = eventComplementCandidatesAt(context, governor.index).filter(candidate => {
      const event = candidate.synsem.cont.eventSelections?.[0];
      return candidate.span.end === sign.span.end && event?.daughters.length === 1 &&
        event.daughters[0].nominal.argument === argument &&
        (event.daughters[0].nominal.kind === "substance" || event.daughters[0].nominal.kind === "material");
    });
    if (!daughters.length) continue;
    const tokens = sign.tokens.slice(0, nominalStart - 1);
    // A procedural Method and this Action are two typed views of the same
    // complete authored head. A product-less administration accompaniment
    // remains advice; it does not acquire an executable medication head here.
    const method = MODAL_METHOD_HEAD_RULE.match(context, sign.span.start).find(candidate =>
      candidate.span.end === governor.index && candidate.synsem.head.method &&
      (candidate.synsem.head.method.headClass === "procedure" || candidate.synsem.head.method.procedureHead) &&
      candidate.synsem.valence.instructionActions?.some(action =>
        selectedActionOrigin(action) === selectedActionOrigin(frame)));
    const synsem = method ? unifySynsem(sign.synsem, method.synsem, context.deps) : sign.synsem;
    if (!synsem) return readings ?? [];
    const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
      synsem, score: sign.score - (sign.tokens.length - tokens.length) });
    const results = readings ?? [];
    for (const daughter of daughters) {
      const complete = combineSigns(head, daughter, context.deps, "hpsg.cx.action.material-complement");
      if (complete) results.push(complete);
    }
    return results;
  }
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Duration || !argument.span || !argument.relation ||
        !relationHasGrammarFeature(argument.relation, "includeDuration") ||
        relationHasGrammarFeature(argument.relation, "durationLead")) continue;
    const start = sign.tokens.findIndex(token => token.sourceStart === argument.span!.start);
    if (start <= 0) continue;
    const daughters = eventComplementCandidatesAt(context, sign.tokens[start].index, argument.span.end).filter(candidate => {
      const event = candidate.synsem.cont.eventSelections?.[0], daughter = event?.daughters[0];
      return candidate.span.end >= sign.span.end && event?.representation === "instruction" &&
        event.daughters.length === 1 && daughter?.unresolved && daughter.quantity &&
        context.tokens[daughter.quantity.next - 1]?.sourceEnd === argument.span!.end &&
        event.arguments?.length === 1 && event.arguments[0].role === AdviceArgumentRole.Time &&
        !event.owner;
    });
    if (!daughters.length) continue;
    const tokens = sign.tokens.slice(0, start);
    // The selected bounded Time owns this measure. Discharge only the exact
    // provisional Duration; a genuine procedure Duration remains protected by
    // the shared Action/Event compatibility rule.
    const selectedHead = selectActionArguments(frame, [argument]);
    const headSynsem = publishSelectedActionOccurrences(sign.synsem, sign.synsem.head.method, [selectedHead]);
    const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens,
      synsem: headSynsem, score: sign.score - (sign.tokens.length - tokens.length) });
    const results: HpsgSign[] = [];
    for (const daughter of daughters) {
      const event = daughter.synsem.cont.eventSelections![0];
      // This head selects this complete Time daughter. Its actual owner is
      // known before binding; a truncated lexical envelope is not authority to
      // turn the Activity suffix into an independent command.
      // The lexical Duration already supplies the actual governor. Retain its
      // relation once and keep the whole unresolved reference as authored text,
      // without turning a range or an opaque anchor into an executable offset.
      const reference: AdviceArgument = { role: AdviceArgumentRole.Time,
        relation: argument.relation, span: event.source,
        text: context.state.input.slice(context.tokens[event.start + 1].sourceStart, event.source.end) };
      const selected = { ...event, owner: selectedHead, arguments: [reference] };
      const synsem: HpsgSynsem = { ...daughter.synsem, cont: { ...daughter.synsem.cont,
        eventSyntax: { kind: "phrase", selection: selected }, eventSelections: [selected] } };
      const owned = { ...daughter, synsem, fs: { ...daughter.fs, features: { ...daughter.fs.features,
        SYNSEM: synsemFeatureStructure(synsem) } } };
      const complete = combineSigns(head, owned, context.deps, "hpsg.cx.action.measured-time-complement");
      if (complete) results.push(complete);
    }
    if (results.length) (readings ??= []).push(...results);
  }
  return readings?.length ? readings : [sign];
}

/** A contiguous, explicit PRN can complete the same selected reference
 * before ordinary chart expansion. Keep every licensed daughter. A guard
 * or an unfilled reason still needs the ordinary attachment alternatives. */
function completeReferencePrn(context: HpsgClauseContext, head: HpsgSign): HpsgSign[] | undefined {
  const references = head.synsem.valence.instructionReferences;
  const start = head.span.end;
  if (references?.length !== 1 || start >= context.tokens.length ||
      PRN_STANDALONE_REASON_LEADS.has(normalizeTokenLower(context.tokens[start])) ||
      !isExplicitPrnClauseLead(context.tokens, start, context.state.consumed)) return undefined;
  const owner = references[0].frame;
  if (head.synsem.valence.instructionActions?.length !== 1 ||
      head.synsem.valence.instructionActions[0] !== owner ||
      owner.span.end !== context.tokens[start - 1].sourceEnd) return undefined;
  const results: HpsgSign[] = [];
  for (const daughter of prnAt(context, start)) {
    const prn = daughter.synsem.valence.prn;
    if (!prn?.enabled || prn.conditional || !prn.instructionArguments?.length) return undefined;
    const complete = combineSigns(head, daughter, context.deps, "hpsg.cx.action.reference-prn");
    const selected = complete?.synsem.valence.instructionReferences?.[0];
    if (!complete || !selected || selected.argument !== references[0].argument ||
        selected.frame.span.end !== context.tokens[daughter.span.end - 1].sourceEnd ||
        complete.synsem.valence.prn || !selected.frame.args.some(value =>
          value.role === AdviceArgumentRole.Manner && value.span?.end === selected.frame.span.end)) return undefined;
    results.push(complete);
  }
  return results.length ? results : undefined;
}

/** An unknown locative Object modifying an existing material has no
 * independent Site or Method license. The complete source remains one
 * instruction until that argument has a lexical witness. Direct objects,
 * measured heads and declared argument parsers retain their own valence. */
function unresolvedMaterialQualifier(
  frame: AdviceFrame, definition: ReturnType<typeof frameActionDefinition>
): boolean {
  if (!definition?.procedural || definition.argumentParser && definition.argumentParser !== "default") return false;
  let material = false, qualifier = false;
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Amount && argument.quantity) return false;
    if (!argument.relation && (argument.role === AdviceArgumentRole.Theme ||
        argument.role === AdviceArgumentRole.Object)) {
      // A preposed Theme and the target after its own predicate are separate
      // complements. Only a postverbal nominal can carry that qualifier.
      const head = argument.role === AdviceArgumentRole.Theme && argument.span
        ? intrinsicActionDirective(frame)?.head : undefined;
      if (!head || !argument.span || argument.span.end > head.start) material = true;
    }
    if (argument.role === AdviceArgumentRole.Object && argument.span &&
        relationHasSemanticClass(argument.relation, "locative") && !argument.conceptId &&
        !argument.quantity && !argument.coding && !argument.codings?.length && !argument.components?.length &&
        !argument.i18n && !argument.relationAlternatives?.length && !argument.sourceRelationCoding) qualifier = true;
  }
  return material && qualifier;
}

/** A provider can authorize a measured Repeat without resolving the
 * rest of its Object. A daypart prefix of an unknown nominal cannot
 * discharge the whole Object as the new dose's schedule. */
function unresolvedRepeatPosition(context: HpsgClauseContext, frame: AdviceFrame, start: number): boolean {
  const [object, amount] = frame.args;
  if (frame.args.length !== 2 || object.role !== AdviceArgumentRole.Object || !object.span ||
      amount.role !== AdviceArgumentRole.Amount || !amount.quantity?.unit || !amount.span ||
      object.span.start !== amount.span.start || amount.span.end >= object.span.end) return false;
  const parts = context.tokens;
  while (start < context.limit && parts[start].sourceEnd < amount.span.end) start++;
  if (start >= context.limit || parts[start].sourceEnd !== amount.span.end) return false;
  const tail = repeatPositionTail(parts, start + 1, context.limit, context.state.input, context.options);
  return tail !== undefined && parts[tail].sourceEnd <= object.span.end &&
    !isExplicitPrnClauseLead(parts, tail, context.state.consumed) && unresolvedAdministrationTailAt(context, tail);
}

/** A measured Repeat with a complete local Event and its own
 * explicit indication cannot also discharge that Event outside
 * its direct nominal. The complete procedure still selects the
 * actual PRN daughter. A dose-defining provider may instead open
 * an independently scheduled administration. */
function indicatedMeasuredPosition(
  context: HpsgClauseContext, frame: AdviceFrame, nominal: HpsgSign
): boolean {
  const [object, time] = frame.args;
  if (frame.args.length !== 2 || frame.predicate.semanticClass !== "repeat" ||
      frame.force !== AdviceForce.Sequence || frame.modality ||
      object.role !== AdviceArgumentRole.Object || object.span?.end !== context.tokens[nominal.span.end - 1].sourceEnd ||
      time.span?.end !== frame.span.end || !isLocalRepeatEvent(time)) return false;
  // A governor can introduce the Event. A preceding measure or
  // any other intervening material still needs a separate daughter.
  let end = nominal.span.end;
  if (time.span.start !== context.tokens[end]?.sourceStart &&
      (!time.relation || time.span.start !== context.tokens[end + 1]?.sourceStart ||
        resolveActionRelationSurface(normalizeTokenLower(context.tokens[end])) !== time.relation)) return false;
  while (end < context.limit && context.tokens[end].sourceEnd <= frame.span.end) {
    if (context.state.consumed.has(context.tokens[end].index)) return false;
    end++;
  }
  if (end >= context.limit || context.tokens[end - 1].sourceEnd !== frame.span.end ||
      PRN_STANDALONE_REASON_LEADS.has(normalizeTokenLower(context.tokens[end])) ||
      !isExplicitPrnClauseLead(context.tokens, end, context.state.consumed) ||
      !directRepeatAmount(frame, nominal, context.deps)) return false;
  const readings = prnAt(context, end);
  return readings.length > 0 && readings.every(sign => {
    const indication = sign.synsem.valence.prn;
    return indication?.enabled && !indication.conditional && indication.instructionArguments?.length === 1;
  });
}

/** A provider's procedural Amount is its direct nominal, not a medication
 * Dose. Retain the actual selected prefix only if the remainder has a
 * registered measured Event with a complete local continuation. */
function measuredEventProcedureNominal(context: HpsgClauseContext, frame: AdviceFrame,
  headEnd: number): AdviceArgument | undefined {
  if (!affirmativeSequenceRepeat(frame)) return;
  const amount = selectedProcedureAmount(frame), span = amount?.span;
  if (!span || span.start !== context.tokens[headEnd]?.sourceStart || span.end >= frame.span.end) return;
  const amountEnd = exactSourceTokenIndex(context.tokens, "ends", span.end) + 1;
  const eventEnd = exactSourceTokenIndex(context.tokens, "ends", frame.span.end) + 1;
  if (amountEnd <= headEnd || eventEnd <= amountEnd || !measuredRepeatEventContinuation(context, eventEnd)) return;
  for (const word of eventConstituentLexicalRule().match(context, amountEnd)) {
    if (word.synsem.cont.eventSyntax?.kind !== "measure") continue;
    const measureEnd = context.tokens[word.span.end - 1].sourceEnd;
    for (const event of eventComplementCandidatesAt(context, amountEnd, measureEnd, eventEnd))
      if (unownedQuantifiedDirectionalEvent(event.synsem.cont.eventSelections?.[0])) return amount;
  }
}

function matchProceduralActionAt(
  context: HpsgClauseContext,
  start: number,
  frameStart: number,
  startToken: Token,
  candidates: ReturnType<typeof getInstructionActionCandidates>,
  durationOwner: ReturnType<typeof selectedActionValenceAt>,
  duration: AdviceArgument | undefined, resultArgument: AdviceArgument | undefined
): HpsgSign[] {
    const signs: HpsgSign[] = [];
    const selectedFrames = candidates.frames;
    const durationRange = duration?.span;
    if (durationOwner && durationRange?.start === startToken.sourceStart) {
      const members = frameTokens(context, { span: durationRange });
      if (members.length && members[members.length - 1].sourceEnd === durationRange.end &&
          members.every(token => !context.state.consumed.has(token.index))) {
        const owner = durationOwner.frame;
        // A complete quantified Duration is a nominal daughter. It cannot
        // assert its supplier's Action without that actual selected head.
        const nominal = candidates.governedElapsedNominals?.get(owner) ?? (duration?.quantity ? duration : undefined);
        if (nominal?.span?.start === durationRange.start && nominal.span.end === durationRange.end) {
          signs.push(lexicalSign({ type: "procedure-duration-sign", rule: "hpsg.lex.action.elapsedNominal",
            lexicalCategory: "instruction", tokens: members,
            synsem: { head: {}, valence: { nominalArgument: nominal }, cont: {} }, score: 12 + members.length }));
        } else {
          signs.push(lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.action.durationComplement",
            lexicalCategory: "instruction", tokens: members,
            synsem: { head: {}, valence: { instructionActions: [owner] },
              cont: { clauseKind: "administration" } }, score: 12 + members.length }));
        }
      }
    }
    if (resultArgument?.span && durationOwner) {
      const owners = [durationOwner];
      const wider = widerResultValence(context, durationOwner.frame);
      if (wider) owners.push(wider);
      for (const { frame } of owners) {
        const span = frame === durationOwner.frame ? resultArgument.span : frame.args.find(arg =>
          arg.role === resultArgument.role && arg.relation === resultArgument.relation &&
          arg.span?.start === resultArgument.span!.start)?.span;
        if (!span) continue;
        const members = context.tokens.filter(token => startToken.sourceStart <= token.sourceStart &&
          token.sourceEnd <= span.end);
        if (members.length > 1 && members[members.length - 1].sourceEnd === span.end &&
            members.every(token => !context.state.consumed.has(token.index))) signs.push(lexicalSign({
          type: "instruction-sign", rule: "hpsg.lex.action.resultComplement", lexicalCategory: "instruction", tokens: members,
          synsem: { head: {}, valence: { instructionActions: [frame] }, cont: { clauseKind: "administration" } },
          score: 12 + members.length
        }));
      }
    }
    for (const frameIndex of actionCandidatePositions(candidates, startToken.sourceStart)) {
      const frame = selectedFrames[frameIndex];
      const head = actionMatchAt(context.tokens, frameStart, context.options);
      const definition = frameActionDefinition(frame, context.options);
      // A nonfinite advice nominal has no imperative of its own. An overt
      // directive or a coordinating marker licenses the governed reading.
      const directive = definition?.adviceClauseHead ? intrinsicActionDirective(frame) : undefined;
      const preceding = context.tokens[frameStart - 1];
      const nominal = directive?.activityForm === "nonfinite" && !directive.explicit &&
        !directive.dependent && !directive.complementRelation && !frame.polarity && !frame.modality &&
        (!preceding || coordinationConnectorKind(normalizeTokenLower(preceding)) === "unknown" &&
          !relationHasSemanticClass(resolveAdviceRelationSurface(normalizeTokenLower(preceding)), "temporal"));
      const qualifiedMaterial = unresolvedMaterialQualifier(frame, definition);
      if (nominal || qualifiedMaterial) {
        const members = frameTokens(context, frame);
        if (!members.length || members[0].sourceStart !== frame.span.start ||
            members[members.length - 1].sourceEnd !== frame.span.end ||
            members.some(token => context.state.consumed.has(token.index))) continue;
        const separators = context.tokens.slice(start, frameStart);
        if (nominal) {
          // The nominal's own closed recurrence is never a medication
          // schedule. A prepositional adjunct needs its actual Event daughter.
          const edge = members[members.length - 1].index + 1;
          const end = closedCadenceNominalEnd(context, edge);
          if (end) members.push(...context.tokens.slice(edge, end));
          else {
            const governor = context.tokens[edge];
            if (governor && relationHasSemanticClass(resolveAdviceRelationSurface(normalizeTokenLower(governor)), "temporal")) {
              signs.push(opaqueSourceInstruction(context, members, separators, { pendingEvent: true }));
              continue;
            }
            // A bare nominal already governed by an Action is its argument,
            // not an additional row. Keep independently delimited wording.
            if (!frame.args.length && (preceding && !isPunctuation(normalizeTokenLower(preceding)) ||
                governor && !isPunctuation(normalizeTokenLower(governor)))) continue;
          }
        }
        signs.push(opaqueSourceInstruction(context, members, separators, qualifiedMaterial
          ? { rule: AUTHORED_QUALIFIED_MATERIAL_RULE } : undefined));
        continue;
      }
      // The actual procedural head can compose its selected Amount, Duration
      // and schedule daughters even when its full instruction is discontinuous.
      // This does not invent a canonical administration method for that action.
      // A polarity prefix may also be a registered action alias. It is not the
      // selected predicate daughter when this frame names a different action.
      // A complete medical-advice head carries the finalized instruction
      // semantics shared with its full constituent below.
      const completeMedicalAdviceHead = head?.definition.procedural &&
        head.definition.code === frame.predicate.lemma &&
        frame.predicate.semanticClass === "medical_advice" &&
        frame.polarity !== AdvicePolarity.Negate && !frame.modality &&
        context.tokens[frameStart + head.length - 1]?.sourceEnd === frame.span.end
          ? head : undefined;
      // A selected finding saturates the observation's purpose.
      // Exposing that same frame over just its verb would give the
      // finding's tokens a second role as a medication indication.
      const finding = frame.predicate.semanticClass === "observe" && frame.args.some(arg =>
        arg.role === AdviceArgumentRole.Object && arg.relation === AdviceRelation.For);
      // A selected point can close its own measured command even when
      // a separate calendar stands between the quantity and the clock.
      const terminalPoint = frame.polarity === AdvicePolarity.Negate ||
        head?.definition.argumentParserConfig?.medicationConditionEffect && frame.args.length === 3
        ? terminalWithholdingClock(context, frame) : undefined;
      let measuredWarning: ReturnType<typeof selectedWithholdingDaughter>;
      // A provider's entire direct Object is one nominal. A bare Repeat
      // head could reanalyse its internal words as independent dose, time
      // or indication daughters. A Dose spanning that same Object remains
      // available, including when the schedule follows the Object.
      const closedObject = context.options?.instructionConceptMap && head &&
        frame.predicate.semanticClass === "repeat" && frame.args.some(arg => {
          if (arg.role !== AdviceArgumentRole.Object || arg.relation || !arg.span || !arg.conceptId ||
              resolveMedicationInstructionConcept(arg.text, context.options) ===
                resolveMedicationInstructionConcept(arg.text)) return false;
          const start = frameStart + head.length;
          return context.tokens[start]?.sourceStart !== arg.span.start ||
            !DOSE_COMPLEMENT_RULE.match(context, start).some(sign => sign.synsem.head.dose &&
              context.tokens[sign.span.end - 1]?.sourceEnd === arg.span!.end &&
              (head.definition.definesDose ||
                !isExplicitPrnClauseLead(context.tokens, sign.span.end, context.state.consumed)));
        });
      if (head?.definition.procedural && head.definition.code === frame.predicate.lemma &&
          !completeMedicalAdviceHead && !finding && !closedObject &&
          !(head.definition.definesDose && frame.predicate.semanticClass === "repeat" &&
            unresolvedRepeatPosition(context, frame, frameStart + head.length))) {
        const actionHead = lexicalSign({
          type: "instruction-sign", rule: "hpsg.cx.action-head",
          tokens: context.tokens.slice(frameStart, frameStart + head.length),
          synsem: { head: {}, valence: { instructionActions: [frame] }, cont: { clauseKind: "administration" } },
          score: 8 + head.length
        });
        const nominal = durationOwner?.frame === frame
          ? directActionNominalSign(context, actionHead, durationOwner, frame, undefined,
            head.definition.definesDose === false ? measuredEventProcedureNominal(context, frame, actionHead.span.end) : undefined)
          : undefined;
        // A counted procedure selects the entire direct nominal before
        // its local time. Exposing the verb alone would let the nominal's
        // count unify as a bare medication dose. A measured Amount keeps
        // its own analysis, including units supplied by a provider.
        const counted = nominal && frame.predicate.semanticClass === "repeat" &&
          !frame.modality && !durationOwner?.dose?.actionBinding &&
          countedProcedureObject(context.tokens, actionHead.span.end, nominal.span.end, context.options) &&
          frame.args.some(arg => arg.role === AdviceArgumentRole.Object && !arg.relation &&
            arg.span?.start === context.tokens[actionHead.span.end].sourceStart &&
            arg.span.end === context.tokens[nominal.span.end - 1].sourceEnd) &&
          frame.args.some(arg => arg.span && arg.span.start >= context.tokens[nominal.span.end - 1].sourceEnd &&
            isLocalRepeatEvent(arg)) &&
          !frame.args.some(arg => arg.role === AdviceArgumentRole.Amount);
        if (!nominal || head.definition.definesDose || !indicatedMeasuredPosition(context, frame, nominal)) {
          // A complete direct Amount is already bound to its selected
          // Repeat. A detached verb carrying the same Amount would let
          // a second Dose take the very same span.
          const binding = durationOwner?.dose?.actionBinding;
          const measured = frame.predicate.semanticClass === "repeat" && !frame.modality &&
            frame.force === AdviceForce.Sequence && frame.polarity !== AdvicePolarity.Negate &&
            frame.args.length === 1 && binding?.frame === frame && binding.argument === frame.args[0] &&
            binding.argument.role === AdviceArgumentRole.Amount && binding.argument.span?.end === frame.span.end &&
            binding.argument.span.start === context.tokens[actionHead.span.end]?.sourceStart;
          // A withholding head that has selected a direct Object
          // cannot release that nominal's own measure as an independent
          // medication Dose. Complete registered names are indivisible too.
          const target = head.definition.argumentParserConfig?.medicationConditionEffect &&
            !durationOwner?.dose?.actionBinding && frame.args.some(argument =>
              argument.role === AdviceArgumentRole.Object && !argument.relation && argument.span &&
              argument.span.start === context.tokens[actionHead.span.end]?.sourceStart &&
              (argument.quantity?.unit || medicationAmountAt(context, actionHead.span.end)?.unit ||
                nominal && argument.span.end === context.tokens[nominal.span.end - 1].sourceEnd &&
                  countedProcedureObject(context.tokens, actionHead.span.end, nominal.span.end, context.options)));
          // A complete measured target and its clock restriction form
          // one selected instruction. Its internal clock window cannot
          // be offered to the prescription by a detached verb.
          const window = head.definition.argumentParserConfig?.medicationConditionEffect &&
            frame.args[0]?.role === AdviceArgumentRole.Amount && frame.args[0].quantity?.unit &&
            frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.authoredPhrase && arg.span &&
              frame.args[0].span && arg.span.start >= frame.args[0].span.end);
          // A local Repeat which selected a complete cadence
          // cannot release that same Time through an argumentless head.
          const localRepeat = frame.predicate.semanticClass === "repeat" &&
            !frame.modality && !frame.polarity && frame.args.some(isCadenceArgument) &&
            (frame.args.length === 2 && frame.args[0].role === AdviceArgumentRole.Site &&
              !!frame.args[0].coding?.code && isCadenceArgument(frame.args[1]) ||
             (head.definition.definesDose === false || head.definition.acceptsAmount === false) &&
               frame.args.every(isCadenceArgument));
          if (!counted && !measured && !target && !window && !localRepeat) signs.push(actionHead);
          // A bare nominal cannot detach the selected calendar from its
          // measured point or limit. Reuse that same signed daughter below.
          if (nominal && target && !terminalPoint && (frame.args.length === 3 || frame.args.length === 2 &&
              frame.args.some(a => a.role === AdviceArgumentRole.Time && !a.normalized)))
            measuredWarning = selectedWithholdingDaughter(context, frame);
          // A numeric Activity or unresolved Time fills its own governor
          // even when the measured Object has a non-medication reading.
          const numericComplement = nominal && target && frame.args.some(arg => {
            if (arg.role !== AdviceArgumentRole.Activity && arg.role !== AdviceArgumentRole.Object &&
                !(arg.role === AdviceArgumentRole.Time && !arg.normalized) || !arg.span ||
                arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After) return false;
            const at = tokenBoundaryAtOrAfter(context.tokens, "sourceStart", arg.span.start);
            return context.tokens[at]?.kind === LexKind.Number && context.tokens[at].sourceStart === arg.span.start;
          });
          if (nominal && !numericComplement && !(target && terminalPoint) &&
              !measuredWarning?.target.clockLimit && !measuredWarning?.target.incompleteClockWindow) signs.push(nominal);
        }
      }
      // A complete typed reference complement is an independent constituent
      // candidate even for an ordinary administration verb. Its actual mother
      // binds the referenced head; the bare method alternative stays available.
      const referenceComplement = frame.args.some(argument => isFirstAdministrationReference(argument) ||
        argument.role === AdviceArgumentRole.Activity && argument.conceptId === "medication-administration");
      const preposedProcedure = definition?.procedural &&
        preposedActionDaughters(frame)?.complements.some(argument => argument.role === AdviceArgumentRole.Activity);
      const procedural = isProceduralInstructionFrame(context, frame);
      const directNominal = frame.args.some(isDirectInstructionNominal);
      const directiveHead = intrinsicActionDirective(frame);
      const modifierHead = directiveHead?.head;
      const preposedModifier = modifierHead && frame.args.some(argument =>
        (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Manner) &&
        !argument.relation && argument.span && frame.span.start <= argument.span.start &&
        argument.span.end <= modifierHead.start);
      if ((!procedural || head?.definition.administrationMethod) &&
          frame.polarity !== AdvicePolarity.Negate &&
          !frame.args.some(argument => argument.role === AdviceArgumentRole.Amount) &&
          (directNominal || preposedModifier)) {
        // A registered support head selects its actual closed condition
        // daughter. That same complete constituent is not an independent
        // uncoded Object reading of the support command.
        const supportCondition = head?.definition.supportVerb && frame.args.length &&
          frame.args.every(argument => (argument.role === AdviceArgumentRole.Object ||
            argument.role === AdviceArgumentRole.Theme) && !argument.conceptId && !argument.coding?.code &&
            argument.span) && intrinsicConditionCandidatesAt(context, frameStart + head.length).some(sign => {
            const condition = sign.synsem.valence.instructionCondition;
            return condition?.clinicalGuard && condition.clinicalCondition &&
              sign.tokens[sign.tokens.length - 1]?.sourceEnd === frame.span.end &&
              frame.args.every(argument =>
                condition.sourceStart <= argument.span!.start && argument.span!.end <= condition.sourceEnd);
          });
        const members = frameTokens(context, frame);
        if (!supportCondition && members.length && members.every(token => !context.state.consumed.has(token.index))) {
          // A complete non-medication object belongs to this independent
          // action. A medication nominal still needs its administration head
          // or a selected negative mother to discharge the instruction reading.
          // A preposed modifier without a direct nominal also waits for that
          // actual negative mother; it does not create a positive instruction.
          const medicationNominal = frame.args.some(argument =>
            !argument.relation && (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
            (argument.conceptId === "product" || argument.conceptId === "medication-dose" ||
              isMedicationDosageFormConcept(argument.conceptId)));
          const instruction: CanonicalAdditionalInstructionExpr = {
            text: frame.sourceText, frames: [frame], attachment: "independent"
          };
          // Only a procedural head that itself selects this relation
          // delegates the material to an Event. A complete nominal can
          // carry the same argument role without a separate governor.
          if (!medicationNominal && directNominal && head?.definition.code === frame.predicate.lemma &&
              members[0].sourceStart === frame.span.start && members[members.length - 1].sourceEnd === frame.span.end &&
              !(head.definition.procedural && frame.relation === AdviceRelation.With && frame.args.length === 1 &&
                frame.args[0].relation === frame.relation && (frame.args[0].role === AdviceArgumentRole.Substance ||
                  frame.args[0].role === AdviceArgumentRole.Material)) &&
              frame.args.every(argument => isDirectInstructionNominal(argument) && argument.span &&
                frame.span.start <= argument.span.start && argument.span.end <= frame.span.end)) {
            instruction.evidence = [{ rule: "hpsg.lex.action.directiveComplement", lexicalCategory: "instruction",
              spans: [{ ...frame.span, text: frame.sourceText }] }];
            // Only adopt the registered predicate's initial casing. Preserve
            // every authored argument, alias and qualifier verbatim.
            const display = frame.predicate.display, source = frame.sourceText;
            const end = context.tokens[frameStart + head.length - 1].sourceEnd - frame.span.start;
            if (display && display === source.charAt(0).toUpperCase() + source.slice(1, end))
              instruction.text = display + source.slice(end);
          }
          const candidate = lexicalSign({
            type: "instruction-sign", rule: "hpsg.lex.action.directiveComplement", tokens: members,
            synsem: { head: {}, valence: { instructionActions: [frame], instructions: [instruction] },
              cont: { clauseKind: "administration" } },
            score: 18 + members.length + frame.args.length * 2
          });
          const synsem: HpsgSynsem = { ...candidate.synsem, valence: { ...candidate.synsem.valence,
            instructionDirectives: candidate.synsem.valence.instructionDirectives?.map(directive =>
              !directive.explicit && (medicationNominal || !directNominal)
                ? { ...directive, requiredPolarity: AdvicePolarity.Negate } : directive)
          } };
          if (synsem.valence.instructionDirectives?.length) signs.push(...completeLexicalGovernedArgument(context,
            { ...candidate, synsem,
              fs: { ...candidate.fs, features: { ...candidate.fs.features, SYNSEM: synsemFeatureStructure(synsem) } } }));
        }
      }
      // A dependent Action contributes its own declared arguments
      // through the selected coordinator. Keep its Method reading
      // independent of whether this separate directive has a governor.
      if (!procedural && !referenceComplement && !preposedProcedure && !directiveHead?.dependent) {
        if ((frame.modality || preposedModifier || ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(startToken))) &&
            frame.polarity !== AdvicePolarity.Negate) {
          // The actual prefixed head retains its own lexical complements. A
          // shorter bare head must not discard its selected preposed Time.
          const selectedValence = preposedModifier
            ? selectedActionValenceAt(context, frame.span.start, frame.span.end) : undefined;
          const methodRule = selectedValence?.frame === frame ? methodLexicalRule(selectedValence) : MODAL_METHOD_HEAD_RULE;
          for (let headStart = frameStart + 1; headStart < context.limit &&
              context.tokens[headStart].sourceStart < frame.span.end; headStart++) {
            const method = methodRule.match(context, headStart).find(candidate =>
              (candidate.synsem.valence.instructionActions?.indexOf(frame) ?? -1) >= 0);
            if (!method) continue;
            const modifier = preposedModifier ? frame.args.find(argument =>
              argument.role === AdviceArgumentRole.Time && !argument.relation && argument.span &&
              frame.span.start <= argument.span.start && argument.span.end <= modifierHead!.start) : undefined;
            const modifierStart = modifier?.span
              ? context.tokens.findIndex(token => token.sourceStart === modifier.span!.start) : undefined;
            const time = modifierStart !== undefined && modifierStart >= 0
              ? DIRECT_TIME_COMPLEMENT_RULE.match(context, modifierStart).find(candidate =>
                candidate.tokens[candidate.tokens.length - 1]?.sourceEnd === modifier!.span!.end)
              : undefined;
            const prefix = lexicalSign({
              type: "instruction-sign", rule: frame.modality
                ? "hpsg.lex.action.modalPrefix" : preposedModifier
                  ? "hpsg.lex.action.modifierPrefix" : "hpsg.lex.action.subjectPrefix",
              tokens: context.tokens.slice(frameStart, headStart),
              synsem: time ? { head: { ...time.synsem.head }, valence: { ...time.synsem.valence },
                cont: { ...time.synsem.cont } } : { head: {}, valence: {}, cont: {} }, score: headStart - frameStart
            });
            if (preposedModifier) {
              const composed = combineSigns(prefix, method, context.deps, "hpsg.cx.action.modifier-method");
              if (composed) signs.push(composed);
              break;
            }
            const fs = combineSignFeatureStructures(prefix.fs, method.fs,
              "head-complement-phrase", "right", method.synsem);
            if (fs) signs.push({
              ...method, type: "head-complement-phrase", fs,
              tokens: [...prefix.tokens, ...method.tokens],
              span: { start: prefix.span.start, end: method.span.end },
              consumedTokenIndices: [...prefix.consumedTokenIndices, ...method.consumedTokenIndices],
              evidence: [...prefix.evidence, ...method.evidence],
              construction: { kind: "head-complement", operation: "unify", headSide: "right",
                leftType: prefix.type, rightType: method.type },
              score: prefix.score + method.score
            });
            break;
          }
        }
        continue;
      }
      // Shared polarity joins adjacent selected actions. Keep the complete
      // action order here: filtering out an intervening administration would
      // incorrectly join its Without complement to an earlier prohibition.
      const directiveFrames = [frame];
      if (frame.polarity === AdvicePolarity.Negate && frame.polaritySource !== "shared") {
        for (let index = frameIndex + 1; index < selectedFrames.length; index++) {
          const next = selectedFrames[index];
          if (next.polaritySource !== "shared") break;
          directiveFrames.push(next);
        }
      }
      const terminalClock = directiveFrames.length === 1 ? terminalPoint : undefined;
      const withholdingDaughters = directiveFrames.map(selected =>
        selected === frame && measuredWarning || selectedWithholdingDaughter(context, selected, false, terminalClock))
        .filter((selected): selected is NonNullable<typeof selected> => Boolean(selected));
      const directiveRange = { start: frame.span.start, end: directiveFrames[directiveFrames.length - 1].span.end };
      let tokens = directiveFrames.length === 1 ? frameTokens(context, frame)
        : context.tokens.filter(token => directiveRange.start <= token.sourceStart && token.sourceEnd <= directiveRange.end);
      if (!tokens.length || tokens.some((token) => context.state.consumed.has(token.index))) continue;
      // Retain a registered suffix on a directional clock before a
      // predicate. The condition still needs its own complete finding.
      const unit = tokens[tokens.length - 1];
      if (unit.index + 2 < context.limit && directiveFrames.length === 1 &&
          selectedDirectionalStop(frame, unit, context.tokens[unit.index + 1]) && !context.state.consumed.has(unit.index + 1) &&
          intrinsicConditionMarkerAt(context, unit.index + 2))
        tokens = tokens.concat(context.tokens[unit.index + 1]);
      // A coordinated unresolved material cannot be an independent
      // affirmative instruction under the preceding explicit prohibition.
      // Keep each complete reading of its actual connector and operand.
      if (frame.polarity === AdvicePolarity.Negate && directiveHead?.explicit) {
        const boundary = tokens[tokens.length - 1].index + 1;
        for (const marker of OPAQUE_COORDINATION_RULE.match(context, boundary)) {
          const link = marker.synsem.cont.coordinationMarker;
          if (!link || link.implicit) continue;
          const next = context.tokens[marker.span.end];
          if (!next) continue;
          for (const index of actionCandidatePositions(candidates, next.sourceStart)) {
            const candidate = selectedFrames[index];
            if (candidate.polarity || candidate.modality ||
                !unresolvedMaterialQualifier(candidate, frameActionDefinition(candidate, context.options))) continue;
            const tail = frameTokens(context, candidate);
            if (!tail.length || tail[0] !== next || tail[tail.length - 1].sourceEnd !== candidate.span.end ||
                tail.some(token => context.state.consumed.has(token.index))) continue;
            signs.push(opaqueSourceInstruction(context, tokens.concat(marker.tokens, tail),
              context.tokens.slice(start, frameStart), { rule: AUTHORED_QUALIFIED_MATERIAL_RULE }));
          }
        }
      }
      if (frame.polarity === AdvicePolarity.Negate && directiveFrames.length === 1 && directiveHead?.explicit &&
          NEGATIVE_COORDINATION_MARKERS.has(normalizeTokenLower(tokens[tokens.length - 1]))) {
        // Multiple lexical readings of this same head can intervene in the
        // candidate list. Each actual adjacent operand supplies its own span.
        const first = context.tokens[tokens[tokens.length - 1].index + 1];
        const previous = signs.length;
        if (first) for (const index of actionCandidatePositions(candidates, first.sourceStart)) {
          const next = selectedFrames[index];
          const tail = negativeCoordinateTail(context, frame, tokens, next);
          if (tail) signs.push(opaqueSourceInstruction(context, tokens.concat(tail), context.tokens.slice(start, frameStart),
            { prohibitedAlternative: next }));
        }
        if (signs.length > previous) continue;
      }
      if (frameStart > start) tokens = [...context.tokens.slice(start, frameStart), ...tokens];
      // The WITHOUT governor and its Object/Activity remain actual event
      // daughters beside this head, including under an explicit negative prefix.
      for (const argument of frame.args) {
        if (argument.relation !== AdviceRelation.Without || !argument.span ||
            argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Activity) continue;
        const nominalStart = tokens.findIndex(token => token.sourceStart === argument.span!.start);
        const relation = tokens[nominalStart - 1];
        if (relation && resolveAdviceRelationSurface(normalizeTokenLower(relation)) === AdviceRelation.Without) {
          tokens = tokens.slice(0, nominalStart - 1);
          break;
        }
      }
      let selectedScheduleDaughters: HpsgSelectedScheduleDaughter[] | undefined;
      const interleavedCadence = candidates.interleavedCadences?.get(frame);
      if (interleavedCadence) {
        let cadence: SelectedScheduleDaughterBuilder | undefined;
        let meal: SelectedScheduleDaughterBuilder | undefined;
        tokens = tokens.filter(token => {
          if (token.sourceEnd > interleavedCadence.start && token.sourceStart < interleavedCadence.end) {
            cadence = appendSelectedScheduleDaughterToken(cadence, token);
            return false;
          }
          if (interleavedCadence.meal && token.sourceEnd > interleavedCadence.meal.start &&
              token.sourceStart < interleavedCadence.meal.end) {
            meal = appendSelectedScheduleDaughterToken(meal, token);
            return false;
          }
          return true;
        });
        if (cadence) (selectedScheduleDaughters ??= []).push(cadence);
        if (meal) (selectedScheduleDaughters ??= []).push(meal);
      }
      // An incomplete local hour has no executable schedule daughter.
      // A separately selected weekday can still fill its own slot.
      const pendingHour = withholdingDaughters.some(d => d.target.incompleteClockWindow)
        ? frame.args.find(arg => arg.role === AdviceArgumentRole.Time && !arg.normalized &&
            (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)) : undefined;
      // Keep a selected course or preparation Time as an ordinary event/clock daughter.
      // The instruction retains its complete authored frame/text, while its
      // head tokens no longer hide the independently scoped temporal sign.
      // An unresolved withholding target remains complete authored advice.
      // Its Time cannot become an independently executable daughter merely
      // because the head has a medication-withholding sense.
      const retainWithholdingTime = withholdingDaughters.length > 0 &&
        terminalSentenceWithholding(context, frame, withholdingDaughters.length === 1 ? withholdingDaughters[0] : undefined);
      if (frame.predicate.semanticClass === "course" || frame.predicate.semanticClass === "prepare" ||
          withholdingDaughters.some(daughter => !daughter.target.hasUnconsumedSource)) for (const argument of frame.args) {
        if (argument.role !== AdviceArgumentRole.Time || !argument.span || !argument.relation) continue;
        if (retainWithholdingTime ||
            withholdingDaughters.length && (argument === terminalClock || argument === pendingHour ||
              withholdingDaughters.some(member => postposedLimitWeekday(member, argument)))) continue;
        const nominalStart = tokens.findIndex(token => token.sourceStart === argument.span!.start);
        const relation = tokens[nominalStart - 1];
        const bareDottedDays = withholdingDaughters.length && relation?.original === "." &&
          nominalStart >= 2 && argument.relation === AdviceRelation.On &&
          !frame.args.some(candidate => candidate !== argument && candidate.role === AdviceArgumentRole.Time) &&
          dottedDoseUnitAt(tokens, nominalStart - 2)
          ? weekdayNominalAt({ tokens, options: context.options, limit: tokens.length }, nominalStart) : undefined;
        const bareDottedWeekday = !!bareDottedDays && !bareDottedDays.alternative &&
          tokens[bareDottedDays.end - 1]?.sourceEnd === argument.span!.end;
        // A measured nominal already selected its following Clock Window.
        // Its bare Day uses the registered Calendar relation without
        // consuming the Amount's last token as an authored governor.
        const lexicalRelation = relation && resolveActionRelationSurface(normalizeTokenLower(relation));
        const bareWindowDays = argument.relation === AdviceRelation.On && !lexicalRelation && nominalStart >= 1 &&
          withholdingDaughters.some(({ frame: owner, clockWindowRange }) => clockWindowRange &&
            argument.span!.end <= clockWindowRange.start &&
            owner.args.some(amount => amount.role === AdviceArgumentRole.Amount &&
              amount.span?.end === relation.sourceEnd))
          ? weekdayNominalAt({ tokens, options: context.options, limit: tokens.length }, nominalStart) : undefined;
        const bareWeekday = bareDottedWeekday || !!bareWindowDays && !bareWindowDays.alternative &&
          tokens[bareWindowDays.end - 1]?.sourceEnd === argument.span.end;
        if (relation && (lexicalRelation === argument.relation || bareWeekday)) {
          if (withholdingDaughters.length && (preposedActionDaughters(frame)?.head.start ?? -1) >= relation.sourceEnd) continue;
          let temporalStart = bareWeekday ? nominalStart : nominalStart - 1;
          // A measured relative event owns its quantity before the governor.
          // Leaving that prefix with a leading local Time hides the offset sign.
          if (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After) {
            for (let index = 0; index < temporalStart; index++) {
              if (eventOffsetQuantityAt({ tokens, options: context.options }, index)?.next === temporalStart) {
                // A separately governed course or procedure Duration already
                // owns this quantity; it cannot become the following event offset.
                const durationOwns = frame.args.some(candidate => candidate.role === AdviceArgumentRole.Duration &&
                  candidate.relation !== argument.relation && candidate.span &&
                  candidate.span.start <= tokens[index].sourceStart &&
                  tokens[temporalStart - 1].sourceEnd <= candidate.span.end);
                if (durationOwns) continue;
                temporalStart = index;
                break;
              }
            }
          }
          // A terminal Clock has already selected the complete governed
          // weekday on this warning. As with an endpoint or incomplete
          // limit, only the weekday nominal remains open.
          if (withholdingDaughters.length && (argument.relation === AdviceRelation.Until ||
              (pendingHour || terminalClock) && (argument.relation === AdviceRelation.On || argument.relation === AdviceRelation.In)))
            temporalStart = nominalStart;
          const wholeClock = withholdingDaughters.length === 1
            ? selectedWithholdingClockEnd(context, tokens[temporalStart].index, frame, argument, withholdingDaughters[0])
            : undefined;
          // A terminal target already contains the complete local Clock.
          if (wholeClock !== undefined && wholeClock === frame.span.end) break;
          const temporalEnd = wholeClock ?? argument.span.end;
          const followingComplement = frame.args.some(candidate => candidate !== argument &&
            (candidate.role !== AdviceArgumentRole.Time || candidate === terminalClock || candidate === pendingHour ||
              candidate.span && withholdingDaughters.some(({ clockWindowRange }) =>
                clockWindowRange?.start === candidate.span!.start && clockWindowRange.end === candidate.span!.end)) &&
            candidate.span &&
            temporalEnd <= candidate.span.start);
          if (withholdingDaughters.length || followingComplement) {
            let temporal: SelectedScheduleDaughterBuilder | undefined;
            for (const member of tokens.slice(temporalStart)) if (member.sourceEnd <= temporalEnd)
              temporal = appendSelectedScheduleDaughterToken(temporal, member);
            if (temporal) (selectedScheduleDaughters ??= []).push(temporal);
          }
          // An interleaved Time opens only its own daughter. The selected
          // action still owns a later complete local argument, such as Material.
          const temporalSourceStart = tokens[temporalStart].sourceStart;
          tokens = followingComplement
            ? tokens.filter(token => token.sourceEnd <= temporalSourceStart || token.sourceStart >= temporalEnd)
            : tokens.slice(0, temporalStart);
          break;
        }
      }
      if (withholdingDaughters.length) {
        const preposed = preposedActionDaughters(frame);
        if (preposed?.complements.some(argument => argument.role === AdviceArgumentRole.Time)) {
          let temporal: SelectedScheduleDaughterBuilder | undefined;
          tokens = tokens.filter(token => {
            if (token.sourceEnd <= preposed.head.start) {
              temporal = appendSelectedScheduleDaughterToken(temporal, token);
              return false;
            }
            return true;
          });
          if (temporal) (selectedScheduleDaughters ??= []).push(temporal);
        }
      }
      // A punctuation-delimited, registered Activity remains a separate
      // Event daughter. Admit the comma with the preparation head so the
      // governor can select its nominal without crossing an open gap.
      let linkedActivityEnd: number | undefined;
      if (frame.predicate.semanticClass === "prepare" && tokens.length) {
        const separator = tokens[tokens.length - 1].index + 1;
        if (separator + 2 < context.limit && !context.state.consumed.has(separator) &&
            normalizeTokenLower(context.tokens[separator]) === "," &&
            relationHasSemanticClass(resolveActionRelationSurface(normalizeTokenLower(context.tokens[separator + 1])), "temporal")) {
          const activity = activityEventNominalAt(context, separator + 2);
          if (activity && (activity.end === context.limit || isInstructionSeparator(context, activity.end))) {
            tokens = tokens.concat(context.tokens[separator]);
            linkedActivityEnd = activity.end;
          }
        }
      }
      const text = context.state.input.slice(directiveRange.start, directiveRange.end).trim();
      if (!text) continue;
      // An advice head can itself express a warning or direct instruction.
      // Its selected frame owns the row without a modal or negative marker.
      // An ordinary procedural sequence still belongs to its action graph.
      const directiveInstructions: HpsgInstructionFeature[] =
        frame.polarity === AdvicePolarity.Negate || frame.modality
          ? [{
            ...selectNativeAdditionalInstruction(text, directiveFrames),
            attachment: "independent"
          }]
          : frame.predicate.semanticClass === "medical_advice" ||
              definition?.adviceClauseHead && (frame.force === AdviceForce.Warning || frame.force === AdviceForce.Instruction)
            ? [selectNativeAdditionalInstruction(text, directiveFrames)] : [];
      // A complete warning with its own Object and coded WITH Site
      // already owns the full instruction, including authored number
      // and determiner. It needs no provisional administration row.
      if (!directiveInstructions.length && directiveFrames.length === 1 && frame.sourceText === text &&
          selectedWarningSite(frame))
        directiveInstructions.push({ text, frames: directiveFrames, attachment: "independent" });
      // Preparation, storage and an affirmative avoidance of a selected
      // substance can own a registered row without an overt negative marker.
      // An uncoded positive head retains its original graph-only behavior.
      const avoidance = frame.force === AdviceForce.Warning && frame.predicate.semanticClass === "avoidance" &&
        directiveFrames.length === 1 && !frame.relation && frame.args.length === 1 &&
        frame.args[0].role === AdviceArgumentRole.Substance && !frame.args[0].relation;
      if (!directiveInstructions.length &&
          (avoidance || frame.predicate.semanticClass === "prepare" || frame.predicate.semanticClass === "storage")) {
        const instruction = selectNativeAdditionalInstruction(text, directiveFrames);
        if (instruction.coding?.code) {
          if (avoidance) instruction.attachment = "independent";
          directiveInstructions.push(instruction);
        }
      }
      // The action definition has already selected this directive's complete
      // frame. Advice coding and wording must not create a competing argument
      // interpretation for the same action occurrence.
      let hasPartialCodedDirective = false;
      for (const instruction of directiveInstructions) {
        const codedFrames = directiveFrames.length > 1 && instruction.coding?.code
          ? composedCodedAdviceActions(directiveFrames, instruction.coding) : undefined;
        // A coding owns only the occurrences selected by its existing semantic
        // matcher; it cannot replace an independent coordinated prohibition.
        instruction.frames = codedFrames?.length ? codedFrames : directiveFrames;
        if (codedFrames?.length && codedFrames.length < directiveFrames.length) hasPartialCodedDirective = true;
        // Uncoded wording belongs to this complete selected source occurrence;
        // the legacy advice parser may normalize away meaningful punctuation.
        // Retain its selected initial casing without replacing the source body.
        // A single modal frame keeps its registered realization; coordinated
        // directives retain the complete source wording of all selected daughters.
        // A qualifier code can annotate this whole selected directive without
        // wording all of its polarity and arguments. Keep the native source
        // wording owner unless the registered template represents every frame.
        const wholeDirectiveWording = !instruction.coding?.code ||
          instruction.frames.length === directiveFrames.length &&
          adviceTemplateRepresentedActions(instruction.frames, instruction.coding).length !== instruction.frames.length;
        if (wholeDirectiveWording) {
          const registered = directiveFrames.length === 1 && instruction.coding?.code
            ? selectedWarningWording(frame, instruction.coding) : undefined;
          if (registered === "avoidance") continue;
          if (registered?.i18n) instruction.i18n = { ...registered.i18n, ...instruction.i18n };
          else if (registered && instruction.coding?.i18n?.th)
            instruction.i18n = { th: instruction.coding.i18n.th, ...instruction.i18n };
          const initial = instruction.text?.charAt(0) ?? text.charAt(0);
          const sourceI18n = frame.modality && directiveFrames.length === 1 &&
            frame.polaritySource !== "shared" && sourceTextCoversFrameMeaning(frame)
            ? withMedicationSourceI18n(text, undefined) : undefined;
          // A complete source label selected by its language provider keeps
          // that wording. Generated modal normalization still owns default
          // labels and frames whose source omits inherited meaning.
          if (sourceI18n) {
            delete instruction.wordingIntent;
            instruction.text = text;
            instruction.i18n = { ...sourceI18n, ...instruction.i18n };
          } else if (frame.modality && directiveFrames.length === 1) {
            instruction.text = frame.sourceText;
            instruction.wordingIntent = "selected-action";
          } else {
            if (instruction.wordingIntent === "selected-advice-or-source" && instruction.frames.length === 1) {
              instruction.wordingIntent = "source-with-selected-advice-initial";
              instruction.text = text;
            } else {
              delete instruction.wordingIntent;
              instruction.text = initial.toLowerCase() === text.charAt(0).toLowerCase()
                ? initial + text.slice(1) : text;
            }
          }
          // A complete, uncoded prohibition may already be the registered
          // source label. Preserve the selected row's own initial casing.
          if (!frame.modality && !instruction.coding?.code && directiveFrames.length === 1 &&
              directiveHead?.explicit && frame.polarity === AdvicePolarity.Negate &&
              frame.polaritySource !== "shared" && frame.sourceText === text && sourceTextCoversFrameMeaning(frame)) {
            if (instruction.wordingIntent === "source-with-selected-advice-initial") {
              instruction.wordingIntent = "localized-source-with-selected-advice-initial";
            } else {
              const labels = withMedicationSourceI18n(instruction.text, undefined, true);
              if (labels) instruction.i18n = { ...labels, ...instruction.i18n };
            }
          }
        }
      }
      if (hasPartialCodedDirective) for (const sibling of directiveFrames) {
        if (directiveInstructions.some(instruction => instruction.frames && instruction.frames.indexOf(sibling) >= 0)) continue;
        directiveInstructions.push({ text: sibling.sourceText, frames: [sibling], wordingIntent: "selected-action" });
      }
      // This constituent selected the complete directive group, including
      // shared polarity and arguments. Single actions keep their existing carrier.
      for (const instruction of directiveInstructions) {
        if (!instruction.coding?.code && instruction.frames && instruction.frames.length > 1)
          instruction.evidence = [{ rule: "hpsg.lex.patientInstruction.procedure", lexicalCategory: "instruction",
            spans: instruction.frames.map(selected => ({ ...selected.span, text: selected.sourceText })) }];
      }
      let sign: HpsgSign = lexicalSign({
        type: "instruction-sign",
        rule: "hpsg.lex.patientInstruction.procedure",
        tokens,
        selectedScheduleDaughters,
        synsem: {
          // A dependent Action retains its original Amount as an
          // argument while the coordinator discharges its role.
          head: { dose: directiveHead?.dependent ? undefined : selectedActionDose(context, frame) },
          valence: {
            instructionActions: directiveFrames,
            ...(withholdingDaughters.length ? { instructionWithholding: withholdingDaughters } : {}),
            ...(frame.polarity === AdvicePolarity.Negate || directiveInstructions.length || withholdingDaughters.length
              ? { instructions: directiveInstructions.length ? directiveInstructions : [{ text, frames: directiveFrames }] }
              : {})
          },
          cont: { clauseKind: "administration" }
        },
        score: 18 + tokens.length + frame.args.length * 2
      });
      if (completeMedicalAdviceHead) signs.push(lexicalSign({
        type: "instruction-sign", rule: "hpsg.cx.action-head",
        tokens: context.tokens.slice(frameStart, frameStart + completeMedicalAdviceHead.length),
        synsem: sign.synsem,
        score: 8 + completeMedicalAdviceHead.length
      }));
      const preposed = preposedActionDaughters(frame);
      const complement = preposed?.complements.length === 1 ? preposed.complements[0] : undefined;
      const split = preposed ? tokens.findIndex(token => token.sourceStart === preposed.head.start) : -1;
      if (preposed && complement?.span && split > 0 &&
          (complement.role === AdviceArgumentRole.Activity || complement.role === AdviceArgumentRole.Time)) {
        const nominalTokens = tokens.slice(0, split), headTokens = tokens.slice(split);
        const nominalMembers = nominalTokens.filter(token => complement.span!.start <= token.sourceStart &&
          token.sourceEnd <= complement.span!.end);
        const nominalStart = nominalMembers[0]?.index;
        const nominalEnd = nominalMembers.length ? nominalMembers[nominalMembers.length - 1].index + 1 : undefined;
        if (nominalStart !== undefined && nominalEnd !== undefined) {
          const headFrame = preserveSelectedActionOrigin(frame, { ...frame,
            args: frame.args.filter(argument => preposed.complements.indexOf(argument) < 0),
            relation: undefined, span: preposed.head,
            sourceText: context.state.input.slice(preposed.head.start, preposed.head.end) });
          const head = lexicalSign({ type: "instruction-sign", rule: "hpsg.lex.action.preposedHead", tokens: headTokens,
            synsem: { head: {}, valence: { instructionActions: [headFrame] }, cont: { clauseKind: "administration" } } });
          const nominal = lexicalSign({ type: "event-nominal-sign", rule: "hpsg.lex.action.preposedComplement",
            tokens: nominalTokens, synsem: { head: {}, valence: {}, cont: { eventSyntax: {
              kind: "nominal", nominal: { start: nominalStart, end: nominalEnd,
                kind: complement.role === AdviceArgumentRole.Activity ? "activity" : "opaque",
                lead: complement.text, argument: complement, specificity: 2 }
            } } } });
          const nominalSyntax = nominal.synsem.cont.eventSyntax;
          const relation = complement.relation ?? frame.relation;
          const selectedEvent = complement.role === AdviceArgumentRole.Activity && nominalSyntax?.kind === "nominal" &&
              (relation === AdviceRelation.Before || relation === AdviceRelation.After) ? {
            kind: "complement" as const,
            start: nominalTokens[0].index, end: nominalEnd,
            source: { start: nominalTokens[0].sourceStart, end: complement.span.end },
            sourceText: context.state.input.slice(nominalTokens[0].sourceStart, complement.span.end),
            daughters: [{ start: nominalTokens[0].index, end: nominalEnd,
              relation, nominal: nominalSyntax.nominal, connector: "" }],
            owner: frame, arguments: [complement], representation: "instruction" as const,
            instruction: sign.synsem.valence.instructions?.[0]
          } : undefined;
          // These actual nominal/head daughters close the local Activity. Keep
          // the same selected occurrence available to ordinary chart comparison.
          const synsem = selectedEvent ? { ...sign.synsem, cont: { ...sign.synsem.cont,
            eventSelections: [selectedEvent] } } : sign.synsem;
          const fs = combineSignFeatureStructures(nominal.fs, head.fs, "head-adjunct-phrase", "right", synsem);
          if (fs) sign = { ...sign, type: "head-adjunct-phrase", synsem, fs,
            construction: { kind: "head-adjunct", operation: "unify", headSide: "right",
              leftType: nominal.type, rightType: head.type },
            evidence: [...sign.evidence, { rule: "hpsg.cx.action.preposed-adjunct", tokenIndices: tokens.map(token => token.index) }] };
        }
      }
      const pause = finiteTreatmentPauseAt(context, frame, frameStart);
      if (pause) {
        const headTokens = pause.headTokens;
        const head = lexicalSign({
          type: "instruction-sign", rule: "hpsg.lex.instruction.withholdingHead", tokens: headTokens,
          synsem: { head: {}, valence: { patientInstruction: {
            text: context.state.input.slice(headTokens[0].sourceStart, headTokens[headTokens.length - 1].sourceEnd)
          } }, cont: { clauseKind: "administration" } }
        });
        const synsem = withTreatmentPause(sign.synsem, pause.pause);
        if (!synsem) continue;
        const left = pause.headSide === "left" ? head : pause.duration;
        const right = pause.headSide === "left" ? pause.duration : head;
        const fs = combineSignFeatureStructures(left.fs, right.fs, "head-complement-phrase", pause.headSide, synsem);
        if (fs) sign = { ...sign, type: "head-complement-phrase", synsem, fs,
          construction: { kind: "head-complement", operation: "scope", headSide: pause.headSide,
            leftType: left.type, rightType: right.type },
          evidence: [...sign.evidence, { rule: "hpsg.cx.treatmentPause", tokenIndices: tokens.map(token => token.index) }]
        };
      }
      if (linkedActivityEnd !== undefined && frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
          directiveFrames.length === 1 && directiveFrames[0] === frame)
        sign.delimitedActivityRecipient = { frame, end: context.tokens[linkedActivityEnd - 1].sourceEnd };
      for (const head of completeLexicalGovernedArgument(context, sign)) {
        const selected = completeReferencePrn(context, head);
        if (selected) signs.push(...selected);
        else signs.push(head);
      }
    }
    const heads = signs.slice();
    for (const head of heads) {
      const coordinated = opaqueCoordinationTail(context, head);
      if (coordinated) signs.push(coordinated);
    }
    return signs;
}

const deferredProcedureIndications = new WeakMap<HpsgSign, (end: number) => HpsgSign | undefined>();

/** The chart can request the separately registered local Site reading only
 * for this exact lexical sign. It cannot mint an instruction or copy scope
 * from another candidate that happens to share the underlying Action. */
export function deferredProcedureIndication(source: HpsgSign, end: number): HpsgSign | undefined {
  return deferredProcedureIndications.get(source)?.(end);
}

function declareDeferredProcedureIndication(source: HpsgSign): void {
  const frames = source.synsem.valence.instructionActions;
  if (source.type !== "instruction-sign" || frames?.length !== 1 || source.synsem.head.dose ||
      source.selectedScheduleDaughters?.length) return;
  const frame = frames[0], directive = intrinsicActionDirective(frame);
  const alternative = signedLocalIndicationAlternative.get(selectedActionOrigin(frame));
  if (!alternative || !directive) return;
  // A lexical shadow may expose its own source wording but not a selected
  // coded instruction or a different Action's authored argument.
  const [shadow, extra] = source.synsem.valence.instructions ?? [];
  if (shadow && (extra || shadow.coding || shadow.frames?.length !== 1 || shadow.frames[0] !== frame ||
      shadow.attachment !== "independent")) return;
  let stop = 0;
  while (stop < source.tokens.length && source.tokens[stop].sourceEnd < alternative.span.end) stop++;
  if (!stop || stop + 1 >= source.tokens.length || source.tokens[stop].sourceEnd !== alternative.span.end) return;
  const { frame: lexicalOwner, ...facts } = directive;
  const tokens = source.tokens.slice(0, stop + 1);
  const upper = tokens[tokens.length - 1].index + 1;
  let daughter: HpsgSign | undefined;
  deferredProcedureIndications.set(source, end => {
    if (end !== upper) return undefined;
    if (daughter) return daughter;
    registerIntrinsicActionDirective(alternative, facts);
    return daughter = lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.patientInstruction.procedure", tokens,
      synsem: { head: {}, valence: { instructionActions: [alternative] }, cont: { clauseKind: "administration" } },
      score: 20 + tokens.length
    });
  });
}

/** This local Count belongs to the selected withholding Action, not
 * a standing regimen. Its calendar and Within are distinct original daughters. */
function completeCountedWithholding(context: HpsgClauseContext, sign: HpsgSign): HpsgSign {
  const members = sign.synsem.valence.instructionWithholding;
  if (!members?.length) return sign;
  const actions = sign.synsem.valence.instructionActions, slots = sign.selectedScheduleDaughters;
  if (sign.type !== "instruction-sign" || slots?.length !== 1 || actions?.length !== 1 ||
      members.length !== 1 || !members[0].target.dose || members[0].requiresNegation ||
      sign.warnings?.length) return sign;
  const owner = selectedWithholdingOccurrence(members[0], selectedActionOccurrences(actions), false);
  const start = slots[0].span.end;
  if (!owner || start >= sign.span.end) return sign;
  const count = authoredMarkedOccurrenceAt(context, start);
  const n = count?.constraint.value.count;
  if (!count?.marked.headed || !n || count.marked.end >= sign.span.end) return sign;
  const { argument, sourceRange: span } = count.constraint;
  const duration = owner.args.find(a => a.role === AdviceArgumentRole.Duration &&
    a.relation === AdviceRelation.Within && a.span?.start === context.tokens[count.marked.end].sourceStart &&
    a.span.end === owner.span.end);
  if (!duration || owner.args.some(a => a.span && a.span.start < span.end && span.start < a.span.end)) return sign;
  const labels = occurrenceCountLabels(n, count.wording);
  const time = selectedCalendarArgument(context.deps, owner, {
    ...argument, quantity: { value: n }, i18n: labels, normalized: labels.en
  });
  const current = refineSelectedAction(context.deps, owner, { args: [...owner.args, time] });
  const synsem = publishSelectedActionOccurrences(sign.synsem, sign.synsem.head.method, [current]);
  const left = sign.fs.features.LEFT_DTR, right = sign.fs.features.RIGHT_DTR;
  const fs = left?.kind === "node" && right?.kind === "node"
    ? combineSignFeatureStructures(left, right, sign.type, sign.construction?.headSide, synsem)!
    : signFeatureStructure(sign.type, synsem);
  return { ...sign, synsem, fs };
}

export function proceduralActionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.patientInstruction.procedure", (context, start) => {
    // Keep each native Action construction as its own lexical alternative.
    // The workflow fallback receives those actual daughters, never a union of
    // intrinsic frames that might belong to incompatible readings.
    const daughters = proceduralActionDaughtersAt(context, start);
    for (const daughter of daughters) declareDeferredProcedureIndication(daughter);
    const opaque = workflowInstructionAt(context, start, daughters);
    if (opaque) daughters.push(opaque);
    const first = context.tokens[start];
    if (first) for (const arg of actionArgumentsAt(context, first.sourceStart)) {
      if (!arg.span || !isSelectedProductPurpose(arg)) continue;
      const owner = soleActionArgumentOwner(context, arg);
      if (!owner || owner.polarity || owner.modality) continue;
      const end = exactSourceTokenIndex(context.tokens, "ends", arg.span.end);
      if (end < start || end >= context.limit) continue;
      const tokens = tokensAvailable(context, start, end + 1 - start);
      if (tokens) daughters.push(opaqueSourceInstruction(context, tokens, []));
    }
    for (let i = 0; i < daughters.length; i++)
      daughters[i] = completeCountedWithholding(context, publishLexicalWithholdingDaughters(context, daughters[i]));
    return daughters;
  });
}

function proceduralActionDaughtersAt(context: HpsgClauseContext, start: number): HpsgSign[] {
  let frameStart = start;
  // Existing punctuation signs retain their connector evidence and scope.
  // Only an otherwise unowned instruction separator joins this daughter.
  while (frameStart < context.limit && isInstructionSeparator(context, frameStart) &&
      !isPunctuation(normalizeTokenLower(context.tokens[frameStart]))) {
    if (context.state.consumed.has(context.tokens[frameStart].index)) return [];
    frameStart++;
  }
  const startToken = context.tokens[frameStart];
  if (!startToken || context.state.consumed.has(startToken.index)) return [];
  const candidates = getInstructionActionCandidates(context);
  const selectedFrames = candidates.frames;
  const durationOwner = selectedActionValenceAt(context, startToken.sourceStart, startToken.sourceEnd);
  const duration = durationOwner && (durationOwner.localDuration ??
    durationOwner.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration &&
      argument.span?.start === startToken.sourceStart));
  const resultArgument = durationOwner?.frame.args.find(argument =>
    argument.role === AdviceArgumentRole.Result && argument.span && argument.relation &&
    context.tokens[frameStart + 1]?.sourceStart === argument.span.start &&
    resolveAdviceRelationSurface(normalizeTokenLower(startToken)) === argument.relation);
  if (duration?.span?.start !== startToken.sourceStart && !resultArgument) {
    const startLower = normalizeTokenLower(startToken);
    const subjectLead = ACTION_DIRECTIVE_SUBJECTS.has(startLower);
    let hasEligibleAtStart = false;
    for (const i of actionCandidatePositions(candidates, startToken.sourceStart)) {
      const f = selectedFrames[i];
      if (f.modality !== undefined || subjectLead || intrinsicActionDirective(f)?.dependent ||
          isProceduralInstructionFrame(context, f) ||
          Boolean(frameActionDefinition(f, context.options)?.procedural)) {
        hasEligibleAtStart = true;
        break;
      }
      if (f.args.length > 0) {
        let hasAmount = false, hasDirectNominal = false, hasRef = false, hasTimeOrManner = false;
        for (let a = 0; a < f.args.length; a++) {
          const arg = f.args[a];
          if (arg.role === AdviceArgumentRole.Amount) hasAmount = true;
          else if (isDirectInstructionNominal(arg)) hasDirectNominal = true;
          else if (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Manner) hasTimeOrManner = true;
          if (isFirstAdministrationReference(arg) ||
              arg.role === AdviceArgumentRole.Activity && arg.conceptId === "medication-administration") hasRef = true;
        }
        if (hasRef || hasTimeOrManner || (hasDirectNominal && !hasAmount)) {
          hasEligibleAtStart = true;
          break;
        }
      }
    }
    if (!hasEligibleAtStart) return [];
  }
  return matchProceduralActionAt(context, start, frameStart, startToken, candidates, durationOwner, duration, resultArgument);
}

function workflowInstructionAt(
  context: HpsgClauseContext, start: number, actionDaughters: readonly HpsgSign[]
): HpsgSign | undefined {
  let cursor = start;
  const consumed: Token[] = [];
  while (cursor < context.limit) {
    const token = context.tokens[cursor];
    const lower = token ? normalizeTokenLower(token) : "";
    if (!token || context.state.consumed.has(token.index) || !LIST_SEPARATORS.has(lower)) {
      break;
    }
    consumed.push(token);
    cursor += 1;
  }

  const first = context.tokens[cursor];
  if (!first || context.state.consumed.has(first.index)) {
    return undefined;
  }
  const firstLower = normalizeTokenLower(first);
  if (sourceRangeOverlapsContextDate(context, first.sourceStart, first.sourceEnd)) return undefined;
  if (administrationWindowTemplateAt(context, cursor, "activity")) return undefined;
  if (siteModifierHasSign(context, cursor)) return undefined;
  const firstFrame = coveringFrames(context, first.sourceStart, first.sourceEnd)[0];
  // The registered complete head is already a lexical action daughter.
  // Its sequels and connective must compose in the chart, not in an opaque
  // workflow phrase that independently owns the same authored prose.
  if (firstFrame?.span.start === first.sourceStart && isProceduralInstructionFrame(context, firstFrame)) return undefined;
  const firstDefinition = firstFrame
    ? frameActionDefinition(firstFrame, context.options)
    : undefined;
  const structurallyHeadedProcedure = Boolean(
    firstFrame &&
    firstDefinition?.procedural &&
    firstFrame.args.some((arg) => arg.role === AdviceArgumentRole.Site)
  );
  if (structurallyHeadedProcedure) return undefined;
  if (!WORKFLOW_START_WORDS.has(firstLower)) {
    return undefined;
  }
  const second = context.tokens[cursor + 1];
  const secondLower = second ? normalizeTokenLower(second) : "";
  if (firstLower === MEAL_RELATION_BY_TOKEN.get("with") &&
      !WORKFLOW_CONTINUATION_LICENSES.has(`${firstLower} ${secondLower}`)) {
    return undefined;
  }
  if (isScheduleLead(context, cursor)) {
    return undefined;
  }

  const temporalRelation = resolveActionRelationSurface(firstLower);
  const directedTime = temporalRelation === AdviceRelation.Before || temporalRelation === AdviceRelation.After;
  const bodyTokens: Token[] = [];
  body: for (; cursor < context.limit; cursor += 1) {
    const token = context.tokens[cursor];
    if (!token || context.state.consumed.has(token.index)) {
      break;
    }
    const lower = normalizeTokenLower(token);
    if (bodyTokens.length > 1 && independentActivityMaximumAt(context, temporalRelation, first.index + 1, cursor)) break;
    // A typed Time already completes this workflow wording. Let the
    // actual adjacent recurrence keep its entire count and period.
    if (directedTime && cursor > first.index + 1 && completeNominalCadence(context, cursor)) {
      for (const sign of eventComplementCandidatesAt(context, first.index))
        if (sign.span.end === cursor && sign.synsem.cont.eventSelections?.[0]?.representation === "schedule") break body;
    }
    const previousLower = bodyTokens.length ? normalizeTokenLower(bodyTokens[bodyTokens.length - 1]) : "";
    const nextLower = context.tokens[cursor + 1] ? normalizeTokenLower(context.tokens[cursor + 1]) : "";
    const actionDefinition = resolveMedicationInstructionAction(lower, context.options);
    // The selected measured procedure owns its head and amount. End the
    // current workflow fragment before its head so both remain together.
    if (bodyTokens.length && actionDefinition?.procedural && actionDefinition.definesDose &&
        framesStartingAt(context, token.sourceStart).some(frame =>
          frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity))) break;
    if (
      bodyTokens.length &&
      actionDefinition &&
      !actionDefinition.procedural &&
      isMedicationAdministrationMethod(lower, context.options) &&
      !WORKFLOW_ACTION_RELATION_LEADS.has(previousLower)
    ) {
      break;
    }
    if (
      bodyTokens.length &&
      (isExplicitDoseLead(context, cursor) || startsScheduledAdministration(context, cursor)) &&
      !WORKFLOW_ACTION_RELATION_LEADS.has(previousLower)
    ) {
      break;
    }
    if (
      bodyTokens.length &&
      (isInstructionSeparator(context, cursor) || INSTRUCTION_START_WORDS.has(lower)) &&
      !WORKFLOW_CONTINUATION_LICENSES.has(`${previousLower} ${lower}`)
    ) {
      break;
    }
    if (
      bodyTokens.length &&
      isScheduleLead(context, cursor) &&
      !([LexKind.Number, LexKind.NumberRange].indexOf(bodyTokens[bodyTokens.length - 1]?.kind as LexKind) >= 0 && mapIntervalUnit(lower)) &&
      !WORKFLOW_CONTINUATION_LICENSES.has(`${previousLower} ${lower}`) &&
      !(
        previousLower &&
        WORKFLOW_CONTINUATION_LICENSES.has(`${previousLower} *event`) &&
        EVENT_TIMING_TOKENS[lower]
      ) &&
      !WORKFLOW_CONTINUATION_LICENSES.has(`${lower} ${nextLower}`)
    ) {
      break;
    }
    if (LIST_SEPARATORS.has(lower) && bodyTokens.length && !WORKFLOW_NOUNS.has(normalizeTokenLower(context.tokens[cursor + 1] ?? token))) {
      break;
    }
    bodyTokens.push(token);
  }
  if (!bodyTokens.length) {
    return undefined;
  }
  // A complete registered temporal Activity is composed by the main-chart
  // governor/nominal construction. The workflow fallback keeps only wording
  // that has no such complete lexical daughter.
  const activityNominal = temporalRelation === AdviceRelation.Before || temporalRelation === AdviceRelation.After
    ? activityEventNominalAt(context, first.index + 1) : undefined;
  const bodyEnd = bodyTokens[bodyTokens.length - 1].index + 1;
  // A complete lexical sequencer before its next Action or Amount
  // is a connector. A longer governed activity keeps its own reading.
  if (bodyEnd < context.limit && sequenceConnectorEnd(context.tokens, first.index) === bodyEnd &&
      (actionMatchAt(context.tokens, bodyEnd, context.options) || medicationAmountAt(context, bodyEnd)?.unit))
    return undefined;
  if (activityNominal && (activityNominal.end === bodyEnd ||
      activityNominal.end < bodyEnd && directArticleSite(context, activityNominal.end)?.span.end === bodyEnd))
    return undefined;
  // A temporal governor and its modifiers are not a closed workflow while
  // their selected meal noun remains to the right. The Event construction
  // owns that complete qualified nominal.
  if ((temporalRelation === AdviceRelation.Before || temporalRelation === AdviceRelation.After) &&
      bodyTokens.length > 1 && context.tokens[cursor] &&
      MEAL_TIMING_BY_RELATION.get("with")?.has(EVENT_TIMING_TOKENS[normalizeTokenLower(context.tokens[cursor])]) &&
      bodyTokens.slice(1).every(token => INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(token)) ||
        opaqueNominalWord(context, token.index))) return undefined;
  const range = rangeFromTokens(bodyTokens);
  const text = range
    ? context.state.input.slice(range.start, range.end).trim()
    : joinTokenText(bodyTokens);
  if (!text) {
    return undefined;
  }
  // A complete actual native daughter owns this whole local source. Retain
  // every such alternative in the caller; an opaque sign must not replay its
  // meaning or pool it with other candidates. An open directive is not complete.
  for (const daughter of actionDaughters) {
    if (!daughter.synsem.valence.instructionActions?.length ||
        hasOpenInstructionDirective(daughter.synsem)) continue;
    const offset = daughter.tokens.length - bodyTokens.length;
    if (offset !== 0 && offset !== consumed.length) continue;
    let ownsTokens = true;
    for (let index = 0; index < offset; index++) {
      if (daughter.tokens[index] !== consumed[index]) { ownsTokens = false; break; }
    }
    for (let index = 0; ownsTokens && index < bodyTokens.length; index++) {
      if (daughter.tokens[offset + index] !== bodyTokens[index]) ownsTokens = false;
    }
    if (ownsTokens) return undefined;
  }
  const hasPendingEvent = eventComplementCandidatesAt(context, cursor).length > 0;
  const sign = lexicalSign({
    type: "instruction-sign",
    rule: "hpsg.lex.patientInstruction.workflow",
    lexicalCategory: hasPendingEvent ? "instruction" : "workflow",
    tokens: [...consumed, ...bodyTokens],
    synsem: {
      head: {},
      // A pending native Event completes this unresolved body through the
      // shared opaque instruction owner. Its lexical prefix is instruction
      // evidence, not a second complete workflow beside the closed body.
      // Complete workflow text retains its existing patient-instruction owner.
      valence: hasPendingEvent ? { instructions: [{ text, frames: [], attachment: "administration",
        evidence: [{ rule: "hpsg.lex.patientInstruction.workflow", lexicalCategory: "instruction",
          clinicalKind: "unresolved", spans: [{ start: bodyTokens[0].sourceStart,
            end: bodyTokens[bodyTokens.length - 1].sourceEnd, text }] }]
      }] } : { patientInstruction: { text } },
      cont: { clauseKind: "administration" }
    },
    score: 12 + bodyTokens.length
  });
  // Only complete, unprefixed temporal fallbacks can have the same source
  // as a native Activity. Keep the actual sign for the lexical closure.
  if (!consumed.length && !hasPendingEvent &&
      (temporalRelation === AdviceRelation.Before || temporalRelation === AdviceRelation.After))
    (context.clinicalCache.temporalWorkflows ??= []).push(sign);
  // The selected workflow consumes its leading list separators as structure,
  // not opaque instruction content. Retain that existing local ownership.
  if (consumed.length) sign.evidence.push({
    rule: "hpsg.lex.patientInstruction.workflow",
    lexicalCategory: "connector",
    tokenIndices: consumed.map(token => token.index)
  });
  return sign;
}

/** A still-unowned lexical body after a medication amount remains source,
 * rather than donating a recognized suffix or a later bare numeral. Actual
 * clinical nominal, route and schedule owners retain first refusal. */
function unresolvedAdministrationTailAt(context: HpsgClauseContext, start: number): boolean {
  if (prnNominalOwnsUnresolvedToken(context, start)) return false;
  const token = context.tokens[start], previous = context.tokens[start - 1];
  if (!token || token.kind !== LexKind.Word || token.canonical || token.annotations || !previous ||
      previous.sourceEnd === token.sourceStart &&
        coordinationConnectorKind(normalizeTokenLower(previous)) !== "conjunction") return false;
  const lower = normalizeTokenLower(token);
  // A selected procedure Duration can use a time unit that is not a dose
  // unit. Its terminal token cannot introduce an independent instruction.
  if (INSTRUCTION_DURATION_UNITS.has(lower) && getProceduralFrames(context).some(frame =>
    frame.args.some(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity &&
      argument.span?.end === token.sourceEnd && argument.span.start <= token.sourceStart))) return false;
  // A registered compact coordinator is not an unresolved lexical head.
  if (normalizeUnit(lower, context.options) || resolveActionRelationSurface(lower) || resolveAdviceRelationSurface(lower) ||
      resolveMedicationInstructionAction(lower, context.options) ||
      resolveMedicationInstructionConcept(lower, context.options) || COMPACT_LIST_SEPARATORS.has(lower) ||
      isAccompanimentClauseBoundary(context.tokens, start, context.state.consumed) ||
      // An explicit conjunction can also select an unresolved row
      // after a complete procedural Event. The mother must close it.
      (coordinationConnectorKind(normalizeTokenLower(previous)) !== "conjunction" &&
        !hasPrecedingMedicationAmount(context, start)) ||
      isScheduleLead(context, start) ||
      startsTypedAdministrationComplement(context, start) || bareSiteHasSign(context, start) ||
      siteRelativeHasSign(context, start)) return false;
  // A typed division complement keeps its cardinality before free advice.
  if (clinicalQuantityAt(context, start).length) return false;
  // Complete count, duration and interval constituents retain their typed
  // ownership before a generic instruction can compete for the same span.
  if (SCHEDULE_COMPLEMENT_RULES.some(rule => rule.match(context, start).some(sign =>
      sign.synsem.head.schedule &&
      sign.synsem.head.schedule.attachmentClass !== "procedure"))) return false;
  // A declared non-calendar course end is still a complete typed directive.
  // Its optional clock belongs to that end, not to a recurring administration.
  if (RELATIVE_TIME_END_LEADS.has(lower) && COURSE_END_COMPLEMENT_RULE.match(context, start).length) return false;
  // A complete registered event nominal keeps its article/qualifier with the
  // existing timing sign rather than exposing that word as independent advice.
  if (EVENT_COMPLEMENT_RULE.match(context, start).some(sign => sign.synsem.head.schedule)) return false;
  if (routeComplementHasSign(context, start)) return false;
  // A complement with a lexical governor is not an unresolved tail.
  // This fallback has no independent directive or delimiter license.
  const owner = selectedActionValenceAt(context, token.sourceStart, token.sourceEnd);
  if (owner && owner.frame.span.start < token.sourceStart &&
      owner.complements.some(({ span, argument }) => span && span.end >= token.sourceEnd &&
        (span.start === token.sourceStart ||
         // The nominal inside a measured complement is still selected by
         // that governor. Its unit cannot start an independent dose and
         // send the remainder of the same noun to free advice.
         span.start < token.sourceStart && argument.relation &&
         (argument.quantity?.unit || argument.components?.some(part => part.role === "amount")) &&
         (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance ||
          argument.role === AdviceArgumentRole.Destination)))) return false;
  // An unfinished source-final provider lexeme is not a complete advice body.
  // Exact spellings keep their authority, and explicit detached instructions
  // are admitted by the separate licensed-source pathway.
  if (token.sourceEnd === context.state.input.length) {
    const locale = context.options?.locale ?? inferMedicationLocale(context.state.input);
    const pack = getMedicationLexerLocalePack(locale) ?? getMedicationLexerLocalePack("en");
    let incomplete = false;
    for (const lexeme of pack?.listLexemes?.() ?? []) {
      const surface = lexeme.surface.trim().toLowerCase();
      if (surface === lower) {
        incomplete = false;
        break;
      }
      if (surface.length > lower.length && surface.startsWith(lower)) incomplete = true;
    }
    if (incomplete) return false;
  }
  return true;
}

function routeComplementHasSign(context: HpsgClauseContext, start: number): boolean {
  if (context.clinicalCache.routeInterior?.has(start)) return true;
  return ROUTE_COMPLEMENT_RULE.match(context, start).length > 0;
}

function implicitInstructionNominalAt(context: HpsgClauseContext, start: number) {
  const token = context.tokens[start];
  const nominal = token && resolveCompoundAdviceNominalAt(context.tokens, start);
  if (!nominal?.argument.relation) return undefined;
  const supplied = context.options?.instructionConceptMap &&
    resolveMedicationInstructionConcept(context.state.input.slice(token.sourceStart,
      context.tokens[nominal.end - 1].sourceEnd), context.options);
  return supplied ? undefined : nominal;
}

function instructionStartIsLicensed(
  context: HpsgClauseContext,
  start: number,
  hasLeadingSeparator: boolean
): boolean {
  const token = (quantityTokenAvailable(context, start) ? context.tokens[start] : undefined);
  const lower = token ? normalizeTokenLower(token) : "";
  if (siteModifierHasSign(context, start)) return false;
  const frames = token ? framesStartingAt(context, token.sourceStart) : [];
  const ownedByProcedure = Boolean(token && frames.some(frame => {
    if (token.sourceEnd > frame.span.end) return false;
    const definition = frameActionDefinition(frame, context.options);
    return (frame.args.some(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity) ||
      finiteTreatmentPauseAt(context, frame, start) !== undefined) &&
      (isProceduralInstructionFrame(context, frame) ||
      // Workflow verbs can still own a complete *quantified* Duration.
      // Their partial generic heads must not compete with that full typed
      // constituent. Unquantified ordinary advice keeps its old pathway.
      WORKFLOW_START_WORDS.has(frame.predicate.lemma) && definition?.procedural === true);
  }));
  // A procedural quantity constituent owns its action head and duration.
  // Generic fallback must not take only that head/lead while an ambiguous
  // number-word is analyzed separately as medication timing. Ordinary advice
  // without a quantity retains the existing coordinated-warning pathway.
  if (ownedByProcedure) return false;
  const enclosedByTypedArgument = Boolean(token && coveringFrames(context, token.sourceStart, token.sourceEnd).some(frame => {
    if (frame.span.start >= token.sourceStart) return false;
    if (frame.polarity === AdvicePolarity.Negate) return false;
    const definition = frameActionDefinition(frame, context.options);
    return definition?.procedural === true || definition && !definition.procedural &&
      relationHasSemanticClass(resolveActionRelationSurface(lower), "locative") &&
      frame.args.some(argument => argument.role === AdviceArgumentRole.Site);
  }));
  // A comma inside an already-composed procedural argument cannot make
  // that argument's homographic noun a second directive ("before food,
  // drink, or other medicines" is not an instruction to drink). A selected
  // primary's locative Site likewise remains its typed complement.
  if (enclosedByTypedArgument) return false;
  if (hasLeadingSeparator) return true;
  const previous = context.tokens[start - 1];
  const previousLower = previous ? normalizeTokenLower(previous) : "";
  if (previousLower && WORKFLOW_CONTINUATION_LICENSES.has(`${previousLower} ${lower}`)) {
    return false;
  }
  // The registered Action frame also licenses its actual modal prefix.
  // A subject can precede the known modal spelling; starting at that modal
  // instead drops its subject and can break a fronted Condition's adjacency.
  // Its actual selected dose still belongs to the Method/Amount reading.
  if (INSTRUCTION_START_WORDS.has(lower) || implicitInstructionNominalAt(context, start) || frames.some(frame =>
      frameActionDefinition(frame, context.options)?.adviceClauseHead ||
      positiveModalAdvice(frame) && intrinsicActionDirective(frame)?.explicit && !selectedActionDoseArgument(frame))) {
    return true;
  }
  return Boolean(previous && isMedicationAdministrationMethod(previousLower, context.options));
}

function parseTypedConceptInstruction(
  text: string,
  range: { start: number; end: number },
  predicate: string,
  context: HpsgClauseContext
): CanonicalAdditionalInstructionExpr | undefined {
  const concept = resolveMedicationInstructionConcept(text, context.options);
  if (!concept || concept.role !== AdviceArgumentRole.Amount && concept.role !== AdviceArgumentRole.Manner) return undefined;
  const codings = medicationInstructionConceptCodings(concept);
  const action = resolveMedicationInstructionAction(predicate, context.options);
  const display = action?.display ?? predicate;
  const i18n = composeLocalizedRecords(
    [action?.i18n, concept.i18n],
    ([actionText, conceptText], locale) => joinLocalizedTokens(locale, [actionText, conceptText])
  );
  const frame: AdviceFrame = {
    force: AdviceForce.Instruction,
    predicate: { lemma: predicate, semanticClass: "administration" },
    args: [{
      role: concept.role,
      text,
      normalized: concept.display,
      conceptId: concept.code,
      span: { ...range },
      ...(concept.components?.length ? { components: concept.components } : {}),
      coding: codings[0],
      codings,
      i18n: { en: concept.display, ...(concept.i18n ?? {}) }
    }],
    span: { ...range },
    sourceText: text,
    sequenceIndex: 0
  };
  return {
    text: `${display} ${concept.display}`,
    i18n,
    coding: codings[0],
    frames: [frame]
  };
}

function selectInstructionRows(
  text: string, range: { start: number; end: number }, context: HpsgClauseContext
): CanonicalAdditionalInstructionExpr[] {
  // Complete selected Actions are supplied by the native procedural
  // constructor or the exact selected-frame branch in matchLicensedInstructionBody.
  // This remaining lexical fallback owns literal registered advice or opaque
  // prose. Contained intrinsic candidates cannot jointly select a reading.
  const selected: ReturnType<typeof selectNativeAdditionalInstruction> & CanonicalAdditionalInstructionExpr =
    selectNativeAdditionalInstruction(text, []);
  // A declared conjunction alone is an open grammatical daughter, not opaque
  // advice. Preserve any actual frame, code or caller-supplied nominal meaning.
  if (!selected.coding?.code &&
      coordinationConnectorKind(text.trim().toLowerCase()) !== "unknown" &&
      !resolveMedicationInstructionConcept(text, context.options)) return [];
  if (selected.coding?.code) {
    const owner = selectedActionValenceAt(context, range.start, range.end);
    const nominal = owner?.complements.find(complement =>
      complement.span?.start === range.start && complement.span.end === range.end);
    // The chosen head owns this complete opaque object. Its wording cannot
    // independently select stock advice with a different predicate.
    if (nominal?.argument.role === AdviceArgumentRole.Object ||
        nominal?.argument.role === AdviceArgumentRole.Theme) return [];
    if (owner && nominal?.argument.role === AdviceArgumentRole.Manner)
      selected.frames = [preserveSelectedActionOrigin(owner.frame, {
        ...owner.frame, relation: nominal.argument.relation,
        args: [nominal.argument], span: { ...range }, sourceText: text
      })];
  }
  selected.attachment = "administration";
  if (!selected.coding?.code && !selected.evidence?.length)
    selected.evidence = [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
      spans: [{ ...range, text: context.state.input.slice(range.start, range.end) }] }];
  return selected.text || selected.coding || selected.frames.length ? [selected] : [];
}

/** A complete registered style owns its nominal before coarse Object fallback. */
export function administrationStyleNominalEnd(context: HpsgClauseContext, start: number): number | undefined {
  const first = context.tokens[start];
  if (!first) return undefined;
  const spanLimit = Math.max(
    medicationInstructionConceptSpanLimit(first.original.toLowerCase(), context.options),
    medicationInstructionConceptSpanLimit(normalizeTokenLower(first), context.options)
  );
  for (let end = Math.min(context.limit, start + spanLimit); end > start; end--) {
    const concept = registeredStyleAtSpan(context, start, end);
    if (concept) return concept.role === AdviceArgumentRole.Amount || concept.role === AdviceArgumentRole.Manner
      ? end : undefined;
  }
  return SITE_TRAILING_INSTRUCTION_WORDS.has(normalizeTokenLower(first)) ? start + 1 : undefined;
}

function styleInstructionEndsBeforeSite(
  context: HpsgClauseContext,
  bodyTokens: Token[],
  nextToken: Token
): boolean {
  const range = rangeFromTokens(bodyTokens);
  const text = range
    ? context.state.input.slice(range.start, range.end).replace(/\s+/g, " ").trim()
    : joinTokenText(bodyTokens);
  if (!range || !text) {
    return false;
  }
  const typedConcept = resolveMedicationInstructionConcept(text, context.options);
  const typedStyle = Boolean(typedConcept && (
    typedConcept.role === AdviceArgumentRole.Amount ||
    typedConcept.role === AdviceArgumentRole.Manner
  ));
  if (!typedStyle && !bodyTokens.some((token) =>
    SITE_TRAILING_INSTRUCTION_WORDS.has(normalizeTokenLower(token))
  )) return false;
  // A style prefix can end this daughter only before a recognized site.
  // Keep cheap lexical rejection first, then parse only a usable boundary.
  const lower = normalizeTokenLower(nextToken);
  const resolvedSite = resolveBodySiteLexemeMeaning(
    nextToken.original,
    context.options?.siteCodeMap,
    { bodySiteContext: context.options?.context?.bodySiteContext }
  );
  if (!SITE_ANCHORS.has(lower) && !(
    resolvedSite?.coding || resolvedSite?.definition || resolvedSite?.spatialRelation
  )) return false;
  return typedStyle || selectInstructionRows(text, range, context).some((instruction) =>
    Boolean(instruction.coding?.code || instruction.frames?.length)
  );
}





/** Compose ON/ONLY ON/EXCEPT with a registered activity and DAY noun.
 * The activity identifies the day domain, not a scheduled procedure occurrence.
 * Membership remains a caller-evaluated condition; no dates are guessed.
 * @param context Shared source, lexical registry and procedural ownership.
 * @param start Beginning of a declared day-adjunct frame.
 */
export function registeredActivityDayAt(
  context: HpsgClauseContext, start: number
) {
  const day = registeredActivityDayNominalAt(context, start);
  if (!day) return;
  const { members, subjectStart, activityStart, activityEnd, prefixLength, dayHead, negativeNoun, exclude } = day;
  const range = rangeFromTokens(members);
  if (!range) return;
  const subjectText = context.state.input.slice(context.tokens[subjectStart].sourceStart, range.end).trim();
  // The noun prefix contributes logical polarity, not part of the positive
  // day-domain predicate. Keep the full source span separately unchanged.
  const positiveActivityStart = context.tokens[activityStart].sourceStart + prefixLength;
  const dayHeadGap = dayHead &&
    /\s/u.test(context.state.input.slice(dayHead.sourceEnd, positiveActivityStart)) ? " " : "";
  const text = !negativeNoun ? subjectText : dayHead
    ? dayHead.original + dayHeadGap +
      context.state.input.slice(positiveActivityStart, context.tokens[activityEnd - 1].sourceEnd)
    : context.state.input.slice(positiveActivityStart, range.end).trim();
  const membership = { kind: "text" as const, text };
  const predicate = exclude !== negativeNoun ? { kind: "not" as const, condition: membership } : membership;
  return lexicalSign({
    type: "clinical-adjunct-sign", rule: "hpsg.lex.condition.registeredActivityDay",
    tokens: members,
    synsem: { head: {}, valence: {}, cont: {
      clauseKind: "administration",
      clinicalAdjunct: {
        condition: predicate,
        calendarDayCondition: predicate,
        localRanges: [range],
        evidence: [{ rule: "hpsg.lex.condition.registeredActivityDay", kind: "condition", ranges: [range] }]
      }
    } },
    score: 56 + members.length
  });
}

function administrationWindowInstructionAt(
  context: HpsgClauseContext,
  start: number
) {
  const first = context.tokens[start];
  if (!first || context.state.consumed.has(first.index)) return undefined;
  const definition = administrationWindowTemplateAt(context, start, "instruction");
  if (!definition) return undefined;
  const tokens = context.tokens.slice(start, start + definition.parts.length);
  return lexicalSign({
    type: "instruction-sign",
    rule: "hpsg.lex.instruction.administrationWindow",
    tokens,
    synsem: {
      // A recurring daily window is a bounded activity, not the punctual
      // WAKE event. Retain the patient instruction alongside the typed
      // schedule contribution instead of making a wake-only dose.
      head: definition.eventWindow
        ? { schedule: { eventWindow: { ...definition.eventWindow } } }
        : {},
      valence: {
        instructions: [{
          text: definition.text,
          i18n: definition.i18n ? { ...definition.i18n } : undefined
        }]
      },
      cont: { clauseKind: "administration" }
    },
    score: 24 + tokens.length
  });
}

/** An exact registered entry can contain an actual Method and style daughter.
 * The whole entry retains its intrinsic source ownership; neither daughter is
 * borrowed from a competing generic Object interpretation of those tokens. */
function registeredAdviceMethodSigns(
  context: HpsgClauseContext, start: number, leading: Token[], tokens: Token[],
  instruction: CanonicalAdditionalInstructionExpr,
  definition: ReturnType<typeof frameActionDefinition>
): HpsgSign[] {
  if (instruction.frames?.length !== 1 || !definition?.administrationMethod?.code) return [];
  const frame = instruction.frames[0];
  if (frame.predicate.lemma !== definition.code || frame.polarity === AdvicePolarity.Negate) return [];
  const head = actionMatchAt(context.tokens, start, context.options);
  if (head?.definition !== definition) return [];
  const qualifierStart = start + head.length;
  const firstQualifier = context.tokens[qualifierStart];
  if (!firstQualifier) return [];
  const nominalStart = INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(firstQualifier))
    ? qualifierStart + 1 : qualifierStart;
  const style = resolveAdviceStyleAt(context.tokens, nominalStart);
  if (!style || context.tokens[style.end - 1]?.sourceEnd !== frame.span.end) return [];
  const qualifierTokens = tokensAvailable(context, qualifierStart, style.end - qualifierStart);
  if (!qualifierTokens) return [];
  const qualifier: CanonicalAdditionalInstructionExpr = { ...instruction, attachment: "administration" };
  const nominal = lexicalSign({
    type: "instruction-sign", rule: "hpsg.lex.registeredAdvice.qualifier", tokens: qualifierTokens,
    synsem: { head: {}, valence: { nominalArgument: style.argument, instructions: [qualifier] }, cont: {} }
  });
  const signs: HpsgSign[] = [];
  const methods = methodLexicalRule({
    frame, definition,
    attachmentClass: definition.adviceClauseHead || definition.procedural && !definition.primaryAdministrationHead
      ? "procedure" : "administration",
    complements: []
  }).match(context, start);
  for (const method of methods) {
    if (method.type !== "method-sign" || method.span.end !== qualifierStart) continue;
    const selected = lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
      tokens: [...leading, ...tokens],
      synsem: { ...method.synsem,
        valence: { ...method.synsem.valence, instructions: [qualifier] } },
      score: 18 + tokens.length + frame.args.length * 2
    });
    const fs = combineSignFeatureStructures(method.fs, nominal.fs, "head-complement-phrase", "left", selected.synsem);
    if (!fs) continue;
    signs.push({ ...selected, type: "head-complement-phrase", fs,
      construction: { kind: "head-complement", operation: "unify", headSide: "left",
        leftType: method.type, rightType: nominal.type },
      evidence: [...method.evidence, ...nominal.evidence, ...selected.evidence] });
  }
  return signs;
}

/** A fractional partitive selects an overt nominal. Only the
 * coordinated unresolved reading needs the opaque adjunct license.
 * Registered medication measures and times have their own daughters. */
function unresolvedFractionNoun(context: HpsgClauseContext, start: number): number | undefined {
  const number = plainClinicalNumberAt(context, start);
  if (!number || !number.fractional && !DOSE_FRACTION_WORDS.has(normalizeTokenLower(context.tokens[start]))) return;
  const noun = doseUnitIndexAfter(context, number.numericIndex + 1);
  if (noun !== undefined && noun > number.numericIndex + 1 &&
      !mapIntervalUnit(normalizeTokenLower(context.tokens[noun])) &&
      !medicationAmountAt(context, start) && hasPrecedingMedicationAmount(context, start - 1)) return noun;
}

/** The note displays the original nominal, but its licensed lexical
 * daughter includes any leading connector selected by the same rule. */
function administrationNote(sign: HpsgSign): HpsgSign {
  sign.administrationNote = rangeFromTokens(sign.tokens);
  return sign;
}

/** A bare measure is not another Amount. Keep the selected relative
 * Clock with its measure; neither its anchor nor an ungoverned interval
 * can license a new due time. Procedures and registered units retain
 * their own argument structures. */
function coordinatedElapsedAdjuncts(context: HpsgClauseContext, link: number): HpsgSign[] | undefined {
  const start = link + 1;
  const elapsed = clinicalDurationAt(context, start, true);
  if (!elapsed || medicationAmountAt(context, start)) return;
  const amountEnd = precedingMedicationAmountEnd(context, link);
  if (amountEnd === undefined) return;
  const amount = context.tokens[amountEnd - 1];
  const owner = selectedActionValenceAt(context, amount.sourceStart, amount.sourceEnd);
  if (owner?.attachmentClass === "procedure") return;

  const source = (end: number) => {
    const tokens = context.tokens.slice(start, end);
    return administrationNote(opaqueSourceInstruction(context, tokens, [context.tokens[link]]));
  };
  const tail = elapsed.end < context.limit ? normalizeTokenLower(context.tokens[elapsed.end]) : "";
  const relation = resolveActionRelationSurface(tail, ["temporal"]);
  const directional = relation === AdviceRelation.Before || relation === AdviceRelation.After;
  const later = RELATIVE_INTERVAL_TRAILING_RELATIONS.get(tail) === AdviceRelation.After;
  const readings: HpsgSign[] = [];
  const close = (end: number) => {
    // An administration already bounded by its own course cannot trade
    // that bound for a second one attached to the unresolved description.
    const prior = durationNominalAt(context.tokens, amountEnd, link);
    const local = prior?.span.end === link ? durationNominalAt(context.tokens, end, context.limit) : undefined;
    readings.push(source(local?.synsem.valence.temporal?.durations?.[0]?.relation === AdviceRelation.For
      ? local.span.end : end));
  };
  const guards = (start: number) => start < context.limit &&
    isExplicitPrnClauseLead(context.tokens, start, context.state.consumed) ? prnAt(context, start) : [];
  const time = (start: number, guarded: boolean) => {
    const anchor = !guarded && directional ? start + 1 : start;
    if (anchor >= context.limit) return;
    const timed = (end: number) => {
      const count = readings.length;
      if (!guarded) for (const guard of guards(end))
        if (guard.synsem.valence.prn?.enabled) close(guard.span.end);
      if (count === readings.length) close(end);
    };
    for (const clock of CLOCK_COMPLEMENT_RULE.match(context, anchor)) {
      if (clock.span.start === start && clock.synsem.valence.temporal?.clocks?.length) timed(clock.span.end);
    }
    // A directional Event already licenses the offset. A bare measure
    // with a point Event does not have that valence.
    if (anchor === start && amountEnd < link) for (const event of EVENT_COMPLEMENT_RULE.match(context, start)) {
      if (event.span.start === start && event.synsem.head.schedule?.when?.length) timed(event.span.end);
    }
  };
  time(elapsed.end, false);
  if (!directional && amountEnd < link) for (const guard of guards(elapsed.end + (later ? 1 : 0))) {
    if (!guard.synsem.valence.prn?.enabled) continue;
    const count = readings.length;
    time(guard.span.end, true);
    if (count === readings.length) close(guard.span.end);
  }
  if (readings.length) return readings;
  if (relation === AdviceRelation.For &&
      durationNominalAt(context.tokens, elapsed.end, context.limit)?.synsem.valence.temporal?.durations?.length)
    return [source(elapsed.end)];

  // Only an already closed regimen licenses an independent interval
  // here. A mixed duration or a following overt repeat retains its head.
  if (amountEnd >= link || EVENT_TIMING_TOKENS[elapsed.unitSurface!]) return;
  const end = elapsed.end + (later ? 1 : 0);
  const terminal = end === context.limit || end < context.limit && isPunctuation(normalizeTokenLower(context.tokens[end]));
  const course = later && !terminal ? durationNominalAt(context.tokens, end, context.limit) : undefined;
  if (!terminal && course?.synsem.valence.temporal?.durations?.[0]?.relation !== AdviceRelation.For) return;
  const prior = durationNominalAt(context.tokens, amountEnd, link);
  if (prior?.span.end === link && prior.synsem.valence.temporal?.durations?.[0]?.relation === AdviceRelation.For)
    return [source(course?.span.end ?? end)];
  if (closedCadenceNominalEnd(context, amountEnd) === link ||
      CLOCK_COMPLEMENT_RULE.match(context, amountEnd).some(clock =>
        clock.span.end === link && clock.synsem.valence.temporal?.clocks?.length))
    return [source(end)];
}

/** Reuse the registered guard's lexical head by source position. The
 * same token is read once even when several opaque spans compete. */
const precedingGuardHeads = new WeakMap<HpsgClauseContext, {
  heads: number[]; head: number; throughEnd: number;
}>();

function precedingGuardHead(context: HpsgClauseContext, stop: number): number {
  let state = precedingGuardHeads.get(context);
  if (!state) precedingGuardHeads.set(context, state = { heads: [], head: -1, throughEnd: -1 });
  while (state.heads.length < stop) {
    const at = state.heads.length, token = context.tokens[at];
    if (isInstructionSeparator(context, at)) {
      state.head = -1;
      state.throughEnd = -1;
    } else if (token.sourceStart >= state.throughEnd) {
      const lead = intrinsicConditionMarkerAt(context, at);
      if (lead) { state.head = at; state.throughEnd = lead.markerEnd; }
    }
    state.heads.push(state.head);
  }
  return state.heads[stop - 1] ?? -1;
}

/** An already recognized compound condition owns its last measured
 * arm. That arm is not another opaque medication instruction. An exact
 * registered Action or instruction is considered separately by the caller. */
function isClosedMeasurementCoordinate(context: HpsgClauseContext, start: number, range: { start: number; end: number }): boolean {
  if (start < 2) return false;
  const marker = coordinationConnectorKind(normalizeTokenLower(context.tokens[start - 1]));
  if (marker !== "conjunction" && marker !== "disjunction") return false;
  const text = context.state.input.slice(range.start, range.end);
  const index = precedingGuardHead(context, start - 1);
  if (index < 0) return false;
  const lead = intrinsicConditionMarkerAt(context, index);
  if (!lead || lead.markerEnd >= range.start) return false;
  for (const sign of intrinsicConditionCandidatesAt(context, index)) {
    const guard = sign.synsem.valence.instructionCondition, condition = guard?.clinicalCondition;
    if (!guard?.clinicalGuard || guard.sourceEnd !== range.end ||
        (condition?.kind !== "all" && condition?.kind !== "any")) continue;
    let tail = condition.conditions[condition.conditions.length - 1];
    while (tail?.kind === "all" || tail?.kind === "any") tail = tail.conditions[tail.conditions.length - 1];
    if (tail?.kind === "measurement" && tail.text === text) return true;
  }
  return false;
}

const authoredActionDiscourseNotes = new WeakSet<HpsgSign>();

export function isAuthoredActionDiscourseNote(sign: HpsgSign): boolean {
  return authoredActionDiscourseNotes.has(sign);
}

/** The original typed Site occurrence eligible for an overt directive.
 * Both native nomination and the registered daughter use this authority. */
export function overtDirectiveSiteDaughter(frame: AdviceFrame) {
  const directive = intrinsicActionDirective(frame);
  const argument = frame.args.length === 1 ? frame.args[0] : undefined;
  if (directive?.explicit && !directive.dependent && !frame.polarity && !frame.modality &&
      frame.span.start < directive.head.start && argument?.role === AdviceArgumentRole.Site &&
      argument.span?.end === frame.span.end && argument.coding?.code)
    return { directive, span: argument.span, coding: argument.coding };
}

/** A directive retains its actual bare Site daughter even when an overt
 * imperative marker precedes its procedure head. */
export function overtDirectiveSite(context: HpsgClauseContext, sign: HpsgSign): HpsgSign | undefined {
  const actions = sign.synsem.valence.instructionActions, frame = actions?.[0], last = sign.tokens[sign.tokens.length - 1];
  if (!frame || actions?.length !== 1 || !last || sign.type !== "instruction-sign" || sign.synsem.valence.site) return;
  const selected = overtDirectiveSiteDaughter(frame);
  if (selected && selected.span.end === last.sourceEnd) {
    const { directive, span, coding } = selected;
    const start = sign.tokens.findIndex(token => token.sourceStart === span.start);
    if (start > 0 && sign.tokens[start - 1].sourceEnd === directive.head.end) {
      for (const daughter of bareSiteLexicalRule().match(context, sign.tokens[start].index)) {
        const site = daughter.synsem.valence.site;
        if (daughter.span.end !== sign.span.end || site?.range?.start !== span.start ||
            site.range.end !== span.end || site.coding?.code !== coding.code ||
            site.coding?.system !== coding.system) continue;
        const head = lexicalSign({ type: sign.type, rule: sign.evidence[0].rule, tokens: sign.tokens.slice(0, start),
          synsem: sign.synsem, score: sign.score - (sign.tokens.length - start) });
        const linked = combineSigns(head, daughter, context.deps, "hpsg.cx.action.direct-site");
        const own = linked?.synsem.valence.site;
        if (linked && own?.attachmentClass === "procedure" && own.actionOwner === frame &&
            linked.synsem.valence.instructionActions?.[0] === frame) return linked;
      }
    }
  }
}

export function instructionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  function match(context: HpsgClauseContext, start: number): HpsgSign[] {
    const first = context.tokens[start];
    if (!first || context.state.consumed.has(first.index)) {
      return [];
    }
    if (first.invalidFraction) return [];
    if (coordinatedTimedDuration(context, start + 1)) {
      const adjuncts = coordinatedElapsedAdjuncts(context, start);
      if (adjuncts?.length) return adjuncts;
    }
    // A recognized quantity or cumulative limit owns its complete phrase.
    // Other advice remains an independent sign.
    if (context.clinicalCache.quantityTokenIndices?.has(first.index)) return [];
    const activityDay = registeredActivityDayAt(context, start);
    if (activityDay) return [activityDay];
    const administrationWindow = administrationWindowInstructionAt(context, start);
    if (administrationWindow) return [administrationWindow];

    let cursor = start;
    const consumed: Token[] = [];
    while (cursor < context.limit && isInstructionSeparator(context, cursor)) {
      const separator = context.tokens[cursor];
      if (!separator || context.state.consumed.has(separator.index)) {
        return [];
      }
      consumed.push(separator);
      cursor += 1;
    }
    if (!consumed.length && coordinationConnectorKind(normalizeTokenLower(first)) === "conjunction") {
      const elapsed = coordinatedElapsedAdjuncts(context, cursor);
      if (elapsed?.length) return elapsed;
      if (unresolvedFractionNoun(context, cursor + 1) !== undefined) {
        consumed.push(first);
        cursor++;
      }
    }
    const opaqueDirective = opaqueNegativeDirective(context, cursor, consumed);
    if (opaqueDirective) return [opaqueDirective];
    const sequenceLead = context.tokens[cursor];
    // A separator and an available action head are distinct daughters. A course
    // head whose medication complement is incomplete must keep the whole opaque
    // complement instead of releasing its activity duration into medication timing.
    const sequenceAction = consumed.length && sequenceLead
      ? actionMatchAt(context.tokens, cursor, context.options) : undefined;
    if (sequenceAction && (sequenceAction.definition.semanticClass !== "course" ||
        getProceduralFrames(context).some(frame => frame.span.start === sequenceLead.sourceStart))) return [];
    // An explicit sequence marker and a complete measured daughter compose in
    // the chart; generic prose cannot claim that same closed dose constituent.
    if (sequenceLead && ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(sequenceLead)) &&
        DOSE_COMPLEMENT_RULE.match(context, cursor + 1).some(sign => Boolean(sign.synsem.head.dose?.unit))) return [];
    // Conjunction and the following scheduled administration remain chart
    // daughters; they are not the beginning of a detached prose fragment.
    if (sequenceLead && coordinationConnectorKind(normalizeTokenLower(sequenceLead)) !== "unknown") {
      if (startsScheduledAdministration(context, cursor + 1)) return [];
      // A declared coordinator and lexical action head remain separate daughters.
      // Generic advice cannot turn that typed coordinator into opaque wording.
      if (actionMatchAt(context.tokens, cursor + 1, context.options)) return [];
      // A complete registered guard keeps its whole marker beside the
      // coordinator; free advice cannot consume only the marker's prefix.
      if (startsMedicationGuard(context, cursor + 1)) return [];
      // A complete directed Clock can fill the complement of the
      // coordinator. A free prose fragment cannot occupy both positions.
      if (consumed.length && start > 0 && cursor + 2 < context.limit) {
        const governor = resolveActionRelationSurface(normalizeTokenLower(context.tokens[cursor + 1]));
        if ((governor === AdviceRelation.Before || governor === AdviceRelation.After) &&
            CLOCK_COMPLEMENT_RULE.match(context, cursor + 2).some(clock =>
              clock.span.start === cursor + 1 && clock.span.end === context.limit &&
              clock.synsem.valence.temporal?.clocks?.[0]?.relation === governor) &&
            CLOCK_COMPLEMENT_RULE.match(context, start - 1).some(clock =>
              clock.span.end === start && clock.synsem.valence.temporal?.clocks?.some(value =>
                value.relation === "before" || value.relation === "after"))) return [];
      }
    }
    if (
      consumed.length > 0 &&
      sequenceLead &&
      ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(sequenceLead))
    ) {
      const next = context.tokens[cursor + 1];
      const nextLower = next ? normalizeTokenLower(next) : "";
      const nextAction = resolveMedicationInstructionAction(nextLower, context.options);
      const selected = !nextAction && next
        ? proceduralFrames(context).find(frame => frame.span.start === next.sourceStart) : undefined;
      // A sequence marker and its selected measured administration have
      // separate lexical owners. An independent advice row beginning at the
      // marker would claim it without carrying the sequence relationship.
      const measured = next && selectedActionValenceAt(context, next.sourceStart, next.sourceEnd);
      // The exact terminal bare Method can be the selected consumer of
      // its preceding prepared Amount. Keep the explicit sequence marker
      // separate rather than fold both daughters into unsupported prose.
      if (terminalPreparedUse(context, start, cursor + 1)) return [];
      if (next && measured && measured.frame.span.start === next.sourceStart &&
          measured.dose?.attachmentClass === "administration" && measured.dose.actionBinding) return [];
      if (nextAction?.procedural || selected && frameActionDefinition(selected, context.options)?.procedural) {
        return [];
      }
      if (
        (nextAction && !nextAction.procedural && isMedicationAdministrationMethod(nextLower, context.options)) ||
        FREE_TEXT_DIRECTIVE_STARTS.has(nextLower)
      ) {
        consumed.push(sequenceLead);
        cursor += 1;
      }
    }
    // A registered conditional linker is its own lexical daughter. Generic
    // free advice cannot consume that marker or the following administration.
    if (otherwiseConditionMarkerAt(context, cursor)) return [];
    const firstBodyToken = context.tokens[cursor];
    const firstBodyLower = firstBodyToken ? normalizeTokenLower(firstBodyToken) : "";
    const selectedFrame = firstBodyToken && framesStartingAt(context, firstBodyToken.sourceStart)[0];
    const selectedAction = selectedFrame && frameActionDefinition(selectedFrame, context.options);
    // A complete registered lexical entry supplies its own instruction license.
    const registeredAdvice = selectedFrame?.args.length
      ? resolveRegisteredAdditionalInstruction(selectedFrame.sourceText, selectedFrame.span, selectedAction) : undefined;
    // A licensed PRN daughter retains indication and phase before the generic
    // prose fallback can turn a repeated head into detached advice.
    if (isExplicitPrnClauseLead(context.tokens, cursor, context.state.consumed) &&
        prnAt(context, cursor).length) return [];
    // A licensed reason can select a timed Repeat across the same
    // delimiter as an overt PRN. It cannot also head opaque advice.
    if (consumed.length === 1 && PRN_STANDALONE_REASON_LEADS.has(firstBodyLower) &&
        start > 0 && !registeredAdvice &&
        prnAt(context, cursor).some(sign => sign.synsem.valence.prn?.instructionArguments?.length)) {
      let boundaries: Map<number, number> | undefined;
      for (const frame of getProceduralFrames(context)) {
        if (frame.predicate.semanticClass !== "repeat" || frame.span.end > context.tokens[start - 1].sourceEnd) continue;
        if (frame.span.end === context.tokens[start - 1].sourceEnd) {
          if (frame.args.some(arg => arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration ||
              arg.role === AdviceArgumentRole.Activity && arg.relation)) return [];
          continue;
        }
        // The complete measured Activity can be a separate daughter
        // between this exact Repeat and the indication.
        if (!boundaries) {
          boundaries = new Map();
          for (let i = 0; i < start; i++) boundaries.set(context.tokens[i].sourceEnd, i + 1);
        }
        const edge = boundaries.get(frame.span.end);
        if (edge === undefined) continue;
        const offset = eventOffsetQuantityAt(context, edge);
        const activity = offset && semanticActivityWindowAt(context, offset.next, true);
        if (offset && activity && offset.next + activity.tokens.length === start) return [];
      }
    }
    const bodyRelation = resolveActionRelationSurface(firstBodyLower);
    if (!selectedFrame && bodyRelation === AdviceRelation.For) {
      const end = medicationPurposeEnd(context, cursor);
      if (end !== undefined && (!startsTypedAdministrationComplement(context, end) || medicationAmountAt(context, end)) &&
          !ROUTE_COMPLEMENT_RULE.match(context, cursor).length) {
        const nominal = context.tokens.slice(cursor, end);
        const range = rangeFromTokens(nominal)!;
        if (!sourceRangeOverlapsContextDate(context, range.start, range.end) &&
            !resolveMedicationInstructionConcept(context.state.input.slice(range.start, range.end), context.options))
          return [opaqueSourceInstruction(context, nominal, consumed, { rule: MEDICATION_PURPOSE_RULE })];
      }
    }
    const boundedTemporalNominal = relationHasGrammarFeature(bodyRelation, "includeDuration") &&
      !relationHasGrammarFeature(bodyRelation, "durationLead") && eventOffsetQuantityAt(context, cursor);
    if (boundedTemporalNominal && isScheduleLead(context, cursor)) return [];
    // The selected duration can already govern an event Activity. Retain that
    // known nominal head with its bound instead of treating the same lexical
    // action as a new directive. Independent cadence still ends the source.
    const boundedTemporalOwner = boundedTemporalNominal && getProceduralFrames(context).find(frame =>
      frame.args.some(argument => argument.role === AdviceArgumentRole.Duration &&
        argument.relation === bodyRelation && argument.span?.start === firstBodyToken.sourceStart &&
        argument.span.end === context.tokens[boundedTemporalNominal.next - 1]?.sourceEnd));
    const licensedBody = registeredAdvice || boundedTemporalNominal || instructionStartIsLicensed(context, cursor, consumed.length > 0);
    // If the ordinary fallback would admit the unresolved body, retain its
    // circumstantial governor in the same authored instruction span.
    const unresolvedCircumstance = bodyRelation === AdviceRelation.While &&
      unresolvedAdministrationTailAt(context, cursor + 1);
    const unresolvedTail = unresolvedCircumstance || !licensedBody && unresolvedAdministrationTailAt(context, cursor);
    if (!licensedBody && !unresolvedTail) {
      return [];
    }
    // An exact affirmative support head already has a method daughter;
    // keep the cold licensed instruction body uncompiled on ordinary verbs.
    if (selectedFrame && selectedAction?.supportVerb && selectedAction.administrationMethod && !selectedFrame.args.length &&
        !selectedFrame.modality && selectedFrame.polarity !== AdvicePolarity.Negate &&
        firstBodyToken && selectedFrame.span.end === firstBodyToken.sourceEnd &&
        resolveAdviceRelationSurface(firstBodyLower) !== AdviceRelation.Without) {
      return [];
    }
    return matchLicensedInstructionBody(
      context, start, cursor, consumed, firstBodyToken, firstBodyLower, selectedFrame, selectedAction,
      registeredAdvice, bodyRelation, boundedTemporalNominal, boundedTemporalOwner,
      licensedBody, unresolvedCircumstance, unresolvedTail
    );
  }
  return lexicalRule("hpsg.lex.instruction", (context, start) => {
    const readings = match(context, start);
    for (let i = 0; i < readings.length; i++)
      readings[i] = publishLexicalWithholdingDaughters(context, readings[i]);
    return readings;
  });
}

/** A complete Course after an actual separator can own the sole duration
 * also proposed by a lexical action. The action alternative stays unchanged. */
function opaqueDirectiveCourseTail(
  context: HpsgClauseContext, frame: AdviceFrame, headTokens: Token[]
): boolean {
  const argument = frame.args[0];
  if (frame.args.length !== 1 || argument.role !== AdviceArgumentRole.Duration ||
      argument.relation !== AdviceRelation.For || frame.relation !== argument.relation ||
      argument.relationAlternatives?.length || !argument.span || !argument.quantity ||
      argument.quantity.range || argument.quantity.comparator) return false;
  for (const separator of OPAQUE_COORDINATION_RULE.match(context, headTokens[headTokens.length - 1].index + 1)) {
    const marker = separator.synsem.cont.coordinationMarker;
    if (!marker?.implicit || marker.coordination !== "conjunction" ||
        !separator.tokens.every(token => LIST_SEPARATORS.has(normalizeTokenLower(token)))) continue;
    const course = durationNominalAt(context.tokens, separator.span.end, context.limit);
    const schedule = course?.synsem.head.schedule;
    const durations = course?.synsem.valence.temporal?.durations;
    const duration = durations?.length === 1 ? durations[0] : undefined;
    if (course && schedule && duration?.relation === argument.relation &&
        duration.sourceRange.start === argument.span.start && duration.sourceRange.end === argument.span.end &&
        argument.span.end === frame.span.end && schedule.duration === argument.quantity.value &&
        schedule.durationUnit === argument.quantity.unit && schedule.durationMax === undefined &&
        !course.tokens.some(token => context.state.consumed.has(token.index))) return true;
  }
  return false;
}

function completeMeasuredMember(frame: AdviceFrame, headEnd: number): boolean {
  let amount: AdviceArgument | undefined, end = headEnd;
  for (const argument of frame.args) {
    if (!argument.span || argument.span.start < headEnd || argument.span.end > frame.span.end) return false;
    if (argument.role === AdviceArgumentRole.Amount) {
      if (amount || !argument.quantity) return false;
      amount = argument;
    } else if (argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Duration) return false;
    end = Math.max(end, argument.span.end);
  }
  return !!amount && end === frame.span.end;
}

/** A provisional Action can select across a list separator. Keep its
 * direct object signed. An independently scheduled dose across the
 * separator belongs to its own administration. */
function opaqueDirectiveRegimenTail(
  context: HpsgClauseContext, frame: AdviceFrame, members: Token[], start: number, headEnd: number
): Token[] | undefined {
  const amount = frame.args.find(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)?.span;
  if (!amount || members[0]?.index !== start) return;
  const head = members.find(token => token.sourceEnd === headEnd);
  if (!head) return;
  const onset = head.index + 1, tokens = context.tokens;
  const direct = tokens[onset]?.sourceStart === amount.start && medicationAmountAt(context, onset);
  const edge = direct && direct.unit && tokens[direct.end - 1].sourceEnd === amount.end ? direct.end : onset;
  if (edge >= context.limit || !LIST_SEPARATORS.has(normalizeTokenLower(tokens[edge]))) return;
  for (const link of OPAQUE_COORDINATION_RULE.match(context, edge)) {
    const marker = link.synsem.cont.coordinationMarker;
    if (!marker?.implicit || marker.coordination !== "conjunction") continue;
    const dose = medicationAmountAt(context, link.span.end);
    if (!dose?.unit) continue;
    const end = tokens[dose.end - 1].sourceEnd;
    if (edge === onset) {
      if (tokens[link.span.end].sourceStart !== amount.start || end !== amount.end) continue;
    } else if (!frame.args.some(arg => arg.role === AdviceArgumentRole.Object &&
        arg.span?.start === amount.start && arg.span.end === end)) continue;
    if (closedCadenceNominalEnd(context, dose.end) !== undefined ||
        CLOCK_COMPLEMENT_RULE.match(context, dose.end).some(clock =>
          clock.span.start === dose.end && clock.synsem.valence.temporal?.clocks?.length))
      return tokensAvailable(context, start, edge - start);
  }
}

/** A complete bare head can remain inside an unresolved prohibition.
 * Explicitly directed Actions retain their own boundaries. */
function opaqueDirectiveMember(
  context: HpsgClauseContext, start: number, activityOnly = false, disjunct = false
): { tokens: Token[]; frame: AdviceFrame } | undefined {
  const token = context.tokens[start];
  if (!token || start >= context.limit) return undefined;
  for (const frame of framesStartingAt(context, token.sourceStart)) {
    if (frame.modality ||
        frame.polarity === AdvicePolarity.Negate) continue;
    const directive = intrinsicActionDirective(frame);
    if (!directive || directive.explicit || directive.dependent ||
        directive.head.start !== frame.span.start) continue;
    const members = frameTokens(context, frame);
    if (disjunct && !activityOnly && !directive.complementRelation) {
      const prefix = opaqueDirectiveRegimenTail(context, frame, members, start, directive.head.end);
      if (prefix) return { frame, tokens: prefix };
    }
    // An unresolved negative list keeps the whole measured disjunct.
    // Its local cadence cannot supply a separate positive administration.
    if (activityOnly && directive.activityForm === "nonfinite" ||
        disjunct && completeMeasuredMember(frame, directive.head.end)) {
      if (directive.complementRelation ||
          members[0]?.index !== start || members[members.length - 1].sourceEnd !== frame.span.end ||
          members.some(value => context.state.consumed.has(value.index))) continue;
      const edge = members[members.length - 1].index + 1;
      const end = closedCadenceNominalEnd(context, edge) ?? edge;
      const duration = durationNominalAt(context.tokens, end, context.limit);
      return { frame, tokens: members.concat(context.tokens.slice(edge, end), duration?.tokens ?? []) };
    }
    if (activityOnly) continue;
    const headTokens = members.filter(value => value.sourceEnd <= directive.head.end);
    if (!headTokens.length || headTokens[0].index !== start ||
        headTokens[headTokens.length - 1].sourceEnd !== directive.head.end ||
        headTokens.some(value => context.state.consumed.has(value.index))) continue;
    if (frame.args.length ? !opaqueDirectiveCourseTail(context, frame, headTokens) :
        directive.head.end !== frame.span.end) continue;
    return { frame, tokens: headTokens };
  }
}

/** An overt final coordinator licenses the preceding adjacent bare heads
 * of an unresolved negative list. No juxtaposition alone extends its scope. */
function opaqueDirectiveListTail(
  context: HpsgClauseContext, start: number, allowAdjacent = false, activityOnly = false
): { tokens: Token[]; disjunct?: AdviceFrame } | undefined {
  const adjacent: Token[] = [];
  while (start < context.limit) {
    for (const marker of OPAQUE_COORDINATION_RULE.match(context, start)) {
      const link = marker.synsem.cont.coordinationMarker;
      if (!link || (activityOnly || adjacent.length) && link.implicit) continue;
      const disjunct = !link.implicit && link.coordination === "disjunction";
      const member = opaqueDirectiveMember(context, marker.span.end, activityOnly, disjunct);
      if (member) return { tokens: adjacent.concat(marker.tokens, member.tokens),
        ...(disjunct ? { disjunct: member.frame } : {}) };
    }
    if (!allowAdjacent) break;
    const member = opaqueDirectiveMember(context, start);
    if (!member) break;
    adjacent.push(...member.tokens);
    start = member.tokens[member.tokens.length - 1].index + 1;
  }
}

/** A temporal governor inside a signed nominal selects the entire
 * Time argument, including the author's coordinator. Keeping the
 * lexical extent gives opaque advice no independent dosing cadence. */
function opaqueTimeEnd(
  context: HpsgClauseContext, start: number, disjunct: AdviceFrame | undefined
): number | undefined {
  const governor = tokensAvailable(context, start, 1)?.[0];
  if (!governor) return;
  const head = normalizeTokenLower(governor);
  if (disjunct && (CLOCK_LEAD_TOKENS.has(head) || CLOCK_WINDOW_HEADS.has(head) ||
      governor.kind === LexKind.Number)) {
    let cursor = start, end: number | undefined;
    while (cursor < context.limit) {
      const times = CLOCK_COMPLEMENT_RULE.match(context, cursor);
      if (cursor === start) {
        const interval = times.find(sign => sign.span.start === cursor && sign.synsem.head.schedule?.clockWindow);
        if (interval) { end = interval.span.end; break; }
        if (!CLOCK_LEAD_TOKENS.has(head)) break;
      }
      const clock = times.find(sign =>
        sign.span.start === cursor && sign.synsem.valence.temporal?.clocks?.length);
      // An open coordinator still needs its actual nominal complement.
      if (!clock) return;
      end = clock.span.end;
      const marker = OPAQUE_COORDINATION_RULE.match(context, end).find(sign => {
        const link = sign.synsem.cont.coordinationMarker;
        return link && !link.implicit && link.coordination === "disjunction";
      });
      if (!marker) break;
      cursor = marker.span.end;
    }
    // The same course can follow a clock-qualified cadence. Preserve
    // its full lexical extent even when the head remains opaque.
    if (end) return durationNominalAt(context.tokens, end, context.limit)?.span.end ?? end;
  }
  if (relationHasGrammarFeature(resolveActionRelationSurface(head), "timeComplement"))
    return weekdayNominalAt(context, start + 1)?.end;
}

/** A negative-only linker is neither an Object of the preceding prohibition
 * nor a license for a positive administration. Preserve both heads as one
 * unresolved span only when its adjacent bare directive is complete. */
function negativeCoordinateTail(context: HpsgClauseContext, first: AdviceFrame,
  tokens: Token[], next: AdviceFrame): Token[] | undefined {
  const link = tokens[tokens.length - 1], object = first.args[0];
  if (first.args.length !== 1 || object.role !== AdviceArgumentRole.Object || hasAdviceArgumentFacts(object) ||
      object.span?.start !== link.sourceStart || object.span.end !== link.sourceEnd ||
      next.modality || next.polarity === AdvicePolarity.Negate) return undefined;
  const directive = intrinsicActionDirective(next);
  if (!directive || directive.explicit || directive.dependent || directive.complementRelation ||
      directive.head.start !== next.span.start) return undefined;
  if (next.args.length ? next.args.length !== 1 || !completeMeasuredMember(next, directive.head.end) :
      directive.head.end !== next.span.end) return undefined;
  const tail = frameTokens(context, next);
  if (!tail.length || tail[0].index !== link.index + 1 || tail[tail.length - 1].sourceEnd !== next.span.end ||
      tail.some(token => context.state.consumed.has(token.index))) return undefined;
  return tail;
}

export const AUTHORED_PROHIBITION_RULE = "hpsg.lex.instruction.authoredProhibition";

function opaqueSourceInstruction(
  context: HpsgClauseContext, tokens: Token[], separators: Token[],
  { pendingEvent, prohibition, prohibitedAlternative, rule = "hpsg.lex.instruction" }:
    { pendingEvent?: boolean; prohibition?: boolean; prohibitedAlternative?: AdviceFrame; rule?: string } = {}
): HpsgSign {
  const range = rangeFromTokens(tokens)!;
  const text = context.state.input.slice(range.start, range.end);
  const instruction: CanonicalAdditionalInstructionExpr = { text, frames: [], attachment: "administration",
    evidence: [{ rule: (prohibition || prohibitedAlternative) && !pendingEvent ? AUTHORED_PROHIBITION_RULE :
        rule === AUTHORED_QUALIFIED_MATERIAL_RULE ? rule : "hpsg.lex.instruction", lexicalCategory: "instruction",
      ...(pendingEvent ? { clinicalKind: "unresolved" as const } : {}), spans: [{ ...range, text }] }] };
  return lexicalSign({ type: "instruction-sign", rule, lexicalCategory: "instruction",
    tokens: separators.concat(tokens), synsem: { head: {}, valence: { instructions: [instruction],
      ...(pendingEvent ? { opaqueInstruction: { instruction, sourceRange: range } } : {}) },
      cont: { clauseKind: "administration" } }, score: 9, prohibitedAlternative });
}

/** An unresolved head under an actual negative prefix retains its complete
 * coordinated wording. A typed suffix cannot invent the unknown predicate. */
function opaqueNegativeDirective(
  context: HpsgClauseContext, start: number, separators: Token[]
): HpsgSign | undefined {
  const first = context.tokens[start];
  const prefixes = first && DIRECTIVES_BY_FIRST.get(normalizeTokenLower(first));
  if (!prefixes) return;
  for (const prefix of prefixes) {
    const activity = prefix.complement === "activity";
    // A nominal coordination is source wording even outside an imperative
    // boundary. It grants neither a signed command nor a positive dose.
    if (prefix.requiresCoordination || prefix.complement && !activity || prefix.polarity !== AdvicePolarity.Negate) continue;
    const head = tokensAvailable(context, start, prefix.parts.length + 1);
    if (!head || !prefix.parts.every((part, index) => normalizeTokenLower(head[index]) === part)) continue;
    const unknown = start + prefix.parts.length, token = context.tokens[unknown];
    if (!opaqueNominalWord(context, unknown) || actionMatchAt(context.tokens, unknown, context.options) ||
        resolveMedicationInstructionConcept(normalizeTokenLower(token), context.options)) continue;
    let end = unknown + 1, tail = opaqueDirectiveListTail(context, end, !activity, activity);
    if (!tail) continue;
    const tokens = head.slice();
    let disjunct: AdviceFrame | undefined;
    do {
      if (tail.disjunct) disjunct = tail.disjunct;
      tokens.push(...tail.tokens);
      end = tail.tokens[tail.tokens.length - 1].index + 1;
      tail = opaqueDirectiveListTail(context, end, false, activity);
    } while (tail);
    const range = rangeFromTokens(tokens)!;
    const nominal = context.state.input.slice(token.sourceStart, range.end);
    if (resolveMedicationInstructionConcept(nominal, context.options) ||
        resolveMedicationInstructionConcept(context.tokens.slice(unknown, end).map(normalizeTokenLower).join(" "), context.options)) continue;
    const instruction = (members: Token[], pendingEvent = false) =>
      opaqueSourceInstruction(context, members, separators, { pendingEvent, prohibition: true, prohibitedAlternative: disjunct });
    // A closed postmodifier belongs to the complete unresolved list.
    // A following directive keeps its own amount and independent schedule.
    if (intrinsicConditionMarkerAt(context, end)) {
      for (const sign of intrinsicConditionCandidatesAt(context, end)) {
        const guard = sign.synsem.valence.instructionCondition;
        if (!guard?.predicate || sign.span.start !== end ||
            guard.sourceStart !== context.tokens[end].sourceStart ||
            guard.sourceEnd !== context.tokens[sign.span.end - 1].sourceEnd ||
            sign.span.end < context.limit && !isPunctuation(normalizeTokenLower(context.tokens[sign.span.end]))) continue;
        return instruction(tokens.concat(sign.tokens));
      }
    }
    if (isExplicitPrnClauseLead(context.tokens, end, context.state.consumed)) {
      for (const sign of prnAt(context, end)) {
        if (sign.span.start === end && sign.synsem.valence.prn?.enabled &&
            (sign.span.end === context.limit || isPunctuation(normalizeTokenLower(context.tokens[sign.span.end]))))
          return instruction(tokens.concat(sign.tokens));
      }
    }
    const calendarEnd = opaqueTimeEnd(context, end, disjunct);
    if (calendarEnd) {
      tokens.push(...context.tokens.slice(end, calendarEnd));
      end = calendarEnd;
    }
    // A selected clock does not close the Activity before its
    // following governed Event. Keep that lexical slot open.
    if (activity || disjunct && calendarEnd) {
      const governor = context.tokens[end];
      if (governor && relationHasSemanticClass(resolveAdviceRelationSurface(normalizeTokenLower(governor)), "temporal"))
        return instruction(tokens, true);
    }
    return instruction(tokens);
  }
  return undefined;
}

/** An actual filled command is a separate daughter beside opaque advice. */
function independentInstructionHeadAt(context: HpsgClauseContext, index: number): AdviceFrame | undefined {
  const token = context.tokens[index];
  if (!token) return undefined;
  return getProceduralFrames(context).find(frame => {
    if (frame.span.start !== token.sourceStart || frame.polarity === AdvicePolarity.Negate) return false;
    const directive = intrinsicActionDirective(frame);
    if (!directive || directive.dependent || directive.activityForm === "nonfinite") return false;
    return directive.implicitComplement || frame.args.some(argument => {
      if (!argument.span || argument.span.start < directive.head.end || argument.span.end > frame.span.end) return false;
      if (argument.role === AdviceArgumentRole.Amount) return Boolean(argument.quantity?.unit);
      return [AdviceArgumentRole.Object, AdviceArgumentRole.Substance, AdviceArgumentRole.Site,
        AdviceArgumentRole.Theme, AdviceArgumentRole.Container].indexOf(argument.role) >= 0 &&
        argument.conceptId !== "product" && argument.conceptId !== "medication-dose" &&
        argument.conceptId !== "medication-administration";
    });
  });
}

/** A lexical instruction may have stopped inside a selected Time. When
 * every argument has an uninterrupted, unique Event daughter, the complete
 * instruction owns its own Time valence. Keep the separate Method reading. */
function selectedInstructionTimes(
  context: HpsgClauseContext, frame: AdviceFrame, start: number, row: CanonicalAdditionalInstructionExpr
) {
  const directive = intrinsicActionDirective(frame);
  if (!directive || directive.explicit || frame.modality || frame.polarity ||
      frame.force !== AdviceForce.Sequence || !canPlanNativeUnification(context.deps)) return;
  // A guard or further complement can still select an open instructional
  // body. Only close it at its own source boundary or a separate Action.
  if (start && (start < 2 || !isInstructionSeparator(context, start - 1) ||
      !getProceduralFrames(context).some(action => action.span.end === context.tokens[start - 2].sourceEnd))) return;
  const anchors = [], selections = [];
  let cursor = start;
  while (cursor < context.limit && context.tokens[cursor].sourceEnd <= directive.head.end) cursor++;
  if (cursor === start || context.tokens[cursor - 1].sourceEnd !== directive.head.end) return;
  for (const argument of frame.args) {
    if (argument.role !== AdviceArgumentRole.Time || !argument.span || !argument.relation ||
        argument.quantity || !argument.normalized || cursor >= context.limit) return;
    let selected: HpsgSign | undefined;
    for (const sign of eventComplementCandidatesAt(context, cursor)) {
      const events = sign.synsem.cont.eventSelections;
      if (events?.length !== 1 || events[0].source.end !== argument.span.end) continue;
      if (selected || events[0].daughters.length !== 1 || events[0].timing?.anchors?.length !== 1) return;
      const part = events[0].daughters[0], nominal = part.nominal;
      if (nominal.kind !== "event" || part.argumentRelation !== argument.relation ||
          context.tokens[nominal.start].sourceStart !== argument.span.start ||
          events[0].timing.anchors[0].event !== argument.normalized) return;
      selected = sign;
    }
    if (!selected) return;
    const timed = selectEventDaughters(selected.synsem, [frame], undefined, undefined).cont.eventSelections?.[0];
    const anchor = selected.synsem.valence.temporal?.eventAnchors?.[0];
    if (!anchor || timed?.owner !== frame || timed.representation !== "instruction") return;
    // The lexical Time is the selected nominal. Its governing phrase
    // includes the separate introducer and keeps its full Event range.
    anchors.push({ ...anchor, sourceRange: argument.span });
    selections.push(timed);
    cursor = selected.span.end;
  }
  if (context.tokens[cursor - 1].sourceEnd !== frame.span.end) return;
  if (cursor < context.limit) {
    if (!isInstructionSeparator(context, cursor)) return;
    const next = context.tokens[cursor + 1];
    if (cursor + 1 < context.limit && !getProceduralFrames(context).some(action => {
      const head = intrinsicActionDirective(action);
      return action.span.start === next.sourceStart && head && !head.dependent && head.activityForm !== "nonfinite";
    })) return;
  }
  // Use the regular Event binder to keep the actual nominal's coding,
  // authored span and current Action identity together on both daughters.
  const bound = bindSelectedActionEvents([frame], selections, undefined,
    (a, b) => context.state.input.slice(a, b));
  const owner = bound.actions?.[0], events = bound.events;
  if (!owner || !events || owner.args.length !== anchors.length || events.length !== anchors.length) return;
  const instruction = { ...row, frames: [owner] };
  const current = [];
  for (let i = 0; i < anchors.length; i++) {
    const arg = owner.args[i], event = events[i];
    if (event.owner !== owner || event.arguments?.length !== 1 || event.arguments[0] !== arg ||
        arg.normalized !== anchors[i].event) return;
    anchors[i].lexicalArgument = arg;
    current.push({ ...event, instruction });
  }
  const selected = selectDirectEventAnchors(anchors, undefined, [owner], undefined, undefined);
  if (!selected?.length || selected.some(anchor => anchor.owner !== owner || anchor.selectedScope !== "procedure")) return;
  return { tokens: context.tokens.slice(start, cursor), temporal: { eventAnchors: selected },
    selections: current, instruction };
}

function matchLicensedInstructionBody(
  context: HpsgClauseContext,
  start: number,
  cursor: number,
  consumed: Token[],
  firstBodyToken: Token | undefined,
  firstBodyLower: string,
  selectedFrame: AdviceFrame | undefined,
  selectedAction: ReturnType<typeof frameActionDefinition>,
  registeredAdvice: ReturnType<typeof resolveRegisteredAdditionalInstruction>,
  bodyRelation: AdviceRelation | undefined,
  boundedTemporalNominal: false | ReturnType<typeof eventOffsetQuantityAt>,
  boundedTemporalOwner: false | AdviceFrame | undefined,
  licensedBody: boolean | ReturnType<typeof resolveRegisteredAdditionalInstruction> | ReturnType<typeof eventOffsetQuantityAt>,
  unresolvedCircumstance: boolean,
  unresolvedTail: boolean
): HpsgSign[] {
    // A separator alone does not turn a typed medication complement into advice.
    if (consumed.length > 0 && startsTypedAdministrationComplement(context, cursor)) return [];
    // A separator before "up to 3 doses" is not a license to swallow a
    // clinically meaningful maximum count as unstructured advice.
    // Leave the marker for the typed timing-limit construction; the
    // connector itself can still join the resulting chart daughters.
    if (consumed.length > 0 && maximumCountLeadAt(context, cursor)?.headStart === cursor) return [];
    if (consumed.length > 0 && startsEventTimingPhrase(context, cursor)) return [];
    // A sentence-initial Activity, delimiter and independent advice
    // command compose on the chart. Do not consume the Activity as free text.
    if (consumed.length && /^[;.!?]$/u.test(consumed[consumed.length - 1].original) &&
        (bodyRelation === AdviceRelation.Before || bodyRelation === AdviceRelation.After)) {
      const activity = activityEventNominalAt(context, cursor + 1);
      if (activity && activity.end + 1 < context.limit && normalizeTokenLower(context.tokens[activity.end]) === "," &&
          actionMatchAt(context.tokens, activity.end + 1, context.options)?.definition.semanticClass === "medical_advice")
        return [];
    }
    // A temporal marker plus a typed schedule daughter is not free advice
    // consisting of the marker alone (e.g. ". On" before Sundays). Leave
    // the complete temporal/conditional construction to its lexical owner.
    const negativeAccompaniment = resolveAdviceRelationSurface(firstBodyLower) === AdviceRelation.Without;
    if (negativeAccompaniment && firstBodyToken) for (const frame of getProceduralFrames(context)) {
      let selected = frame;
      let endSource: number | undefined;
      let attachedMaterial: AdviceFrame["args"][number] | undefined;
      if (frame.relation === AdviceRelation.Without && frame.span.start < firstBodyToken.sourceStart &&
          firstBodyToken.sourceEnd < frame.span.end) {
        const nominal = frame.args.find(argument => {
          if (!argument.conceptId ||
              (argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.MealState)) return false;
          const span = actionArgumentSpan(context.state.input, frame, argument);
          if (!span || firstBodyToken.sourceEnd > span.start ||
              context.state.input.slice(firstBodyToken.sourceEnd, span.start).trim()) return false;
          if (span.end === frame.span.end) return true;
          if (argument.role !== AdviceArgumentRole.MealState) return false;
          const material = frame.args.find(candidate => candidate.relation === AdviceRelation.With &&
            (candidate.role === AdviceArgumentRole.Substance || candidate.role === AdviceArgumentRole.Material) &&
            candidate.conceptId && candidate.span?.end === frame.span.end);
          if (!material?.span) return false;
          let boundary = cursor + 1;
          while (boundary < context.limit && context.tokens[boundary].sourceEnd <= span.end) boundary++;
          const governor = context.tokens[boundary];
          if (!governor || governor.sourceStart < span.end ||
              material.span.start !== context.tokens[boundary + 1]?.sourceStart ||
              resolveAdviceRelationSurface(normalizeTokenLower(governor)) !== AdviceRelation.With) return false;
          attachedMaterial = material;
          return true;
        });
        if (nominal) {
          if (nominal.role !== AdviceArgumentRole.MealState || frame.polarity === AdvicePolarity.Negate ||
              frame.modality !== undefined ||
              frameActionDefinition(frame, context.options)?.procedural) return [];
          // The method and dose of a plain administration are projected
          // separately. This instruction owns only the selected meal state.
          const span = { start: firstBodyToken.sourceStart, end: frame.span.end };
          selected = { ...frame, force: AdviceForce.Instruction,
            args: attachedMaterial ? [nominal, attachedMaterial] : [nominal], span,
            sourceText: context.state.input.slice(span.start, span.end) };
          endSource = span.end;
        }
      }
      if (endSource === undefined) {
        // A selected Activity owns its internal coordination, including
        // unknown daughters that cannot introduce independent commands.
        const activity = frame.args.find(argument => argument.role === AdviceArgumentRole.Activity &&
          argument.relation === AdviceRelation.Without && argument.span &&
          firstBodyToken.sourceEnd <= argument.span.start &&
          !context.state.input.slice(firstBodyToken.sourceEnd, argument.span.start).trim());
        endSource = activity?.span?.end;
      }
      if (endSource === undefined) continue;
      let end = cursor;
      while (end < context.limit && context.tokens[end].sourceEnd <= endSource) end++;
      const tokens = tokensAvailable(context, cursor, end - cursor);
      if (!tokens?.length) return [];
      return [lexicalSign({
        type: "instruction-sign", rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        tokens: [...consumed, ...tokens],
        synsem: {
          head: {}, valence: { instructions: [{
            text: selected.sourceText,
            ...(attachedMaterial ? {} : { wordingIntent: "selected-action-or-source" as const }),
            frames: [selected],
            evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
              spans: [{ ...selected.span, text: selected.sourceText }] }]
          }] }, cont: { clauseKind: "administration" }
        }, score: 18 + tokens.length
      })];
    }
    if (bodyRelation && relationHasGrammarFeature(bodyRelation, "timeComplement") &&
        isScheduleLead(context, cursor + 1)) return [];
    if (!unresolvedCircumstance && CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS.has(firstBodyLower)) return [];
    const firstBodyAction = resolveMedicationInstructionAction(firstBodyLower, context.options);
    if (PRODUCT_METHOD_REALIZATIONS[firstBodyLower] &&
        PRODUCT_COMPLEMENT_RULE.match(context, cursor + 1).some(sign =>
          sign.span.start === cursor && sign.synsem.head.method?.headClass === "administration")) return [];
    // The existing bare head/timing constituent remains owned by timing;
    // a nominal-reference advice frame can still supply its meal counsel.
    const headedTimingComplement = Boolean(firstBodyAction && !firstBodyAction.procedural &&
      isMedicationAdministrationMethod(firstBodyLower, context.options) && isScheduleLead(context, cursor + 1));
    // An exact affirmative support head already has a method daughter.
    // Turning that same head into a free instruction lets a later procedure
    // replace the administration merely by contributing an extra prose row.
    if (selectedFrame && selectedAction?.supportVerb && selectedAction.administrationMethod && !selectedFrame.args.length &&
        !selectedFrame.modality && selectedFrame.polarity !== AdvicePolarity.Negate &&
        firstBodyToken && selectedFrame.span.end === firstBodyToken.sourceEnd)
      return [];
    const adviceFrame = selectedFrame &&
      (registeredAdvice || selectedAction?.adviceClauseHead ||
        !headedTimingComplement && consumed.length > 0 && isMedicationAdministrationAdvice(selectedFrame, context.options) &&
        hasPrecedingMedicationAmount({ tokens: context.tokens, limit: start, options: context.options }, start))
      ? selectedFrame : undefined;
    if (adviceFrame) {
      if (!registeredAdvice && isProceduralInstructionFrame(context, adviceFrame)) return [];
      const frame = adviceFrame;
      const tokens = frameTokens(context, frame);
      if (!tokens.length || tokens.some(token => context.state.consumed.has(token.index))) return [];
      const instruction: HpsgInstructionFeature = registeredAdvice ?? {
        text: frame.sourceText, frames: [frame], wordingIntent: "selected-action-or-source"
      };
      // The exact same style is already the actual Action's selected
      // Manner. Do not also admit a template that turns its argument
      // into an unrelated spanless Amount or a generic instruction.
      const manner = registeredAdvice?.coding?.code && frame.args.length === 1 &&
        selectedAction?.administrationMethod && frame.args[0];
      if (manner && manner.role === AdviceArgumentRole.Manner && manner.span &&
          manner.coding?.code === registeredAdvice?.coding?.code &&
          manner.coding?.system === registeredAdvice?.coding?.system &&
          manner.span.end === frame.span.end && frame.force === AdviceForce.Sequence &&
          frame.polarity !== AdvicePolarity.Negate && !frame.modality) return [];
      // The exact registered phrase is the actual lexical head of its template.
      // Retain that constituent's source ownership in the selected sign.
      if (registeredAdvice) for (const lexicalFrame of registeredAdvice.frames)
        registerIntrinsicActionDirective(lexicalFrame, { head: lexicalFrame.span });
      // The registered shared relation choice is an instruction for the
      // administration, not a second independently dosed action. Keep the
      // actual authored extent just as the composed Event production does.
      if (registeredAdvice?.attachment === "administration") {
        instruction.evidence = [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
          spans: [{ ...frame.span, text: frame.sourceText }] }];
      } else instruction.attachment = "independent";
      const registeredMethods = registeredAdvice &&
        registeredAdviceMethodSigns(context, cursor, consumed, tokens, instruction, selectedAction);
      if (registeredMethods?.length) return registeredMethods;
      return [lexicalSign({
        type: "instruction-sign", rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        tokens: [...consumed, ...tokens],
        synsem: {
          head: {},
          valence: { instructions: [instruction] },
          cont: { clauseKind: "administration" }
        },
        score: 18 + tokens.length + frame.args.length * 2
      })];
    }
    // A sentence connector does not split an administration head from
    // its typed timing complement into a bare free-text instruction.
    if (headedTimingComplement) {
      return [];
    }
    if (consumed.length && firstBodyAction && !firstBodyAction.procedural && isMedicationAdministrationMethod(firstBodyLower, context.options)) {
      if (startsTypedAdministrationComplement(context, cursor + 1)) return [];
      const priorPrimaryMethod = context.tokens.slice(0, cursor).some((candidate) => {
        const priorLower = normalizeTokenLower(candidate);
        const method = isMedicationAdministrationMethod(priorLower, context.options);
        const definition = resolveMedicationInstructionAction(priorLower, context.options);
        return Boolean(method && definition && !definition.procedural);
      });
      if (!priorPrimaryMethod) return [];
    }

    const bodyStart = cursor;
    const implicitBodyNominal = !bodyRelation ? implicitInstructionNominalAt(context, bodyStart) : undefined;
    // A rejected course valence is still a complete detached instruction.
    // Keep its temporal words with that source body rather than exposing an
    // unrelated activity's duration as medication timing.
    const unresolvedCourseBody = firstBodyAction?.semanticClass === "course" &&
      !getProceduralFrames(context).some(frame => frame.span.start === firstBodyToken?.sourceStart);
    // A detached instruction with an unknown head retains its whole wording.
    // A recognizable suffix inside its nominal cannot donate dosing time.
    // Typed administration/timing leads were excluded above; selected actions
    // and quantities still keep their existing boundaries below.
    const unresolvedSeparatedBody = (consumed.length > 0 || unresolvedTail) && !firstBodyAction &&
      !selectedFrame && (!bodyRelation || unresolvedCircumstance) && !isScheduleLead(context, cursor);
    const fractionNoun = unresolvedSeparatedBody && bodyStart > 0 &&
      coordinationConnectorKind(normalizeTokenLower(context.tokens[bodyStart - 1])) === "conjunction"
      ? unresolvedFractionNoun(context, bodyStart) : undefined;
    const styleNominalEnd = licensedBody ? administrationStyleNominalEnd(context, cursor) : undefined;
    // A complete application manner already has a lexical daughter bound
    // to its actual predicate. A second bare instruction here would separate
    // that modifier from the product it qualifies.
    if (styleNominalEnd !== undefined && cursor === start) {
      const begin = context.tokens[cursor].sourceStart, end = context.tokens[styleNominalEnd - 1].sourceEnd;
      const action = selectedActionValenceAt(context, begin, end);
      if (action?.definition?.applicationVerb && action.attachmentClass === "administration" &&
          action.complements.some(value => value.argument.role === AdviceArgumentRole.Manner &&
            value.span?.start === begin && value.span.end === end && value.argument.coding?.code)) return [];
    }
    const opaqueBody = unresolvedSeparatedBody || !firstBodyAction && !selectedFrame && !bodyRelation &&
      FREE_TEXT_DIRECTIVE_STARTS.has(firstBodyLower);
    const measuredWording = opaqueBody && !unresolvedSeparatedBody && !consumed.length
      ? adjacentMedicationAmountStart(context, bodyStart) : undefined;
    // An independently licensed opaque body is not an argument of an
    // outside provisional Action. Only the non-opaque nominal path can inherit
    // that candidate's complement boundary; the opaque body keeps its own
    // ordinary clinical/connector boundaries below.
    const selectedComplementEnd = opaqueBody ? undefined : firstBodyToken &&
      selectedActionValenceAt(context, firstBodyToken.sourceStart, firstBodyToken.sourceEnd)?.complements
        .find(complement => complement.span?.start === firstBodyToken.sourceStart &&
          firstBodyToken.sourceEnd <= complement.span.end)?.span?.end;
    const opaqueNegative = opaqueBody && DIRECTIVES_BY_FIRST.get(firstBodyLower)?.find(prefix => {
      if (prefix.requiresCoordination || prefix.complement && prefix.complement !== "activity" ||
          prefix.polarity !== AdvicePolarity.Negate) return false;
      const prefixTokens = tokensAvailable(context, bodyStart, prefix.parts.length);
      return Boolean(prefixTokens &&
        prefix.parts.every((part, index) => normalizeTokenLower(prefixTokens[index]) === part));
    });
    const bodyTokens: Token[] = [];
    let disjunct: AdviceFrame | undefined;
    let opaqueCoordinated = false;
    let independentConjunct: AdviceFrame | undefined;
    let literalHasTemporalDependency = false;
    let unresolvedNumericNominal = false;
    let articleNominal = false;
    let opaqueNominalEnd: number | undefined;
    let opaqueDurationEnd = -1;
    let completeInstructions: CanonicalAdditionalInstructionExpr[] | undefined;
    for (; cursor < context.limit; cursor += 1) {
      const token = context.tokens[cursor];
      if (cursor > bodyStart && otherwiseConditionMarkerAt(context, cursor)) break;
      // A complete governed Event after an authored measured direction
      // begins at its governor, not inside its registered nominal.
      if (measuredWording !== undefined && bodyTokens.length && startsEventTimingPhrase(context, cursor) &&
          eventComplementCandidatesAt(context, cursor).some(candidate =>
            candidate.synsem.cont.eventSelections?.some(event => event.representation === "schedule" && event.timing?.anchors?.length))) break;
      if (!token || context.state.consumed.has(token.index) ||
          selectedComplementEnd !== undefined && token.sourceEnd > selectedComplementEnd) {
        break;
      }
      // The nominal Activity can own its own time inside an opaque
      // purpose. Keep any independent dose, directive or cadence outside.
      if (unresolvedSeparatedBody && bodyTokens.length && !opaqueNegative &&
          resolveActionRelationSurface(normalizeTokenLower(token), ["temporal"]) === AdviceRelation.For) {
        const noun = timedActivityNominalAt(context, cursor + 1);
        if (noun && !startsTypedAdministrationComplement(context, noun.end)) {
          const next = noun.end < context.limit ? context.tokens[noun.end] : undefined;
          if (!next || isPunctuation(normalizeTokenLower(next)) || isScheduleLead(context, noun.end) ||
              coordinationConnectorKind(normalizeTokenLower(next)) !== "unknown" ||
              opaqueTimeEnd(context, noun.end, undefined) || intrinsicConditionMarkerAt(context, noun.end) ||
              isExplicitPrnClauseLead(context.tokens, noun.end, context.state.consumed)) {
            const nominal = bodyTokens.concat(context.tokens.slice(cursor, noun.end));
            const range = rangeFromTokens(nominal)!;
            if (!sourceRangeOverlapsContextDate(context, range.start, range.end) &&
                !resolveMedicationInstructionConcept(context.state.input.slice(range.start, range.end), context.options))
              return [opaqueSourceInstruction(context, nominal, consumed)];
          }
        }
      }
      // An opaque nominal can comprise several words. At its actual
      // coordinator, preserve the same Activity valence as a single noun.
      const opaqueListTail = opaqueNegative && bodyTokens.length
        ? opaqueDirectiveListTail(context, cursor, false, opaqueNegative.complement === "activity") : undefined;
      if (opaqueListTail) {
        opaqueCoordinated = true;
        if (opaqueListTail.disjunct) disjunct = opaqueListTail.disjunct;
        bodyTokens.push(...opaqueListTail.tokens);
        cursor = opaqueListTail.tokens[opaqueListTail.tokens.length - 1].index;
        continue;
      }
      // A signed measured nominal cannot end inside its terminal
      // interval. A following coordinator leaves this complement open.
      if (opaqueNegative && disjunct && CLOCK_LEAD_TOKENS.has(normalizeTokenLower(token)) &&
          disjunct.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)) {
        const interval = pendingClockRange(context, cursor);
        if (interval && (interval === context.limit || isPunctuation(normalizeTokenLower(context.tokens[interval])))) {
          literalHasTemporalDependency = true;
          bodyTokens.push(...context.tokens.slice(cursor, interval));
          cursor = interval - 1;
          continue;
        }
      }
      const calendarEnd = opaqueNegative && bodyTokens.length > 1 && opaqueTimeEnd(context, cursor, disjunct);
      if (calendarEnd) {
        literalHasTemporalDependency = true;
        bodyTokens.push(...context.tokens.slice(cursor, calendarEnd));
        cursor = calendarEnd - 1;
        continue;
      }
      // The selected action already owns a complete argument boundary.
      // Leave a following coordinator to its ordinary chart daughter.
      if (selectedFrame && token.sourceStart >= selectedFrame.span.end) break;
      // An explicitly measured peer belongs to its actual coordinator.
      // A signed nominal still owns its internal disjunction.
      if (opaqueBody && !opaqueNegative && bodyTokens.length) {
        const peer = coordinationConnectorKind(normalizeTokenLower(token)) === "disjunction"
          ? cursor + 1 : sequenceConnectorEnd(context.tokens, cursor);
        if (peer !== undefined && peer < context.limit) {
          const action = actionMatchAt(context.tokens, peer, context.options);
          if (action?.definition.administrationMethod && startsTypedAdministrationComplement(context, peer + action.length)) break;
        }
      }
      // The opaque body cannot consume a complete independent Action or its
      // conjunction. A disjoined head remains inside the authored opaque scope.
      if (opaqueBody && bodyTokens.length) {
        if (coordinationConnectorKind(normalizeTokenLower(token)) === "conjunction") {
          independentConjunct = independentInstructionHeadAt(context, cursor + 1);
          if (independentConjunct) break;
        }
        if (coordinationConnectorKind(normalizeTokenLower(context.tokens[cursor - 1])) !== "disjunction" &&
            independentInstructionHeadAt(context, cursor)) break;
      }
      if (isInstructionSeparator(context, cursor) && bodyTokens.length) {
        // The abbreviation internal to a complete product qualifier cannot
        // close an independent opaque instruction inside that same nominal.
        if (token.original === "." && !selectedFrame && ingredientUnitPeriod(context, cursor)) return [];
        break;
      }
      // A complete negative accompaniment cannot absorb a following PRN or
      // independent directive merely because the author omitted punctuation.
      if (negativeAccompaniment && bodyTokens.length > 1 &&
          isAccompanimentClauseBoundary(context.tokens, cursor, context.state.consumed)) break;
      // A bounded opaque event owns its temporal quantity and unresolved
      // nominal, not a later independently licensed clinical adjunct.
      const selectedTemporalHead = boundedTemporalOwner && boundedTemporalOwner.args.some(argument =>
        (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Time) &&
        relationHasSemanticClass(argument.relation, "temporal") && argument.span?.start === token.sourceStart);
      if (boundedTemporalNominal && cursor >= boundedTemporalNominal.next && !selectedTemporalHead &&
          (isAccompanimentClauseBoundary(context.tokens, cursor, context.state.consumed) ||
            SITE_ANCHORS.has(normalizeTokenLower(token)) || bareSiteHasSign(context, cursor) ||
            routeComplementHasSign(context, cursor) ||
            relationHasSemanticClass(resolveAdviceRelationSurface(normalizeTokenLower(token)), "accompaniment"))) break;
      // Selected procedural daughters keep their complete arguments. Only
      // genuinely unowned text reaches the free-advice parser below.
      const selectedHead = framesStartingAt(context, token.sourceStart).find(frame =>
        isProceduralInstructionFrame(context, frame));
      if (selectedHead) {
        // A registered nonfinite Activity closes its adjacent temporal governor
        // inside an opaque directive; it is not a new independent command.
        const directive = intrinsicActionDirective(selectedHead);
        // A determiner can also select an uncoded noun whose surface is a
        // registered bare verb. Keep the separate verb reading; neither a
        // selected argument nor an explicit directive is nominal evidence.
        if (unresolvedSeparatedBody && articleNominal && !opaqueNegative && !selectedHead.args.length &&
            !selectedHead.modality && !selectedHead.polarity && directive &&
            !directive.explicit && !directive.dependent && !directive.implicitComplement &&
            directive.head.start === token.sourceStart && directive.head.end === selectedHead.span.end) {
          const terminal = actionMatchAt(context.tokens, cursor, context.options);
          if (terminal && context.tokens[cursor + terminal.length - 1]?.sourceEnd === selectedHead.span.end) {
            const end = cursor + terminal.length;
            if (end === context.limit || isInstructionSeparator(context, end)) opaqueNominalEnd = end;
          }
        }
        const governor = bodyTokens[bodyTokens.length - 1];
        const nominal = opaqueBody && directive?.activityForm === "nonfinite" && !directive.explicit &&
          governor && relationHasSemanticClass(resolveAdviceRelationSurface(normalizeTokenLower(governor)), "temporal")
          ? activityEventNominalAt(context, cursor) : undefined;
        if (!nominal?.activity || !directive || nominal.start !== cursor ||
            directive.head.start !== selectedHead.span.start || directive.head.end !== selectedHead.span.end ||
            context.tokens[nominal.end - 1]?.sourceEnd !== selectedHead.span.end) break;
        literalHasTemporalDependency = true;
      }
      // A separator may precede a rate whose own chart position is later.
      // Resolve that typed owner once before admitting its tokens as advice.
      if (cursor > start) clinicalQuantityAt(context, cursor);
      // A dimensional constituent keeps its numeral even when an earlier
      // administration cannot license it as a rate. Its maximum-dose owner
      // may still consume the complete phrase; free advice must not swallow it.
      if (context.clinicalCache.quantityTokenIndices?.has(token.index) ||
          context.clinicalCache.unlicensedRateTokenIndices?.has(token.index)) break;
      // An unregistered complement of a selected temporal quantity stays
      // whole source text. Its known event noun is not an independent anchor;
      // a separate cadence or clock still ends this opaque nominal.
      const temporalBoundMember = boundedTemporalNominal &&
        (cursor < boundedTemporalNominal.next || Boolean(EVENT_TIMING_TOKENS[normalizeTokenLower(token)]));
      // A marker cannot be split from the complement it selects. At the
      // left edge the pair belongs to timing (above); inside an opaque
      // constituent the same dependency stays local to that constituent.
      const localGovernor = opaqueBody && bodyTokens.length > 1
        ? bodyTokens[bodyTokens.length - 1] : undefined;
      const scheduleLead = !unresolvedCourseBody && !temporalBoundMember &&
        (fractionNoun === undefined || cursor >= fractionNoun) && isScheduleLead(context, cursor) &&
        !(localGovernor && relationHasGrammarFeature(
          resolveActionRelationSurface(normalizeTokenLower(localGovernor)), "timeComplement"));
      // A detached instruction or unframed administration note can own its
      // immediately following duration. Keep it in the wording rather than
      // silently assigning a medication course to an unresolved predicate.
      // A separately introduced Event/cadence already ended the note above.
      if (unresolvedSeparatedBody && bodyTokens.length && scheduleLead &&
          (FREE_TEXT_DIRECTIVE_STARTS.has(firstBodyLower) || implicitBodyNominal?.end === cursor ||
           unresolvedTail && !consumed.length && !bodyRelation && !selectedFrame) &&
          resolveActionRelationSurface(normalizeTokenLower(token), ["temporal"]) === AdviceRelation.For) {
        const duration = durationNominalAt(context.tokens, cursor, context.limit);
        if (duration) opaqueDurationEnd = cursor + duration.tokens.length;
      }
      const opaqueDurationComplement = cursor < opaqueDurationEnd;
      // A complete recurrence sign ends a joined opaque body; a bare event
      // spelling inside that body and an attached duration do not prove cadence.
      const joinedCadence = unresolvedSeparatedBody && scheduleLead &&
        context.tokens[cursor - 1]?.sourceEnd === token.sourceStart &&
        CADENCE_COMPLEMENT_RULES.some(rule => rule.match(context, cursor).some(sign =>
          sign.synsem.head.schedule?.period !== undefined && sign.synsem.head.schedule.periodUnit !== undefined));
      const opaqueWordContinuation = unresolvedSeparatedBody && !joinedCadence &&
        context.tokens[cursor - 1]?.sourceEnd === token.sourceStart && !(
          startsEventTimingPhrase(context, cursor) ||
          MEAL_RELATION_BY_TOKEN.has(normalizeTokenLower(token)) && scheduleLead);
      // An explicit registered PRN lead or selected maximum ends the unknown
      // body. A generic action word in its nominal purpose does not suffice.
      if (unresolvedSeparatedBody && bodyTokens.length &&
          (maximumCountLeadAt(context, cursor)?.headStart === cursor ||
            isExplicitPrnClauseLead(context.tokens, cursor, context.state.consumed))) break;
      // An unclaimed numeric nominal retains its bare unit/event word. A
      // complete governed event or independently selected cadence still ends
      // this body; an ambiguous suffix alone cannot donate medication timing.
      const numericIntervalUnit = mapIntervalUnit(normalizeTokenLower(token));
      const numericEventBoundary = unresolvedSeparatedBody && unresolvedNumericNominal && scheduleLead &&
        numericIntervalUnit === undefined;
      const selectedNominal = numericEventBoundary
        ? resolveMedicationInstructionConcept(normalizeTokenLower(token), context.options) : undefined;
      // A complete registered event abbreviation can end the opaque numeric
      // nominal. A caller-selected non-Time meaning or ambiguous one-letter
      // suffix keeps its ordinary nominal ownership.
      const completeTimeNominal = numericEventBoundary && (selectedNominal
        ? selectedNominal.role === AdviceArgumentRole.Time
        : normalizeTokenLower(token).length > 1 && Boolean(EVENT_TIMING_TOKENS[normalizeTokenLower(token)]));
      const opaqueNumericComplement = unresolvedSeparatedBody && unresolvedNumericNominal && !completeTimeNominal &&
        (Boolean(EVENT_TIMING_TOKENS[normalizeTokenLower(token)]) || numericIntervalUnit !== undefined);
      if (!unresolvedCourseBody && !opaqueWordContinuation && !opaqueNumericComplement &&
          !opaqueDurationComplement && !temporalBoundMember && scheduleLead) {
        if (!bodyTokens.length) return [];
        break;
      }
      // A complete coded adjunct and a following accompaniment are separate
      // daughters ("on an empty stomach" + "with water"), not one nominal.
      if ((bodyRelation || implicitBodyNominal?.end === cursor) && bodyTokens.length && relationHasGrammarFeature(
          resolveActionRelationSurface(normalizeTokenLower(token)), "accompanimentComplement")) {
        const prefixRange = rangeFromTokens(bodyTokens);
        if (prefixRange) {
          const candidates = selectInstructionRows(
            context.state.input.slice(prefixRange.start, prefixRange.end), prefixRange, context);
          if (candidates.some(instruction => instruction.coding?.code)) {
            completeInstructions = candidates;
            break;
          }
        }
      }
      if (bodyTokens.length && styleInstructionEndsBeforeSite(context, bodyTokens, token)) break;
      bodyTokens.push(token);
      if (unresolvedSeparatedBody)
        articleNominal = INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(token)) ||
          articleNominal && opaqueNominalWord(context, cursor);
      if (unresolvedSeparatedBody && (token.kind === LexKind.Number || token.kind === LexKind.NumberRange))
        unresolvedNumericNominal = true;
    }
    if (!bodyTokens.length) {
      return [];
    }
    // A local indication or clock qualifying the unresolved conjunct
    // cannot supply a second administration time or make the preceding
    // dose conditional. Retain the complete selected qualification.
    // A coordinated fraction selecting its own overt non-medication noun
    // is a note on the already measured administration, never another
    // medication Amount. Its lexical entry can include the coordinating
    // marker even though the authored note wording starts after it.
    const selectedFraction = fractionNoun !== undefined && cursor > fractionNoun;
    if (selectedFraction && cursor < context.limit) {
      const adjuncts = isExplicitPrnClauseLead(context.tokens, cursor, context.state.consumed)
        ? prnAt(context, cursor) : CLOCK_COMPLEMENT_RULE.match(context, cursor);
      const readings: HpsgSign[] = [];
      for (const sign of adjuncts) {
        if (sign.span.start === cursor && (sign.synsem.valence.prn?.enabled ||
            sign.synsem.valence.temporal?.clocks?.length))
          readings.push(administrationNote(opaqueSourceInstruction(context, bodyTokens.concat(sign.tokens), consumed)));
      }
      if (readings.length) return readings;
    }
    const range = rangeFromTokens(bodyTokens);
    const text = range
      ? context.state.input.slice(range.start, range.end).replace(/\s+/g, " ").trim()
      : joinTokenText(bodyTokens);
    if (!range || !text) {
      return [];
    }
    if (sourceRangeOverlapsContextDate(
      context,
      range.start,
      range.end
    )) {
      return [];
    }
    const previous = context.tokens[bodyStart - 1];
    const previousLower = previous ? normalizeTokenLower(previous) : "";
    const predicate = isMedicationAdministrationMethod(previousLower, context.options)
      ? previousLower
      : "apply";
    // The schedule can consume selected Time/Duration daughters separately.
    // A lexical body may stop within the daughter's article/preposition, but
    // its complete selected action is still the same instruction occurrence.
    // Only administration-owned temporal daughters may extend this body.
    const selectedScheduleTail = selectedFrame?.args.some(arg =>
      (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration) && arg.span &&
      arg.span.end === selectedFrame.span.end);
    const completeSelectedFrame = selectedFrame && range.start === selectedFrame.span.start &&
      (range.end === selectedFrame.span.end || selectedScheduleTail &&
        selectedFrame.args.every(arg => !arg.span || arg.span.end <= range.end ||
          (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration)));
    // A typed explicit prefix still selects its actual Action head. A
    // fragment ending before that head cannot become a separate opaque row.
    const selectedPrefix = selectedFrame && intrinsicActionDirective(selectedFrame);
    if (!completeSelectedFrame && selectedFrame && selectedPrefix?.explicit &&
        range.start === selectedFrame.span.start && range.end <= selectedPrefix.head.start) return [];
    const selectedInstruction: HpsgInstructionFeature | undefined = completeSelectedFrame
      ? { text, frames: [selectedFrame], wordingIntent: "selected-action-or-source",
          evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
            spans: [{ ...selectedFrame.span, text: selectedFrame.sourceText }] }] } : undefined;
    const relativeActivity = !selectedInstruction &&
      (bodyRelation === AdviceRelation.Before || bodyRelation === AdviceRelation.After) &&
      activityEventNominalAt(context, bodyStart + 1)?.end === cursor;
    // The activity's temporal governor does not license an omitted Take.
    // A complete schedule was admitted above; this remaining fragment keeps
    // its source so the following procedural action can own it.
    const adviceInstructions = boundedTemporalNominal || relativeActivity ? [{ text }] : completeInstructions ?? (selectedInstruction
      ? [selectedInstruction] : selectInstructionRows(text, range, context));
    const hasCodedAdvice = adviceInstructions.some((instruction) => Boolean(instruction.coding?.code));
    const typedInstruction = boundedTemporalNominal || relativeActivity || hasCodedAdvice || selectedInstruction
      ? undefined
      : parseTypedConceptInstruction(text, range, predicate, context);
    const instructions = typedInstruction ? [typedInstruction] : adviceInstructions;
    for (const instruction of instructions) {
      instruction.attachment ??= instruction.frames?.some(frame =>
        getProceduralFrames(context).indexOf(frame) >= 0) ? "independent" : "administration";
    }
    if (!instructions.length) {
      return [];
    }
    // A registered style licensed by its actual Action is the nominal
    // daughter's argument. A second bare coded row would shed that link.
    const local = !consumed.length && instructions.length === 1 && instructions[0].attachment === "administration" &&
      instructions[0].frames?.length === 1 ? instructions[0].frames[0] : undefined;
    if (local?.args.length === 1 && local.args[0].role === AdviceArgumentRole.Manner &&
        local.args[0].span?.start === range.start && local.args[0].span.end === range.end) {
      const owner = selectedActionOrigin(local);
      if (owner !== local && owner.args.indexOf(local.args[0]) >= 0 &&
          (resolveAdviceStyleAt(context.tokens, bodyStart)?.end ?? administrationStyleNominalEnd(context, bodyStart)) === cursor)
        return [];
    }
    const hasStructuredInstruction = instructions.some((instruction) =>
      instruction.coding?.code || instruction.frames?.length
    );
    // A registered replacement selects its following measured Amount.
    // Neither the head nor its separator is an independent opaque instruction.
    // Keep coded advice, negated heads and incomplete nominal complements.
    if (!hasStructuredInstruction) {
      if (!consumed.length && (interiorFollowingCourseHeader(context.tokens, bodyStart, cursor) ||
          prefixOfSelectedTreatmentIndex(context, bodyStart, cursor))) return [];
      const replacement = phaseAdjustmentAt(context.tokens, bodyStart, context.limit);
      if (replacement?.kind === "replace" && replacement.end === bodyTokens[bodyTokens.length - 1].index + 1) {
        // Use only the available written lexeme. Constructing a Dose here
        // could register a range before the chart visits the actual Amount.
        const start = replacement.end, amount = medicationAmountAt(context, start);
        if (amount?.unit && !sourceRangeOverlapsContextDate(context,
            context.tokens[start].sourceStart, context.tokens[amount.end - 1].sourceEnd)) {
          let available = true;
          for (let i = start; i < amount.end; i++) {
            const index = context.tokens[i].index;
            if (!quantityTokenAvailable(context, i) || context.clinicalCache.quantityTokenIndices?.has(index) ||
                context.clinicalCache.unlicensedRateTokenIndices?.has(index)) {
              available = false; break;
            }
          }
          if (available) return [];
        }
      }
    }
    // A registered relation alone is an incomplete lexical head. Its actual
    // complement must close it before it can supply a complete instruction.
    if (!hasStructuredInstruction && resolveAdviceRelationSurface(text)) return [];
    const actionDiscourse = !hasStructuredInstruction && bodyTokens.length === 1 &&
      ACTION_DISCOURSE_CONNECTORS.has(bodyTokens[0].lower);
    if (actionDiscourse && consumed.length && OPAQUE_COORDINATION_RULE.match(context, consumed[0].index).some(marker =>
          marker.span.end === bodyTokens[bodyTokens.length - 1].index + 1 &&
          marker.synsem.cont.coordinationMarker)) return [];
    // An entire sequence daughter before its actual administration head is
    // a linker, not an otherwise unframed advice row after punctuation.
    if (!hasStructuredInstruction && consumed.length && bodyTokens.length) {
      const end = bodyTokens[bodyTokens.length - 1].index + 1;
      if (end < context.limit && OPAQUE_COORDINATION_RULE.match(context, bodyTokens[0].index).some(marker =>
          marker.span.end === end && marker.synsem.cont.instructionRelationMarkers?.some(link =>
            !link.implicit && link.kind === AdviceRelation.Then)) &&
          actionMatchAt(context.tokens, end, context.options)) return [];
    }
    const explicitFreeTextDirective = FREE_TEXT_DIRECTIVE_STARTS.has(
      normalizeTokenLower(bodyTokens[0])
    );
    // Unstructured prose cannot end inside a registered conditional
    // head. A real selected Action or complete registered instruction at
    // the same source keeps its own native reading.
    if (!hasStructuredInstruction && (range.end < (intrinsicConditionMarkerAt(context, bodyStart)?.markerEnd ?? range.end) ||
        isClosedMeasurementCoordinate(context, bodyStart, range))) return [];
    if (!hasStructuredInstruction && !consumed.length && !explicitFreeTextDirective &&
        !boundedTemporalNominal && !unresolvedTail) {
      return [];
    }
    if (disjunct && !hasStructuredInstruction && instructions.length === 1 && !instructions[0].i18n &&
        context.tokens[cursor] && relationHasSemanticClass(
          resolveAdviceRelationSurface(normalizeTokenLower(context.tokens[cursor])), "temporal")) {
      return [opaqueSourceInstruction(context, bodyTokens, consumed, { pendingEvent: true, prohibitedAlternative: disjunct })];
    }
    const firstTime = selectedFrame?.args[0];
    const owned = selectedInstruction && instructions.length === 1 && instructions[0] === selectedInstruction &&
      !consumed.length && selectedFrame && firstTime?.role === AdviceArgumentRole.Time && firstTime.span &&
      firstTime.span.start < range.end && range.end < firstTime.span.end
      ? selectedInstructionTimes(context, selectedFrame, bodyStart, selectedInstruction) : undefined;
    // A registered negative directive may own complete literal advice even
    // when none of its complement's actions were recognized. It is not
    // interchangeable with residual text or an open scope. A selected
    // undosed hydration command can close the literal prohibition at the
    // same conjunction that already ended its body. A measured or shared
    // manipulation complement has no such independent-scope proof.
    if (!hasStructuredInstruction && instructions.length === 1) {
      const original = instructions[0], evidence = original.evidence;
      if (evidence?.length === 1 && evidence[0].spans?.length === 1 &&
          evidence[0].spans[0].start === range.start && evidence[0].spans[0].end === range.end) {
        const literalHead = opaqueNegative ? bodyStart + opaqueNegative.parts.length : undefined;
        if (opaqueCoordinated || literalHead !== undefined && !literalHasTemporalDependency &&
            (cursor === context.limit || isPunctuation(normalizeTokenLower(context.tokens[cursor])) ||
              independentConjunct && !independentConjunct.modality &&
              isSupplementalHydrationInstruction(independentConjunct)) &&
            opaqueNominalWord(context, literalHead) && !actionMatchAt(context.tokens, literalHead, context.options) &&
            !resolveMedicationInstructionConcept(normalizeTokenLower(context.tokens[literalHead]), context.options))
          instructions[0] = { ...original, evidence: [{ ...evidence[0], rule: AUTHORED_PROHIBITION_RULE }] };
      }
    }
    const head = lexicalSign({
      type: "instruction-sign",
      rule: "hpsg.lex.instruction",
      lexicalCategory: "instruction",
      tokens: owned?.tokens ?? [...consumed, ...bodyTokens],
      synsem: {
        head: {},
        valence: owned ? { instructions: [owned.instruction], temporal: owned.temporal } : { instructions },
        cont: owned ? { clauseKind: "administration", eventSelections: owned.selections } : { clauseKind: "administration" }
      },
      score: 8 + instructions.length,
      prohibitedAlternative: hasStructuredInstruction ? undefined : disjunct
    });
    if (actionDiscourse && !consumed.length && !opaqueNegative && !owned && !selectedFrame &&
        !bodyRelation && !disjunct && !opaqueCoordinated) authoredActionDiscourseNotes.add(head);
    // Only the selected unframed, unsigned adjunct owns this note. A residual
    // conjunct, open guard, negative command or temporal nominal is not one.
    const timedDoseNote = measuredWording !== undefined && cursor < context.limit &&
      (isScheduleLead(context, cursor) || startsEventTimingPhrase(context, cursor));
    if ((selectedFraction || (unresolvedTail || timedDoseNote) && opaqueBody && !consumed.length) && !opaqueNegative && !disjunct &&
        !opaqueCoordinated && !owned && !selectedFrame && !bodyRelation && !hasStructuredInstruction &&
        instructions.length === 1 && instructions[0].attachment === "administration" &&
        !instructions[0].frames?.length) {
      if (consumed.length) administrationNote(head);
      else head.administrationNote = range;
      if (timedDoseNote && measuredWording !== undefined) {
        head.measuredNoteOwner = { start: context.tokens[measuredWording].sourceStart, end: context.tokens[bodyStart - 1].sourceEnd };
        for (const arg of actionArgumentsAt(context, head.measuredNoteOwner.start)) {
          if (arg.role !== AdviceArgumentRole.Amount) continue;
          const frame = soleActionArgumentOwner(context, arg);
          const object = frame && measuredWordingObject(frame, arg, instructions[0], head.measuredNoteOwner, (a, b) => context.state.input.slice(a, b));
          if (!frame || !object || selectedActionDoseArgument(frame) !== arg) continue;
          const selected = selectActionArguments(frame, [object]);
          const withholding = selectedWithholdingDaughter(context, selected, true);
          if (!withholding?.requiresNegation || withholding.target.dose !== arg.quantity) continue;
          let targets = measuredWordingTargets.get(instructions[0]);
          if (!targets) measuredWordingTargets.set(instructions[0], targets = new WeakMap());
          targets.set(selectedActionOrigin(frame), { amount: arg, withholding });
        }
        context.clinicalCache.hasMeasuredWording = true;
      }
    }
    // A separately licensed modal head has the same actual tail valence as
    // the procedural head. Preserve both lexical alternatives and close the
    // opaque daughter through the existing coordinator construction.
    const coordinated = opaqueCoordinationTail(context, head);
    const readings = coordinated ? [head, coordinated] : [head];
    if (opaqueNominalEnd !== undefined && !hasStructuredInstruction) {
      const tokens = bodyTokens.concat(context.tokens.slice(cursor, opaqueNominalEnd));
      const nominal = opaqueSourceInstruction(context, tokens, consumed);
      if (head.administrationNote) {
        nominal.administrationNote = rangeFromTokens(tokens)!;
        nominal.measuredNoteOwner = head.measuredNoteOwner;
      }
      readings.push(nominal);
    }
    return readings;
}

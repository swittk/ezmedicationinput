import { registeredNominalLabel } from "../../locale-realization";
import { EventTiming } from "../../types";
import { parseClockAt } from "../lexical-classes";
import { quantityTokenAvailable } from "../quantity-lexicon";
import { qualifiedNeedAt, timedPurposeEnd } from "./prn-rules";
import { bareSiteHasSign, siteModifierHasSign, siteRelativeHasSign } from "./site-rules";
import { isAccompanimentClauseBoundary, isExplicitPrnClauseLead, isNegatedEventListSeparator } from "../../event-timing-expression";
import { actionMatchAt, frameActionDefinition, isSupplementalHydrationInstruction, isMedicationAdministrationAdvice, realizeInstructionAction } from "../../instruction-graph";
import { parseInstructionActions } from "../../instruction-action-parser";
import { registeredInstructionActionLocaleAdapters } from "../../instruction-action-locale-adapter";
import { clinicalQuantityAt } from "./clinical-quantity-rules";
import { EVENT_TIMING_TOKENS } from "../../maps";
import { parseAdditionalInstructions, resolveRegisteredAdditionalInstruction, realizeAdviceFramesText, composedCodedAdviceActions, resolveCompoundAdviceNominalAt } from "../../advice";
import { resolveBodySiteLexeme } from "../../body-site-grammar";
import { resolveMedicationInstructionAction } from "../../instruction-action-terminology";
import { prnAt } from "./prn-rules";
import { startingDosePhraseAt, medicationInstructionConceptCodings, medicationInstructionConceptSpanLimit, resolveMedicationInstructionConcept } from "../../instruction-concept-terminology";
import {
  getAdviceRelationRealizations,
  resolveActionRelationSurface,
  resolveAdviceRelationSurface,
  relationHasGrammarFeature,
  localizeAdviceRelation,
  relationHasSemanticClass
} from "../../relation-terminology";
import { composeLocalizedRecords } from "../../localization";
import { inferMedicationLocale, withMedicationSourceI18n } from "../../locale-detection";
import { getMedicationLexerLocalePack } from "../../lexer/locale";
import { sourceTextCoversFrameMeaning } from "../../instruction-graph-ownership";
import { joinLocalizedTokens } from "../../locale-realization";
import { translateFindingPredicate } from "../../condition-predicate";
import { getProceduralActionProgram, selectedPreparationAmount, isPreparedMedicationUse, preparedUseOwnsActivity, getProceduralFrames, sourceRangeAttachmentClass, followingProcedureOwnsTemporalAdjunct, actionArgumentSpan, actionEventRelationAt, isConditionalAdviceFrame, localAdministrationDurationSpan, proceduralInstructionProgram } from "../procedural-context";
import { LexKind } from "../../lexer/token-types";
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
  RouteCode,
  CanonicalAdditionalInstructionExpr,
  FhirPeriodUnit
} from "../../types";
import { mapIntervalUnit } from "../timing-lexicon";
import { TIMING_CODE_DAILY_FREQUENCIES, timingCodeMeaning, timingCodingFromSig } from "../../timing-summary";
import {
  ACTION_COORDINATION_CONNECTORS,
  ACTION_COORDINATION_CONNECTOR_I18N,
  coordinationConnectorKind,
  ACTION_SEQUENCE_MARKERS, AS_NEEDED_LEAD_PHRASES,
  ACTION_DISCOURSE_CONNECTORS,
  MAXIMUM_COUNT_LEAD_FIRST_TOKENS,
  INFUSION_DURATION_LEADS,
  ACTIVITY_DAY_ADJUNCTS,
  DOSE_NUMBER_WORDS,
  EVENT_ARTICLE_TOKENS, EVENT_DISTRIBUTIVE_DETERMINERS,
  EVENT_PREPOSITIONS,
  EVERY_INTERVAL_TOKENS_DATA,
  FREE_TEXT_DIRECTIVE_STARTS,
  CAUTION_LEADS, CAUTION_WORDING, STORAGE_LEADS, TIMING_COMMENT_HEADS,
  CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS,
  PRODUCT_METHOD_REALIZATIONS,
  TIMED_COUNSEL_OBJECTS,
  COUNT_CONNECTOR_WORDS_DATA,
  INSTRUCTION_DURATION_UNITS,
  INSTRUCTION_LEADING_SEPARATORS,
  INSTRUCTION_NOMINAL_ARTICLES,
  INSTRUCTION_START_WORDS,
  LIST_SEPARATORS,
  MEAL_RELATION_BY_TOKEN,
  RELATIVE_TIME_END_LEADS,
  SITE_ANCHORS,
  SITE_TRAILING_INSTRUCTION_WORDS,
  WORKFLOW_ACTION_RELATION_LEADS,
  WORKFLOW_CONTINUATION_LICENSES,
  WORKFLOW_NOUNS,
  WORKFLOW_EVENT_PHASE_VERBS,
  WORKFLOW_START_WORDS
} from "../lexical-classes";
import { isMedicationAdministrationMethod } from "../method-lexicon";
import {
  HpsgClauseContext,
  activityConceptAt,
  activityEventNominalAt,
  administrationWindowTemplateAt,
  maximumCountLeadAt,
  medicationAmountAt,
  medicationGuardForContext,
  hasPrecedingMedicationAmount,
  sourceRangeOverlapsContextDate,
  joinTokenText,
  isPunctuation,
  lexicalRule,
  normalizeTokenLower,
  rangeFromTokens,
  tokensAvailable
} from "../rule-context";
import { HpsgLexicalRule, type HpsgSign, lexicalSign } from "../signature";
import { combineSignFeatureStructures } from "../feature-structure";
import { cadenceNominalEnd, durationNominalAt, finiteTreatmentPauseAt, isScheduleLead, qualifiedEventAdviceAt, eventOffsetQuantityAt, openEndedScheduleRule, countAndDurationRule, eventTimingPhraseRule, timingLexicalRule, cadenceFirstFrequencyRule, countFrequencyRule, separatedIntervalRule, compactIntervalRule } from "./timing-rules";
import { explicitDoseLexicalEnd, productLexicalRule, routeLexicalRule } from "./core-rules";

const PRODUCT_COMPLEMENT_RULE = productLexicalRule(true);
const ROUTE_COMPLEMENT_RULE = routeLexicalRule();
const SCHEDULE_COMPLEMENT_RULES = [countAndDurationRule(), compactIntervalRule()];
const COURSE_END_COMPLEMENT_RULE = openEndedScheduleRule();
const EVENT_COMPLEMENT_RULE = eventTimingPhraseRule();
const CADENCE_COMPLEMENT_RULES = [
  timingLexicalRule(), cadenceFirstFrequencyRule(), countFrequencyRule(),
  separatedIntervalRule(), compactIntervalRule()
];

const INSTRUCTION_PREDICATES = ["take", "apply", "use"] as const;
function startsEventTimingPhrase(context: HpsgClauseContext, index: number): boolean {
  const lead = context.tokens[index];
  if (!lead || !EVENT_PREPOSITIONS.has(normalizeTokenLower(lead))) return false;
  const second = context.tokens[index + 1];
  const secondLower = second ? normalizeTokenLower(second) : "";
  if (EVENT_TIMING_TOKENS[secondLower]) return true;
  if (!EVENT_ARTICLE_TOKENS.has(secondLower) &&
      !(EVENT_DISTRIBUTIVE_DETERMINERS.has(secondLower) && MEAL_RELATION_BY_TOKEN.has(normalizeTokenLower(lead)))) return false;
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
  // Registered quantity connectors retain the following medication amount
  // as a typed daughter; they do not turn it into unstructured advice.
  let amountStart = start;
  while (amountStart < context.limit) {
    const token = context.tokens[amountStart];
    if (!token || context.state.consumed.has(token.index) ||
        !COUNT_CONNECTOR_WORDS_DATA.has(normalizeTokenLower(token))) break;
    amountStart++;
  }
  const amountToken = context.tokens[amountStart];
  if (amountStart > start && amountStart < context.limit && amountToken &&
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

export function isProceduralInstructionFrame(context: HpsgClauseContext, frame: AdviceFrame): boolean {
  const definition = frameActionDefinition(frame, context.options);
  const scopedDirective = isPreparedMedicationUse(context, frame, getProceduralActionProgram(context)) || frame.polarity === AdvicePolarity.Negate ||
    isConditionalAdviceFrame(context, frame) || definition?.safetyScopeTarget === true ||
    (definition?.procedural || frame.predicate.lemma === "drink") &&
      sourceRangeAttachmentClass(context, frame.span.start, frame.span.end) === "procedure";
  return !(
    (!definition?.procedural && !scopedDirective) ||
    (definition?.primaryAdministrationHead && !scopedDirective) ||
    (WORKFLOW_START_WORDS.has(frame.predicate.lemma) && !scopedDirective)
  );
}

function proceduralFrames(context: HpsgClauseContext): AdviceFrame[] {
  // Argument coordination belongs to the selected procedural head. Unknown
  // nominal members remain editable in that typed argument slot.
  return getProceduralFrames(context).filter((frame) =>
    isProceduralInstructionFrame(context, frame)
  );
}

function frameTokens(context: HpsgClauseContext, frame: AdviceFrame): Token[] {
  return context.tokens.filter((token) =>
    token.sourceStart >= frame.span.start && token.sourceEnd <= frame.span.end
  );
}

function frameDose(
  context: HpsgClauseContext,
  frame: AdviceFrame
): AdviceArgument["quantity"] {
  // A prohibited amount selects the negative action's target; it is not a
  // positive administration head competing with coordinated prohibitions.
  if (frame.polarity === AdvicePolarity.Negate) return undefined;
  const definition = frameActionDefinition(frame, context.options);
  if (isSupplementalHydrationInstruction(frame, true) &&
      sourceRangeAttachmentClass(context, frame.span.start, frame.span.end) === "procedure") return undefined;
  const amount = definition?.definesDose
    ? frame.args.find((arg) => arg.role === AdviceArgumentRole.Amount && arg.quantity)
    : selectedPreparationAmount(context, frame, getProceduralActionProgram(context));
  if (!amount?.quantity) return undefined;
  return {
    value: amount.quantity.value,
    range: amount.quantity.range ? { ...amount.quantity.range } : undefined,
    unit: amount.quantity.unit,
    ...(amount.quantity.comparator ? { comparator: amount.quantity.comparator } : {})
  };
}

export function proceduralActionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.patientInstruction.procedure", (context, start) => {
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
    const signs = [];
    const program = getProceduralActionProgram(context);
    const opaque = program.opaqueSpans?.find(span => span.start === startToken.sourceStart);
    if (opaque) {
      const tokens = context.tokens.filter(token =>
        opaque.start <= token.sourceStart && token.sourceEnd <= opaque.end);
      if (tokens.some(token => context.state.consumed.has(token.index))) return [];
      const registered = resolveRegisteredAdditionalInstruction(
        opaque.text, opaque, actionMatchAt(context.tokens, frameStart, context.options)?.definition);
      return [lexicalSign({
        type: "instruction-sign", rule: "hpsg.lex.patientInstruction.procedure",
        lexicalCategory: "instruction",
        tokens: frameStart > start ? [...context.tokens.slice(start, frameStart), ...tokens] : tokens,
        synsem: {
          head: {}, valence: { instructions: [registered ? {
            ...registered,
            evidence: [{ rule: "hpsg.lex.patientInstruction.procedure", lexicalCategory: "instruction",
              spans: [{ ...opaque }] }]
          } : { text: opaque.text, frames: [] }] },
          cont: { clauseKind: "administration" }
        },
        score: 18 + tokens.length
      })];
    }
    const selectedFrames = program.frames;
    for (let frameIndex = 0; frameIndex < selectedFrames.length; frameIndex++) {
      const frame = selectedFrames[frameIndex];
      if (frame.span.start !== startToken.sourceStart || !isProceduralInstructionFrame(context, frame)) continue;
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
      const directiveRange = { start: frame.span.start, end: directiveFrames[directiveFrames.length - 1].span.end };
      let tokens = directiveFrames.length === 1 ? frameTokens(context, frame)
        : context.tokens.filter(token => directiveRange.start <= token.sourceStart && token.sourceEnd <= directiveRange.end);
      if (!tokens.length || tokens.some((token) => context.state.consumed.has(token.index))) continue;
      if (frameStart > start) tokens = [...context.tokens.slice(start, frameStart), ...tokens];
      const interleavedCadence = program.interleavedCadences?.get(frame);
      if (interleavedCadence) tokens = tokens.filter(token =>
        (token.sourceEnd <= interleavedCadence.start || token.sourceStart >= interleavedCadence.end) &&
        (!interleavedCadence.meal || token.sourceEnd <= interleavedCadence.meal.start ||
          token.sourceStart >= interleavedCadence.meal.end));
      const preparedUse = isPreparedMedicationUse(context, frame, program);
      if (preparedUse) {
        const head = actionMatchAt(context.tokens, frameStart, context.options);
        const cadenceStart = frameStart + (head?.length ?? 0);
        const cadenceEnd = head ? cadenceNominalEnd(context, cadenceStart) : undefined;
        if (cadenceEnd !== undefined && frame.args.some(arg =>
            arg.span?.start === context.tokens[cadenceEnd]?.sourceStart)) {
          const first = context.tokens[cadenceStart].sourceStart;
          const last = context.tokens[cadenceEnd - 1].sourceEnd;
          // The complete frame keeps its source and local Time. Its lexical
          // consumption leaves the independent recurrence to the same HPSG
          // cadence production and existing semantic-cover composition.
          tokens = tokens.filter(token => token.sourceEnd <= first || token.sourceStart >= last);
        }
      }
      // Keep a selected course or preparation Time as an ordinary event/clock daughter.
      // The instruction retains its complete authored frame/text, while its
      // head tokens no longer hide the independently scoped temporal sign.
      if (frame.predicate.semanticClass === "course" || frame.predicate.semanticClass === "prepare" ||
          preparedUse) for (const argument of frame.args) {
        if ((argument.role !== AdviceArgumentRole.Time &&
            !(preparedUse && argument.role === AdviceArgumentRole.Activity)) || !argument.span || !argument.relation) continue;
        const nominalStart = tokens.findIndex(token => token.sourceStart === argument.span!.start);
        const relation = tokens[nominalStart - 1];
        if (relation && resolveActionRelationSurface(normalizeTokenLower(relation)) === argument.relation &&
            sourceRangeAttachmentClass(context, relation.sourceStart, argument.span.end) === "administration") {
          let temporalStart = nominalStart - 1;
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
          tokens = tokens.slice(0, temporalStart);
          break;
        }
      }
      const text = context.state.input.slice(directiveRange.start, directiveRange.end).trim();
      if (!text) continue;
      const directiveInstructions = frame.polarity === AdvicePolarity.Negate
        ? parseInstructionCandidates(text, directiveRange)
        : frame.modality ? [{ text, frames: directiveFrames }] : [];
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
        if (!instruction.coding?.code) {
          const initial = instruction.text?.charAt(0) ?? text.charAt(0);
          const sourceI18n = frame.modality && directiveFrames.length === 1 &&
            frame.polaritySource !== "shared" && sourceTextCoversFrameMeaning(frame)
            ? withMedicationSourceI18n(text, undefined) : undefined;
          // A complete source label selected by its language provider keeps
          // that wording. Generated modal normalization still owns default
          // labels and frames whose source omits inherited meaning.
          if (sourceI18n) {
            instruction.text = text;
            instruction.i18n = { ...sourceI18n, ...instruction.i18n };
          } else instruction.text = frame.modality && directiveFrames.length === 1 ? realizeInstructionAction(frame, "en")
            : initial.toLowerCase() === text.charAt(0).toLowerCase()
              ? initial + text.slice(1) : text;
        }
      }
      if (hasPartialCodedDirective) for (const sibling of directiveFrames) {
        if (directiveInstructions.some(instruction => instruction.frames && instruction.frames.indexOf(sibling) >= 0)) continue;
        directiveInstructions.push({ text: realizeInstructionAction(sibling, "en"), frames: [sibling] });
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
        synsem: {
          head: { dose: frameDose(context, frame) },
          valence: frame.polarity === AdvicePolarity.Negate || directiveInstructions.length
            ? { instructions: directiveInstructions.length ? directiveInstructions : [{ text, frames: directiveFrames }] }
            : { patientInstruction: { text } },
          cont: { clauseKind: "administration" }
        },
        score: 18 + tokens.length + frame.args.length * 2
      });
      const pause = finiteTreatmentPauseAt(context, frame, frameStart);
      if (pause) {
        const headTokens = pause.headTokens;
        const head = lexicalSign({
          type: "instruction-sign", rule: "hpsg.lex.instruction.withholdingHead", tokens: headTokens,
          synsem: { head: {}, valence: { patientInstruction: {
            text: context.state.input.slice(headTokens[0].sourceStart, headTokens[headTokens.length - 1].sourceEnd)
          } }, cont: { clauseKind: "administration" } }
        });
        const synsem = { ...sign.synsem, cont: { ...sign.synsem.cont, clinicalAdjunct: {
          treatmentPause: pause.pause, localRanges: [pause.pause.range],
          evidence: [{ rule: "hpsg.cx.treatmentPause", kind: "treatment-pause" as const, ranges: [pause.pause.range] }]
        } } };
        const left = pause.headSide === "left" ? head : pause.duration;
        const right = pause.headSide === "left" ? pause.duration : head;
        const fs = combineSignFeatureStructures(left.fs, right.fs, "head-complement-phrase", pause.headSide, synsem);
        if (fs) sign = { ...sign, type: "head-complement-phrase", synsem, fs,
          construction: { kind: "head-complement", operation: "scope", headSide: pause.headSide,
            leftType: left.type, rightType: right.type },
          evidence: [...sign.evidence, { rule: "hpsg.cx.treatmentPause", tokenIndices: tokens.map(token => token.index) }]
        };
      }
      signs.push(sign);
    }
    return signs;
  });
}

/** The completed cover distinguishes a prohibition's own trailing cadence
 * from one that can still attach to a medication in the same clause. */
export function standaloneProhibitionCadence(context: HpsgClauseContext, sign: HpsgSign): HpsgSign {
  const { head, valence, cont } = sign.synsem;
  const schedule = head.schedule;
  if (!schedule?.timingCode || valence.instructions?.length !== 1 ||
      head.method || head.route || head.dose || valence.site || valence.prn || valence.patientInstruction ||
      context.inheritedAdministration || context.inheritedSite || cont.regimenAdjustment ||
      cont.condition || cont.guard || cont.clinicalAdjunct || cont.scopedAdministrations?.length ||
      cont.coordinationMarker || sign.synsem.nonlocal?.scopeRequirements?.length) return sign;
  const row = valence.instructions[0], frame = row.frames?.[0];
  if (!frame || row.frames?.length !== 1 || row.unresolvedMaximum || row.i18n ||
      frame.polarity !== AdvicePolarity.Negate || frame.polaritySource || frame.modality ||
      frame.args.length || frame.relation || schedule.attachmentClass === "procedure" ||
      schedule.period !== 1 || schedule.periodUnit !== FhirPeriodUnit.Day ||
      schedule.frequency === undefined || !Number.isInteger(schedule.frequency)) return sign;
  const program = getProceduralActionProgram(context);
  if (program.frames.length !== 1 || program.frames[0] !== frame || program.opaqueSpans?.length) return sign;
  const coding = timingCodingFromSig(schedule.timingCode);
  if (!coding || timingCodeMeaning(coding) !== coding.code ||
      TIMING_CODE_DAILY_FREQUENCIES[coding.code] !== schedule.frequency) return sign;

  // Only the exact daily count and its optional measured duration may
  // change attachment. No clocks, separate caps, ranges or inferred fields.
  for (const field of Object.keys(schedule) as (keyof typeof schedule)[]) {
    if (schedule[field] !== undefined && field !== "attachmentClass" && field !== "sourceRanges" &&
        field !== "timingCode" && field !== "frequency" && field !== "period" && field !== "periodUnit" &&
        field !== "duration" && field !== "durationUnit") return sign;
  }
  const daughters = sign.evidence.filter(e => e.scheduleFields?.length);
  const cadence = daughters.find(e => e.scheduleFields!.indexOf("frequency") >= 0);
  const duration = daughters.find(e => e.scheduleFields!.indexOf("duration") >= 0);
  if (!cadence || cadence.scheduleDefault || cadence.scheduleFields!.length !== 4 ||
      cadence.scheduleFields!.indexOf("timingCode") < 0 || cadence.scheduleFields!.indexOf("period") < 0 ||
      cadence.scheduleFields!.indexOf("periodUnit") < 0 || daughters.length !== (duration ? 2 : 1) ||
      duration && (duration.scheduleFields!.length !== 2 || duration.scheduleFields!.indexOf("durationUnit") < 0) ||
      !duration && (schedule.duration !== undefined || schedule.durationUnit)) return sign;

  // Both language orders already have selected lexical token indices.
  // Require the original directive and its daughters to exhaust the input
  // without crossing a separator or a separate instruction.
  const { tokens, state: { input } } = context;
  if (input.slice(0, frame.span.start).trim() || input.slice(frame.span.start, frame.span.end) !== frame.sourceText)
    return sign;
  const args: AdviceArgument[] = [];
  let end = frame.span.end;
  for (const daughter of [cadence, duration]) {
    if (!daughter) continue;
    const indices = daughter.tokenIndices;
    const first = tokens[indices[0]], last = tokens[indices[indices.length - 1]];
    if (!first || !last || indices.some((id, i) => id !== first.index + i || tokens[id]?.index !== id) ||
        first.sourceStart < end || input.slice(end, first.sourceStart).trim()) return sign;
    const span = { start: first.sourceStart, end: last.sourceEnd };
    const text = input.slice(span.start, span.end);
    if (daughter === cadence) args.push({ role: AdviceArgumentRole.Time, text, span, coding });
    else {
      if (!schedule.duration || schedule.duration <= 0 || !Number.isFinite(schedule.duration) || !schedule.durationUnit ||
          resolveActionRelationSurface(normalizeTokenLower(first), ["temporal"]) !== AdviceRelation.For) return sign;
      args.push({ role: AdviceArgumentRole.Duration, text, span, relation: AdviceRelation.For,
        quantity: { value: schedule.duration, unit: schedule.durationUnit } });
    }
    end = span.end;
  }
  if (!isPunctuation(input.slice(end).trim())) return sign;
  const span = { start: frame.span.start, end }, text = input.slice(span.start, end);
  const selected = { ...frame, args, span, sourceText: text };
  const instruction = { ...row, text, frames: [selected], evidence: [...row.evidence ?? [], {
    rule: "hpsg.cx.prohibited-action-time", lexicalCategory: "instruction" as const, spans: [{ ...span, text }]
  }] };
  // Feature presence and the lexical daughters are unchanged. Use the same
  // procedure attachment as other selected temporal complements.
  return { ...sign, synsem: { ...sign.synsem,
    head: { ...head, schedule: { ...schedule, attachmentClass: "procedure" } },
    valence: { ...valence, instructions: [instruction] }
  } };
}

function semanticActivityWindowStartsAt(context: HpsgClauseContext, start: number): boolean {
  return Boolean(administrationWindowTemplateAt(context, start, "activity") ??
    registeredActivityTimingAt(context, start));
}

export function workflowLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.patientInstruction.workflow", (context, start) => {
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
      return [];
    }
    const firstLower = normalizeTokenLower(first);
    if (actionEventRelationAt(context, cursor)) return [];
    if (sourceRangeOverlapsContextDate(context, first.sourceStart, first.sourceEnd)) return [];
    if (semanticActivityWindowStartsAt(context, cursor)) return [];
    if (siteModifierHasSign(context, cursor)) return [];
    const frames = getProceduralFrames(context);
    const firstFrame = frames.find((frame) =>
      frame.span.start <= first.sourceStart && first.sourceEnd <= frame.span.end
    );
    const firstDefinition = firstFrame
      ? frameActionDefinition(firstFrame, context.options)
      : undefined;
    const structurallyHeadedProcedure = Boolean(
      firstFrame &&
      firstDefinition?.procedural &&
      firstFrame.args.some((arg) => arg.role === AdviceArgumentRole.Site) &&
      sourceRangeAttachmentClass(context, first.sourceStart, first.sourceEnd) === "administration"
    );
    if (structurallyHeadedProcedure) return [];
    const qualifiedChoice = qualifiedEventAdviceAt(context, cursor);
    if (qualifiedChoice?.alternative && qualifiedChoice.start !== cursor) return [];
    const qualifiedBody = qualifiedChoice && (qualifiedChoice.alternative ||
      qualifiedChoice.start === cursor && EVERY_INTERVAL_TOKENS_DATA.has(firstLower))
      ? qualifiedChoice : undefined;
    if (!WORKFLOW_START_WORDS.has(firstLower) && !qualifiedBody) {
      return [];
    }
    const second = context.tokens[cursor + 1];
    const secondLower = second ? normalizeTokenLower(second) : "";
    if (firstLower === MEAL_RELATION_BY_TOKEN.get("with") && !qualifiedChoice?.alternative &&
        !WORKFLOW_CONTINUATION_LICENSES.has(`${firstLower} ${secondLower}`)) {
      return [];
    }
    if (isScheduleLead(context, cursor) && !qualifiedBody) {
      return [];
    }

    const bodyStart = cursor;
    const bodyLimit = qualifiedBody ? qualifiedBody.end : context.limit;
    const bodyTokens: Token[] = [];
    for (; cursor < bodyLimit; cursor += 1) {
      const token = context.tokens[cursor];
      if (!token || context.state.consumed.has(token.index)) {
        break;
      }
      // The selected qualified adjunct owns its whole nominal and governor.
      // Internal event or accompaniment words cannot split that selected body.
      if (qualifiedBody) { bodyTokens.push(token); continue; }
      const lower = normalizeTokenLower(token);
      const previousLower = bodyTokens.length ? normalizeTokenLower(bodyTokens[bodyTokens.length - 1]) : "";
      const nextLower = context.tokens[cursor + 1] ? normalizeTokenLower(context.tokens[cursor + 1]) : "";
      const actionDefinition = resolveMedicationInstructionAction(lower, context.options);
      // The selected measured procedure owns its head and amount. End the
      // current workflow fragment before its head so both remain together.
      if (bodyTokens.length && actionDefinition?.procedural && actionDefinition.definesDose &&
          frames.some(frame => frame.span.start === token.sourceStart &&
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
      return [];
    }
    const qualified = qualifiedEventAdviceAt(context, cursor - 1);
    const qualifiedNominal = qualified?.start === bodyStart;
    const selectedNominal = qualifiedNominal && qualified.frame &&
      qualified.frame.span.start < context.tokens[bodyStart].sourceStart ? qualified.frame : undefined;
    const range = rangeFromTokens(bodyTokens);
    const text = range
      ? context.state.input.slice(range.start, range.end).trim()
      : joinTokenText(bodyTokens);
    if (!text) {
      return [];
    }
    const providerNominal = qualifiedNominal && range && context.options?.instructionConceptMap
      ? parseTypedConceptInstruction(text, range, "take", context, bodyStart + 1) : undefined;
    const sign = lexicalSign({
      type: "instruction-sign",
      rule: qualifiedNominal ? "hpsg.lex.instruction.qualifiedNominal" : "hpsg.lex.patientInstruction.workflow",
      lexicalCategory: qualifiedNominal ? "instruction" : "workflow",
      tokens: [...consumed, ...bodyTokens],
      synsem: {
        head: {},
        // Retain the selected primary occurrence, including its exact nominal,
        // instead of reconstructing an independent default Take instruction.
        valence: qualifiedBody
          ? { instructions: [qualifiedBody.registeredInstruction ?? { text }] } : selectedNominal ? { instructions: [{
          text: realizeInstructionAction(selectedNominal, "en") || selectedNominal.sourceText,
          frames: [selectedNominal],
          evidence: [{ rule: "hpsg.lex.instruction.qualifiedNominal", lexicalCategory: "instruction",
            spans: [{ ...selectedNominal.span, text: selectedNominal.sourceText }] }]
        }] } : qualifiedNominal && range
          ? { instructions: providerNominal ? [providerNominal] : parseInstructionCandidates(text, range, unsaidAdviceVerb(context, bodyStart)) }
          : { patientInstruction: { text } },
        cont: { clauseKind: "administration" }
      },
      score: 12 + bodyTokens.length
    });
    // The selected workflow consumes its leading list separators as structure,
    // not opaque instruction content. Retain that existing local ownership.
    if (consumed.length) sign.evidence.push({
      rule: "hpsg.lex.patientInstruction.workflow",
      lexicalCategory: "connector",
      tokenIndices: consumed.map(token => token.index)
    });
    return [sign];
  });
}

function isInstructionSeparator(context: HpsgClauseContext, index: number): boolean {
  const token = context.tokens[index];
  return Boolean(token && INSTRUCTION_LEADING_SEPARATORS.has(token.original.trim().toLowerCase()) &&
    !isNegatedEventListSeparator(context.tokens, index, context.state.consumed, context.options, context.state.input));
}

const NEGATED_TIMING_LEADS: ReadonlySet<string> = new Set(["not", "ไม่ใช่"]);
const NEGATED_TIMING_RULES = [eventTimingPhraseRule(), timingLexicalRule()];

/** An unknown opening word, or an activity such as exercise, in its own sentence
 * with no dose, method, form or product to administer. A remark such as
 * "Preferably at bedtime" still times the medicine. After a comma, only a visit
 * due "in 2 weeks" proves that the words are about something else. */
function isUnrelatedSentence(context: HpsgClauseContext, start: number, comma = false): boolean {
  const head = context.tokens[start], lower = head ? normalizeTokenLower(head) : "";
  if (!head || head.kind !== LexKind.Word || head.annotations || TIMING_COMMENT_HEADS.has(lower) || /ly$|\d/u.test(lower) ||
      resolveActionRelationSurface(lower) || ACTION_DISCOURSE_CONNECTORS.has(lower.replace(/:$/u, "")) ||
      // A limit ("maximum 8 tablets in 24 hours") belongs to the medicine.
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower) || maximumCountLeadAt(context, start) ||
      FREE_TEXT_DIRECTIVE_STARTS.has(lower) || INSTRUCTION_START_WORDS.has(lower) ||
      isExplicitPrnClauseLead(context.tokens, start, context.state.consumed) || normalizeUnit(lower, context.options) ||
      resolveMedicationInstructionAction(lower, context.options) ||
      getProceduralFrames(context).some(frame => frame.span.start === head.sourceStart)) return false;
  // The point in "tab." or "08:00 น." closes an abbreviation, not a sentence.
  const abbreviated = context.tokens[start - 1]?.original === "." ? context.tokens[start - 2] : undefined;
  if (abbreviated && abbreviated.sourceEnd === context.tokens[start - 1].sourceStart &&
      (abbreviated.original === "น" || normalizeUnit(normalizeTokenLower(abbreviated), context.options))) return false;
  const concept = resolveMedicationInstructionConcept(lower, context.options);
  if (concept ? concept.role !== AdviceArgumentRole.Activity : head.canonical && head.canonical !== head.lower) return false;
  let hasDose = false, due = false;
  for (let index = start; index < context.limit; index++) {
    const token = context.tokens[index];
    if (!token || context.state.consumed.has(token.index)) return false;
    if (index > start && isInstructionSeparator(context, index)) {
      // "Amid dizziness, skip this dose": the opening words qualify that action.
      const next = token.original === "," ? context.tokens[index + 1] : undefined;
      if (next && resolveMedicationInstructionAction(normalizeTokenLower(next), context.options)) return false;
      break;
    }
    if (isMedicationAdministrationMethod(normalizeTokenLower(token), context.options)) return false;
    hasDose ||= explicitDoseLexicalEnd(context.tokens, index, context.options, context.limit) !== undefined;
    due ||= index > start && resolveActionRelationSurface(normalizeTokenLower(token)) === AdviceRelation.In &&
      Boolean(durationNominalAt(context.tokens, index + 1, context.limit));
  }
  // A new medicine name followed by its own quantified dose is not
  // an ellipsis for the previous medication. Keep its complete sentence.
  return due || !comma && (!hasDose || explicitDoseLexicalEnd(context.tokens, start + 1,
    context.options, context.limit) !== undefined);
}

/** "..., not at bedtime" or "not with food": a time at which the medicine is not
 * taken. Read on its own, the event after NOT would become another dose. */
function negatedTimingAt(context: HpsgClauseContext, start: number): { lead: number; end: number } | undefined {
  let lead = start;
  while (lead < context.limit && isInstructionSeparator(context, lead)) lead++;
  if (ACTION_DISCOURSE_CONNECTORS.has(normalizeTokenLower(context.tokens[lead] ?? context.tokens[start]))) lead++;
  const negation = context.tokens[lead];
  if (!negation || lead + 1 >= context.limit || !NEGATED_TIMING_LEADS.has(negation.original.toLowerCase()) ||
      context.state.consumed.has(negation.index)) return undefined;
  // A directive ("do not ...", "if not ...") already governs its own negation.
  const governor = lead === start ? context.tokens[start - 1] : undefined;
  if (governor && (FREE_TEXT_DIRECTIVE_STARTS.has(normalizeTokenLower(governor)) ||
      resolveActionRelationSurface(normalizeTokenLower(governor)))) return undefined;
  const eventEnd = (index: number): number => NEGATED_TIMING_RULES.reduce((end, rule) =>
    rule.match(context, index).reduce((longest, sign) => {
      const schedule = sign.synsem.head.schedule;
      return schedule && (schedule.when?.length || schedule.timeOfDay?.length || schedule.dayOfWeek?.length) &&
        schedule.frequency === undefined ? Math.max(longest, index + sign.tokens.length) : longest;
    }, end), -1);
  let end = eventEnd(lead + 1);
  if (end < 0) return undefined;
  while (end + 1 < context.limit && coordinationConnectorKind(normalizeTokenLower(context.tokens[end])) !== "unknown") {
    const next = eventEnd(end + 1);
    if (next < 0) break;
    end = next;
  }
  return { lead, end };
}

export function negatedTimingRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction.negatedTiming", (context, start) => {
    const negated = negatedTimingAt(context, start);
    if (!negated) return [];
    const tokens = context.tokens.slice(start, negated.end);
    const body = rangeFromTokens(context.tokens.slice(negated.lead + 1, negated.end))!;
    // Complete the ellipsis with the verb the order already uses.
    const verb = context.tokens.slice(0, start).filter(token =>
      isMedicationAdministrationMethod(normalizeTokenLower(token), context.options)).pop();
    const phrase = context.state.input.slice(body.start, body.end);
    const thai = /[\u0E00-\u0E7F]/u.test(context.tokens[negated.lead].original);
    const text = thai ? `ห้าม${verb?.original ?? "ใช้ยา"}${phrase}`
      : `Do not ${verb ? verb.original.toLowerCase() : "take"} ${phrase}`;
    const frames = parseInstructionActions(text, 0, context.options);
    const i18n: Record<string, string> = {};
    if (frames.length === 1) for (const { locale } of registeredInstructionActionLocaleAdapters())
      i18n[locale] = realizeInstructionAction(frames[0], locale);
    return [lexicalSign({
      type: "instruction-sign",
      rule: "hpsg.lex.instruction.negatedTiming",
      lexicalCategory: "instruction",
      tokens,
      synsem: { head: {}, valence: { instructions: [{ text, i18n, evidence: [{ rule: "hpsg.lex.instruction.negatedTiming",
        lexicalCategory: "instruction", spans: [{ ...body, text: phrase }] }] }] }, cont: { clauseKind: "administration" } },
      score: 30 + tokens.length
    })];
  });
}

/** "2 capsules initially, then …" says which dose this is. It is neither a
 * reason to take the medicine nor a place to put it. */
export function startingDoseRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction.startingDose", (context, start) => {
    const word = (index: number) => index < context.limit ? context.tokens[index]?.original.toLowerCase() : undefined;
    const closes = (index: number) => word(index) === undefined || /^[,;.]$/u.test(word(index)!) ||
      ACTION_SEQUENCE_MARKERS.has(normalizeTokenLower(context.tokens[index]));
    const from = context.tokens[start].sourceStart;
    const phrase = startingDosePhraseAt(context.state.input, from);
    if (!phrase) return [];
    let end = start + 1;
    while (end < context.limit && context.tokens[end - 1].sourceEnd < phrase.end) end++;
    if (context.tokens[end - 1].sourceEnd !== phrase.end) return [];
    const fronted = start === 0 && word(end) !== undefined;
    if (!fronted && !closes(end)) return [];
    const tokens = tokensAvailable(context, start, end + (fronted && word(end) === "," ? 1 : 0) - start);
    if (!tokens) return [];
    const range = rangeFromTokens(context.tokens.slice(start, end))!;
    const coding = medicationInstructionConceptCodings(phrase.concept)[0];
    return [lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.instruction.startingDose", lexicalCategory: "instruction", tokens,
      synsem: { head: {}, valence: { instructions: [{ text: phrase.concept.display, i18n: { ...phrase.concept.i18n }, coding,
        evidence: [{ rule: "hpsg.lex.instruction.startingDose", lexicalCategory: "instruction",
          spans: [{ ...range, text: context.state.input.slice(range.start, range.end) }] }] }] },
        cont: { clauseKind: "administration" } },
      score: 40 + tokens.length
    })];
  });
}

/** A caution or storage sentence starting here, whose occasion ("when driving",
 * "with alcohol", "at night") belongs to the warning and not to the medicine. */
function cautionSentenceAt(context: HpsgClauseContext, start: number): { end: number; body?: number } | undefined {
  const word = (index: number) => context.tokens[index]?.original.toLowerCase();
  const gapBefore = (index: number) => context.state.input.slice(context.tokens[index - 1].sourceEnd, context.tokens[index].sourceStart);
  const leads = (parts: readonly string[]) => parts.every((part, index) => word(start + index) === part);
  const caution = CAUTION_LEADS.find(leads), lead = caution ?? (start ? undefined : STORAGE_LEADS.find(leads));
  // Thai needs no punctuation between two sentences.
  if (!lead || start && !isInstructionSeparator(context, start - 1) && !/[([-]/u.test(gapBefore(start)) &&
      !/[\u0E00-\u0E7F]/u.test(lead[0])) return undefined;
  let end = start + lead.length;
  for (; end < context.limit; end++) {
    const text = context.tokens[end].original, next = word(end + 1);
    if (/^[.;]$/u.test(text) || /[)\]]/u.test(gapBefore(end)) || text === "," && next && (FREE_TEXT_DIRECTIVE_STARTS.has(next) ||
        resolveMedicationInstructionAction(next, context.options))) break;
  }
  // A coded storage statement keeps its registered wording.
  if (!caution) {
    const range = rangeFromTokens(context.tokens.slice(start, end))!;
    if (parseInstructionCandidates(context.state.input.slice(range.start, range.end), range).some(item => item.coding?.code)) return undefined;
  }
  return { end, body: caution ? start + lead.length : undefined };
}

/** The caution in each other language, once its whole occasion is known there. */
function translatedCaution(context: HpsgClauseContext, body: number, end: number): Record<string, string> | undefined {
  const source = inferMedicationLocale(context.state.input.slice(context.tokens[body - 1].sourceStart, context.tokens[end - 1].sourceEnd), "en");
  const relation = body < end ? resolveActionRelationSurface(normalizeTokenLower(context.tokens[body])) : undefined;
  const occasion = body + 1 < end
    ? context.state.input.slice(context.tokens[body + 1].sourceStart, context.tokens[end - 1].sourceEnd) : "";
  if (relation === AdviceRelation.On && occasion) {
    const clock = parseClockAt(context.tokens, body + 1);
    if (clock && body + 1 + clock.tokens.length === end)
      return { th: CAUTION_WORDING.th + " เวลา " + clock.value.replace(/:00$/u, "") };
    const event = EVENT_TIMING_TOKENS[occasion.toLowerCase()];
    if (event === EventTiming.Night) return { th: CAUTION_WORDING.th + "ตอนกลางคืน" };
  }
  if (body < end && (!occasion || !relation || !relationHasGrammarFeature(relation, "conditionScope"))) return undefined;
  const i18n: Record<string, string> = {};
  for (const locale in CAUTION_WORDING) {
    if (locale === source) continue;
    const when = occasion && translateFindingPredicate(occasion, source, locale);
    if (occasion && !when) continue;
    i18n[locale] = joinLocalizedTokens(locale, [CAUTION_WORDING[locale],
      relation && localizeAdviceRelation(relation, locale, "conditional"), when || undefined]);
  }
  if (source !== "en" && i18n.en) i18n[source] = context.state.input.slice(
    context.tokens[body - 1].sourceStart, context.tokens[end - 1].sourceEnd);
  return i18n;
}

export function cautionRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction.caution", (context, start) => {
    let lead = start;
    while (lead < context.limit && isInstructionSeparator(context, lead)) lead++;
    const caution = cautionSentenceAt(context, lead);
    if (!caution) return [];
    const end = caution.end;
    const range = rangeFromTokens(context.tokens.slice(lead, end))!;
    const source = context.state.input.slice(range.start, range.end);
    const en = registeredNominalLabel(source, "en"), th = registeredNominalLabel(source, "th");
    // Only an action that covers the whole sentence can stand for it.
    const frames = parseInstructionActions(source, range.start, context.options).filter(frame =>
      frame.span.start === range.start && frame.span.end === range.end);
    return [lexicalSign({
      type: "instruction-sign", rule: "hpsg.lex.instruction.caution", lexicalCategory: "instruction",
      tokens: context.tokens.slice(start, end),
      synsem: { head: {}, valence: { instructions: [{ text: source.charAt(0).toUpperCase() + source.slice(1), ...(frames.length === 1 ? { frames } : {}),
          i18n: en && th ? { en, th } : caution.body === undefined ? undefined : translatedCaution(context, caution.body, end), evidence: [{ rule: "hpsg.lex.instruction.caution",
            lexicalCategory: "instruction", spans: [{ ...range, text: source }] }] }] },
        cont: { clauseKind: "administration" } },
      score: 30 + end - start
    })];
  });
}

/** Every token of the separate unrelated sentences in this clause. No dosing rule
 * starts inside them; the instruction rule keeps each one whole at its separator. */
export function unrelatedSentenceTokens(context: HpsgClauseContext): Set<number> | undefined {
  let owned: Set<number> | undefined;
  for (let index = 0; index < context.limit; index++) {
    const caution = cautionSentenceAt(context, index)?.end;
    if (caution !== undefined) {
      if (index && isInstructionSeparator(context, index - 1)) (owned ??= new Set()).add(index);
      for (; index < caution - 1; index++) (owned ??= new Set()).add(index + 1);
      continue;
    }
    const negated = NEGATED_TIMING_LEADS.has(context.tokens[index].original.toLowerCase())
      ? negatedTimingAt(context, index) : undefined;
    if (negated) for (; index < negated.end - 1; index++) (owned ??= new Set()).add(index + 1);
  }
  for (let index = 1; index < context.limit; index++) {
    const separator = context.tokens[index - 1].original;
    if (!/^[.;,]$/u.test(separator) || !isUnrelatedSentence(context, index, separator === ",")) continue;
    for (; index < context.limit && !isInstructionSeparator(context, index); index++) (owned ??= new Set()).add(index);
  }
  return owned;
}

/** A still-unowned lexical body after a medication amount remains source,
 * rather than donating a recognized suffix or a later bare numeral. Actual
 * clinical nominal, route and schedule owners retain first refusal. */
function unresolvedAdministrationTailAt(context: HpsgClauseContext, start: number): boolean {
  const token = context.tokens[start], previous = context.tokens[start - 1];
  if (token && context.clinicalCache.scheduleTokenIndices?.has(token.index)) return false;
  if (!token || token.kind !== LexKind.Word || token.canonical || token.annotations || !previous ||
      previous.sourceEnd === token.sourceStart &&
        coordinationConnectorKind(normalizeTokenLower(previous)) !== "conjunction") return false;
  const lower = normalizeTokenLower(token);
  // A selected procedure Duration can use a time unit that is not a dose
  // unit. Its terminal token cannot introduce an independent instruction.
  if (INSTRUCTION_DURATION_UNITS.has(lower) && getProceduralFrames(context).some(frame =>
    frame.args.some(argument => argument.role === AdviceArgumentRole.Duration && argument.quantity &&
      argument.span?.end === token.sourceEnd && argument.span.start <= token.sourceStart))) return false;
  if (normalizeUnit(lower, context.options) || resolveActionRelationSurface(lower) ||
      resolveMedicationInstructionAction(lower, context.options) ||
      resolveMedicationInstructionConcept(lower, context.options) ||
      sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd) === "procedure" ||
      isAccompanimentClauseBoundary(context.tokens, start, context.state.consumed) ||
      !hasPrecedingMedicationAmount(context, start) || isScheduleLead(context, start) ||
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
  const routes = context.clinicalCache.routeLookahead ??= new Map<number, HpsgSign[]>();
  // A complete registered route owns its internal words as well as its head.
  // Reuse the existing lexical proof before admitting a suffix as free advice.
  for (const signs of routes.values())
    if (signs.some(sign => sign.span.start <= start && start < sign.span.end)) return true;
  let routeSigns = routes.get(start);
  if (!routeSigns) {
    routeSigns = ROUTE_COMPLEMENT_RULE.match(context, start);
    routes.set(start, routeSigns);
  }
  return routeSigns.length > 0;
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
  const program = getProceduralActionProgram(context);
  const { frames } = program;
  const ownedByProcedure = Boolean(token && frames.some(frame => {
    if (frame.span.start !== token.sourceStart || token.sourceEnd > frame.span.end) return false;
    const definition = frameActionDefinition(frame, context.options);
    if (localAdministrationDurationSpan(frame, definition, program)) return true;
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
  const enclosedByTypedArgument = Boolean(token && frames.some((frame) => {
    if (frame.span.start >= token.sourceStart || token.sourceEnd > frame.span.end) return false;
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
  const guard = context.clinicalCache.medicationGuard;
  if (guard?.otherwise && guard.alternative && token &&
      guard.alternative.start <= token.sourceStart && token.sourceEnd <= guard.alternative.end) return true;
  const previous = context.tokens[start - 1];
  const previousLower = previous ? normalizeTokenLower(previous) : "";
  if (previousLower && WORKFLOW_CONTINUATION_LICENSES.has(`${previousLower} ${lower}`)) {
    return false;
  }
  if (INSTRUCTION_START_WORDS.has(lower) || implicitInstructionNominalAt(context, start) || frames.some(frame =>
      frame.span.start === token?.sourceStart && frameActionDefinition(frame, context.options)?.adviceClauseHead)) {
    return true;
  }
  return Boolean(previous && isMedicationAdministrationMethod(previousLower, context.options));
}

function parseTypedConceptInstruction(
  text: string,
  range: { start: number; end: number },
  predicate: string,
  context: HpsgClauseContext,
  qualifiedNominalStart?: number
): CanonicalAdditionalInstructionExpr | undefined {
  const nominalToken = qualifiedNominalStart !== undefined ? context.tokens[qualifiedNominalStart] : undefined;
  const nominalText = nominalToken ? context.state.input.slice(nominalToken.sourceStart, range.end) : text;
  let concept = resolveMedicationInstructionConcept(nominalText, context.options);
  if (!concept && nominalToken && INSTRUCTION_NOMINAL_ARTICLES.has(normalizeTokenLower(nominalToken))) {
    const next = context.tokens[qualifiedNominalStart! + 1];
    if (next) concept = resolveMedicationInstructionConcept(context.state.input.slice(next.sourceStart, range.end), context.options);
  }
  if (!concept || (nominalToken ? concept.role !== AdviceArgumentRole.MealState :
      concept.role !== AdviceArgumentRole.Amount && concept.role !== AdviceArgumentRole.Manner)) return undefined;
  const relation = nominalToken ? resolveAdviceRelationSurface(
    normalizeTokenLower(context.tokens[qualifiedNominalStart! - 1])) : undefined;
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
      text: nominalText,
      normalized: concept.display,
      conceptId: concept.code,
      ...(nominalToken ? { span: { start: nominalToken.sourceStart, end: range.end } } : {}),
      ...(concept.components?.length ? { components: concept.components } : {}),
      coding: codings[0],
      codings,
      i18n: { en: concept.display, ...(concept.i18n ?? {}) }
    }],
    ...(relation ? { relation } : {}),
    span: { ...range },
    sourceText: text,
    sequenceIndex: 0
  };
  return nominalToken ? { text: realizeInstructionAction(frame, "en") || text, frames: [frame] } : {
    text: `${display} ${concept.display}`,
    i18n,
    coding: codings[0],
    frames: [frame]
  };
}

/** "Apply with gloves" leaves the advice's verb unsaid. Gloves, applicators and
 * spacers are used, not taken, unless the order itself is swallowed. */
function unsaidAdviceVerb(context: HpsgClauseContext, bodyStart: number): "take" | "use" {
  for (let index = bodyStart - 1; index >= 0; index--) {
    const token = context.tokens[index];
    const lower = token && normalizeTokenLower(token);
    if (!lower || !isMedicationAdministrationMethod(lower, context.options)) continue;
    const action = resolveMedicationInstructionAction(lower, context.options);
    return !action || action.semanticClass === "ingest" || action.verbRouteHint === RouteCode["Oral route"] ? "take" : "use";
  }
  return "take";
}

/** In "to face, neck, and arms" the last words name another place to treat. */
function continuesSiteList(context: HpsgClauseContext, bodyTokens: readonly Token[], end: number): boolean {
  const isSite = (start: number, limit: number) => limit > start && Boolean(resolveBodySiteLexeme(
    joinTokenText(context.tokens.slice(start, limit)), context.options?.siteCodeMap)?.definition);
  const isConnector = (index: number) => {
    const token = context.tokens[index];
    return Boolean(token) && (token.original === "," || coordinationConnectorKind(normalizeTokenLower(token)) !== "unknown");
  };
  let start = end - bodyTokens.length;
  if (start < 1 || context.tokens[start] !== bodyTokens[0]) return false;
  const connected = isConnector(start) || isConnector(start - 1);
  let member = isConnector(start) ? start + 1 : start;
  for (let index = member; index <= end; index++) if (index === end || isConnector(index)) {
    if (!isSite(member, index)) return false;
    member = index + 1;
  }
  while (start > 0 && isConnector(start - 1)) start--;
  return connected && [1, 2, 3].some(size => size <= start && isSite(start - size, start));
}

function parseInstructionCandidates(
  text: string,
  range: { start: number; end: number },
  unsaidVerb: (typeof INSTRUCTION_PREDICATES)[number] = "take"
): CanonicalAdditionalInstructionExpr[] {
  let best: CanonicalAdditionalInstructionExpr[] = [];
  let bestScore = -1;
  let hasFrames = false;
  for (const predicate of [unsaidVerb, ...INSTRUCTION_PREDICATES.filter(item => item !== unsaidVerb)]) {
    const parsed = parseAdditionalInstructions(text, range, {
      defaultPredicate: predicate,
      defaultForce: AdviceForce.Instruction,
      allowFreeTextFallback: true
    });
    // Keep typed advice here; locale realization uses its current lexical
    // facets instead of caching a partially translated phrase in the grammar.
    const instructions = parsed.map((instruction) => ({
      text: instruction.text,
      coding: instruction.coding,
      frames: instruction.frames
    }));
    const score = instructions.reduce((sum, instruction) => {
      const frameScore = instruction.frames?.length ? 2 : 0;
      if (frameScore) hasFrames = true;
      return sum + (instruction.coding?.code ? 4 : 0) + frameScore + (instruction.text ? 1 : 0);
    }, 0);
    if (score > bestScore) {
      best = instructions;
      bestScore = score;
    }
    // The default predicate is used only when constructing a recognized frame.
    // Frameless text/code candidates are identical in every default context.
    if (!hasFrames) break;
  }
  return best;
}

/** A complete registered style owns its nominal before coarse Object fallback. */
function administrationStyleNominalEnd(context: HpsgClauseContext, start: number): number | undefined {
  const first = context.tokens[start];
  if (!first) return undefined;
  const spanLimit = Math.max(
    medicationInstructionConceptSpanLimit(first.original.toLowerCase(), context.options),
    medicationInstructionConceptSpanLimit(normalizeTokenLower(first), context.options)
  );
  for (let end = Math.min(context.limit, start + spanLimit); end > start; end--) {
    const tokens = tokensAvailable(context, start, end - start);
    if (!tokens) continue;
    const text = context.state.input.slice(first.sourceStart, tokens[tokens.length - 1].sourceEnd);
    const concept = resolveMedicationInstructionConcept(text, context.options) ??
      resolveMedicationInstructionConcept(tokens.map(normalizeTokenLower).join(" "), context.options);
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
  const resolvedSite = resolveBodySiteLexeme(
    nextToken.original,
    context.options?.siteCodeMap,
    { bodySiteContext: context.options?.context?.bodySiteContext }
  );
  if (!SITE_ANCHORS.has(lower) && !(
    resolvedSite?.coding || resolvedSite?.definition || resolvedSite?.spatialRelation
  )) return false;
  return typedStyle || parseInstructionCandidates(text, range).some((instruction) =>
    Boolean(instruction.coding?.code || instruction.frames?.length)
  );
}



function coordinatedAdministrationWindowInstructionAt(
  context: HpsgClauseContext,
  start: number
) {
  const relationToken = context.tokens[start];
  if (!relationToken || context.state.consumed.has(relationToken.index)) return undefined;
  const relation = resolveActionRelationSurface(normalizeTokenLower(relationToken));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const left = activityConceptAt(context, start + 1);
  if (!left) return undefined;
  const connectorIndex = start + 1 + left.length;
  const connectorToken = context.tokens[connectorIndex];
  const connector = connectorToken ? normalizeTokenLower(connectorToken) : "";
  if (!connectorToken || !ACTION_COORDINATION_CONNECTORS.has(connector)) return undefined;
  const right = activityConceptAt(context, connectorIndex + 1);
  if (!right) return undefined;
  const end = connectorIndex + 1 + right.length;
  const tokens = tokensAvailable(context, start, end - start);
  if (!tokens) return undefined;
  const relationRealizations = getAdviceRelationRealizations(relation);
  const i18n = composeLocalizedRecords(
    [relationRealizations, left.i18n, ACTION_COORDINATION_CONNECTOR_I18N[connector], right.i18n],
    ([relationText, leftText, connectorText, rightText], locale) =>
      joinLocalizedTokens(locale, [relationText, leftText, connectorText, rightText])
  );
  return lexicalSign({
    type: "instruction-sign",
    rule: "hpsg.lex.instruction.coordinatedAdministrationWindow",
    tokens,
    synsem: {
      head: {},
      valence: {
        instructions: [{
          text: `${relation} ${left.display} ${connector} ${right.display}`,
          i18n
        }]
      },
      cont: { clauseKind: "administration" }
    },
    score: 27 + tokens.length
  });
}

const ACTIVITY_DAY_FRAMES_BY_FIRST = new Map<string, typeof ACTIVITY_DAY_ADJUNCTS.frames>();
for (const frame of ACTIVITY_DAY_ADJUNCTS.frames) {
  const bucket = ACTIVITY_DAY_FRAMES_BY_FIRST.get(frame.parts[0]) ?? [];
  bucket.push(frame);
  bucket.sort((left, right) => right.parts.length - left.parts.length);
  ACTIVITY_DAY_FRAMES_BY_FIRST.set(frame.parts[0], bucket);
}
const ACTIVITY_DAY_HEADS = new Set(ACTIVITY_DAY_ADJUNCTS.dayTokens);
const ACTIVITY_DAY_NEGATORS = new Set(ACTIVITY_DAY_ADJUNCTS.negativeNounTokens);
const ACTIVITY_DAY_RELATIVE_TOKENS = new Set(ACTIVITY_DAY_ADJUNCTS.dayRelativeTokens);

/** Compose ON/ONLY ON/EXCEPT with a registered activity and DAY noun.
 * The activity identifies the day domain, not a scheduled procedure occurrence.
 * Membership remains a caller-evaluated condition; no dates are guessed.
 * @param context Shared source, lexical registry and procedural ownership.
 * @param start Beginning of a declared day-adjunct frame.
 * @param withholdingComplement Licensed by a typed withholding head selecting this adjunct.
 */
export function registeredActivityDayAt(
  context: HpsgClauseContext, start: number, withholdingComplement?: true
) {
  const first = context.tokens[start];
  if (!first) return undefined;
  const frames = ACTIVITY_DAY_FRAMES_BY_FIRST.get(normalizeTokenLower(first));
  if (!frames) return undefined;
  for (const frame of frames) {
    if (!frame.parts.every((part, offset) => context.tokens[start + offset] &&
        normalizeTokenLower(context.tokens[start + offset]) === part)) continue;
    let cursor = start + frame.parts.length;
    const subjectStart = cursor;
    if (context.tokens[cursor] && EVENT_ARTICLE_TOKENS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
    const dayHead = frame.dayFirst ? context.tokens[cursor] : undefined;
    if (frame.dayFirst) {
      if (!dayHead || !ACTIVITY_DAY_HEADS.has(normalizeTokenLower(dayHead))) continue;
      cursor++;
      if (context.tokens[cursor] && ACTIVITY_DAY_RELATIVE_TOKENS.has(normalizeTokenLower(context.tokens[cursor]))) cursor++;
    }
    const modifier = context.tokens[cursor];
    const modifierSurface = modifier ? normalizeTokenLower(modifier) : "";
    const negativePrefix = ACTIVITY_DAY_ADJUNCTS.negativeNounPrefixes.find(prefix => modifierSurface.startsWith(prefix));
    const negativeToken = ACTIVITY_DAY_NEGATORS.has(modifierSurface);
    if (negativeToken) cursor++;
    const activityStart = cursor;
    const prefixLength = negativePrefix?.length ?? 0;
    const activity = activityConceptAt(context, cursor, prefixLength);
    if (!activity) continue;
    cursor += activity.length;
    const activityEnd = cursor;
    const negativeNoun = Boolean(negativePrefix || negativeToken);
    if (!frame.dayFirst) {
      if (!context.tokens[cursor] || !ACTIVITY_DAY_HEADS.has(normalizeTokenLower(context.tokens[cursor]))) continue;
      cursor++;
    }
    const members = tokensAvailable(context, start, cursor - start);
    if (!members) continue;
    const range = rangeFromTokens(members);
    if (!range || !withholdingComplement &&
        sourceRangeAttachmentClass(context, range.start, range.end) !== "administration") continue;
    const subjectText = context.state.input.slice(context.tokens[subjectStart].sourceStart, range.end).trim();
    // The noun prefix contributes logical polarity, not part of the positive
    // day-domain predicate. Keep the full source span separately unchanged.
    const positiveActivityStart = context.tokens[activityStart].sourceStart + prefixLength;
    const dayHeadGap = dayHead &&
      /\s/u.test(context.state.input.slice(dayHead.sourceEnd, positiveActivityStart)) ? " " : "";
    const text = !negativeNoun ? subjectText : frame.dayFirst && dayHead
      ? dayHead.original + dayHeadGap +
        context.state.input.slice(positiveActivityStart, context.tokens[activityEnd - 1].sourceEnd)
      : context.state.input.slice(positiveActivityStart, range.end).trim();
    const membership = { kind: "text" as const, text };
    return lexicalSign({
      type: "clinical-adjunct-sign", rule: "hpsg.lex.condition.registeredActivityDay",
      tokens: members,
      synsem: { head: {}, valence: {}, cont: {
        clauseKind: "administration",
        clinicalAdjunct: {
          condition: frame.exclude !== negativeNoun ? { kind: "not", condition: membership } : membership,
          calendarDayCondition: frame.exclude !== negativeNoun ? { kind: "not", condition: membership } : membership,
          localRanges: [range],
          evidence: [{ rule: "hpsg.lex.condition.registeredActivityDay", kind: "condition", ranges: [range] }]
        }
      } },
      score: 56 + members.length
    });
  }
  return undefined;
}

/** Compose a temporal preposition with a registered activity noun.
 * @param context Shared clause and source-local procedural ownership.
 * @param start Index of the before/after relation, not a procedure verb.
 */
function registeredActivityTimingAt(context: HpsgClauseContext, start: number) {
  const lead = context.tokens[start];
  if (!lead || context.state.consumed.has(lead.index)) return undefined;
  const relation = resolveActionRelationSurface(normalizeTokenLower(lead));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  if (actionEventRelationAt(context, start)) return undefined;
  const nominal = activityEventNominalAt(context, start + 1);
  if (!nominal) return undefined;
  const { start: activityStart, activity, hasEventPhase, end: activityEnd, everyOccurrence } = nominal;
  const tokens = tokensAvailable(context, start, activityEnd - start);
  if (!tokens) return undefined;
  const eventText = context.state.input.slice(
    context.tokens[activityStart].sourceStart, context.tokens[activityEnd - 1].sourceEnd
  );
  const temporalActivity = activity && !hasEventPhase
    ? { text: activity.display, i18n: activity.i18n, coding: activity.coding }
    : { text: eventText };
  const range = rangeFromTokens(tokens);
  if (!range) return undefined;
  const frames = getProceduralFrames(context);
  // A selected complete Activity keeps its object and modifiers. A registered
  // prefix cannot donate the rest of that nominal to the medication's site.
  if (frames.some(frame => frame.args.some(argument => {
    if (argument.role !== AdviceArgumentRole.Activity) return false;
    const owned = actionArgumentSpan(context.state.input, frame, argument);
    return owned && range.start <= owned.start && owned.start < range.end && range.end < owned.end;
  }))) return undefined;
  // A bare fronted event is still an instruction fragment until a local
  // administration owns it. Planner prefix probes must not manufacture a
  // separate Take before the following procedural head has arrived.
  let localAdministration = context.inheritedAdministration === true;
  let precedingAdministration = localAdministration;
  let precedingAction: AdviceFrame | undefined;
  for (const frame of frames) {
    const definition = frameActionDefinition(frame, context.options);
    if (!definition || definition.procedural && !definition.primaryAdministrationHead && !definition.definesDose) continue;
    const gap = frame.span.end <= range.start ? context.state.input.slice(frame.span.end, range.start)
      : frame.span.start >= range.end ? context.state.input.slice(range.end, frame.span.start) : "";
    if (/[.!?;]/u.test(gap)) continue;
    localAdministration = true;
    if (frame.span.end <= range.start) {
      precedingAdministration = true;
      precedingAction = frame;
      break;
    }
  }
  const precedingAmount = !localAdministration && hasPrecedingMedicationAmount(context, start);
  const followingAmountStart = context.tokens[activityEnd]?.original === "," ? activityEnd + 1 : activityEnd;
  const followingAmount = !localAdministration && !precedingAmount &&
    followingAmountStart < context.limit && medicationAmountAt(context, followingAmountStart);
  if (!localAdministration && !precedingAmount && !followingAmount) return undefined;
  if (preparedUseOwnsActivity(context, range.start, range.end) ||
      sourceRangeAttachmentClass(context, range.start, range.end) !== "administration") return undefined;
  // A named occurrence of the preceding administration qualifies its next
  // procedure. A different activity still qualifies that administration.
  const priorActivity = precedingAction && activity?.coding
    ? resolveMedicationInstructionConcept(precedingAction.predicate.lemma, context.options) : undefined;
  const administrationReference = priorActivity?.role === AdviceArgumentRole.Activity &&
    medicationInstructionConceptCodings(priorActivity).some(coding =>
      coding.code === activity?.coding?.code && coding.system === activity?.coding?.system);
  // A comma before this complete temporal daughter fronts the following
  // procedure. Unpunctuated post-dose timing keeps its administration owner.
  const frontedAtBoundary = context.tokens[start - 1]?.original === ",";
  if (followingProcedureOwnsTemporalAdjunct(context, range.start, range.end, administrationReference) &&
      (!precedingAdministration && !precedingAmount || administrationReference || frontedAtBoundary)) return undefined;
  return lexicalSign({
    type: "schedule-sign",
    rule: "hpsg.lex.schedule.activityTiming.registeredNoun",
    tokens,
    synsem: {
      head: { schedule: { sourceRanges: [range], activityTiming: [{
        relation,
        activity: temporalActivity,
        ...(everyOccurrence ? { everyOccurrence: true as const } : {})
      }] } },
      valence: {},
      cont: { clauseKind: "administration" }
    },
    score: 26 + tokens.length
  });
}

/** "twice daily and after bathing" adds a dose; "twice daily after bathing" times both. */
function administrationWindowInstructionAt(context: HpsgClauseContext, start: number) {
  const sign = localAdministrationWindowAt(context, start);
  const added = sign?.synsem.head.schedule?.activityTiming?.[0], joined = context.tokens[start - 1];
  if (added && start > 1 && coordinationConnectorKind(normalizeTokenLower(joined)) === "conjunction") added.additional = true;
  return sign;
}

function localAdministrationWindowAt(
  context: HpsgClauseContext,
  start: number
) {
  const first = context.tokens[start];
  if (!first || context.state.consumed.has(first.index)) return undefined;
  const coordinated = coordinatedAdministrationWindowInstructionAt(context, start);
  if (coordinated) return coordinated;
  const definition = administrationWindowTemplateAt(context, start, "instruction");
  if (!definition) return registeredActivityTimingAt(context, start);
  const next = context.tokens[start + definition.parts.length];
  if (definition.activity && (next?.canonical !== undefined && WORKFLOW_EVENT_PHASE_VERBS.has(normalizeTokenLower(next)) ||
      followingProcedureOwnsTemporalAdjunct(context, first.sourceStart,
        context.tokens[start + definition.parts.length - 1].sourceEnd))) {
    // The complete phase owns this decision, including a rejection when
    // the following procedure selects it. Do not admit its shorter template.
    return registeredActivityTimingAt(context, start);
  }
  const tokens = context.tokens.slice(start, start + definition.parts.length);
  if (definition.relation && definition.activity) {
    const activity = resolveMedicationInstructionConcept(definition.activity, context.options);
    if (activity) {
      return lexicalSign({
        type: "schedule-sign",
        rule: "hpsg.lex.schedule.activityTiming",
        tokens,
        synsem: {
          head: {
            schedule: {
              activityTiming: [{
                relation: definition.relation,
                activity: {
                  text: activity.display,
                  i18n: activity.i18n ? { ...activity.i18n } : undefined,
                  coding: medicationInstructionConceptCodings(activity)[0]
                }
              }]
            }
          },
          valence: {},
          cont: { clauseKind: "administration" }
        },
        score: 26 + tokens.length
      });
    }
  }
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

/** A declared counsel Object selects its own Time. A medication
 * nominal, measured Amount or clinical Site retains the ordinary Method. */
function timedCounselObject(context: HpsgClauseContext, frame: AdviceFrame, objectIndex: number): boolean {
  const objects = TIMED_COUNSEL_OBJECTS.get(frame.predicate.lemma);
  if (!objects || frame.args.length !== 2) return false;
  const [object, time] = frame.args, token = context.tokens[objectIndex];
  if (object.role !== AdviceArgumentRole.Object || object.quantity || object.conceptId || object.coding ||
      time.role !== AdviceArgumentRole.Time || !time.span || !token || !objects.has(normalizeTokenLower(token))) return false;
  const span = actionArgumentSpan(context.state.input, frame, object);
  return span?.start === token.sourceStart && span.end === token.sourceEnd && span.end <= time.span.start;
}

/** "with food and water": the meal times the dose, and the drink joined to it
 * shares its "with" as the ordinary accompaniment advice. */
export function mealDrinkRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction.mealDrink", (context, start) => {
    const joined = context.tokens[start], meal = context.tokens[start - 1];
    if (start < 2 || coordinationConnectorKind(normalizeTokenLower(joined)) !== "conjunction" ||
        EVENT_TIMING_TOKENS[normalizeTokenLower(meal)] === undefined) return [];
    const governor = [context.tokens[start - 2], context.tokens[start - 3]].find(token => token &&
      resolveAdviceRelationSurface(normalizeTokenLower(token)) === AdviceRelation.With);
    if (!governor) return [];
    for (let length = Math.min(6, context.limit - start - 1); length > 0; length--) {
      const noun = tokensAvailable(context, start + 1, length);
      if (!noun) continue;
      const range = rangeFromTokens(noun)!, source = context.state.input.slice(range.start, range.end);
      // The second conjunct can state its own WITH, including before a quantity.
      const own = resolveAdviceRelationSurface(normalizeTokenLower(noun[0])) === AdviceRelation.With;
      const lead = own ? "" : governor.original + (/^[a-z0-9]/iu.test(source) ? " " : "");
      const [advice, ...others] = parseInstructionCandidates(lead + source, range);
      const frame = advice?.frames?.length === 1 ? advice.frames[0] : undefined, drink = frame?.args[0];
      if (others.length || !frame || frame.args.length !== 1 || drink?.role !== AdviceArgumentRole.Substance || !drink.conceptId ||
          !resolveMedicationInstructionConcept(source, context.options) && noun.some((token, index) => EVENT_TIMING_TOKENS[normalizeTokenLower(token)] !== undefined ||
            resolveMedicationInstructionAction(normalizeTokenLower(token)) !== undefined ||
            index === length - 1 && !resolveMedicationInstructionConcept(normalizeTokenLower(token)))) continue;
      return [lexicalSign({
        type: "instruction-sign", rule: "hpsg.lex.instruction.mealDrink", lexicalCategory: "instruction",
        tokens: [joined, ...noun],
        synsem: {
          head: {},
          valence: { instructions: [{ ...advice, frames: [{ ...frame, args: [{ ...drink, span: undefined }], span: range, sourceText: source }] }] },
          cont: { clauseKind: "administration" }
        },
        score: 24 + noun.length * 2
      })];
    }
    return [];
  });
}

export function instructionLexicalRule(): HpsgLexicalRule<HpsgClauseContext> {
  return lexicalRule("hpsg.lex.instruction", (context, start) => {
    const first = context.tokens[start];
    if (!first || context.state.consumed.has(first.index)) {
      return [];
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
    const sequenceLead = context.tokens[cursor];
    // Keep the selected connector with its procedural daughter. A preceding
    // comma must not license the connector alone as free advice.
    const coordination = sequenceLead ? coordinationConnectorKind(normalizeTokenLower(sequenceLead)) : "unknown";
    if (coordination !== "unknown") {
      if (coordination === "conjunction" && startsScheduledAdministration(context, cursor + 1)) return [];
      const following = context.tokens[cursor + 1];
      if (following && proceduralFrames(context).some(frame =>
          frame.span.start === following.sourceStart)) return [];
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
    const firstBodyToken = context.tokens[cursor];
    const firstBodyLower = firstBodyToken ? normalizeTokenLower(firstBodyToken) : "";
    // "As needed for pain, fever" is when to take it, never separate advice.
    if (cursor + 1 < context.limit &&
        AS_NEEDED_LEAD_PHRASES.has(`${firstBodyLower} ${normalizeTokenLower(context.tokens[cursor + 1])}`) &&
        prnAt(context, cursor).some(sign => (sign.synsem.valence.prn?.reasons?.length ?? 0) > 1)) return [];
    const bodyRelation = resolveActionRelationSurface(firstBodyLower);
    const directPurpose = bodyRelation === AdviceRelation.For && hasPrecedingMedicationAmount(context, cursor) &&
      !ROUTE_COMPLEMENT_RULE.match(context, cursor).length ? timedPurposeEnd(context, cursor) : undefined;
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
    const licensedBody = boundedTemporalNominal || instructionStartIsLicensed(context, cursor, consumed.length > 0);
    // If the ordinary fallback would admit the unresolved body, retain its
    // circumstantial governor in the same authored instruction span.
    const unresolvedCircumstance = bodyRelation === AdviceRelation.While &&
      unresolvedAdministrationTailAt(context, cursor + 1);
    const unresolvedTail = directPurpose !== undefined || unresolvedCircumstance || !licensedBody && unresolvedAdministrationTailAt(context, cursor);
    if (!licensedBody && !unresolvedTail) {
      return [];
    }
    // A separator alone does not turn a typed medication complement into advice.
    if (consumed.length > 0 && startsTypedAdministrationComplement(context, cursor)) return [];
    // A separator before "up to 3 doses" is not a license to swallow a
    // clinically meaningful maximum count as unstructured advice.
    // Leave the marker for the typed timing-limit construction; the
    // connector itself can still join the resulting chart daughters.
    if (consumed.length > 0 && maximumCountLeadAt(context, cursor)?.headStart === cursor) return [];
    if (consumed.length > 0 && startsEventTimingPhrase(context, cursor)) return [];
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
            text: attachedMaterial ? selected.sourceText : realizeInstructionAction(selected, "en") || selected.sourceText,
            frames: [selected],
            evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
              spans: [{ ...selected.span, text: selected.sourceText }] }]
          }] }, cont: { clauseKind: "administration" }
        }, score: 18 + tokens.length
      })];
    }
    if (bodyRelation && relationHasGrammarFeature(bodyRelation, "timeComplement") &&
        isScheduleLead(context, cursor + 1)) return [];
    if (directPurpose === undefined && !unresolvedCircumstance && CONDITIONAL_INSTRUCTION_EXCLUSIVE_LEADS.has(firstBodyLower)) return [];
    const firstBodyAction = resolveMedicationInstructionAction(firstBodyLower, context.options);
    if (PRODUCT_METHOD_REALIZATIONS[firstBodyLower] &&
        PRODUCT_COMPLEMENT_RULE.match(context, cursor + 1).some(sign =>
          sign.span.start === cursor && sign.synsem.head.method?.headClass === "administration")) return [];
    // The existing bare head/timing constituent remains owned by timing;
    // a nominal-reference advice frame can still supply its meal counsel.
    const headedTimingComplement = Boolean(firstBodyAction && !firstBodyAction.procedural &&
      isMedicationAdministrationMethod(firstBodyLower, context.options) && isScheduleLead(context, cursor + 1));
    const selectedFrame = firstBodyToken && getProceduralFrames(context).find(frame =>
      frame.span.start === firstBodyToken.sourceStart);
    // A complete registered nominal takes precedence over generic Object/Time
    // splitting. Bare method heads retain their existing administration owner.
    const selectedAction = selectedFrame && frameActionDefinition(selectedFrame, context.options);
    const registeredAdvice = selectedFrame?.args.length
      ? resolveRegisteredAdditionalInstruction(selectedFrame.sourceText, selectedFrame.span, selectedAction) : undefined;
    const timedCounsel = selectedFrame && timedCounselObject(context, selectedFrame, cursor + 1);
    const adviceFrame = selectedFrame &&
      (registeredAdvice || selectedAction?.adviceClauseHead || timedCounsel ||
        !headedTimingComplement && consumed.length > 0 && isMedicationAdministrationAdvice(selectedFrame, context.options) &&
        hasPrecedingMedicationAmount({ tokens: context.tokens, limit: start, options: context.options }, start))
      ? selectedFrame : undefined;
    if (adviceFrame) {
      if (registeredAdvice
          ? sourceRangeAttachmentClass(context, adviceFrame.span.start, adviceFrame.span.end, true) === "procedure"
          : isProceduralInstructionFrame(context, adviceFrame)) return [];
      const frame = adviceFrame;
      const tokens = frameTokens(context, frame);
      if (!tokens.length || tokens.some(token => context.state.consumed.has(token.index))) return [];
      return [lexicalSign({
        type: "instruction-sign", rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
        tokens: [...consumed, ...tokens],
        synsem: {
          head: {},
          valence: { instructions: [registeredAdvice ?? {
            // Keep the authored clock beside its unlocalized counsel noun.
            text: timedCounsel ? frame.sourceText : realizeInstructionAction(frame, "en") || frame.sourceText,
            frames: [frame]
          }] },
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
    // A selected need modifier is never the unknown head of an
    // opaque instruction ending before its own indication.
    if (!firstBodyAction && !selectedFrame && qualifiedNeedAt(context, cursor)) return [];
    const unresolvedSeparatedBody = (consumed.length > 0 || unresolvedTail) && !firstBodyAction &&
      !selectedFrame && (!bodyRelation || unresolvedCircumstance) && !isScheduleLead(context, cursor);
    // A separate sentence about something else ("Ask Mary on Monday") keeps its
    // own time, count and condition; none of them belongs to the medicine.
    const unrelatedSentence = unresolvedSeparatedBody && consumed.length > 0 &&
      isUnrelatedSentence(context, cursor, consumed.every(token => token.original === ","));
    const guard = medicationGuardForContext(context);
    const alternativeDoseStart = guard?.alternativeDoseStart;
    const noDoseAlternative = guard?.otherwise && firstBodyToken &&
      guard.otherwise.start <= firstBodyToken.sourceStart && firstBodyToken.sourceEnd <= guard.otherwise.end
      ? guard.otherwise : undefined;
    let noDoseAlternativeEnd = noDoseAlternative?.end;
    if (noDoseAlternative) {
      const frames = getProceduralFrames(context);
      // The recognized withholding head can own an authored continuation in
      // its complete selected frame. Its head, not that whole frame, is inside
      // the lexical no-dose phrase.
      const first = frames.findIndex(frame => frame.span.start >= noDoseAlternative.start &&
        frame.span.start < noDoseAlternative.end);
      if (first >= 0) for (const frame of proceduralInstructionProgram(context, first, frames)) {
        if (sourceRangeAttachmentClass(context, frame.span.start, frame.span.end) !== "procedure") break;
        noDoseAlternativeEnd = frame.span.end;
      }
    }
    // A selected bare-dose alternative leaves no free instruction at its
    // marker. Its condition and dose are already separate typed daughters.
    if (alternativeDoseStart !== undefined && guard?.alternative && firstBodyToken &&
        guard.alternative.start <= firstBodyToken.sourceStart &&
        firstBodyToken.sourceEnd <= guard.alternative.end) return [];
    const styleNominalEnd = licensedBody ? administrationStyleNominalEnd(context, cursor) : undefined;
    const bodyTokens: Token[] = [];
    let unresolvedNumericNominal = false;
    let opaqueDurationEnd = -1;
    let completeInstructions: CanonicalAdditionalInstructionExpr[] | undefined;
    for (; cursor < context.limit; cursor += 1) {
      const token = context.tokens[cursor];
      if (!token || context.state.consumed.has(token.index)) {
        break;
      }
      if (unrelatedSentence) {
        if (bodyTokens.length && isInstructionSeparator(context, cursor)) break;
        bodyTokens.push(token);
        continue;
      }
      const purpose = cursor === bodyStart ? directPurpose :
        unresolvedSeparatedBody && resolveActionRelationSurface(normalizeTokenLower(token)) === AdviceRelation.For
          ? timedPurposeEnd(context, cursor) : undefined;
      if (purpose !== undefined && !startsTypedAdministrationComplement(context, purpose)) {
        bodyTokens.push(...context.tokens.slice(cursor, purpose));
        cursor = purpose;
        const span = rangeFromTokens(bodyTokens)!;
        const text = context.state.input.slice(span.start, span.end);
        completeInstructions = [{ text, frames: [], evidence: [{ rule: "hpsg.lex.instruction",
          lexicalCategory: "instruction", clinicalKind: "unresolved", spans: [{ ...span, text }] }] }];
        break;
      }
      // The selected action already owns a complete argument boundary.
      // Leave a following coordinator to its ordinary chart daughter.
      if (selectedFrame && token.sourceStart >= selectedFrame.span.end) break;
      if (isInstructionSeparator(context, cursor) && bodyTokens.length &&
          !(noDoseAlternativeEnd !== undefined && token.sourceEnd <= noDoseAlternativeEnd)) {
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
      // The selected guard owns an elided positive alternative. Its typed
      // dose must stay available to the quantity rule, not free advice.
      if (token.sourceStart === alternativeDoseStart) break;
      if (noDoseAlternativeEnd !== undefined && token.sourceStart >= noDoseAlternativeEnd) break;
      // Selected procedural daughters keep their complete arguments. Only
      // genuinely unowned text reaches the free-advice parser below.
      if (sourceRangeAttachmentClass(context, token.sourceStart, token.sourceEnd,
          styleNominalEnd !== undefined && cursor < styleNominalEnd) === "procedure" &&
          !(noDoseAlternativeEnd !== undefined && token.sourceEnd <= noDoseAlternativeEnd)) break;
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
      // "over four hours" is one span; its spelled number starts no cadence.
      const spelledSpan = unresolvedSeparatedBody && cursor > bodyStart && cursor + 1 < context.limit &&
        INFUSION_DURATION_LEADS.get(normalizeTokenLower(context.tokens[cursor - 1]))?.unheaded === true &&
        mapIntervalUnit(normalizeTokenLower(context.tokens[cursor + 1])) !== undefined;
      const scheduleLead = !unresolvedCourseBody && !temporalBoundMember && !spelledSpan && isScheduleLead(context, cursor);
      // A licensed detached directive or complete nominal owns its local
      // FOR-duration. An arbitrary unknown modifier beside the administration
      // does not establish that ownership and leaves the typed course intact.
      if (unresolvedSeparatedBody && bodyTokens.length && scheduleLead &&
          (FREE_TEXT_DIRECTIVE_STARTS.has(firstBodyLower) || implicitBodyNominal?.end === cursor) &&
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
          const candidates = parseInstructionCandidates(
            context.state.input.slice(prefixRange.start, prefixRange.end), prefixRange);
          if (candidates.some(instruction => instruction.coding?.code)) {
            completeInstructions = candidates;
            break;
          }
        }
      }
      if (bodyTokens.length && styleInstructionEndsBeforeSite(context, bodyTokens, token)) break;
      bodyTokens.push(token);
      if (unresolvedSeparatedBody && (token.kind === LexKind.Number || token.kind === LexKind.NumberRange))
        unresolvedNumericNominal = true;
    }
    if (!bodyTokens.length) {
      return [];
    }
    if (continuesSiteList(context, bodyTokens, cursor)) return [];
    // "Use insulin glargine at bedtime" gives a dose its time; the words between
    // are what is used, not advice beside a second administration.
    if (!consumed.length && bodyTokens.length > 1 && isScheduleLead(context, cursor) &&
        isMedicationAdministrationMethod(firstBodyLower, context.options) && context.tokens[start - 1] === undefined &&
        bodyTokens.every(token => token.kind === LexKind.Word) &&
        getProceduralFrames(context).some(frame => frame.span.start === bodyTokens[0].sourceStart && !frame.modality &&
          frame.polarity !== AdvicePolarity.Negate && !frameActionDefinition(frame, context.options)?.procedural &&
          frame.args[0]?.role === AdviceArgumentRole.Object && !frame.args[0].conceptId && !frame.args[0].coding?.code))
      return [];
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
      arg.span.end === selectedFrame.span.end &&
      sourceRangeAttachmentClass(context, arg.span.start, arg.span.end) === "administration");
    const completeSelectedFrame = selectedFrame && range.start === selectedFrame.span.start &&
      (range.end === selectedFrame.span.end || selectedScheduleTail &&
        selectedFrame.args.every(arg => !arg.span || arg.span.end <= range.end ||
          (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration) &&
            sourceRangeAttachmentClass(context, arg.span.start, arg.span.end) === "administration"));
    const selectedInstruction: CanonicalAdditionalInstructionExpr | undefined = completeSelectedFrame
      ? { text: realizeInstructionAction(selectedFrame, "en") || text, frames: [selectedFrame],
          evidence: [{ rule: "hpsg.lex.instruction", lexicalCategory: "instruction",
            spans: [{ ...selectedFrame.span, text: selectedFrame.sourceText }] }] } : undefined;
    const qualifiedNominal = context.options?.instructionConceptMap && qualifiedEventAdviceAt(context, bodyStart);
    const providerNominal = qualifiedNominal?.start === bodyStart && qualifiedNominal.end === cursor
      ? parseTypedConceptInstruction(text, range, "take", context, bodyStart + 1) : undefined;
    const relativeActivity = !selectedInstruction &&
      (bodyRelation === AdviceRelation.Before || bodyRelation === AdviceRelation.After) &&
      activityEventNominalAt(context, bodyStart + 1)?.end === cursor;
    // The activity's temporal governor does not license an omitted Take.
    // A complete schedule was admitted above; this remaining fragment keeps
    // its source so the following procedural action can own it.
    const adviceInstructions = boundedTemporalNominal || relativeActivity ? [{ text }] : completeInstructions ?? (selectedInstruction
      ? [selectedInstruction] : providerNominal ? [providerNominal] : parseInstructionCandidates(text, range, unsaidAdviceVerb(context, bodyStart)));
    const hasCodedAdvice = adviceInstructions.some((instruction) => Boolean(instruction.coding?.code));
    const typedInstruction = boundedTemporalNominal || relativeActivity || hasCodedAdvice || selectedInstruction
      ? undefined
      : parseTypedConceptInstruction(text, range, predicate, context);
    const instructions = typedInstruction ? [typedInstruction] : adviceInstructions;
    if (!instructions.length) {
      return [];
    }
    const hasStructuredInstruction = instructions.some((instruction) =>
      instruction.coding?.code || instruction.frames?.length
    );
    const explicitFreeTextDirective = FREE_TEXT_DIRECTIVE_STARTS.has(
      normalizeTokenLower(bodyTokens[0])
    );
    if (!hasStructuredInstruction && !consumed.length && !explicitFreeTextDirective && !noDoseAlternative &&
        !boundedTemporalNominal && !unresolvedTail) {
      return [];
    }
    return [
      lexicalSign({
        type: "instruction-sign",
        rule: "hpsg.lex.instruction",
        lexicalCategory: "instruction",
        tokens: [...consumed, ...bodyTokens],
        synsem: {
          head: {},
          valence: { instructions },
          cont: { clauseKind: "administration" }
        },
        score: 8 + instructions.length
      })
    ];
  });
}

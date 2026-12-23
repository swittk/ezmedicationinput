import { equalStructuredValues, onlyDefinedFields } from "../stable-structure";
import { selectedQualifiedMaterialEnd, selectedActionOrigin } from "../action-origin";
import { argumentContainsAmountOccurrence, isMedicationAdministrationAdvice } from "../instruction-graph-ownership";
import { resolveAdviceRelationSurface } from "../relation-terminology";
import { normalizeTokenLower } from "./lexical-classes";
import type { HpsgClauseContext } from "./rule-context";
import { isCadenceArgument } from "../timing-coding";
import { hasAdviceArgumentFacts } from "../advice";
import { getMedicationInstructionConcept } from "../instruction-concept-terminology";
import { AdviceForce, AdviceArgumentRole, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionDoseArgument, directAvoidanceNominal, selectedActionAttachment, selectedLexicalActionDefinition, selectedActionOwnsMethod, hasOpenActionDose, ownsProcedureIndication, ownsProcedureSite, selectedRelativeClockChoice, selectedActionOccurrences, procedureWithoutSelectedDose, selectedMaterialEvent, selectedEventBindingClosed } from "./action-binding";
import { hasOpenInstructionDirective } from "./action-directives";
import { reviewOnlyTimedMedication, timedCounselObject } from "./action-scope";
import { hasOpenInstructionRelation } from "./instruction-relations";
import type { HpsgSign, HpsgSynsem, HpsgInstructionRelationMarker } from "./signature";
import { nativeSourceMeaning } from "./source-history";
import { exactSourceTokenIndex } from "./source-ranges";
import { measuredIndication, pendingConditionalTarget, selectedDirectiveClosure, unmeasuredCleansingCadenceOwner, procedureOwnsMethodRoute, selectsProcedureSiteArgument, type NativeUnificationSource } from "./unification";

/** Observe the actual complete Object and Time on the original Action. */
function closedTimedObject(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence, cont } = sign.synsem;
  const frame = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  if (!frame || !directive || directive.frame !== frame || directive.dependent || directive.activityForm === "nonfinite" ||
      head.dose || head.schedule || head.route || valence.prn || valence.site || valence.instructionCondition ||
      valence.instructionActions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      cont.utterance || cont.guard || cont.clinicalAdjunct) return;
  const time = reviewOnlyTimedMedication(frame), nominal = frame.args[0];
  if (!time?.span || !nominal?.span || nominal.span.end > time.span.start || !sign.tokens.length) return;
  for (let index = 2; index < frame.args.length; index++)
    if (frame.args[index].role !== AdviceArgumentRole.Duration) return;
  const start = sign.tokens[0].sourceStart, end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (frame.span.start !== start || frame.span.end !== end || !selectedDirectiveClosure(sign).closed) return;
  return frame;
}

/** The same authored lexical counsel evidence used at projection also
 * closes this original marked advice operand. An unknown product stays open. */
export function closedTimedCounselOperand(sign: HpsgSign): AdviceFrame | undefined {
  const action = sign.synsem.valence.instructionActions?.[0];
  if (sign.type === "instruction-sign" && action && timedCounselObject(action, sign))
    return closedTimedObject(sign);
}

/** A product-less administration already selected its own With companion.
 * The companion is counsel, not an unfilled medicinal Amount or a Time. */
export function closedMedicationCompanionAdvice(sign: HpsgSign, offset: number,
  context?: HpsgClauseContext): AdviceFrame | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, actions = valence.instructionActions, rows = valence.instructions;
  const action = actions?.length === 1 && actions[0];
  if (!action || action.args.length !== 1 || action.polarity || action.modality || action.force !== AdviceForce.Sequence ||
      head.dose || head.method || head.schedule || head.route || valence.prn || valence.site ||
      valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      valence.instructionReferences?.length || valence.instructionSupports?.length ||
      cont.guard || cont.condition || cont.clinicalAdjunct || cont.utterance || nonlocal?.scopeRequirements?.length ||
      action.span.start !== sign.tokens[offset]?.sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !isMedicationAdministrationAdvice(action, context?.options) ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return;
  const event = cont.eventSelections?.length === 1 && selectedMaterialEvent(cont.eventSelections[0], action);
  const independent = rows?.find(row =>
    row.attachment === "independent" && row.frames?.length === 1 && row.frames[0] === action);
  if (event && event.arguments?.[0] === action.args[0] && !action.args[0].quantity &&
      independent && rows?.length === 2 && rows.indexOf(event.instruction!) >= 0) return action;
}

/** The original selected generic medication Theme owns bounded review
 * wording, not a resolved withholding target or another administration. */
export function closedBoundedProductAvoidance(sign: HpsgSign): AdviceFrame | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const action = valence.instructionActions?.[0], directive = valence.instructionDirectives?.[0];
  const hold = valence.instructionWithholding?.[0];
  if (sign.type !== "instruction-sign" || sign.warnings?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !sign.tokens.length || head.dose || head.method || head.route || head.schedule ||
      valence.prn || valence.site || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      cont.utterance || cont.clinicalAdjunct || cont.guard || cont.condition || nonlocal?.scopeRequirements?.length ||
      !action || valence.instructionActions?.length !== 1 || !directive || valence.instructionDirectives?.length !== 1 ||
      !hold || valence.instructionWithholding?.length !== 1 || hold.adviceOnly || hold.targetComplete ||
      hold.requiresNegation || Object.keys(hold.target).length ||
      selectedActionOrigin(hold.frame) !== selectedActionOrigin(action) || directive.frame !== action ||
      !directive.explicit || directive.dependent || action.polarity || action.modality ||
      action.force !== AdviceForce.Warning || action.predicate.semanticClass !== "avoidance" ||
      action.relation !== AdviceRelation.For || action.args.length !== 2 ||
      action.span.start !== sign.tokens[0].sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd ||
      !selectedDirectiveClosure(sign).closed) return;
  const [theme, duration] = action.args;
  if (theme.role === AdviceArgumentRole.Theme && theme.conceptId === "product" &&
      theme.span && !theme.quantity && !theme.relation && !theme.medicationReferenceI18n &&
      duration.role === AdviceArgumentRole.Duration && duration.relation === AdviceRelation.For &&
      duration.quantity && duration.span && theme.span.end <= duration.span.start && duration.span.end === action.span.end)
    return action;
}

/** This action selects an explicitly named tool, not a medicinal Amount. */
export function closedAccessoryDevice(sign: HpsgSign, offset: number): AdviceFrame | undefined {
  const { head, valence, cont, nonlocal } = sign.synsem, actions = valence.instructionActions, rows = valence.instructions;
  const action = actions?.length === 1 && actions[0];
  if (!action || action.args.length !== 1 || action.polarity || action.modality || action.force !== AdviceForce.Sequence ||
      head.dose || head.method || head.schedule || head.route || valence.prn || valence.site ||
      valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      valence.instructionReferences?.length || valence.instructionSupports?.length ||
      cont.guard || cont.condition || cont.clinicalAdjunct || cont.utterance || nonlocal?.scopeRequirements?.length ||
      action.span.start !== sign.tokens[offset]?.sourceStart || action.span.end !== sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return;
  const independent = rows?.find(row =>
    row.attachment === "independent" && row.frames?.length === 1 && row.frames[0] === action);
  const nominal = action.args[0], coding = nominal.coding;
  const directive = valence.instructionDirectives?.[0];
  const concept = coding?.code && nominal.conceptId && getMedicationInstructionConcept(coding.code, coding.system);
  if (independent && rows?.length === 1 && sign.type === "instruction-sign" && !cont.eventSelections?.length &&
      directive && valence.instructionDirectives?.length === 1 && directive.frame === action &&
      !directive.activityForm && !directive.dependent && selectedLexicalActionDefinition(action)?.supportVerb &&
      nominal.role === AdviceArgumentRole.Object && !nominal.relation && !nominal.quantity && nominal.span &&
      directive.head.end <= nominal.span.start && nominal.span.end === action.span.end &&
      concept && concept.code === nominal.conceptId && concept.code === "vaginal-applicator") return action;
}

/** A finite amount-free follow-up retains its own typed product and Time.
 * This is an attached review instruction, not a second executable regimen. */
export function closedTimedReviewOnlyOperand(sign: HpsgSign, context?: HpsgClauseContext): AdviceFrame | undefined {
  // This is a receiving port of the original immediate successor equation,
  // not a generic reclassification of any syntactically similar advice.
  if (!context?.clinicalCache.immediateSuccessors?.has(sign.span.start)) return;
  const frame = closedTimedObject(sign), nominal = frame?.args[0].span;
  if (!frame || !nominal) return;
  // Another original lexical daughter can discharge this apparent Object
  // as Route instead. Its exact range preserves stock and caller aliases.
  const at = exactSourceTokenIndex(context.tokens, "starts", nominal.start);
  for (const route of context.clinicalCache.routeLookahead?.get(at) ?? [])
    if (route.synsem.head.route?.code && !route.warnings?.length &&
        route.tokens[route.tokens.length - 1]?.sourceEnd === nominal.end) return;
  return frame;
}

export function closedWithholding(sign: HpsgSign | NativeUnificationSource): boolean {
  const s = nativeSourceMeaning(sign);
  if ("producing" in s) return true;
  // A withholding head cannot expose an independent clause while its actual
  // target or Time remains outside that constituent.
  const directives = s.valence.instructionDirectives;
  if (directives) for (const directive of directives) {
    if (directive.frame.predicate.semanticClass !== "withhold-administration") continue;
    // A sibling's Time may still be part of a coordinated Take. Its
    // open slot says nothing about the selected Hold's own complements.
    const holds = directives.length === 1 ? directives :
      directives.filter(item => item.frame.predicate.semanticClass === "withhold-administration");
    return selectedDirectiveClosure(sign, holds).closed;
  }
  return true;
}
export function closedScopeMarker(marker: HpsgSynsem["cont"]["coordinationMarker"],
  selected?: HpsgInstructionRelationMarker): boolean {
  // A local delimiter has both relation and coordination projections. It is
  // consumed once, only by the construction selecting its own original span.
  const consumed = !!selected?.implicit && selected.kind === AdviceRelation.Then &&
    !!marker?.implicit && marker.coordination === "conjunction" &&
    marker.sourceRange?.start === selected.sourceRange.start && marker.sourceRange.end === selected.sourceRange.end;
  return !marker || consumed;
}
// None of these open slots can be discharged by selecting the calendar
// targets or by inheriting a dose owner after local scope composition.
export function closedScope(s: HpsgSynsem, selected?: HpsgInstructionRelationMarker): boolean {
  return !s.nonlocal?.scopeRequirements?.length && closedScopeMarker(s.cont.coordinationMarker, selected) &&
    !s.valence.opaqueInstruction && !s.valence.instructionCondition && !s.valence.maximumBound &&
    !s.valence.instructionSiteEllipsis && (!s.cont.eventSyntax || s.cont.eventSyntax.kind === "phrase");
}
export function closedValence(s: HpsgSynsem, lateralComplement = false, doseOwner?: HpsgSynsem,
  selectedRelation?: HpsgInstructionRelationMarker): boolean {
  return closedScope(s, selectedRelation) &&
    !s.cont.instructionRelationMarkers?.some(link => link !== selectedRelation && link.kind === AdviceRelation.Then &&
      // A selected consequent has already used its own Then marker.
      (link.implicit || measuredIndication(s)?.consequentMarker !== link) &&
      !(link.implicit && pendingConditionalTarget(s) &&
        s.valence.instructionConditionAntecedents?.some(condition =>
          condition.sourceStart <= link.sourceRange.start && link.sourceRange.end <= condition.sourceEnd &&
          condition.sourceEnd <= condition.targetStart))) &&
    (lateralComplement || !s.valence.site?.lateralComplementRequired) &&
    // An elided dose may discharge against its actual predecessor only
    // while the selected binding and Method both remain identical.
    !hasOpenActionDose(doseOwner && s.head.dose === doseOwner.head.dose && s.head.method === doseOwner.head.method
      ? doseOwner : s) && !hasOpenInstructionDirective(s) && !hasOpenInstructionRelation(s, selectedRelation);
}
export function closedOperand(sign: HpsgSign | NativeUnificationSource, lateralComplement = false, doseOwner?: HpsgSynsem,
  selectedRelation?: HpsgInstructionRelationMarker): boolean {
  const s = nativeSourceMeaning(sign);
  if (!closedWithholding(sign)) return false;
  if ("producing" in s) {
    // The retained independent family has no open directive, condition or
    // dose valence; its actual incoming and terminal links remain observable.
    if (!closedScopeMarker(s.incoming, selectedRelation) ||
        s.terminal?.some(link => link.kind === AdviceRelation.Then && link !== selectedRelation)) return false;
  } else if (!closedValence(s, lateralComplement, doseOwner, selectedRelation)) return false;
  // A selected recipient can begin with a complete anatomical noun.
  // The head's own Site slot remains open until the daughter includes
  // the whole selected complement, including any local restriction.
  const site = "valence" in s ? s.valence.site : "procedure" in s ? undefined : s.site;
  const last = "synsem" in sign ? sign.tokens[sign.tokens.length - 1] : sign.lastToken;
  if (site?.actionOwner && site.range) for (const arg of site.actionOwner.args) {
    if (arg.role === AdviceArgumentRole.Site && arg.span && arg.span.start <= site.range.start &&
        site.range.end <= arg.span.end && arg.span.end > last.sourceEnd &&
        // A governor can provisionally select raw text across the next
        // Amount. Only facts of the nominal itself license its full span.
        hasAdviceArgumentFacts({ ...arg, relation: undefined })) return false;
  }
  return true;
}

/** These are restrictions on the selected Action, never clock appointments.
 * Every original Clock and the selected Time or its coordinated domain must
 * refer to this same argument owner. */
function ownsLocalClockLimits(sign: HpsgSign, owner: AdviceFrame): boolean {
  const clocks = sign.synsem.valence.temporal?.clocks;
  if (!clocks?.length) return false;
  for (const clock of clocks) {
    if (clock.owner !== owner || clock.selectedScope !== "procedure" || !clock.values.length ||
        clock.relation !== AdviceRelation.Before && clock.relation !== AdviceRelation.After) return false;
  }
  for (const arg of owner.args) {
    if (selectedRelativeClockChoice(arg, clocks)) return true;
  }
  const original = new Set(owner.args);
  for (const clock of clocks) {
    if (!clock.arguments?.length) return false;
    for (const argument of clock.arguments) if (!original.has(argument)) return false;
  }
  return true;
}

/** Original Site and cadence refer to the exact current Action.
 * Outer punctuation may wrap that proof but cannot change its owner. */
export function selectedElapsedCareOwner(synsem: HpsgSynsem): AdviceFrame | undefined {
  const owner = synsem.valence.site?.actionOwner;
  return owner && unmeasuredCleansingCadenceOwner(synsem, undefined, true) === owner ? owner : undefined;
}

/** This selected care occurrence is not an unquantified medicine. A
 * material/Activity relationship must have been selected on its actual
 * Action by the registered Event producer, before graph projection. */
export function selectedInstructionOnlyCare(sign: HpsgSign): AdviceFrame | undefined {
  const s = sign.synsem;
  const elapsed = selectedElapsedCareOwner(s);
  if (elapsed) return elapsed;
  const { head, valence, cont } = s;
  const actions = valence.instructionActions, frame = actions?.[0], directive = valence.instructionDirectives?.[0];
  // A closed condition keeps the selected action and site inside its
  // own consequent. That move cannot turn an undosed care step into a
  // medication administration, or put its guard on the following dose.
  const scoped = cont.scopeClosed && cont.scopedAdministrations?.length === 1 && cont.scopedAdministrations[0];
  const site = scoped && scoped.site, condition = scoped && scoped.condition;
  if (site && condition && frame && actions?.length === 1 && valence.instructionDirectives?.length === 1 &&
      directive?.frame === frame && !directive.dependent && directive.activityForm !== "nonfinite" &&
      !head.dose && !head.route && !head.method && !head.schedule && !valence.prn && !cont.clinicalAdjunct &&
      !scoped.head.dose && !scoped.head.route && !scoped.head.method && !scoped.head.schedule &&
      condition.frames?.length === 1 && condition.frames[0] === frame && condition.predicateDaughter?.predicate &&
      condition.targetStart === frame.span.start && condition.targetEnd === frame.span.end &&
      frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
      frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Site && !frame.args[0].quantity &&
      site.attachmentClass === "procedure" && site.actionOwner === frame && selectsProcedureSiteArgument(frame, site)) {
    const definition = selectedLexicalActionDefinition(frame);
    if (definition?.procedural && procedureWithoutSelectedDose(frame, definition)) return frame;
  }
  if (!frame || actions?.length !== 1 || valence.instructionDirectives?.length !== 1 ||
      !directive || directive.frame !== frame || directive.dependent || directive.activityForm === "nonfinite" ||
      frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      head.dose || head.route || valence.prn || valence.instructionReferences?.length ||
      valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      cont.utterance || cont.guard || cont.clinicalAdjunct || sign.warnings?.length ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return;
  const definition = selectedLexicalActionDefinition(frame);
  // A definition can license a measured use elsewhere. Only its actual
  // procedure Method or dose-free lexical occurrence is authority here.
  if (!definition?.procedural || !(head.method ? head.method.headClass === "procedure" &&
      selectedActionOwnsMethod(frame, head.method) : procedureWithoutSelectedDose(frame, definition))) return;
  const timing = head.schedule;
  if (timing) {
    if (timing.attachmentClass !== "procedure" || !timing.activityTiming?.length) return;
    for (const key of Object.keys(timing))
      if (key !== "activityTiming" && key !== "sourceRanges" && key !== "attachmentClass") return;
  }
  const occurrences = selectedActionOccurrences(actions);
  // A registered complete local Activity is a positive procedure-only
  // receipt, not a new medicinal occurrence. The original independent
  // closure proves the other local arguments; nested measured medicine
  // and any actual Amount remain outside this unmeasured publication.
  if (!frame.args.some(arg => arg.role === AdviceArgumentRole.Amount) && closedIndependentProcedure(sign) &&
      (!cont.eventSelections?.length && closedGovernedActivitySeries(s) === frame ||
      cont.eventSelections?.some(event => event.owner && occurrences.current(event.owner) === frame &&
        event.representation === "instruction" && selectedEventBindingClosed(event.owner, event) &&
        !event.administration && !event.inheritedAdministration && !event.condition && !event.daughters.some(daughter => daughter.unresolved || daughter.nominal.actionSynsem?.head.dose) &&
        event.arguments?.some(arg => frame.args.indexOf(arg) >= 0 && arg.role === AdviceArgumentRole.Activity &&
          (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After))))) return frame;
  if (frame.predicate.semanticClass !== "cleanse") return;
  let fluid = false, use = false;
  for (const argument of frame.args) {
    if (argument.quantity) return;
    if (argument.role === AdviceArgumentRole.Site) {
      const site = valence.site;
      if (!site?.actionOwner || occurrences.current(site.actionOwner) !== frame ||
          !selectsProcedureSiteArgument(frame, site)) return;
      continue;
    }
    const kind = (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
      argument.relation === AdviceRelation.With && (argument.conceptId === "water" || argument.conceptId === "clean_water") ? "fluid" :
      argument.role === AdviceArgumentRole.Activity && argument.conceptId === "use" &&
      (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After) ? "use" : undefined;
    if (!kind || !cont.eventSelections?.some(event => event.representation === "instruction" &&
        event.owner && occurrences.current(event.owner) === frame && !event.condition &&
        event.arguments && event.arguments.indexOf(argument) >= 0 && event.daughters.length === 1)) return;
    if (kind === "fluid") fluid = true;
    else use = true;
  }
  return fluid || use && valence.site ? frame : undefined;
}

/** Only its full original source may serve as a standalone operand. */
export function selectedElapsedCareSource(sign: HpsgSign): AdviceFrame | undefined {
  const owner = selectedElapsedCareOwner(sign.synsem);
  if (owner && owner.span.start === sign.tokens[0].sourceStart &&
      owner.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd &&
      sign.consumedTokenIndices.length === sign.span.end - sign.span.start && !sign.warnings?.length &&
      closedOperand(sign) && selectedDirectiveClosure(sign).closed) return owner;
}

/** A complete selected anatomical Action keeps its own local
 * cadence/indication across an independent utterance boundary. */
export function closedLocalSiteQualifier(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem, site = valence.site;
  const actions = valence.instructionActions, owner = site?.actionOwner;
  if (!owner || actions?.length !== 1 || actions[0] !== owner || !site ||
      site.attachmentClass !== "procedure" || site.destination || site.coordination ||
      head.method || head.dose || head.route || cont.utterance || cont.condition || cont.guard ||
      cont.clinicalAdjunct || cont.coordinationMarker || valence.instructionCondition ||
      valence.instructionConditionAntecedents?.length || valence.instructionReferences?.length ||
      owner.polarity || owner.modality || owner.span.start !== sign.tokens[0].sourceStart ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return false;
  if (selectedElapsedCareSource(sign) === owner) return true;
  const siteArgument = owner.args[0];
  if (siteArgument?.role !== AdviceArgumentRole.Site || !siteArgument.span) return false;
  if (site.coding?.code) {
    if (siteArgument.coding?.code !== site.coding.code || siteArgument.coding.system !== site.coding.system) return false;
  } else if (!siteArgument.conceptId || !siteArgument.normalized || siteArgument.coding ||
      !site.lookupRequest || site.lookupRequest.isProbe || site.text !== siteArgument.normalized ||
      (site.nominalRange ?? site.range)?.start !== siteArgument.span.start || site.range?.end !== siteArgument.span.end) return false;
  if (head.schedule && valence.temporal?.independentCadence && valence.temporal.recurrenceRanges?.length &&
      owner.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd && ownsLocalClockLimits(sign, owner)) return true;
  // These qualifiers were discharged into the Action itself, not into the
  // independent medication schedule. An unresolved complement cannot close.
  if (!head.schedule && !valence.prn && owner.args.length > 1 && owner.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd) {
    let end = siteArgument.span.end, indicated = false;
    for (let i = 1; i < owner.args.length; i++) {
      const arg = owner.args[i];
      if (!arg.span || arg.span.start < end) return false;
      if (ownsProcedureIndication(owner, arg)) indicated = true;
      else if (!isCadenceArgument(arg)) return false;
      end = arg.span.end;
    }
    return indicated && end === owner.span.end;
  }
  if (siteArgument.span.end !== owner.span.end) return false;
  const ranges = valence.temporal?.recurrenceRanges, indications = valence.prn;
  const cadence = head.schedule && valence.temporal?.independentCadence && ranges?.length === 1
    ? ranges[0] : undefined;
  const need = indications?.enabled && !indications.conditional && !indications.reasonText
    ? indications.sourceRange : undefined;
  if ((!cadence && !need) || head.schedule && !cadence || indications && !need) return false;
  let offset = 0, end = owner.span.end;
  while (offset < sign.tokens.length && sign.tokens[offset].sourceEnd <= end) offset++;
  if (cadence) {
    if (sign.tokens[offset]?.sourceStart !== cadence.start) return false;
    end = cadence.end;
    while (offset < sign.tokens.length && sign.tokens[offset].sourceEnd <= end) offset++;
    if (sign.tokens[offset - 1]?.sourceEnd !== end) return false;
  }
  if (need) {
    if (sign.tokens[offset]?.sourceStart !== need.start) return false;
    end = need.end;
    while (offset < sign.tokens.length && sign.tokens[offset].sourceEnd <= end) offset++;
  }
  return offset === sign.tokens.length && end === sign.tokens[offset - 1]?.sourceEnd;
}

/** A procedure can own its final Activity through an explicit relation to
 * a separate Action. The governor's lexical span need not include that Action. */
export function independentNestedProcedureEvent(s: HpsgSynsem) {
  const { valence, head, cont } = s;
  const actions = valence.instructionActions, events = cont.eventSelections, links = cont.instructionRelations;
  if (actions?.length !== 1 || events?.length !== 1 || links?.length !== 1 || head.dose || head.schedule ||
      valence.instructionReferences?.length || s.nonlocal?.scopeRequirements?.length) return;
  const frame = actions[0], event = events[0], link = links[0], daughter = event.daughters[0];
  const nested = daughter?.nominal.action;
  if (event.kind !== "complement" || event.daughters.length !== 1 || event.condition || event.timing ||
      event.owner !== frame || frame.span.end > event.source.start || !nested || !daughter.nominal.actionSynsem ||
      nested.span.end !== event.source.end || !link.from.action || !link.to.action || link.kind !== daughter.relation ||
      selectedActionOrigin(link.from.action) !== selectedActionOrigin(frame) ||
      selectedActionOrigin(link.to.action) !== selectedActionOrigin(nested)) return;
  return event;
}

/** A finite directive's own governed Activities can be closed in its lexical
 * row rather than composed from separate Event daughters. Read the spans
 * and roles actually selected by the registered head in either case. */
export function closedGovernedActivitySeries(synsem: HpsgSynsem): AdviceFrame | undefined {
  const { head, valence } = synsem, frames = valence.instructionActions, directive = valence.instructionDirectives?.[0];
  if (frames?.length !== 1 || !directive || valence.instructionDirectives?.length !== 1 ||
      directive.frame !== frames[0] || directive.dependent || directive.activityForm === "nonfinite" ||
      head.method || head.dose || head.schedule || head.route || valence.prn || valence.site ||
      valence.instructionReferences?.length || synsem.nonlocal?.scopeRequirements?.length) return;
  const frame = frames[0], definition = selectedLexicalActionDefinition(frame);
  if (!frame.args.length || frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      !definition?.procedural) return;
  let end = directive.head.end, activity = false, nonActivity = false, material = false;
  const origin = selectedActionOrigin(frame);
  const lexicalTime = procedureWithoutSelectedDose(frame, definition) &&
    frame.args.some(arg => arg.role === AdviceArgumentRole.Time &&
      (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After));
  let duration = false;
  for (const arg of frame.args) {
    if (!arg.span || arg.span.end <= arg.span.start || arg.medicationReferenceI18n || arg.administrationSiteReference) return;
    // A multiword or compound lexical head can include the start of its
    // own coded direct Object. No later or re-assigned argument can overlap.
    if (arg.span.start < end && !(arg === frame.args[0] && arg === origin.args[0] &&
        arg.role === AdviceArgumentRole.Object && arg.conceptId && !arg.relation && !arg.quantity &&
        arg.span.start >= directive.head.start && arg.span.end >= directive.head.end)) return;
    if (arg.role === AdviceArgumentRole.Activity && arg.relation) {
      activity = true;
    } else if (lexicalTime && origin.args.indexOf(arg) >= 0 &&
        (arg.role === AdviceArgumentRole.Time && (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After) ||
         arg.role === AdviceArgumentRole.Duration && arg.quantity?.unit && (!arg.relation || arg.relation === AdviceRelation.For))) {
      duration ||= arg.role === AdviceArgumentRole.Duration;
    } else {
      // The originating lexical production can select Material before an
      // Activity without posting a separate Event daughter. Verify all
      // original arguments, not a relation inferred from their display.
      if (arg.quantity || origin.args.indexOf(arg) < 0) return;
      if ((arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance) && arg.relation)
        material = true;
      else if (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme || arg.relation) return;
      nonActivity = true;
    }
    end = arg.span.end;
  }
  const exact = origin.span.start === frame.span.start && origin.span.end === frame.span.end &&
    frame.args.every(arg => origin.args.indexOf(arg) >= 0);
  if (end === frame.span.end && lexicalTime && exact && !activity && (!nonActivity || material || duration)) return frame;
  if (end === frame.span.end && activity && !lexicalTime && frame.args.length > 1 &&
      (!nonActivity || procedureWithoutSelectedDose(frame, definition) && exact &&
      frame.args.some(arg => arg.role === AdviceArgumentRole.Activity &&
        (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)))) return frame;
}

/** The original ordered operation alone supplies the endpoints. All
 * receivers share that proof; local guards, amount and extent are checked
 * only by the receiver that owns them. */
export function selectedOrderedProcedureActions(sign: HpsgSign): readonly AdviceFrame[] | undefined {
  const frames = sign.synsem.valence.instructionActions, links = sign.synsem.cont.instructionRelations;
  if (sign.construction?.kind !== "procedure-sequence" || !frames || !links?.length ||
      links.length + 1 !== frames.length) return;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i], edge = links[i - 1];
    if (!selectedLexicalActionDefinition(frame)?.procedural || frame.polarity || frame.modality ||
        frame.force !== AdviceForce.Sequence ||
        i > 0 && (edge.kind !== AdviceRelation.Then || edge.implicit || edge.from.action !== frames[i - 1] ||
          edge.to.action !== frame || frames[i - 1].span.end > edge.sourceRange.start ||
          edge.sourceRange.end > frame.span.start)) return;
  }
  return frames;
}

/** A registered terminal Utterance closure consumes its connector without
 * extending the selected Action's own authored extent. Both lexical and
 * Event-based procedure closure read that same original terminal. */
function closedProcedureSourceEnd(sign: HpsgSign, frame: AdviceFrame): boolean {
  return frame.span.end === sign.tokens[sign.tokens.length - 1]?.sourceEnd ||
    sign.construction?.operation === "compose-utterance" &&
    sign.construction.rightType === "connector-sign" &&
    frame.span.end === sign.tokens[sign.tokens.length - 2]?.sourceEnd;
}

/** A procedural conjunction can carry the rendering of its local Events
 * without opening a medication schedule. Check each timing against the
 * actual Event, argument and occurrence before closing that conjunction. */
export function onlyProcedureActivityEvents(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem, schedule = head.schedule;
  const events = cont.eventSelections, frames = valence.instructionActions;
  if (!schedule || schedule.attachmentClass !== "procedure" ||
      !onlyDefinedFields(schedule, ["attachmentClass", "activityTiming", "sourceRanges"]) ||
      !events?.length || !frames?.length ||
      !schedule.activityTiming?.length || schedule.sourceRanges?.length !== events.length) return false;
  const owners = selectedActionOccurrences(frames);
  const selected = new Set<typeof schedule.activityTiming[number]>();
  for (let i = 0; i < events.length; i++) {
    const e = events[i], owner = e.owner, arg = e.arguments?.[0], at = e.timing?.schedule.activityTiming;
    if (!owner || owners.current(owner) !== owner || e.representation !== "instruction" || e.daughters.length !== 1 ||
        e.daughters[0].nominal.kind !== "activity" || !arg || arg.role !== AdviceArgumentRole.Activity ||
        owner.args.indexOf(arg) < 0 || e.timing?.arguments?.[0] !== arg || !at || at.length !== 1 ||
        at[0].activity !== e.daughters[0].nominal.temporalActivity ||
        e.daughters[0].relation !== arg.relation || at[0].relation !== arg.relation ||
        e.source.start !== schedule.sourceRanges[i].start || e.source.end !== schedule.sourceRanges[i].end) return false;
    selected.add(at[0]);
  }
  // Rendering may deduplicate equal descriptors; each retained one must
  // still be an actual selected daughter's value, not a free Event.
  const outstanding = new Set(selected);
  for (const timing of schedule.activityTiming) {
    if (!selected.has(timing)) return false;
    outstanding.delete(timing);
  }
  for (const timing of outstanding)
    if (!schedule.activityTiming.some(retained => equalStructuredValues(retained, timing))) return false;
  return true;
}

/** Read the original lexical action capability, not the spelling of the verb. */
export function finiteUndosedActivityHead(frame: AdviceFrame): boolean {
  const def = selectedLexicalActionDefinition(frame);
  return !!def?.procedural && frame.force === AdviceForce.Sequence && !frame.polarity && !frame.modality &&
    procedureWithoutSelectedDose(frame, def);
}
/** A finite non-administration head keeps its original direct complements and
 * its own selected Activity. It owes no additional Object or Site. */
export function closedFiniteProcedureActivity(sign: HpsgSign, offset = 0): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem, frames = valence.instructionActions;
  const f = frames?.length === 1 && frames[0], d = valence.instructionDirectives?.[0];
  if (!f || !d || d.frame !== f || d.activityForm === "nonfinite" || d.dependent ||
      valence.instructionDirectives?.length !== 1 || cont.utterance || cont.guard || cont.condition ||
      cont.clinicalAdjunct || valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      valence.instructionWithholding?.length || valence.instructionReferences?.length || nonlocal?.scopeRequirements?.length ||
      head.dose || head.method || head.route || valence.site || !finiteUndosedActivityHead(f) ||
      f.span.start !== sign.tokens[offset]?.sourceStart ||
      !closedProcedureSourceEnd(sign, f) || sign.warnings?.length ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return false;
  if (!cont.eventSelections?.length)
    return closedGovernedActivitySeries(sign.synsem) === f && f.args.some(arg => arg.role === AdviceArgumentRole.Activity);
  if (!onlyProcedureActivityEvents(sign)) return false;
  const event = cont.eventSelections[0];
  if (!event || cont.eventSelections?.length !== 1 || !event.arguments || event.owner !== f ||
      event.administration || event.inheritedAdministration || event.condition ||
      event.daughters.some(d => d.unresolved || d.nominal.actionSynsem?.head.dose) || !selectedEventBindingClosed(f, event)) return false;
  const original = selectedActionOrigin(f);
  if (f.args.length !== original.args.length + 1 || f.args[original.args.length] !== event.arguments[0]) return false;
  for (let i = 0; i < original.args.length; i++) {
    const arg = original.args[i];
    if (arg !== f.args[i] || (arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Theme) ||
        arg.relation || arg.quantity || arg.medicationReferenceI18n || arg.administrationSiteReference ||
        !arg.span || arg.span.end > event.source.start) return false;
  }
  // A coextensive projection may retain the Event wording alone. An
  // authored direct Object must also be published on this very head.
  return !original.args.length || !!valence.instructions?.some(row => (row.frames?.indexOf(f) ?? -1) >= 0);
}

/** Check the original Event/Action owners; a local procedure remains
 * independent across an authored delimiter, not a medication or scope donor. */
export function closedIndependentProcedure(sign: HpsgSign, independent?: HpsgClauseContext, offset = 0): boolean {
  const { head, valence, cont } = sign.synsem, frames = valence.instructionActions;
  if (closedFiniteProcedureActivity(sign, offset)) return true;
  // Scope is also used for non-predicate arguments. Only an authored
  // antecedent selecting these very Actions is a guarded procedure.
  const predicate = sign.construction?.operation === "scope" && cont.scopeClosed && cont.scopedAdministrations?.length === 1
    ? cont.scopedAdministrations[0].condition : undefined;
  const scoped = !!(frames?.length && predicate?.frames?.length === frames.length &&
    predicate.targetStart === frames[0].span.start && predicate.targetEnd === frames[frames.length - 1].span.end &&
    (predicate.sourceStart === sign.tokens[offset]?.sourceStart && predicate.sourceEnd <= predicate.targetStart &&
       predicate.targetEnd === sign.tokens[sign.tokens.length - 1].sourceEnd ||
     frames[0].predicate.semanticClass !== "prepare" && predicate.targetStart === sign.tokens[offset]?.sourceStart && predicate.targetEnd <= predicate.sourceStart &&
       predicate.sourceEnd === sign.tokens[sign.tokens.length - 1].sourceEnd));
  // An already composed ordered procedure may have a distinct guard on
  // each member. Each link and guard must select its actual local Actions;
  // a pending condition, pooled indication or measured host is not closed.
  const order = cont.instructionRelations;
  if (sign.construction?.kind === "procedure-sequence" && frames && order?.length &&
      order.length + 1 === frames.length && valence.instructionConditionAntecedents?.length &&
      !head.dose && !head.schedule && !valence.prn && !valence.instructionReferences?.length &&
      !cont.utterance && !cont.clinicalAdjunct && !valence.instructionCoordinations?.length &&
      closedOperand(sign) && selectedDirectiveClosure(sign).closed) {
    const ordered = selectedOrderedProcedureActions(sign);
    if (!ordered) return false;
    const owners = new Set(ordered);
    for (const guard of valence.instructionConditionAntecedents) {
      if (!guard.frames?.length) return false;
      for (const frame of guard.frames) if (!owners.has(frame)) return false;
    }
    return true;
  }
  if (frames && (frames.length > 1 || scoped)) {
    const links = valence.instructionCoordinations ?? [], directives = valence.instructionDirectives;
    const coordinated = scoped || sign.construction?.operation === "coordinate-actions" ||
      offset && sign.construction?.kind === "head-marker" && sign.construction.rightType === "coordination-phrase";
    const localEvents = !scoped && !!head.schedule && onlyProcedureActivityEvents(sign);
    if (!coordinated || links.length + 1 !== frames.length ||
        head.dose || head.schedule && !localEvents || cont.utterance || cont.condition || cont.guard || cont.clinicalAdjunct ||
        valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length && !scoped ||
        valence.instructionReferences?.length || sign.synsem.nonlocal?.scopeRequirements?.length ||
        !directives || directives.length !== frames.length || !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return false;
    // The registered positive coordination can join bare/located care as
    // well as Material-bearing care. Retain its own selected Method (not a
    // separate administration) and the exact arguments on each daughter.
    const localCoordination = !scoped && (!head.method && !head.route ||
      procedureOwnsMethodRoute(head, frames, valence.site));
    const positions = new Map<AdviceFrame, number>(), withMaterial = new Set<AdviceFrame>();
    const activityOwners = new Set<AdviceFrame>();
    for (const event of cont.eventSelections ?? []) {
      if (localEvents && event.owner) activityOwners.add(event.owner);
      if (!event.owner || event.representation !== "instruction" || event.timing || event.condition) continue;
      for (const argument of event.arguments ?? []) if ((argument.relation === AdviceRelation.With &&
          (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance) ||
          scoped && argument.role === AdviceArgumentRole.Activity &&
            (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After)) &&
          event.owner.args.indexOf(argument) >= 0) withMaterial.add(event.owner);
    }
    for (let k = 0; k < frames.length; k++) {
      const frame = frames[k], directive = directives[k], def = selectedLexicalActionDefinition(frame);
      if (scoped && predicate?.frames?.[k] !== frame ||
          localEvents && (directive.dependent || selectedActionDoseArgument(frame))) return false;
      // The scoped frame itself can own a lexical Substance without a
      // separate Event sign. A timed Event may refer to this same guard.
      const warning = localEvents && directAvoidanceNominal(frame);
      const timed = activityOwners.has(frame);
      const lexical = localCoordination && def && !selectedActionDoseArgument(frame) &&
        (frame.args.length || procedureWithoutSelectedDose(frame, def)) &&
        !directive.dependent && frame.args.every(arg => selectedActionOrigin(frame).args.indexOf(arg) >= 0 &&
          (arg.role === AdviceArgumentRole.Manner || arg.role === AdviceArgumentRole.Site) &&
          !arg.quantity && !arg.medicationReferenceI18n && !arg.administrationSiteReference);
      let ownsLocal = !!warning || timed || !!lexical || withMaterial.has(frame);
      if (scoped) for (const argument of frame.args) {
        if (!argument.span || argument.span.start < frame.span.start || argument.span.end > frame.span.end ||
            argument.medicationReferenceI18n || argument.administrationSiteReference) return false;
        if (argument.relation === AdviceRelation.With && (argument.role === AdviceArgumentRole.Material ||
            argument.role === AdviceArgumentRole.Substance) || argument.role === AdviceArgumentRole.Activity &&
            (argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After)) ownsLocal = true;
      }
      // Some procedural verbs also name an administration method. The
      // registered head may do both; this scoped reading selected only the
      // original instruction directives, with no Dose or administration Method.
      if (!ownsLocal || !def?.procedural || def.primaryAdministrationHead && !lexical && (!(scoped || timed) || head.method?.headClass === "administration") ||
          directive.frame !== frame || directive.activityForm === "nonfinite" || !warning && frame.force !== AdviceForce.Sequence ||
          frame.polarity || frame.modality || k && frames[k - 1].span.end > frame.span.start) return false;
      positions.set(frame, k);
    }
    const used = new Set<AdviceFrame>();
    for (const link of links) {
      const k = positions.get(link.left);
      if (k === undefined || frames[k + 1] !== link.right || link.implicit ||
          link.left.span.end > link.sourceRange.start || link.sourceRange.end > link.right.span.start ||
          used.has(link.left)) return false;
      used.add(link.left);
    }
    return scoped || frames[0].span.start === sign.tokens[offset]?.sourceStart &&
      frames[frames.length - 1].span.end === sign.tokens[sign.tokens.length - 1].sourceEnd;
  }
  // A projection of the lexical head still owes its Activities. Only the
  // complete original row, with no external scope, closes this port.
  if (!cont.condition && !cont.guard && !cont.utterance && !cont.clinicalAdjunct && !cont.eventSelections?.length &&
      !valence.instructionCondition && !valence.instructionConditionAntecedents?.length && !sign.warnings?.length) {
    const direct = closedGovernedActivitySeries(sign.synsem);
    if (direct && direct.span.start === sign.tokens[offset]?.sourceStart &&
        closedProcedureSourceEnd(sign, direct) &&
        closedOperand(sign) && selectedDirectiveClosure(sign).closed) return true;
  }
  const localAmount = head.dose?.actionBinding;
  if (frames?.length !== 1 || head.dose && (!localAmount?.preparation || localAmount.administration) || head.method?.headClass === "administration" ||
      head.schedule && head.schedule.attachmentClass !== "procedure" ||
      cont.utterance || cont.condition || cont.guard || cont.clinicalAdjunct ||
      valence.prn || valence.instructionCondition || valence.instructionConditionAntecedents?.length ||
      !cont.eventSelections?.length || !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return false;
  const frame = frames[0];
  if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
      frame.span.start !== sign.tokens[offset]?.sourceStart) return false;
  const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
  if (!closedProcedureSourceEnd(sign, frame)) return !sign.warnings?.length &&
    sign.consumedTokenIndices.length === sign.span.end - sign.span.start && independentNestedProcedureEvent(sign.synsem)?.source.end === end;
  let activity = false, material = false, scopedMaterial = false, amountClosed = false;
  const arguments_ = new Set(frame.args);
  for (const event of cont.eventSelections) {
    if (event.owner !== frame || event.representation !== "instruction") continue;
    for (const arg of event.arguments ?? []) {
      if (!arguments_.has(arg)) continue;
      if (arg.role === AdviceArgumentRole.Activity &&
          (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After)) activity = true;
      if ((arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance) && arg.relation) {
        // Local procedure closure observes the original selected material,
        // independent of accompaniment, location or exclusion. Only the
        // existing With equation can discharge a physical Amount.
        scopedMaterial = true;
        if (arg.relation === AdviceRelation.With) {
          material = true;
          if (localAmount?.frame === frame && argumentContainsAmountOccurrence(arg, localAmount.argument))
            amountClosed = true;
        }
      }
    }
  }
  // A quantity and its own material can be one selected lexical complement.
  // The next actual Activity is separate and closes on that same finite head.
  const origin = selectedActionOrigin(frame);
  // The lexical material may not have a separately published Event row.
  // It is still the original argument on this exact closed procedure.
  const lexicalMaterial = !head.dose && !!selectedLexicalActionDefinition(origin)?.procedural &&
    origin.args.some(arg => arguments_.has(arg) && !!arg.relation && !!arg.span &&
      arg.span.end === origin.span.end && arg.span.start >= origin.span.start &&
      (arg.role === AdviceArgumentRole.Material || arg.role === AdviceArgumentRole.Substance) &&
      !arg.quantity && !arg.medicationReferenceI18n && !arg.administrationSiteReference &&
      selectedActionAttachment(frame, undefined, head.method, arg) === "procedure");
  if (activity && !material && (selectedQualifiedMaterialEnd(frame) === origin.span.end || lexicalMaterial) &&
      valence.instructionDirectives?.length === 1 && valence.instructionDirectives[0].frame === frame &&
      !valence.instructionDirectives[0].dependent && valence.instructionDirectives[0].activityForm !== "nonfinite" &&
      !valence.instructionReferences?.length && !sign.synsem.nonlocal?.scopeRequirements?.length) {
    material = true;
    const theme = localAmount?.argument;
    if (head.dose?.attachmentClass === "procedure" && localAmount?.preparation === "theme" &&
        !localAmount.administration && localAmount.frame === frame && theme?.role === AdviceArgumentRole.Theme &&
        arguments_.has(theme) && theme.quantity?.value === head.dose.value && theme.quantity?.unit === head.dose.unit) return true;
  }
  if (!head.dose && activity && (material || scopedMaterial)) return true;
  // A selected local Site can close the same independent procedure as
  // material. Both arguments must belong to this exact finite Action.
  const ownSite = valence.site, directive = valence.instructionDirectives?.[0];
  if (!head.dose && activity && !material && frame.args.length === 2 &&
      ownSite?.actionOwner === frame && ownSite.attachmentClass === "procedure" &&
      !ownSite.administrationOwner && !ownSite.coordination && ownSite.range &&
      valence.instructionDirectives?.length === 1 && directive?.frame === frame &&
      directive.activityForm !== "nonfinite" && !directive.dependent &&
      !valence.instructionReferences?.length && !sign.synsem.nonlocal?.scopeRequirements?.length &&
      selectedLexicalActionDefinition(frame)?.procedural &&
      (!head.method || head.method.procedureHead && selectedActionOwnsMethod(frame, head.method))) {
    for (const argument of frame.args)
      if (ownsProcedureSite(argument, ownSite) && !argument.quantity && !argument.administrationSiteReference &&
          !argument.medicationReferenceI18n) return true;
  }
  if (!material || valence.instructionReferences?.length ||
      sign.synsem.nonlocal?.scopeRequirements?.length || hasOpenInstructionDirective(sign.synsem)) return false;
  const definition = selectedLexicalActionDefinition(frame);
  if (!definition?.procedural || definition.primaryAdministrationHead &&
      (head.dose || selectedActionAttachment(frame, head.dose, head.method) !== "procedure" ||
       valence.instructionDirectives?.length !== 1 || valence.instructionDirectives[0].frame !== frame ||
       valence.instructionDirectives[0].activityForm === "nonfinite")) return false;
  // A measured substance is an argument of this closed procedure, not
  // an outstanding medication Amount. Its original local Site stays put.
  let hasSite = false;
  for (const arg of frame.args) {
    if (!arg.span || arg.span.start < frame.span.start || arg.span.end > frame.span.end ||
        arg.medicationReferenceI18n || arg.administrationSiteReference) return false;
    if (arg.role === AdviceArgumentRole.Site && !arg.relation) hasSite = true;
    else if (arg === localAmount?.argument && arg.role === AdviceArgumentRole.Amount && amountClosed &&
        !!arg.quantity && arg.quantity.unit === head.dose?.unit && arg.quantity.value === head.dose?.value) continue;
    else if (arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Substance) return false;
  }
  // An independent marker must leave the selected Activity on its
  // material procedure, not close the shorter material-only reading.
  if (!head.dose && !hasSite && independent && sign.span.end < independent.limit) {
    const relation = resolveAdviceRelationSurface(normalizeTokenLower(independent.tokens[sign.span.end]));
    if (relation === AdviceRelation.Before || relation === AdviceRelation.After) return false;
  }
  return head.dose ? amountClosed && arguments_.has(localAmount!.argument) : hasSite ||
    (!head.method || !!head.method.procedureHead && selectedActionOwnsMethod(frame, head.method)) &&
    valence.instructionDirectives?.length === 1 && valence.instructionDirectives[0].frame === frame &&
    valence.instructionDirectives[0].activityForm !== "nonfinite";
}

/** One complete procedural Action can receive a predicate independently of
 * any medication. Its selected argument Events stay on that same Action. */
export function unmeasuredProcedureRecipient(sign: HpsgSign, context?: HpsgClauseContext): boolean {
  const { head, valence, cont } = sign.synsem;
  return valence.instructionActions?.length === 1 && !head.dose && !head.schedule &&
    !cont.scopeClosed && closedIndependentProcedure(sign, context);
}

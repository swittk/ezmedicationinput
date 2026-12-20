import { isCadenceArgument } from "../timing-coding";
import { hasAdviceArgumentFacts } from "../advice";
import { AdviceArgumentRole, AdviceRelation, type AdviceFrame } from "../types";
import { hasOpenActionDose, ownsProcedureIndication, selectedRelativeClockChoice } from "./action-binding";
import { hasOpenInstructionDirective } from "./action-directives";
import { hasOpenInstructionRelation } from "./instruction-relations";
import type { HpsgSign, HpsgSynsem, HpsgInstructionRelationMarker } from "./signature";
import { nativeSourceMeaning } from "./source-history";
import { measuredIndication, pendingConditionalTarget, selectedDirectiveClosure, type NativeUnificationSource } from "./unification";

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

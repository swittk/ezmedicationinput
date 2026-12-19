import { hasAdviceArgumentFacts } from "../advice";
import { AdviceArgumentRole, AdviceRelation } from "../types";
import { hasOpenActionDose, ownsProcedureIndication } from "./action-binding";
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
// None of these open slots can be discharged by selecting the calendar
// targets or by inheriting a dose owner after local scope composition.
export function closedScope(s: HpsgSynsem): boolean {
  return !s.nonlocal?.scopeRequirements?.length && !s.cont.coordinationMarker &&
    !s.valence.opaqueInstruction && !s.valence.instructionCondition && !s.valence.maximumBound &&
    !s.valence.instructionSiteEllipsis && (!s.cont.eventSyntax || s.cont.eventSyntax.kind === "phrase");
}
export function closedValence(s: HpsgSynsem, lateralComplement = false, doseOwner?: HpsgSynsem,
  selectedRelation?: HpsgInstructionRelationMarker): boolean {
  return closedScope(s) &&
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
    const incoming = "procedure" in s ? undefined : s.incoming;
    if (incoming || s.terminal?.some(link => link.kind === AdviceRelation.Then)) return false;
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

/** A complete selected anatomical Action keeps its own local
 * cadence/indication across an independent utterance boundary. */
export function closedLocalSiteQualifier(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem, site = valence.site;
  const actions = valence.instructionActions, owner = site?.actionOwner;
  if (!owner || actions?.length !== 1 || actions[0] !== owner || !site?.coding?.code ||
      site.attachmentClass !== "procedure" || site.destination || site.coordination ||
      head.method || head.dose || head.route || cont.utterance || cont.condition || cont.guard ||
      cont.clinicalAdjunct || cont.coordinationMarker || valence.instructionCondition ||
      valence.instructionConditionAntecedents?.length || valence.instructionReferences?.length ||
      owner.polarity || owner.modality || owner.span.start !== sign.tokens[0].sourceStart ||
      !closedOperand(sign) || !selectedDirectiveClosure(sign).closed) return false;
  const siteArgument = owner.args[0];
  if (siteArgument?.role !== AdviceArgumentRole.Site || !siteArgument.span ||
      siteArgument.coding?.code !== site.coding.code || siteArgument.coding.system !== site.coding.system) return false;
  const manner = owner.args[1];
  if (!head.schedule && !valence.prn && owner.args.length === 2 && manner.role === AdviceArgumentRole.Manner &&
      manner.span && siteArgument.span.end <= manner.span.start && manner.span.end === owner.span.end &&
      owner.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd && ownsProcedureIndication(owner, manner)) return true;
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

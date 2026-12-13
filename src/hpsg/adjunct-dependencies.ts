import { canPlanNativeUnification } from "./native-unification-context";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame, type TextRange } from "../types";
import { equalStructuredValues } from "../stable-structure";
import { selectedActionOrigin, selectedActionPredecessor } from "./action-binding";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgClosedInstructionCondition, HpsgSign, HpsgSynsem } from "./signature";
import { utteranceAdjunctSigns } from "./utterance-model";

interface Selection {
  owner: AdviceFrame;
  nominal: TextRange;
  extent: TextRange;
}

interface GovernedTime extends Selection {
  sign: HpsgSign;
  selections: Selection[];
  complete: boolean;
}

function only(value: object | undefined, keys: readonly string[]): boolean {
  if (!value) return true;
  for (const key in value)
    if ((value as Record<string, unknown>)[key] !== undefined && keys.indexOf(key) < 0) return false;
  return true;
}

/** Restrict the proof to a resolved sequence with an explicit
 * calendar selection for every hold. An unmarked choice can still
 * use the bare nominal as a daughter of an extended weekday Time. */
function governedTime(sign: HpsgSign): GovernedTime | undefined {
  if (sign.type !== "utterance-adjunct-phrase" && sign.type !== "head-marker-phrase" &&
      sign.type !== "procedure-sequence-phrase") return undefined;
  const { head, valence, cont, nonlocal } = sign.synsem;
  const clinical = cont.clinicalAdjunct, target = clinical?.conditionTarget;
  const holds = valence.instructionWithholding, links = cont.instructionRelations;
  if (!clinical || !target || !holds?.length) return undefined;
  const markers = cont.instructionRelationMarkers;
  if (sign.type === "utterance-adjunct-phrase") {
    if (clinical.programBoundary?.kind !== "then" || markers) return undefined;
  } else {
    // A separately attached suffix requires a real, explicit incoming
    // link. Its only other marker can be the trailing implicit delimiter.
    if (clinical.programBoundary || holds.length !== 1 || !markers?.length ||
        markers[0].kind !== "then" || markers[0].implicit ||
        markers[0].sourceRange.end > holds[0].frame.span.start ||
        markers.length > 2 || markers[1] && (!markers[1].implicit ||
          markers[1].kind !== "then" || markers[1].sourceRange.start < holds[0].frame.span.end)) return undefined;
  }
  if (!only(head, ["route"]) || head.route && head.route.attachmentClass !== "procedure" ||
      valence.site?.lateralComplementRequired || !only(nonlocal, ["scopeRequirements"]) || nonlocal?.scopeRequirements?.length ||
      !only(valence, ["site", "temporal", "instructions", "instructionActions",
        "instructionDirectives", "instructionWithholding"]) ||
      !only(cont, ["clauseKind", "clinicalAdjunct", "instructionRelations", "instructionRelationMarkers"]) ||
      cont.clauseKind !== "administration" ||
      !only(clinical, ["programBoundary", "conditionTarget", "evidence", "localRanges"]) ||
      !only(valence.temporal, ["constraints"]) || valence.temporal?.constraints?.length !== holds.length ||
      clinical.localRanges.length !== holds.length || clinical.evidence.length !== holds.length ||
      (links?.length ?? 0) !== holds.length - 1 ||
      (target.members && (!only(target, ["members"]) || target.members.length !== holds.length))) return undefined;

  // A sequence is a single outward continuation. Check each actual role
  // and each explicit link in order. Do not combine different projections
  // to synthesize a reading the grammar never constructed.
  const selections: Selection[] = [];
  let complete = true;
  for (let i = 0; i < holds.length; i++) {
    const selected = calendarSelection(sign, i);
    if (!selected) return undefined;
    if (i) {
      const previous = selections[i - 1].owner, link = links![i - 1];
      if (link.kind !== "then" || link.implicit || link.from.action !== previous ||
          link.to.action !== selected.owner || link.sourceRange.start < previous.span.end ||
          link.sourceRange.end > selected.owner.span.start) return undefined;
    }
    selections.push(selected);
    if (selected.extent.start === selected.nominal.start) complete = false;
  }
  return { sign, ...selections[0], selections, complete };
}

function calendarSelection(sign: HpsgSign, index: number): Selection | undefined {
  const { cont, valence } = sign.synsem, clinical = cont.clinicalAdjunct!;
  const group = clinical.conditionTarget!, target = group.members ? group.members[index] : group;
  const holds = valence.instructionWithholding!;
  if (group.members && holds.length === 1) return undefined;
  if (!target || !only(target, ["site", "dose", "excludedWeekdays", "sourceActionRanges"]) ||
      !only(target.dose, ["unit"]) || !target.excludedWeekdays?.length) return undefined;
  const member = holds[index], owner = member.frame;
  // Equal targets may share one clinical restriction. Its ordered source
  // occurrences still select distinct Actions, Arguments and Times. Require
  // every owner to license the whole target on its own.
  const shared = !group.members && holds.length > 1;
  if (shared && (!member.target || !only(member.target, ["site", "dose"]) ||
      !equalStructuredValues(member.target.site, target.site) ||
      !equalStructuredValues(member.target.dose, target.dose))) return undefined;
  if (!only(member, ["frame", "target"]) || owner.force !== AdviceForce.Sequence ||
      owner.polarity || owner.modality || owner.predicate.semanticClass !== "withhold-administration" ||
      selectedActionPredecessor(owner) !== selectedActionOrigin(owner) ||
      target.sourceActionRanges?.length !== (shared ? holds.length : 1) ||
      !equalStructuredValues(target.sourceActionRanges[shared ? index : 0], owner.span) ||
      valence.instructionActions?.[index] !== owner || valence.instructionDirectives?.[index]?.frame !== owner)
    return undefined;
  const constraint = valence.temporal!.constraints![index];
  if (constraint.owner !== owner || constraint.selectedScope !== "procedure" ||
      !only(constraint, ["sourceRange", "value", "owner", "selectedScope"]) ||
      !equalStructuredValues(constraint.value.dayOfWeek, target.excludedWeekdays) ||
      constraint.value.sourceRanges?.length !== 1) return undefined;
  const nominal = constraint.value.sourceRanges[0], extent = constraint.sourceRange;
  const evidence = clinical.evidence[index];
  if (!equalStructuredValues(clinical.localRanges[index], extent) ||
      evidence.kind !== "calendar-exclusion" || !only(evidence, ["kind", "rule", "ranges"]) ||
      evidence.ranges.length !== 1 || !equalStructuredValues(evidence.ranges[0], extent)) return undefined;
  if (extent.start < owner.span.start || extent.start > nominal.start ||
      extent.end !== nominal.end || extent.end !== owner.span.end) return undefined;
  let found = false;
  for (const argument of owner.args) {
    if (!argument.span) return undefined;
    if (argument.role === AdviceArgumentRole.Time) {
      if (found || argument.relation !== AdviceRelation.On ||
          argument.span.start !== nominal.start || argument.span.end !== nominal.end) return undefined;
      found = true;
    } else if (argument.span.end > extent.start ||
        argument.role !== AdviceArgumentRole.Site && argument.role !== AdviceArgumentRole.Object) return undefined;
  }
  return found ? { owner, nominal, extent } : undefined;
}

/** Preserve the exact outward decisions independently of the Time's
 * internal extent. A Site projection can change a warning's attachment,
 * even if both readings ultimately exclude the same weekday. */
function sameSelection(full: GovernedTime, bare: GovernedTime): boolean {
  if (full.sign.type !== bare.sign.type || full.sign.span.start !== bare.sign.span.start ||
      full.sign.span.end !== bare.sign.span.end ||
      !equalStructuredValues(full.sign.consumedTokenIndices, bare.sign.consumedTokenIndices)) return false;
  const a = full.sign.synsem, b = bare.sign.synsem;
  const aa = a.valence.instructionActions!, ba = b.valence.instructionActions!;
  const ac = a.cont.clinicalAdjunct!, bc = b.cont.clinicalAdjunct!;
  if (aa.length !== ba.length || full.selections.length !== bare.selections.length) return false;
  for (let i = full.selections.length; i < aa.length; i++) if (aa[i] !== ba[i]) return false;
  for (let i = 0; i < full.selections.length; i++) {
    const f = full.selections[i], n = bare.selections[i];
    if (selectedActionOrigin(f.owner) !== selectedActionOrigin(n.owner) ||
        f.owner.args.length !== n.owner.args.length || ac.evidence[i].rule !== bc.evidence[i].rule ||
        !equalStructuredValues(f.nominal, n.nominal) ||
        n.extent.start !== n.nominal.start && !equalStructuredValues(f.extent, n.extent) ||
        !equalStructuredValues(a.valence.temporal!.constraints![i].value,
          b.valence.temporal!.constraints![i].value)) return false;
    for (let j = 0; j < f.owner.args.length; j++) if (f.owner.args[j] !== n.owner.args[j]) return false;
  }
  return equalStructuredValues(a.cont.instructionRelationMarkers, b.cont.instructionRelationMarkers) &&
    equalStructuredValues(a.cont.instructionRelations, b.cont.instructionRelations) &&
    equalStructuredValues(ac.programBoundary, bc.programBoundary) &&
    equalStructuredValues(ac.conditionTarget, bc.conditionTarget) &&
    equalStructuredValues(a.valence.instructionDirectives, b.valence.instructionDirectives) &&
    equalStructuredValues(a.valence.instructionWithholding, b.valence.instructionWithholding);
}

/** A split nominal can leave a second, unframed instruction ending at
 * the governor of its own Time. Defer only if two real continuations
 * witness it: the same unprojected target and the independently attached
 * frame with its own lexical Site. Neither witness is itself postponed. */
function coveredFragment(full: GovernedTime, bare: GovernedTime): boolean {
  const { head, valence } = full.sign.synsem;
  const route = head.route?.sourceRange, site = valence.site;
  const rows = bare.sign.synsem.valence.instructions, selected = valence.instructions;
  if (!site?.actionOwner || selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(full.owner) ||
      !route || site.attachmentClass !== "procedure" || !site.coding || !site.locativeGovernor ||
      !rows || !selected || rows.length !== selected.length + 1 ||
      selected[0]?.attachment !== "independent" || selected[0].frames?.length !== 1 ||
      !equalStructuredValues(selected[0].frames[0], full.owner)) return false;
  for (let i = 0; i < selected.length; i++)
    if (!equalStructuredValues(selected[i], rows[i + 1])) return false;

  const fragment = rows[0], evidence = fragment.evidence;
  if (fragment.attachment !== "administration" || fragment.frames?.length !== 0 ||
      !only(fragment, ["text", "attachment", "frames", "evidence"]) ||
      evidence?.length !== 1 || evidence[0].lexicalCategory !== "instruction" ||
      !only(evidence[0], ["rule", "lexicalCategory", "spans"]) || evidence[0].spans.length !== 1) return false;
  const span = evidence[0].spans[0], [object, anatomy] = full.owner.args;
  if (full.owner.args.length !== 3 || object.role !== AdviceArgumentRole.Object ||
      anatomy.role !== AdviceArgumentRole.Site || !equalStructuredValues(site.coding, anatomy.coding) ||
      site.locativeGovernor !== anatomy.relation || route.start >= anatomy.span!.start ||
      route.end !== anatomy.span!.end || object.span!.end > route.start || route.end > full.extent.start ||
      span.text !== fragment.text || span.start !== object.span!.start ||
      span.end <= full.extent.start || span.end > full.nominal.start) return false;
  // Prove exhaustive coverage, including both governors. Overlap or
  // containment in the same action interval alone would lose modifiers.
  for (const token of full.sign.tokens) {
    if (token.sourceEnd <= span.start) continue;
    if (token.sourceStart >= full.nominal.start) break;
    if (token.sourceEnd > span.end || token.sourceStart < span.start ||
        token.sourceEnd > object.span!.end && token.sourceStart < route.start ||
        token.sourceEnd > route.end && token.sourceStart < full.extent.start) return false;
  }
  return true;
}

type Recipients = NonNullable<HpsgSynsem["cont"]["utterance"]>["members"];

/** Every available administration Site must already supply its own
 * Route and survive intact as an actual recipient. An open Site, an
 * independent path or a competing source leaves both readings live. */
function fixedRecipient(s: HpsgSynsem, members: Recipients): boolean {
  const site = s.valence.site, route = s.head.route;
  if (!site && !route || site?.attachmentClass === "procedure" && route?.attachmentClass === "procedure")
    return true;
  if (!site?.range || !site.coding?.code || !route?.sourceRange || site.lateralComplement ||
      site.lateralComplementRequired || site.attachmentClass === "procedure" ||
      route.attachmentClass === "procedure") return false;
  for (const { synsem } of members) {
    if (equalStructuredValues(synsem.valence.site, site) && equalStructuredValues(synsem.head.route, route))
      return true;
  }
  return false;
}

/** A projected procedure Site cannot supply an administration Site or
 * Route already fixed by the recipient. Require its entire locative
 * argument on the independent instruction, the selected coded target,
 * and a separate demanded reading carrying both without the projection.
 * The unprojected continuation itself is never postponed here. */
function coveredProcedureSite(siblings: GovernedTime[], projected: GovernedTime,
  members: Recipients): boolean {
  const { head, valence, cont } = projected.sign.synsem;
  const site = valence.site, route = head.route, owner = site?.actionOwner;
  if (!site?.range || !owner || !site.coding?.code || !site.locativeGovernor ||
      site.attachmentClass !== "procedure" || !route?.sourceRange || route.code !== site.routeHint ||
      !only(route, ["code", "attachmentClass", "sourceRange"]) ||
      !only(site, ["text", "locativeGovernor", "i18n", "source", "coding", "routeHint",
        "lookupRequest", "range", "actionOwner", "attachmentClass"])) return false;
  const targets = cont.clinicalAdjunct!.conditionTarget!;
  let ownsSite = false;
  for (let i = 0; i < projected.selections.length; i++) {
    const selected = projected.selections[i];
    const target = targets.members ? targets.members[i] : targets;
    const row = valence.instructions?.[i];
    if (!target.site?.coding?.code || !only(target.site, ["text", "coding"]) ||
        row?.attachment !== "independent" || row.frames?.length !== 1 ||
        !equalStructuredValues(row.frames[0], selected.owner)) return false;
    if (owner !== selected.owner) continue;
    if (!equalStructuredValues(target.site.coding, site.coding)) return false;
    for (const arg of owner.args) {
      if (arg.role !== AdviceArgumentRole.Site) continue;
      if (ownsSite || !arg.span || arg.relation !== site.locativeGovernor ||
          !equalStructuredValues(arg.coding, site.coding) || route.sourceRange.start >= arg.span.start ||
          arg.span.start > site.range.start || arg.span.end !== site.range.end ||
          route.sourceRange.end !== site.range.end || route.sourceRange.start < owner.span.start ||
          route.sourceRange.end > selected.extent.start) return false;
      ownsSite = true;
    }
  }
  if (!ownsSite) return false;
  let received = false;
  for (const { synsem } of members) {
    const actual = synsem.valence.site, path = synsem.head.route;
    if (!actual?.coding?.code || actual.attachmentClass === "procedure" ||
        !path || path.attachmentClass === "procedure" || !synsem.head.dose) return false;
    if (equalStructuredValues(actual.coding, site.coding) && path.code === route.code) received = true;
  }
  if (!received) return false;
  for (const full of siblings) {
    const a = full.sign.synsem;
    if (!a.head.route && !a.valence.site && sameSelection(full, projected) &&
        equalStructuredValues(a.valence.instructions, valence.instructions)) return true;
  }
  return false;
}

function coveredContinuation(siblings: GovernedTime[], bare: GovernedTime): boolean {
  const b = bare.sign.synsem;
  let unprojected = false, independent = false;
  for (const full of siblings) {
    if (!sameSelection(full, bare)) continue;
    const a = full.sign.synsem;
    if (equalStructuredValues(a.head, b.head) && equalStructuredValues(a.valence.site, b.valence.site)) {
      if (equalStructuredValues(a.valence.instructions, b.valence.instructions)) return true;
      const actual = a.valence.instructions, split = b.valence.instructions;
      // The unprojected hold is independently attached too. Require its
      // complete authored row, including attachment, on the split reading.
      if (b.head.route || b.valence.site || !actual?.length || !split ||
          actual.length + 1 !== split.length || actual[0].attachment !== "independent") continue;
      let sameTail = true;
      for (let i = 0; i < actual.length; i++)
        if (!equalStructuredValues(actual[i], split[i + 1])) { sameTail = false; break; }
      if (sameTail) unprojected = true;
    } else if (!b.head.route && !b.valence.site && coveredFragment(full, bare)) independent = true;
  }
  return unprojected && independent;
}

/** A later postposed predicate can refer to a separately selected warning.
 * The scope must own the actual warning Action, not the preceding medication.
 * Only the calendar projections are candidates for deferral. The predicate,
 * its PRN reading, and every combination with the warning stay on the agenda. */
function independentWarning(complete: HpsgSign, after: number): HpsgClosedInstructionCondition | undefined {
  const value = complete.synsem.cont.utterance!;
  const scopes = value.adjuncts!, last = scopes[scopes.length - 1];
  if (last.boundaryPending || last.alternativeGroup) return undefined;
  // A warning may be a shared scope or an edge-only continuation of
  // the same calendar passage. In both cases the actual member must
  // carry the selected warning Action and its own closed predicate.
  const edge = last.synsem.valence.instructionWithholding?.length ? value.members[last.to] : undefined;
  const { valence, cont } = edge ? edge.synsem : last.synsem;
  const conditions = valence.instructionConditionAntecedents, actions = valence.instructionActions;
  if (!actions?.length || conditions?.length !== 1 || !cont.scopeClosed ||
      cont.scopedAdministrations?.length !== 1) return undefined;
  const action = actions[actions.length - 1], condition = conditions[0];
  if (edge) {
    const passage = valence.patientInstruction?.sourceRange;
    if (!passage || !valence.instructionWithholding?.length || passage.start > last.sourceRange.start ||
        passage.end !== condition.sourceEnd || last.sourceRange.end > action.span.start) return undefined;
  } else if (last.sourceRange.start < after || cont.clinicalAdjunct?.programBoundary?.kind !== "then" ||
      actions.length !== 1 || condition.sourceEnd > last.sourceRange.end) return undefined;
  const selected = cont.scopedAdministrations[0].condition;
  if (action.force !== AdviceForce.Warning || condition.frames?.length !== 1 ||
      condition.frames[0] !== action || condition.targetStart !== action.span.start ||
      condition.targetEnd !== action.span.end || action.span.start < after ||
      action.span.end > condition.sourceStart || !condition.predicate ||
      selected.predicateDaughter?.predicate !== condition.predicate ||
      condition.antecedent || condition.alternative || condition.consequentMarker) return undefined;
  if (edge) return condition;
  for (const member of value.members)
    if ((member.synsem.valence.instructionActions?.indexOf(action) ?? -1) >= 0) return condition;
  return undefined;
}

function separateCondition(valence: HpsgSynsem["valence"], warning?: HpsgClosedInstructionCondition): boolean {
  const closed = valence.instructionConditionAntecedents;
  if (closed?.length && (closed.length !== 1 || closed[0] !== warning)) return false;
  const open = valence.instructionCondition;
  if (!open) return true;
  return !!warning && only(open, ["sourceStart", "sourceEnd", "predicate", "clinicalCondition",
    "relation", "text", "prnReading"]) &&
    open.sourceStart === warning.sourceStart && open.sourceEnd === warning.sourceEnd &&
    open.relation === warning.relation && equalStructuredValues(open.predicate, warning.predicate) &&
    equalStructuredValues(open.clinicalCondition, warning.clinicalCondition);
}

/** The utterance may have selected a marked scope and a separate
 * continuation, or the entire sequence as one scope. Only a real Action
 * and its own Time on the same receiving member establish either proof. */
function retainsCalendar(member: HpsgSynsem, selection: Selection): boolean {
  const { valence } = member;
  if (!valence.instructionActions) return false;
  for (const actual of valence.temporal?.constraints ?? []) {
    if (!actual.owner || selectedActionOrigin(actual.owner) !== selectedActionOrigin(selection.owner) ||
        valence.instructionActions.indexOf(actual.owner) < 0) continue;
    if (equalStructuredValues(actual.owner, selection.owner) &&
        equalStructuredValues(actual.sourceRange, selection.extent)) return true;
  }
  return false;
}

function retainsProgram(member: HpsgSynsem, sibling: GovernedTime): boolean {
  if (!equalStructuredValues(member.cont.instructionRelations, sibling.sign.synsem.cont.instructionRelations))
    return false;
  for (const selected of sibling.selections) if (!retainsCalendar(member, selected)) return false;
  return true;
}

/** A completed utterance establishes which governors actually bound a
 * Time to a target. It does not choose a Site, warning or program on behalf
 * of a different continuation. Require a demanded, coextensive sibling
 * for that exact continuation before deferring the bare nominal. */
export function closedAdjunctDependencies(
  context: HpsgClauseContext, complete: HpsgSign, demanded: Iterable<HpsgSign>
): ((alternative: HpsgSign) => boolean) | undefined {
  const value = complete.synsem.cont.utterance;
  if (!value?.adjuncts || value.pending || complete.synsem.nonlocal?.scopeRequirements?.length) return undefined;
  if (!canPlanNativeUnification(context.deps)) return undefined;
  let witnesses: Map<AdviceFrame, GovernedTime> | undefined;
  let after = 0;
  for (const scope of value.adjuncts) {
    if (scope.boundaryPending || scope.alternativeGroup || !scope.synsem.valence.instructionWithholding) continue;
    const sign = utteranceAdjunctSigns.get(scope);
    if (!sign || sign.synsem !== scope.synsem) continue;
    const proof = governedTime(sign);
    if (!proof?.complete || sign.type !== "utterance-adjunct-phrase") continue;
    // The scope is a record of the proposal. Require the actual selected
    // Action and its Time on the same receiving member as well.
    let retained = false;
    for (const member of value.members) {
      const { valence } = member.synsem;
      if (!(valence.instructionActions && valence.instructionActions.indexOf(proof.owner) >= 0)) continue;
      for (const constraint of valence.temporal?.constraints ?? [])
        if (constraint.owner === proof.owner && equalStructuredValues(constraint.sourceRange, proof.extent))
          retained = true;
      if (retained) break;
    }
    if (!retained) continue;
    after = Math.max(after, scope.sourceRange.end);
    (witnesses ??= new Map()).set(selectedActionOrigin(proof.owner), proof);
  }
  if (!witnesses) return undefined;
  const alternatives = new Map<AdviceFrame, GovernedTime[]>();
  const warning = independentWarning(complete, after);
  let markedWarning = !warning, fixed = true;
  let fragments: GovernedTime[] | undefined;
  for (const sign of demanded) {
    // These dependencies can read or extend the Time outside its owner.
    const { head, cont, valence } = sign.synsem;
    if (head.schedule?.timingReference || cont.eventSelections?.length ||
        cont.coordinationMarker?.coordination === "disjunction" || !separateCondition(valence, warning)) return undefined;
    const boundary = cont.clinicalAdjunct?.programBoundary;
    if (warning && boundary?.kind === "then" && boundary.sourceRange.start >= after &&
        boundary.sourceRange.end <= warning.targetStart &&
        valence.instructionConditionAntecedents?.[0] === warning &&
        valence.instructionActions?.length === 1 && valence.instructionActions[0] === warning.frames?.[0])
      markedWarning = true;
    if (fixed && !fixedRecipient(sign.synsem, value.members)) fixed = false;
    const sibling = governedTime(sign);
    if (sibling && !sibling.complete && !head.route && !valence.site &&
        valence.instructions?.[0]?.attachment === "administration") (fragments ??= []).push(sibling);
    if (!sibling || !sibling.complete) continue;
    const origin = selectedActionOrigin(sibling.owner);
    const proof = witnesses.get(origin), marker = cont.instructionRelationMarkers?.[0];
    let retained = false;
    if (marker) {
      // The marker must already have connected these two actual governors.
      for (const { synsem } of value.members) {
        for (const link of synsem.cont.instructionRelations ?? []) {
          if (link.kind !== "then" || link.implicit || !link.from.action || !link.to.action ||
              !equalStructuredValues(link.sourceRange, marker.sourceRange) ||
              selectedActionOrigin(link.to.action) !== origin || !equalStructuredValues(link.to.action, sibling.owner))
            continue;
          const prior = witnesses.get(selectedActionOrigin(link.from.action));
          if (prior && equalStructuredValues(prior.owner, link.from.action) &&
              retainsCalendar(synsem, prior) && retainsCalendar(synsem, sibling)) { retained = true; break; }
        }
        if (retained) break;
      }
    } else if (proof && sibling.selections.length > 1) {
      for (const member of value.members) if (retainsProgram(member.synsem, sibling)) {
        retained = true;
        break;
      }
    } else if (proof) {
      retained = equalStructuredValues(proof.extent, sibling.extent) &&
        equalStructuredValues(proof.owner, sibling.owner) &&
        equalStructuredValues(proof.sign.synsem.cont.clinicalAdjunct!.conditionTarget,
          sibling.sign.synsem.cont.clinicalAdjunct!.conditionTarget);
    }
    if (!retained) continue;
    const group = alternatives.get(origin);
    if (group) group.push(sibling);
    else alternatives.set(origin, [sibling]);
  }
  if (!markedWarning) return undefined;
  return alternative => {
    const bare = governedTime(alternative);
    if (!bare) return false;
    const full = alternatives.get(selectedActionOrigin(bare.owner));
    if (!full) return false;
    if (!bare.complete) return coveredContinuation(full, bare);
    if (!fixed || !bare.sign.synsem.valence.site) return false;
    // Preserve the independent witness of any split continuation.
    if (fragments) for (const split of fragments)
      if (sameSelection(bare, split) && coveredFragment(bare, split)) return false;
    return coveredProcedureSite(full, bare, value.members);
  };
}

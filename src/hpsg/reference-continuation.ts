import { selectedActionOrigin } from "../action-origin";
import { isFirstAdministrationReference, isMeasuredFollowUpAdministration } from "../instruction-concept-terminology";
import { AdviceForce, type AdviceFrame } from "../types";
import { hardConditionDelimiter } from "./condition-source";
import { hasOpenActionDose } from "./action-binding";
import { hasOpenInstructionDirective, isFollowUpAction } from "./action-directives";
import { hasOpenInstructionRelation } from "./instruction-relations";
import { orderedRightOperands } from "./selected-operands";
import { selectedConditionPredicateSign, selectedDirectiveClosure } from "./unification";
import { terminalDelimiter, utteranceLink } from "./utterance";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";
import { equalStructuredValues } from "../stable-structure";
import { equalSynsemMeaning } from "./native-relation-admission";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** A locally complete sign: no open recipient, directive or relation slot,
 * every authored token consumed once and any local scope already closed. */
function locallyClosed(sign: HpsgSign): boolean {
  const { valence: v, cont, nonlocal } = sign.synsem;
  if (sign.warnings?.length || sign.selectedScheduleDaughters?.length) return false;
  if (nonlocal?.scopeRequirements?.length || v.opaqueInstruction || v.instructionCondition ||
      v.maximumBound || v.instructionSiteEllipsis || v.site?.lateralComplementRequired) return false;
  if (cont.utterance || cont.coordinationMarker || cont.guard || cont.clinicalAdjunct) return false;
  if (cont.eventSyntax && cont.eventSyntax.kind !== "phrase") return false;
  if (hasOpenActionDose(sign.synsem) || hasOpenInstructionDirective(sign.synsem) ||
      hasOpenInstructionRelation(sign.synsem)) return false;
  if (sign.tokens.length !== sign.span.end - sign.span.start ||
      sign.consumedTokenIndices.length !== sign.tokens.length) return false;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i ||
        sign.consumedTokenIndices[i] !== sign.span.start + i) return false;
  return selectedDirectiveClosure(sign).closed;
}

function sameAction(origin: AdviceFrame, action: AdviceFrame): boolean {
  return selectedActionOrigin(origin) === selectedActionOrigin(action);
}

/** A referenced follow-up administration belongs to its own prior-dose
 * anchor, not to a new independent administration. Its authored dose stays
 * procedure-local so it cannot replace the primary dose of the initial
 * administration. */
export function referencedFollowUpSign(sign: HpsgSign): boolean {
  if (!locallyClosed(sign)) return false;
  if (sign.type === "head-marker-phrase" || sign.synsem.cont.instructionRelationMarkers?.length) return false;
  const { head, valence: v } = sign.synsem;
  const actions = v.instructionActions, references = v.instructionReferences;
  if (actions?.length !== 1 || references?.length !== 1) return false;
  const action = actions[0], reference = references[0];
  if (!isMeasuredFollowUpAdministration(action) ||
      !isFirstAdministrationReference(reference.argument) ||
      reference.argument.quantity === undefined ||
      !sameAction(reference.frame, action) ||
      action.args.indexOf(reference.argument) < 0) return false;
  const binding = head.dose?.actionBinding;
  if (!head.dose || head.dose.attachmentClass !== "procedure" || !binding ||
      binding.preparation || !sameAction(binding.frame, action)) return false;
  if (head.schedule && head.schedule.attachmentClass !== "procedure") return false;
  if (v.instructionWithholding?.length || v.instructionCoordinations?.length ||
      v.instructionConditionAntecedents?.length) return false;
  const site = v.site;
  if (site && (site.administrationOwner || site.treatmentLocus || site.coordination ||
      site.actionOwner && !sameAction(site.actionOwner, action))) return false;
  for (const clock of v.temporal?.clocks ?? [])
    if (clock.owner && !sameAction(clock.owner, action)) return false;
  for (const constraint of v.temporal?.constraints ?? [])
    if (constraint.owner && !sameAction(constraint.owner, action)) return false;
  return true;
}

/** A primary measured administration: a positive one-action dose bound to
 * its own selected Amount. The same rule applies to an initial anchor and
 * to an independent administration following a referenced continuation. */
function primaryMeasuredAdministration(sign: HpsgSign, initialUnscheduled = false): boolean {
  if (!locallyClosed(sign)) return false;
  const { head, valence: v } = sign.synsem;
  if (v.instructionReferences?.length || v.instructionCondition || v.prn ||
      v.instructionCoordinations?.length) return false;
  const actions = v.instructionActions;
  if (actions?.length !== 1) return false;
  const action = actions[0], binding = head.dose?.actionBinding;
  if (!head.dose || !binding || head.dose.attachmentClass === "procedure" ||
      binding.preparation || !head.dose.unit || head.dose.value === undefined && !head.dose.range ||
      !sameAction(binding.frame, action) || action.args.indexOf(binding.argument) < 0) return false;
  if (action.force !== AdviceForce.Sequence || action.polarity || action.modality) return false;
  if (v.instructionWithholding?.some(hold => !hold.requiresNegation || !sameAction(hold.frame, action))) return false;
  if (head.schedule) return head.schedule.attachmentClass !== "procedure";
  // An overt, closed reference may follow a real initial Amount that did
  // not specify a timing. Retain that Amount without donating a schedule.
  return initialUnscheduled && !head.dose.defaulted &&
    head.method?.headClass === "administration" && !head.method.doseReference;
}

/** Only a closed modifier without its own dose or Action can extend the
 * referenced follow-up's local cadence, course, clock or indication. */
function followUpModifier(sign: HpsgSign): boolean {
  if (!locallyClosed(sign) || utteranceLink(sign)) return false;
  const { head, valence: v } = sign.synsem;
  return !head.dose && !head.method && !v.instructionActions?.length;
}

function isInitialAtom(sign: HpsgSign): boolean {
  const { head, valence: v, cont } = sign.synsem;
  return !cont.utterance && !cont.coordinationMarker && !v.instructionReferences?.length &&
    sign.type !== "connector-sign" && !head.dose?.actionBinding?.administration &&
    !cont.instructionRelationMarkers?.length && !cont.instructionRelations?.length;
}

/** Rebuild closed primary administrations from their actual adjacent
 * lexical and local daughters. Only closed bound results are returned. */
function administrationCandidates(
  context: HpsgClauseContext, starts: Inventory, plan: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>,
  start: number, maxEnd: number, exactEnd?: number, initialUnscheduled = false
): HpsgSign[] {
  const rows: HpsgSign[][] = Array.from({ length: maxEnd + 1 }, () => []);
  const seen = new Set<string>();
  const add = (sign: HpsgSign) => {
    if (sign.span.start !== start || sign.span.end > maxEnd || sign.span.end <= start) return;
    const key = sign.type + ":" + sign.span.start + ":" + sign.span.end + ":" + (sign.synsem.head.dose?.value ?? "") +
      ":" + (sign.synsem.head.schedule?.count ?? "") + ":" + (sign.synsem.valence.site?.text ?? "") + ":" +
      (sign.synsem.valence.instructionActions?.length ?? 0);
    if (seen.has(key)) return;
    seen.add(key);
    rows[sign.span.end].push(sign);
  };
  for (const entry of starts[start] ?? []) if (entry.sign && isInitialAtom(entry.sign)) add(entry.sign);
  for (let at = start; at < maxEnd; at++) {
    for (const left of rows[at]) {
      if (left.span.end >= maxEnd) continue;
      for (const entry of starts[left.span.end] ?? []) {
        const right = entry.sign;
        if (!right || right.span.end > maxEnd || right.type === "connector-sign" ||
            !isInitialAtom(right)) continue;
        const combined = plan.combine(left, right);
        if (combined) add(combined);
      }
    }
  }
  const ends = exactEnd === undefined ? rows.map((_, end) => end).slice(start + 1) : [exactEnd];
  const result: HpsgSign[] = [];
  for (const end of ends) if (end <= maxEnd)
    for (const sign of rows[end]) if (primaryMeasuredAdministration(sign, initialUnscheduled)) result.push(sign);
  return result;
}

function sameFollowUpMeaning(left: HpsgSign, right: HpsgSign): boolean {
  return left.type === right.type && equalSynsemMeaning(left.synsem, right.synsem);
}

function extendReferencedFollowUp(
  context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  followUp: HpsgSign
): HpsgSign | undefined {
  const plan = orderedRightOperands(adjacent, context, "ordinal");
  let current = followUp;
  while (current.span.end < context.limit) {
    const at = current.span.end;
    let selected: HpsgSign | undefined;
    for (const entry of starts[at] ?? []) {
      const candidate = entry.sign;
      if (!candidate || !followUpModifier(candidate)) continue;
      const combined = plan.combine(current, candidate);
      if (!combined || combined.span.start !== current.span.start ||
          combined.span.end !== candidate.span.end || !referencedFollowUpSign(combined)) continue;
      if (selected && combined.span.end === selected.span.end &&
          !sameFollowUpMeaning(selected, combined)) return undefined;
      if (!selected || combined.span.end > selected.span.end) selected = combined;
    }
    if (!selected) break;
    current = selected;
  }
  return current;
}

/** A trailing sentence delimiter completes the same full source root.
 * It adds no argument, owner or second reading. */
function attachTerminalDelimiter(
  context: HpsgClauseContext, starts: Inventory,
  adjacent: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>,
  utterance: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>, sign: HpsgSign
): HpsgSign | undefined {
  if (sign.span.end === context.limit) return sign;
  let selected: HpsgSign | undefined;
  for (const entry of starts[sign.span.end] ?? []) {
    const delimiter = entry.sign;
    if (!delimiter || delimiter.span.end !== context.limit || !terminalDelimiter(delimiter)) continue;
    const combined = utterance.combine(sign, delimiter) ?? adjacent.combine(sign, delimiter);
    if (!combined || combined.span.start !== sign.span.start || combined.span.end !== context.limit ||
        combined.consumedTokenIndices.length !== context.limit - sign.span.start) continue;
    if (selected && !equalSynsemMeaning(selected.synsem, combined.synsem)) return undefined;
    selected = combined;
  }
  return selected;
}

function continuedRelation(
  root: HpsgSign, initial: HpsgSign, followUp: HpsgSign, connector: HpsgSign
): boolean {
  const initialAction = initial.synsem.valence.instructionActions?.[0];
  const followAction = followUp.synsem.valence.instructionActions?.[0];
  const actions = root.synsem.valence.instructionActions;
  const relations = root.synsem.cont.instructionRelations;
  if (!initialAction || !followAction || actions?.length !== 2 || relations?.length !== 1) return false;
  const first = actions[0], second = actions[1];
  if (!sameAction(first, initialAction) || !sameAction(second, followAction)) return false;
  const relation = relations[0], range = { start: connector.tokens[0].sourceStart,
    end: connector.tokens[connector.tokens.length - 1].sourceEnd };
  if (relation.kind !== "then" || !relation.from.action || !relation.to.action ||
      !sameAction(relation.from.action, initialAction) || !sameAction(relation.to.action, followAction) ||
      !equalStructuredValues(relation.sourceRange, range)) return false;
  return true;
}

function sourceRangeOf(sign: HpsgSign) {
  return { start: sign.tokens[0].sourceStart, end: sign.tokens[sign.tokens.length - 1].sourceEnd };
}

function validContinuationUtterance(
  whole: HpsgSign, root: HpsgSign, next: HpsgSign, connector: HpsgSign
): boolean {
  const utterance = whole.synsem.cont.utterance;
  if (!utterance || utterance.pending || utterance.adjuncts?.length ||
      utterance.members.length !== 2 || utterance.links.length !== 1) return false;
  const link = utterance.links[0];
  if ((link.kind !== "sequence" && link.kind !== "independent") ||
      link.from !== 0 || link.to !== 1 || link.condition ||
      utterance.kind && utterance.kind !== link.kind) return false;
  return whole.span.start === 0 && whole.span.end === next.span.end &&
    whole.consumedTokenIndices.length === next.span.end &&
    equalStructuredValues(utterance.members[0].sourceRange, sourceRangeOf(root)) &&
    equalStructuredValues(utterance.members[1].sourceRange, sourceRangeOf(next)) &&
    equalStructuredValues(link.sourceRange, sourceRangeOf(connector));
}

/** A referenced continuation may be followed by one independent measured
 * administration. Keep both authored members and their sequence link;
 * the referenced member stays one closed administration in its segment. */
function continuationUtterance(
  context: HpsgClauseContext, starts: Inventory, plan: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>,
  product: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>, root: HpsgSign
): HpsgSign | undefined {
  for (const entry of starts[root.span.end] ?? []) {
    const connector = entry.sign;
    if (!connector || connector.type !== "connector-sign" || connector.span.start !== root.span.end ||
        connector.span.end > context.limit || terminalDelimiter(connector)) continue;
    const pending = utteranceLink(connector);
    if (!pending || pending.condition || pending.kind !== "sequence") continue;
    if (connector.span.end >= context.limit) continue;
    const nexts = administrationCandidates(context, starts, plan, connector.span.end, context.limit);
    for (const { sign: next } of product(connector, nexts.map(sign => ({ sign })))) {
      const tail = product.combine(connector, next);
      if (!tail) continue;
      const whole = product.combine(root, tail);
      if (!whole || !validContinuationUtterance(whole, root, next, connector)) continue;
      if (whole.span.end === context.limit) return whole;
      const terminal = attachTerminalDelimiter(context, starts, plan, product, whole);
      if (terminal) return terminal;
    }
  }
  return undefined;
}

/** A closed independent directive after a sequence connector extends the
 * same utterance without donating an administration or borrowing its dose. */
function attachTrailingDirective(
  context: HpsgClauseContext, starts: Inventory,
  adjacent: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>,
  utterance: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>, root: HpsgSign
): HpsgSign | undefined {
  for (const entry of starts[root.span.end] ?? []) {
    const connector = entry.sign;
    if (!connector || connector.type !== "connector-sign" || connector.span.start !== root.span.end ||
        terminalDelimiter(connector)) continue;
    const pending = utteranceLink(connector);
    if (!pending || pending.condition || pending.kind !== "sequence") continue;
    for (const item of starts[connector.span.end] ?? []) {
      const directive = item.sign;
      if (!directive || !locallyClosed(directive) || directive.synsem.head.dose ||
          directive.synsem.head.method || directive.synsem.head.schedule) continue;
      const actions = directive.synsem.valence.instructionActions;
      if (actions?.length !== 1) continue;
      const action = actions[0];
      if (action.modality || action.polarity || action.args.length ||
          action.force !== AdviceForce.Sequence || action.predicate.semanticClass === "administration") continue;
      if (directive.span.end < context.limit &&
          !starts[directive.span.end]?.some(({ sign }) =>
            sign?.span.end === context.limit && terminalDelimiter(sign))) continue;
      for (const tail of [utterance.combine(connector, directive), adjacent.combine(connector, directive)]) {
        if (!tail) continue;
        const whole = utterance.combine(root, tail);
        if (!whole || whole.span.start !== 0 || whole.span.end !== directive.span.end ||
            whole.synsem.cont.utterance?.pending) continue;
        if (whole.span.end === context.limit) return whole;
        const terminal = attachTerminalDelimiter(context, starts, adjacent, utterance, whole);
        if (terminal) return terminal;
      }
    }
  }
  return undefined;
}

type LocalScopeVisitor = (starts: Inventory, start: number, limit: number,
  plan: () => ReturnType<typeof orderedRightOperands<HpsgClauseContext>>, propose: (sign?: HpsgSign) => void) => void;

/** Both scopes can be grammatical at an intervening predicate. Submit complete
 * source-owned readings to the existing selector, not a preferred attachment. */
function offerNeighboringScope(context: HpsgClauseContext, starts: Inventory,
  plan: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>, product: ReturnType<typeof orderedRightOperands<HpsgClauseContext>>,
  root: HpsgSign, marked: HpsgSign, followUp: HpsgSign, visit: LocalScopeVisitor, offer: (sign: HpsgSign) => void) {
  const from = followUp.span.end;
  const separated = hardConditionDelimiter(context.tokens[from]) &&
    starts[from]?.some(({ sign }) => sign && sign.span.end === from + 1 && terminalDelimiter(sign));
  const at = separated ? from + 1 : from;
  if (!starts[at]?.some(({ sign }) => !!sign?.synsem.valence.instructionCondition?.predicate)) return;
  const last = starts[context.limit - 1]?.find(({ sign }) => sign?.span.end === context.limit && terminalDelimiter(sign))?.sign;
  const end = last?.span.start ?? context.limit;
  const prior = root.synsem.valence.instructionActions!;
  if (prior.length !== 2) return;
  function receive(whole: HpsgSign | undefined, advice: AdviceFrame, guard: NonNullable<HpsgSynsem["valence"]["instructionConditionAntecedents"]>[number]) {
    const actions = whole?.synsem.valence.instructionActions;
    if (!whole || whole.span.end !== end || !locallyClosed(whole) || !headDoseMatches(whole.synsem, root.synsem) ||
        actions?.length !== 3 || !sameAction(actions[0], prior[0]) || !sameAction(actions[1], prior[1]) ||
        !sameAction(actions[2], advice) || (whole.synsem.valence.instructionConditionAntecedents?.indexOf(guard) ?? -1) < 0) return;
    const complete = attachTerminalDelimiter(context, starts, plan, product, whole);
    if (complete) offer(complete);
  }
  visit(starts, at, end, () => plan, target => {
    const guard = target?.synsem.valence.instructionConditionAntecedents?.[0], action = target?.synsem.valence.instructionActions?.[0];
    if (!target || target.span.end !== end || !guard || !action || !isFollowUpAction(action) || target.synsem.valence.instructionActions!.length !== 1 ||
        guard.frames.length !== 1 || !sameAction(guard.frames[0], action) || !selectedConditionPredicateSign(guard) ||
        guard.sourceStart !== sourceRangeOf(target).start || guard.sourceEnd > action.span.start ||
        guard.targetStart !== action.span.start || guard.targetEnd !== action.span.end || target.synsem.head.dose) return;
    if (!separated) receive(plan.combine(root, target), action, guard);
    else for (const { sign: boundary } of plan(target, starts[from], true)) {
      if (boundary.span.end !== at || !terminalDelimiter(boundary)) continue;
      const marked = plan.combine(boundary, target);
      if (marked) receive(plan.combine(root, marked), action, guard);
    }
  });
  if (separated) return; // An exterior sentence cannot move its predicate onto the preceding dose.
  for (const { sign: predicate } of plan(followUp, starts[from])) {
    if (!predicate.synsem.valence.instructionCondition?.predicate || predicate.span.end >= end) continue;
    for (const { sign: link } of starts[predicate.span.end] ?? []) {
      if (!link || link.type !== "connector-sign" || !terminalDelimiter(link) || link.span.end >= end) continue;
      for (const { sign: advice } of plan(link, starts[link.span.end])) {
        const action = advice.synsem.valence.instructionActions?.[0];
        if (!action || !isFollowUpAction(action) || advice.span.end !== end || advice.synsem.valence.instructionActions!.length !== 1 ||
            advice.synsem.head.dose || advice.synsem.head.schedule || action.span.start !== sourceRangeOf(advice).start ||
            action.span.end !== sourceRangeOf(advice).end) continue;
        const tail = plan.combine(link, advice), selected = plan.combine(followUp, predicate);
        const guard = selected?.synsem.valence.instructionConditionAntecedents?.[0];
        if (!tail || !selected || !guard || selectedConditionPredicateSign(guard) !== predicate ||
            guard.frames.length !== 1 || !sameAction(guard.frames[0], prior[1]) || guard.targetEnd > guard.sourceStart) continue;
        const scoped = plan.combine(marked, selected);
        if (scoped) receive(plan.combine(scoped, tail), action, guard);
      }
    }
  }
}

/** Build the bounded referenced-continuation root: a closed primary
 * measured administration, its sequence connector and one referenced
 * measured follow-up with any local trailing modifiers. Both native
 * adjacent operations keep the original signs, links and ownership. */
export function referencedContinuationProduct(
  context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  utterance: HpsgPhraseRule<HpsgClauseContext>, offer: (sign: HpsgSign) => void, visit: LocalScopeVisitor
): HpsgSign | undefined {
  if (!context.tokens.length) return undefined;
  const plan = orderedRightOperands(adjacent, context, "ordinal");
  const product = orderedRightOperands(utterance, context, "ordinal");
  for (let start = 0; start < context.limit; start++) {
    for (const entry of starts[start] ?? []) {
      const source = entry.sign;
      if (!source || !source.synsem.valence.instructionReferences?.length) continue;
      const followUp = extendReferencedFollowUp(context, starts, adjacent, source);
      if (!followUp || !referencedFollowUpSign(followUp)) continue;
      if (followUp.span.start === 0 && followUp.span.end === context.limit && followUp !== source) {
        return followUp;
      }
      if (followUp.span.start === 0 && followUp !== source) {
        const terminal = attachTerminalDelimiter(context, starts, plan, product, followUp);
        if (terminal) return terminal;
      }
      if (followUp.span.start === 0) continue;
      for (let connectorStart = 1; connectorStart < followUp.span.start; connectorStart++) {
        for (const link of starts[connectorStart] ?? []) {
          const connector = link.sign;
          if (!connector || connector.type !== "connector-sign" ||
              connector.span.start !== connectorStart || connector.span.end !== followUp.span.start) continue;
          const pending = utteranceLink(connector);
          if (!pending || pending.condition || pending.kind !== "sequence") continue;
          const original = connector.synsem.cont.instructionRelationMarkers?.[0];
          const terminalReference = original?.kind === "then" && !original.implicit &&
            (followUp.span.end === context.limit || starts[followUp.span.end]?.some(({ sign }) =>
              sign?.span.end === context.limit && terminalDelimiter(sign)));
          const firsts = administrationCandidates(context, starts, plan, 0, connectorStart, connectorStart, terminalReference);
          for (const { sign: first } of plan(connector, firsts.map(sign => ({ sign })), true)) {
            const marked = plan.combine(first, connector);
            if (!marked || marked.type !== "head-marker-phrase" ||
                marked.span.start !== 0 || marked.span.end !== connector.span.end) continue;
            // The scoped Action still receives the same actual sequence and primary
            // Amount. A clinical predicate can also license a PRN reading: offer
            // each original complete root to the ordinary chart, never pick one.
            for (const { sign: predicate } of plan(followUp, starts[followUp.span.end])) {
              const local = predicate.synsem.valence.instructionCondition;
              if (!local?.predicate || local.alternative || local.sourceStart < sourceRangeOf(followUp).end ||
                  predicate.span.end < context.limit && !starts[predicate.span.end]?.some(({ sign }) =>
                    sign?.span.end === context.limit && terminalDelimiter(sign))) continue;
              const selected = plan.combine(followUp, predicate);
              const guard = selected?.synsem.valence.instructionConditionAntecedents?.[0];
              const owner = followUp.synsem.valence.instructionActions![0];
              if (!selected || !guard || selected.synsem.valence.instructionConditionAntecedents!.length !== 1 ||
                  selectedConditionPredicateSign(guard) !== predicate || guard.frames.length !== 1 ||
                  !sameAction(guard.frames[0], owner) || guard.targetStart !== owner.span.start ||
                  guard.targetEnd !== owner.span.end || guard.sourceEnd !== sourceRangeOf(predicate).end) continue;
              const scoped = plan.combine(marked, selected);
              if (!scoped || !locallyClosed(scoped) || !continuedRelation(scoped, first, selected, connector) ||
                  !headDoseMatches(scoped.synsem, first.synsem) ||
                  (scoped.synsem.valence.instructionConditionAntecedents?.indexOf(guard) ?? -1) < 0) continue;
              const complete = attachTerminalDelimiter(context, starts, plan, product, scoped);
              if (complete) offer(complete);
            }
            const root = plan.combine(marked, followUp);
            if (!root || root.span.start !== 0 || root.span.end !== followUp.span.end ||
                !locallyClosed(root) || !continuedRelation(root, first, followUp, connector)) continue;
            const primary = root.synsem.head.dose?.actionBinding;
            if (!primary || !sameAction(primary.frame, first.synsem.valence.instructionActions![0]) ||
                !headDoseMatches(root.synsem, first.synsem)) continue;
            if (root.span.end === context.limit) return root;
            offerNeighboringScope(context, starts, plan, product, root, marked, followUp, visit, offer);
            const continued = continuationUtterance(context, starts, plan, product, root);
            if (continued) return continued;
            const directive = attachTrailingDirective(context, starts, plan, product, root);
            if (directive) return directive;
            const terminal = attachTerminalDelimiter(context, starts, plan, product, root);
            if (terminal) return terminal;
          }
        }
      }
    }
  }
  return undefined;
}

function headDoseMatches(root: HpsgSynsem, initial: HpsgSynsem): boolean {
  const a = root.head.dose, b = initial.head.dose;
  return !!a && !!b && a.unit === b.unit && a.value === b.value &&
    a.range === b.range && equalStructuredValues(a.range, b.range) &&
    equalStructuredValues(root.head.schedule, initial.head.schedule);
}

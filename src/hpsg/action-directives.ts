import {
  selectedActionPredecessor, preserveSelectedActionOrigin, selectedActionDescendsFrom, selectedActionOrigin
} from "../action-origin";
import { instructionRowsFromSources } from "./instruction-occurrences";
import { JoinedVector, SourceCursor, foldPhaseRow, nativeSourceMeaning, recordPhaseAppend, type SourceToken, type SourceVector } from "./source-history";
import { completeConditionInput, conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { equalStructuredValues } from "../stable-structure";
import { selectsWithholdingTime } from "./withholding-source";
import { internalPreparationCadence, isCadenceArgument } from "./cadence-argument";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { composedAdviceCodingDefinition, selectAdviceInstructionPartitions, registeredMedicationMaterialReference, hasAdviceArgumentFacts, hasMultipleAdviceArgumentHeads, matchComposedAdviceCodings } from "../advice";
import { isClinicalContact, isMedicationDosageFormConcept } from "../instruction-concept-terminology";
import { argumentEventTiming } from "../instruction-graph-ownership";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceArgument, type AdviceFrame, type CanonicalSourceSpan, type TextRange, type CanonicalAdditionalInstructionExpr } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import type { HpsgUnificationContext, NativeUnificationSource } from "./unification-contracts";
import { refineSelectedAction, intrinsicActionDirective, originPosition, selectedEventBindingClosed, selectedActionOwnsMethod, selectedActionOccurrences, publishSelectedActionOccurrences, clockAlternativeSelection, type SelectedEventChange } from "./action-binding";
import { coordinationConnectorKind } from "./lexical-classes";
import { exactSourceTokenIndex } from "./source-ranges";
import type { HpsgConditionFeature, HpsgInstructionCoordination, HpsgInstructionDirective, HpsgInstructionFeature, HpsgInstructionRelationMarker, HpsgSign, HpsgSynsem } from "./signature";

/** Source positions of a single immutable directive list. Each column
 * names its real lexical origin. Nothing here selects a parent, assigns
 * scope, or records the outcome of a join. */
const directiveOrigins = new WeakMap<readonly HpsgInstructionDirective[], readonly AdviceFrame[]>();

function orderedDirectiveOrigins(
  facts: readonly HpsgInstructionDirective[]
): readonly AdviceFrame[] | undefined {
  const prior = directiveOrigins.get(facts);
  if (prior) return prior;
  const origins: AdviceFrame[] = [];
  let end = -1, headEnd = -1;
  for (const fact of facts) {
    const origin = selectedActionOrigin(fact.frame);
    const span = origin.span, head = fact.head;
    if (!(end <= span.start && span.start < span.end && headEnd <= head.start && head.start < head.end) ||
        origin !== fact.frame && selectedActionOrigin(origin) !== origin) return;
    origins.push(origin);
    end = span.end;
    headEnd = head.end;
  }
  directiveOrigins.set(facts, origins);
  return origins;
}

function alignedDirectiveActions(
  directives: readonly HpsgInstructionDirective[], actions: readonly AdviceFrame[] | undefined
): boolean {
  if (actions?.length !== directives.length) return false;
  for (let i = 0; i < directives.length; i++)
    if (!selectedActionDescendsFrom(actions[i], directives[i].frame)) return false;
  return true;
}

/** Both native merges append only; the unchanged left daughter already
 * owns its original column summaries, including the original Action names. */
function appendedDirectiveColumn<T>(left: readonly T[], right: readonly T[]): T[] {
  const result = left.concat(right);
  recordPhaseAppend(result, left, right);
  return result;
}

export function mergeInstructionDirectives(left: HpsgSynsem["valence"]["instructionDirectives"],
  right: HpsgSynsem["valence"]["instructionDirectives"]): HpsgSynsem["valence"]["instructionDirectives"] {
  if (!left?.length) return right;
  if (!right?.length || left === right) return left;
  // Ordered positive spans preclude both a cross-list duplicate and
  // a repeat inside the right operand. Keep every original object.
  const a = directiveOrigins.get(left), b = directiveOrigins.get(right);
  if (a && b && a[a.length - 1].span.end <= b[0].span.start) return appendedDirectiveColumn(left, right);
  if (right.length === 1) {
    const origin = selectedActionOrigin(right[0].frame);
    for (const directive of left) if (selectedActionOrigin(directive.frame) === origin) return left;
    return appendedDirectiveColumn(left, right);
  }
  const seen = new Set<AdviceFrame>();
  for (const directive of left) seen.add(selectedActionOrigin(directive.frame));
  let result: HpsgInstructionDirective[] | undefined;
  for (const directive of right) {
    const origin = selectedActionOrigin(directive.frame);
    if (seen.has(origin)) continue;
    seen.add(origin);
    (result ??= left.slice()).push(directive);
  }
  if (result) recordPhaseAppend(result, left, result.slice(left.length));
  return result ?? left;
}

export function mergeInstructionCoordinations(left: HpsgSynsem["valence"]["instructionCoordinations"],
  right: HpsgSynsem["valence"]["instructionCoordinations"]): HpsgSynsem["valence"]["instructionCoordinations"] {
  if (!left?.length) return right;
  if (!right?.length || left === right) return left;
  if (right.length === 1) {
    const edge = right[0], from = selectedActionOrigin(edge.left), to = selectedActionOrigin(edge.right);
    for (const prior of left)
      if (prior.coordination === edge.coordination && selectedActionOrigin(prior.left) === from &&
          selectedActionOrigin(prior.right) === to) return left;
    return appendedDirectiveColumn(left, right);
  }
  // Keep each authored left edge, even when origins coincide. For
  // each ordered pair, AND and OR are independent selections.
  const seen = new Map<AdviceFrame, Map<AdviceFrame, number>>();
  function first(edge: HpsgInstructionCoordination): boolean {
    const from = selectedActionOrigin(edge.left), to = selectedActionOrigin(edge.right);
    let targets = seen.get(from);
    if (!targets) seen.set(from, targets = new Map());
    const prior = targets.get(to) ?? 0;
    const role = edge.coordination === "conjunction" ? 1 : 2;
    if (prior & role) return false;
    targets.set(to, prior | role);
    return true;
  }
  let result: HpsgInstructionCoordination[] | undefined;
  for (const edge of left) first(edge);
  for (const edge of right) if (first(edge)) (result ??= left.slice()).push(edge);
  if (result) recordPhaseAppend(result, left, result.slice(left.length));
  return result ?? left;
}

/** Observe the exact Time already filled by this registered Calendar
 * operation. An equal marker, argument, or unrelated Action is not its owner. */
export function ownsDirectiveAlternativeTime(synsem: HpsgSynsem, marker: TextRange | undefined): boolean {
  if (!marker) return false;
  for (const d of synsem.valence.instructionDirectives ?? []) {
    const time = d.alternativeTime;
    if (time?.marker === marker && d.frame.args.indexOf(time.argument) >= 0 &&
        (synsem.valence.instructionActions?.indexOf(d.frame) ?? -1) >= 0) return true;
  }
  return false;
}

/** A shorter directive can leave a calendar available to another head.
 * The actual right daughter must have discharged that Time before a
 * larger phrase can consume it. The original full directive is unrestricted. */
function ownsPendingCalendar(action: AdviceFrame, range: TextRange): boolean {
  if (action.span.end <= range.end || action.span.start >= range.end) return false;
  for (const argument of action.args)
    if (argument.role === AdviceArgumentRole.Time && argument.span &&
        argument.span.start >= range.start && argument.span.end === range.end) return true;
  return false;
}

// Repeated observations of the same original calendar reuse the certified
// Action prefixes; finding its owner is an absorbing result for extensions.
const pendingCalendarOwners = new WeakMap<TextRange, WeakMap<object, number | false>>();

export function crossesPendingCalendar(
  left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource
): boolean {
  const a = nativeSourceMeaning(left);
  // Sparse procedure leaves have only closed duration or Method/material
  // directives, and their joins retain those same rows without a calendar slot.
  if ("procedure" in a) return false;
  // The retained independent constructor excludes pendingCalendar directives.
  // Semantic native sources still execute the original calendar equation.
  if ("producing" in a) return false;
  const directives = a.valence.instructionDirectives;
  if (!directives?.length) return false;
  const b = nativeSourceMeaning(right);
  const leftLast = "synsem" in left ? left.tokens[left.tokens.length - 1] : left.lastToken;
  const rightLast = "synsem" in right ? right.tokens[right.tokens.length - 1] : right.lastToken;
  for (const directive of directives) {
    const range = directive.pendingCalendar;
    if (!range || leftLast.sourceEnd > range.start || rightLast.sourceEnd <= range.start) continue;
    const target = "producing" in b ? undefined : b.cont.clinicalAdjunct?.conditionTarget;
    if (target?.excludedWeekdays?.length && target.sourceActionRanges?.some(source =>
        source.start <= range.end && source.end > range.end)) continue;
    let owned = false;
    if ("producing" in b) {
      let rows = pendingCalendarOwners.get(range);
      if (!rows) pendingCalendarOwners.set(range, rows = new WeakMap());
      const actions = "procedure" in b ? b.procedure.actions : b.actions;
      owned = foldPhaseRow(actions, rows,
        (_prior, action) => ownsPendingCalendar(action, range) ? false : 1,
        (left, right) => left === false || right === false ? false : 1) === false;
    } else for (const action of b.valence.instructionActions ?? []) {
      if (ownsPendingCalendar(action, range)) { owned = true; break; }
    }
    if (!owned) return true;
  }
  return false;
}

export function hasOpenInstructionDirective(synsem: HpsgSynsem): boolean {
  if (synsem.head.method?.requiresPreparation) return true;
  const directives = synsem.valence.instructionDirectives;
  const actions = synsem.valence.instructionActions;
  // A local projection of a competing terminal Manner is not a full
  // directive. Its own selected Method must discharge this argument.
  for (const member of synsem.valence.instructionManners ?? []) {
    if (intrinsicActionDirective(member.frame)?.terminalMethodManner !== member.argument) continue;
    const owner = actions && selectedActionOccurrences(actions).current(member.frame);
    if (!owner || owner.args.indexOf(member.argument) < 0) return true;
  }
  if (!directives?.length || !actions?.length) return false;
  for (let i = 0; i < directives.length; i++) {
    const directive = directives[i];
    const pendingEvent = directive.pendingEvent;
    if (pendingEvent) {
      const origin = selectedActionOrigin(directive.frame);
      let assigned = false;
      for (const event of synsem.cont.eventSelections ?? []) {
        // Scope can retain the same fully resolved Event as conditional
        // advice. Its local position no longer supplies a standing Schedule.
        if (event.owner && selectedActionOrigin(event.owner) === origin &&
            event.source.start === pendingEvent.start && event.source.end === pendingEvent.end &&
            event.timing && (event.representation === "schedule" || event.condition)) {
          assigned = true;
          break;
        }
      }
      if (!assigned) return true;
    }
    // The selected head has declared a separate coordinator/opaque daughter.
    // An unrelated prose row cannot discharge that actual local obligation.
    if (directive.unresolvedCoordinationTail && !directive.unresolvedCoordinationTail.closed &&
        actions.indexOf(directive.frame) >= 0) return true;
    // A dependent bare head can inherit a directive only as the actual
    // right daughter of an overt Action coordination. Its coordinator
    // decides whether a negative directive is shared.
    if (directive.dependent && !directive.explicit) {
      const occurrences = selectedActionOccurrences(actions);
      const target = occurrences.current(directive.frame);
      if (target && !synsem.valence.instructionCoordinations?.some(edge =>
          !edge.implicit && occurrences.current(edge.right) === target && occurrences.current(edge.left))) return true;
    }
    const reqPol = directive.requiredPolarity;
    const isRecipient = directive.directObjectCategory === "recipient" && Boolean(directive.directObjectCoordinations?.length);
    if (!reqPol && !isRecipient) continue;
    const dirOrigin = selectedActionOrigin(directive.frame);
    for (let j = 0; j < actions.length; j++) {
      const action = actions[j];
      if (action !== directive.frame && action !== dirOrigin && selectedActionOrigin(action) !== dirOrigin) continue;
      if (reqPol && (action.polarity ?? AdvicePolarity.Affirm) !== reqPol) return true;
      if (isRecipient) {
        const coords = directive.directObjectCoordinations!;
        for (let k = 0; k < coords.length; k++) {
          const nominal = coords[k];
          if (action.args.indexOf(nominal.argument) >= 0 &&
              (nominal.left.role === AdviceArgumentRole.Amount || nominal.right.role === AdviceArgumentRole.Amount)) return true;
        }
      }
    }
  }
  return false;
}

/** An actual independent THEN closes the command boundary. Its right action
 * cannot await a shared negative directive from outside that selected sequence.
 * Actual coordination still supplies its own shared-directive possibility. */
export function selectedInstructionDirectivesCompatible(
  synsem: HpsgSynsem, relationView?: HpsgInstructionRelationView
): boolean {
  const directives = synsem.valence.instructionDirectives;
  if (!directives?.length) return true;
  // A generic prefix cannot borrow the preceding Method's declared
  // terminal daughter. This obligation is local to the two selected
  // Actions. A separate explicit directive retains its own modifier.
  const actions = synsem.valence.instructionActions;
  if (actions && actions.length > 1) for (const owner of directives) {
    const manner = owner.terminalMethodManner;
    if (!manner?.span || owner.frame.args.indexOf(manner) >= 0) continue;
    const occurrences = selectedActionOccurrences(actions);
    const current = occurrences.current(owner.frame);
    const next = current && actions[actions.indexOf(current) + 1];
    if (!next || next.span.start !== manner.span.start || next.modality || next.polarity === AdvicePolarity.Negate) continue;
    const following = directives.find(value => occurrences.current(value.frame) === next);
    if (!following || following.explicit || following.dependent || following.head.start < manner.span.end) continue;
    // The actual following Method may itself license the same modifier.
    if (following.prefixMethodManner && equalStructuredValues(following.prefixMethodManner, manner)) continue;
    if (next.args.some(argument => argument.role === AdviceArgumentRole.Manner &&
        equalStructuredValues(argument, manner))) return false;
  }
  const relationSlots = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
  if (!relationSlots) return true;
  for (let d = 0; d < directives.length; d++) {
    const directive = directives[d];
    if (!directive.requiredPolarity) continue;
    const origin = selectedActionOrigin(directive.frame);
    const action = synsem.valence.instructionActions?.find(frame => frame === directive.frame || selectedActionOrigin(frame) === origin);
    if (!action || (action.polarity ?? AdvicePolarity.Affirm) === directive.requiredPolarity) continue;
    if (synsem.valence.instructionCoordinations?.some(edge => edge.right === origin || selectedActionOrigin(edge.right) === origin)) continue;
    for (let index = 0; index < relationSlots; index++) {
      const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
      if (relation?.kind === AdviceRelation.Then && !relation.implicit &&
          relation.from.action && relation.to.action &&
          (relation.to.action === origin || selectedActionOrigin(relation.to.action) === origin)) return false;
    }
  }
  return true;
}

export function temporalArgument(argument: AdviceArgument, frame: AdviceFrame): boolean {
  return argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Time ||
    (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Result) &&
      relationHasSemanticClass(argument.relation ?? frame.relation, "temporal");
}

/** An opaque final daughter retains its authored argument. Only its local
 * selected comma/coordinator closes a direct action list; internal nominal
 * coordination and governed complements keep their own constituent. */
function opaqueDirectiveTerminal(frame: AdviceFrame, head: HpsgInstructionDirective,
  tokens: SourceVector<SourceToken>): boolean {
  if (head.unresolvedCoordinationTail?.closed) return true;
  return frame.args.some(argument => {
    if (!argument.span || argument.relation || argument.coding || argument.codings?.length ||
        argument.conceptId || argument.components?.length ||
        [AdviceArgumentRole.Object, AdviceArgumentRole.Theme, AdviceArgumentRole.Substance].indexOf(argument.role) < 0) return false;
    let commas = 0, words = 0, previous: SourceToken | undefined;
    const source = new SourceCursor(tokens);
    for (let token = source.next(); token !== undefined; token = source.next()) {
      if (token.sourceStart < head.head.end || token.sourceEnd > argument.span!.end) continue;
      if (token.original === ",") { commas++; previous = token; continue; }
      const coordination = coordinationConnectorKind(token.original);
      if (coordination !== "unknown") {
        return token.sourceEnd < argument.span!.end &&
          (words === 0 || commas === 1 && previous?.original === ",");
      }
      words++;
      previous = token;
    }
    return false;
  });
}

export function unresolvedCoordinatedNominal(frame: AdviceFrame, directive: HpsgInstructionDirective) {
  return directive.directObjectCoordinations?.find(value => frame.args.indexOf(value.argument) >= 0 &&
    !(directive.unresolvedCoordinationTail?.closed && directive.unresolvedCoordinationTail.argument === value.right) &&
    !value.argument.relation && hasAdviceArgumentFacts(value.left) && !hasMultipleAdviceArgumentHeads(value.left) &&
    value.right.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(value.right));
}

function unresolvedWarningNominal(from: AdviceFrame, before: HpsgInstructionDirective,
  to: AdviceFrame, after: HpsgInstructionDirective) {
  if (from.polarity !== AdvicePolarity.Negate || from.args.length || !before.explicit ||
      before.dependent || before.complementRelation || after.explicit) return undefined;
  return unresolvedCoordinatedNominal(to, after);
}

/** A bare head awaiting its list can use only implicit conjunctions.
 * Once polarity has been selected, a member with its own arguments can
 * instead witness the shared prohibition through actual negative endpoints.
 * In both cases follow one ordered path to the explicit local directive. */
function warningOwner(
  frame: AdviceFrame, actions: readonly AdviceFrame[],
  directives: readonly HpsgInstructionDirective[], edges: readonly HpsgInstructionCoordination[],
  path: "implicit" | "shared" = "implicit"
): { frame: AdviceFrame; directive: HpsgInstructionDirective } | undefined {
  const occurrences = selectedActionOccurrences(actions);
  const facts = new Map<AdviceFrame, HpsgInstructionDirective>();
  for (const directive of directives) {
    const current = occurrences.current(directive.frame);
    if (current) facts.set(current, directive);
  }
  let current = occurrences.current(frame);
  for (let depth = 0; current && depth < actions.length; depth++) {
    const fact = facts.get(current);
    if (!fact || fact.dependent || fact.complementRelation) return undefined;
    if (fact.explicit) return current.polarity === AdvicePolarity.Negate
      ? { frame: current, directive: fact } : undefined;
    if (fact.unresolvedCoordinationTail) return undefined;
    if (path === "shared") {
      if (current.polarity !== AdvicePolarity.Negate || current.polaritySource !== "shared") return undefined;
    } else if (current.args.length || current.modality) return undefined;
    let previous: AdviceFrame | undefined;
    for (const edge of edges) {
      if (path === "implicit" && (!edge.implicit || edge.coordination !== "conjunction")) continue;
      if (occurrences.current(edge.right) !== current) continue;
      const candidate = occurrences.current(edge.left);
      const before = candidate && facts.get(candidate);
      if (!candidate || !before || before.head.start >= fact.head.start ||
          before.head.end > edge.sourceRange.start || edge.sourceRange.end > fact.head.start) continue;
      if (previous && previous !== candidate) return undefined;
      previous = candidate;
    }
    current = previous;
  }
  return undefined;
}

/** An avoidance head with an unresolved Object has no proved Activity
 * interpretation to distribute to a following bare disjunct. */
function unresolvedAvoidanceHead(from: AdviceFrame, before: HpsgInstructionDirective,
  to: AdviceFrame, after: HpsgInstructionDirective, range: TextRange): boolean {
  const nominal = from.args[0];
  return from.force === AdviceForce.Warning && from.predicate.semanticClass === "avoidance" &&
    before.explicit === true && !before.dependent && !before.complementRelation &&
    from.args.length === 1 && nominal.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(nominal) &&
    nominal.span !== undefined && before.head.end <= nominal.span.start && nominal.span.end === from.span.end &&
    from.span.end <= range.start && range.end <= after.head.start &&
    !after.explicit && !after.dependent && !to.modality && to.polarity !== AdvicePolarity.Negate &&
    !to.args.length && after.head.start === to.span.start && after.head.end === to.span.end;
}

/** An opaque terminal and its unresolved nominal alternative belong to the same
 * actual selected Action chain.
 * Current constructor correspondence resolves edge endpoints; a shared lexical
 * origin alone cannot choose among distinct nominal readings. */
function hasOpaqueWarningChain(synsem: HpsgSynsem, first: AdviceFrame): boolean {
  const directives = synsem.valence.instructionDirectives;
  if (!directives?.length) return false;
  const occurrences = selectedActionOccurrences(synsem.valence.instructionActions ?? []);
  const closed = new Set<AdviceFrame>(), explicit = new Set<AdviceFrame>();
  for (const directive of directives) {
    const frame = occurrences.current(directive.frame);
    if (!frame) continue;
    if (directive.unresolvedCoordinationTail?.closed || unresolvedCoordinatedNominal(frame, directive)) closed.add(frame);
    if (directive.explicit) explicit.add(frame);
  }
  const edges = synsem.valence.instructionCoordinations;
  if (edges) for (let index = edges.length - 1; index >= 0; index--) {
    const edge = edges[index], from = occurrences.current(edge.left), to = occurrences.current(edge.right);
    if (from && to && !explicit.has(to) && closed.has(to)) closed.add(from);
  }
  return closed.has(first);
}

/** A final explicit prohibition starts its own temporal scope but its
 * overt OR still closes an earlier bare list member. It cannot license
 * propagating a later Activity backwards across the new directive. */
function explicitWarningEnd(
  before: HpsgInstructionDirective | undefined, middle: AdviceFrame | undefined,
  after: HpsgInstructionDirective, last: AdviceFrame | undefined
): boolean {
  return !!before && !before.explicit && !before.dependent && !before.complementRelation &&
    !!middle && !middle.args.length && !middle.modality && !before.unresolvedCoordinationTail &&
    !!after.explicit && !after.dependent && !after.complementRelation &&
    last?.polarity === AdvicePolarity.Negate;
}

/** A single selected Activity accounts for the entire schedule projection.
 * Any independent cadence, limit or other timing keeps its own scope. */
function soleDirectiveActivity(synsem: HpsgSynsem) {
  const schedule = synsem.head.schedule, events = synsem.cont.eventSelections;
  if (!schedule?.activityTiming?.length || events?.length !== 1 ||
      schedule.sourceRanges?.length !== 1 || events[0].source.start !== schedule.sourceRanges[0].start ||
      events[0].source.end !== schedule.sourceRanges[0].end) return undefined;
  for (const key of Object.keys(schedule))
    if (key !== "attachmentClass" && key !== "sourceRanges" && key !== "activityTiming") return undefined;
  return events[0];
}

/** The first bare head in a sequence cannot borrow the following procedure's
 * Activity to license an independent regimen. Its Event may still await
 * binding, but an actual administration or other Action owner stays local. */
function activityAfterSequenceHead(synsem: HpsgSynsem, first: AdviceFrame): boolean {
  const relations = synsem.cont.instructionRelations;
  if (!relations?.length || first.args.length || synsem.valence.instructionCondition) return false;
  const event = soleDirectiveActivity(synsem);
  if (!event || event.administration || event.timing?.schedule.activityTiming !== synsem.head.schedule?.activityTiming)
    return false;
  const actions = synsem.valence.instructionActions!;
  for (const relation of relations) {
    const next = relation.to.action;
    if (relation.kind === AdviceRelation.Then && relation.from.action === first && next && next !== first &&
        actions.indexOf(next) >= 0 && first.span.end <= next.span.start && next.span.end <= event.source.end &&
        next.span.start < event.source.start && (!event.owner || event.owner === next)) return true;
  }
  return false;
}

/** A bare list member followed by an actual OR still belongs to the
 * preceding prohibition. Its lexical Method is not evidence of a new
 * administration. A measured, guarded or independently scheduled member,
 * an explicit directive or a governed complement has its own scope. */
function bareWarningDisjunction(synsem: HpsgSynsem, first: AdviceFrame,
  directive: HpsgInstructionDirective): boolean {
  const { head, valence, cont } = synsem;
  const edges = valence.instructionCoordinations;
  if (!edges?.length || first.args.length || first.modality || directive.dependent ||
      directive.complementRelation || head.dose || valence.prn || valence.instructionCondition ||
      cont.scopedAdministrations?.length || cont.clinicalAdjunct ||
      head.schedule && !head.schedule.activityTiming?.length) return false;
  const occurrences = selectedActionOccurrences(valence.instructionActions!);
  for (const edge of edges) {
    if (edge.coordination !== "disjunction" || edge.implicit || edge.sourceRange.start < directive.head.end ||
        occurrences.current(edge.left) !== first) continue;
    const last = occurrences.current(edge.right);
    if (!last) continue;
    for (const target of valence.instructionDirectives!) {
      if (occurrences.current(target.frame) !== last) continue;
      if ((target.explicit || last.polarity === AdvicePolarity.Negate || last.modality) &&
          !explicitWarningEnd(directive, first, target, last)) return false;
      if (target.dependent || target.complementRelation ||
          edge.sourceRange.end > target.head.start) return false;
      // The same trailing Activity may still be a schedule daughter.
      // Require exactly that Event at the right edge of the list.
      if (!head.schedule) return true;
      const event = soleDirectiveActivity(synsem);
      return !!event && target.head.end <= event.source.start;
    }
  }
  return false;
}

/** The same actual implicit directive boundary cannot partition an unclosed
 * warning into separate administrations under another binary association. */
export function hasUnresolvedWarningBoundary(left: HpsgSynsem, right: HpsgSynsem, range: TextRange): boolean {
  let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
  let from: AdviceFrame | undefined, to: AdviceFrame | undefined;
  for (const directive of left.valence.instructionDirectives ?? []) {
    if (directive.head.end > range.start || before && before.head.end >= directive.head.end) continue;
    const actions = left.valence.instructionActions;
    const action = actions && actions.indexOf(directive.frame) >= 0
      ? directive.frame : actions?.length ? selectedActionOccurrences(actions).current(directive.frame) : undefined;
    if (action) { before = directive; from = action; }
  }
  for (const directive of right.valence.instructionDirectives ?? []) {
    if (directive.head.start < range.end || after && after.head.start <= directive.head.start) continue;
    const actions = right.valence.instructionActions;
    const action = actions && actions.indexOf(directive.frame) >= 0
      ? directive.frame : actions?.length ? selectedActionOccurrences(actions).current(directive.frame) : undefined;
    if (action) { after = directive; to = action; }
  }
  // An implicit conjunction cannot join two amounts across the
  // explicit sequence from a warning to its replacement dose. Keep
  // that Then available for the two administration phases.
  if (left.head.dose && right.head.dose && right.cont.regimenAdjustment === "replace" &&
      after?.explicit && !after.dependent && to?.polarity === AdvicePolarity.Negate &&
      right.cont.instructionRelations?.some(edge => !edge.implicit && edge.kind === AdviceRelation.Then &&
        edge.to.administration && edge.from.action && to!.span.end <= edge.sourceRange.start &&
        selectedActionOccurrences(right.valence.instructionActions!).current(edge.from.action) === to)) return true;
  if (!before || !after || !from || !to) return false;
  const owner = warningOwner(from, left.valence.instructionActions ?? [],
    left.valence.instructionDirectives ?? [], left.valence.instructionCoordinations ?? []);
  if (!owner) return false;
  if (unresolvedWarningNominal(owner.frame, owner.directive, to, after)) return true;
  return !after.explicit && to.polarity !== AdvicePolarity.Negate &&
    (hasOpaqueWarningChain(right, to) || bareWarningDisjunction(right, to, after));
}

/** A later administration can supply the whole daughter's Dose and Time.
 * Such a Dose does not make a preceding disjunct independently measured.
 * Prove the complete selected chain up to the implicit sequence boundary. */
function doseOnSuccessor(right: HpsgSynsem, first: AdviceFrame, source: TextRange): boolean {
  const { head, valence, cont } = right;
  const binding = head.dose?.actionBinding, actions = valence.instructionActions;
  if (!binding || binding.preparation || binding.administration || !head.method ||
      !actions?.length || !cont.instructionRelations?.length) return false;
  const occurrences = selectedActionOccurrences(actions);
  const owner = occurrences.current(binding.frame);
  if (!owner || owner === first || !selectedActionOwnsMethod(owner, head.method) ||
      owner.polarity === AdvicePolarity.Negate || owner.span.start < first.span.end) return false;
  for (const member of valence.instructionAmounts ?? []) {
    const b = member.dose.actionBinding;
    if (!b || occurrences.current(b.administration ?? b.frame) !== owner) return false;
  }
  if (head.schedule) {
    const temporal = valence.temporal;
    if (!head.schedule.sourceRanges?.length || head.schedule.attachmentClass === "procedure") return false;
    for (const range of head.schedule.sourceRanges) {
      if (range.start < owner.span.start || range.end > source.end) return false;
      // A separate cadence daughter can follow the last lexical Dose head.
      if (range.end > owner.span.end && (owner !== actions[actions.length - 1] ||
          range.start < owner.span.end || !temporal?.independentCadence ||
          !temporal.recurrenceRanges?.some(r => r.start === range.start && r.end === range.end))) return false;
    }
  }
  const start = actions.indexOf(first), end = actions.indexOf(owner);
  if (start < 0 || end <= start) return false;
  const last = actions[end - 1];
  if (!cont.instructionRelations.some(link => link.kind === AdviceRelation.Then && link.implicit &&
      link.from.action && link.to.action && occurrences.current(link.from.action) === last &&
      occurrences.current(link.to.action) === owner && last.span.end <= link.sourceRange.start &&
      link.sourceRange.end <= owner.span.start)) return false;
  for (let i = start; i < end; i++) {
    const action = actions[i];
    if (action.modality || action.polarity === AdvicePolarity.Negate ||
        action.args.some(arg => arg.role === AdviceArgumentRole.Amount || temporalArgument(arg, action))) return false;
    if (i === start) continue;
    const prior = actions[i - 1];
    const directive = valence.instructionDirectives?.find(d => occurrences.current(d.frame) === action);
    if (!directive || directive.explicit || directive.dependent || directive.complementRelation ||
        !valence.instructionCoordinations?.some(edge => edge.coordination === "disjunction" && !edge.implicit &&
          occurrences.current(edge.left) === prior && occurrences.current(edge.right) === action &&
          prior.span.end <= edge.sourceRange.start && edge.sourceRange.end <= action.span.start)) return false;
  }
  return true;
}

/** The selected negative directive owns a bare second head before an
 * independent regimen can be formed. AND can also introduce a new treatment;
 * require the incomplete, argument-free warning head for that boundary. */
export function requiresSharedNegativeCoordination(
  left: HpsgSynsem, right: HpsgSynsem, range: TextRange, coordination: "conjunction" | "disjunction",
  leftSource: TextRange, rightSource: TextRange
): boolean {
  let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
  let from: AdviceFrame | undefined, to: AdviceFrame | undefined;
  for (const directive of left.valence.instructionDirectives ?? []) {
    if (directive.head.start < leftSource.start || directive.head.end > leftSource.end ||
        directive.head.end > range.start || before && before.head.end >= directive.head.end) continue;
    const actions = left.valence.instructionActions;
    const action = actions?.length ? selectedActionOccurrences(actions).current(directive.frame) : undefined;
    if (action) { before = directive; from = action; }
  }
  for (const directive of right.valence.instructionDirectives ?? []) {
    if (directive.head.start < rightSource.start || directive.head.end > rightSource.end ||
        directive.head.start < range.end || after && after.head.start <= directive.head.start) continue;
    const actions = right.valence.instructionActions;
    const action = actions?.length ? selectedActionOccurrences(actions).current(directive.frame) : undefined;
    if (action) { after = directive; to = action; }
  }
  if (!before || !from || before.dependent || before.complementRelation ||
      !after || after.explicit || !to || to.polarity === AdvicePolarity.Negate) return false;
  // A bare middle head in a selected warning list may still await the OR
  // daughter. Its actual implicit edges must reach one explicit prohibition.
  // A separately measured, guarded or timed administration is independent.
  if (!before.explicit) {
    if (coordination !== "disjunction" || after.dependent || after.complementRelation || to.modality ||
        right.valence.prn || right.cont.scopedAdministrations?.length || right.cont.clinicalAdjunct) return false;
    const actions = left.valence.instructionActions!, facts = left.valence.instructionDirectives!;
    const edges = left.valence.instructionCoordinations ?? [];
    if (!right.head.dose && (!right.head.schedule || activityAfterSequenceHead(right, to))) {
      const implicit = warningOwner(from, actions, facts, edges);
      if (implicit && implicit.directive.head.start >= leftSource.start) return true;
    } else if (!right.head.dose || from.polaritySource !== "shared" || !doseOnSuccessor(right, to, rightSource)) return false;
    // A selected prohibition can have an overt coordinator and several
    // argument-bearing heads. It retains the same owner across associations.
    if (from.polarity !== AdvicePolarity.Negate || from.polaritySource !== "shared" ||
        right.valence.instructionCondition || independentlyGuarded(right, range, to)) return false;
    const owner = warningOwner(from, actions, facts, edges, "shared");
    return Boolean(owner && owner.directive.head.start >= leftSource.start);
  }
  if (from.polarity !== AdvicePolarity.Negate) return false;
  // The registered dependent Action is not a finite independent
  // command even under AND. Its actual explicit coordinator supplies
  // the already selected directive scope.
  if (coordination === "disjunction" || after.dependent && !after.complementRelation && !to.modality) return true;
  if (from.args.length || before.head.end !== leftSource.end || before.unresolvedCoordinationTail ||
      after.dependent || to.modality || right.head.dose || right.valence.prn ||
      right.cont.scopedAdministrations?.length || right.cont.clinicalAdjunct) return false;
  if (hasWithholdingOrigin(left.valence.instructionWithholding, selectedActionOrigin(from)) &&
      isFollowUpAction(to)) return false;
  // A duration alternative on this Method is a warning complement only if the
  // selected right Action owns that same typed argument. No course donation.
  const schedule = right.head.schedule;
  if (!schedule) return true;
  return Boolean(schedule.duration !== undefined && schedule.sourceRanges?.length &&
    schedule.sourceRanges.every(range => to!.args.some(arg =>
      arg.role === AdviceArgumentRole.Duration && arg.span?.start === range.start && arg.span.end === range.end)));
}

/** An implicit negative list with an unproved final nominal keeps one source
 * domain. Neither an affirmative tail nor an invented negative action closes it. */
function unresolvedWarningDaughters(left: HpsgConditionInput, right: HpsgConditionInput,
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem,
  edges: readonly HpsgInstructionCoordination[], selected: ReadonlyMap<AdviceFrame, AdviceFrame>,
  facts: ReadonlyMap<AdviceFrame, HpsgInstructionDirective>, sourceText: (start: number, end: number) => string
): { left: HpsgSynsem; right: HpsgSynsem; sourceOwned: CanonicalSourceSpan } | null | undefined {
  for (const edge of edges) {
    const implicitList = edge.implicit && edge.coordination === "conjunction";
    if (!implicitList && edge.coordination !== "disjunction") continue;
    const fromOrigin = selectedActionOrigin(edge.left), toOrigin = selectedActionOrigin(edge.right);
    const from = selected.get(fromOrigin), to = selected.get(toOrigin);
    const before = facts.get(fromOrigin), after = facts.get(toOrigin);
    if (!from || !to || !before || !after ||
        !selectedActionDescendsFrom(from, before.frame) ||
        !selectedDirectivePair(edge, from, to, after)) continue;
    if (implicitList) {
      if (!unresolvedWarningNominal(from, before, to, after)) {
        if (after.explicit || !unresolvedCoordinatedNominal(to, after)) continue;
        const owner = warningOwner(edge.left,
          (leftSynsem.valence.instructionActions ?? []).concat(rightSynsem.valence.instructionActions ?? []),
          (leftSynsem.valence.instructionDirectives ?? []).concat(rightSynsem.valence.instructionDirectives ?? []),
          edges);
        if (!owner || !unresolvedWarningNominal(owner.frame, owner.directive, to, after)) continue;
      }
    } else if (!unresolvedAvoidanceHead(from, before, to, after, edge.sourceRange)) continue;
    // A shared warning cannot erase its known heads into one opaque row. The
    // complete nominal plus opaque-coordinate reading discharges that valence;
    // an internal compound nominal retains its independent Action instead.
    if (implicitList) return null;
    // These exact selected heads and their complete source must close first.
    // A larger association cannot use an unfinished warning as a positive head.
    if (left.span.end !== right.span.start ||
        conditionInputCoverage(left).length !== left.span.end - left.span.start ||
        conditionInputCoverage(right).length !== right.span.end - right.span.start ||
        !leftSynsem.valence.instructionActions?.some(frame => selectedActionOrigin(frame) === fromOrigin) ||
        !rightSynsem.valence.instructionActions?.length ||
        rightSynsem.valence.instructionActions.some(frame => selectedActionOrigin(frame) !== toOrigin) ||
        conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd !== to.span.end ||
        rightSynsem.head.dose || rightSynsem.valence.instructionAmounts?.length ||
        rightSynsem.cont.condition || rightSynsem.cont.clinicalAdjunct || rightSynsem.cont.scopedAdministrations?.length ||
        leftSynsem.head.method && selectedActionOwnsMethod(from, leftSynsem.head.method)) return null;
    const ownsFrom = (frame: AdviceFrame) => selectedActionOrigin(frame) === fromOrigin;
    const rows = leftSynsem.valence.instructions;
    if (rows?.some(row => row.frames?.some(ownsFrom) && row.frames.some(frame => !ownsFrom(frame)))) return null;
    const sourceRange = { start: from.span.start, end: to.span.end,
      text: sourceText(from.span.start, to.span.end) };
    const instruction: CanonicalAdditionalInstructionExpr = {
      text: sourceRange.text, frames: [], attachment: "administration",
      evidence: [{ rule: "hpsg.cx.unresolved-directive", lexicalCategory: "instruction", clinicalKind: "unresolved",
        spans: [sourceRange] }]
    };
    const leftActions = leftSynsem.valence.instructionActions.filter(frame => !ownsFrom(frame));
    const leftDirectives = leftSynsem.valence.instructionDirectives?.filter(value => !ownsFrom(value.frame));
    const remainingEdges = leftSynsem.valence.instructionCoordinations?.filter(value =>
      !ownsFrom(value.left) && !ownsFrom(value.right));
    const relations = leftSynsem.cont.instructionRelations?.filter(value =>
      !(value.from.action && ownsFrom(value.from.action)) && !(value.to.action && ownsFrom(value.to.action)));
    const markers = leftSynsem.cont.instructionRelationMarkers?.filter(value =>
      value.sourceRange.start !== edge.sourceRange.start || value.sourceRange.end !== edge.sourceRange.end);
    const coordination = leftSynsem.cont.coordinationMarker;
    return { sourceOwned: sourceRange,
      left: { ...leftSynsem, valence: { ...leftSynsem.valence,
        instructionActions: leftActions.length ? leftActions : undefined,
        instructionDirectives: leftDirectives?.length ? leftDirectives : undefined,
        instructionCoordinations: remainingEdges?.length ? remainingEdges : undefined,
        instructions: [...(rows?.filter(row => !row.frames?.some(ownsFrom)) ?? []), instruction]
      }, cont: { ...leftSynsem.cont,
        instructionRelations: relations?.length ? relations : undefined,
        instructionRelationMarkers: markers?.length ? markers : undefined,
        coordinationMarker: coordination?.sourceRange?.start === edge.sourceRange.start &&
          coordination.sourceRange.end === edge.sourceRange.end ? undefined : coordination
      } },
      // The actual tail and its selected Event remain derivation daughters.
      right: { head: {}, valence: {}, cont: {} }
    };
  }
  return undefined;
}

function hasCommaTokenAt(tokens: SourceVector<SourceToken>, start: number, end: number): boolean {
  const source = new SourceCursor(tokens);
  for (let token = source.next(); token !== undefined; token = source.next()) {
    if (token.original === "," && token.sourceStart === start && token.sourceEnd === end) return true;
  }
  return false;
}

function findCommaMarker(
  markers: readonly HpsgInstructionRelationMarker[] | undefined,
  fromEnd: number | undefined, afterStart: number,
  leftTokens: SourceVector<SourceToken>, rightTokens: SourceVector<SourceToken>
): HpsgInstructionRelationMarker | undefined {
  if (!markers) return undefined;
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    if (marker.kind === AdviceRelation.Then && marker.implicit &&
        marker.sourceRange.start === fromEnd && marker.sourceRange.end <= afterStart &&
        (hasCommaTokenAt(leftTokens, marker.sourceRange.start, marker.sourceRange.end) ||
          hasCommaTokenAt(rightTokens, marker.sourceRange.start, marker.sourceRange.end))) {
      return marker;
    }
  }
  return undefined;
}

function hasMarkerWithinGap(
  synsem: HpsgSynsem, beforeEnd: number, afterStart: number
): boolean {
  const cm = synsem.cont.coordinationMarker?.sourceRange;
  if (cm && beforeEnd <= cm.start && cm.end <= afterStart) return true;
  const markers = synsem.cont.instructionRelationMarkers;
  if (markers) {
    for (let i = 0; i < markers.length; i++) {
      const r = markers[i].sourceRange;
      if (beforeEnd <= r.start && r.end <= afterStart) return true;
    }
  }
  return false;
}

function hasWithholdingOrigin(
  list: HpsgSynsem["valence"]["instructionWithholding"], origin: AdviceFrame
): boolean {
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    if (selectedActionOrigin(list[i].frame) === origin) return true;
  }
  return false;
}

function isIndependentWithoutTarget(to: AdviceFrame, directive: HpsgInstructionDirective, coordination: string): boolean {
  if (coordination !== "conjunction") return false;
  if (directive.implicitComplement) return true;
  for (let i = 0; i < to.args.length; i++) {
    const argument = to.args[i];
    const role = argument.role;
    if ((role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme ||
        role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Site ||
        role === AdviceArgumentRole.Container) &&
        argument.conceptId !== "product" && argument.conceptId !== "medication-dose" &&
        argument.conceptId !== "medication-administration") return true;
  }
  return false;
}

function medicationFollowUp(from: AdviceFrame, to: AdviceFrame, directive: HpsgInstructionDirective): boolean {
  if (directive.explicit || directive.dependent || from.polarity !== AdvicePolarity.Negate ||
      from.predicate.semanticClass !== "administration" || !from.args.length || from.args.length > 2 ||
      !registeredMedicationMaterialReference(from.args[0])) return false;
  // A local Time can qualify the selected reference. A separate
  // measurement or shared temporal complement needs its own scope.
  if (from.args.length === 2) {
    const time = from.args[1], span = time.span;
    if (time.role !== AdviceArgumentRole.Time || !span || !from.args[0].span ||
        span.start < from.args[0].span.end || span.end > selectedActionOrigin(from).span.end ||
        span.end > directive.head.start || !argumentEventTiming(time)) return false;
  }
  if (to.predicate.semanticClass === "medical_advice") return !to.args.length || to.args.some(isClinicalContact);
  return to.predicate.semanticClass === "communicate" && directive.directObjectCategory === "recipient" &&
    to.args.some(isClinicalContact);
}

/** When the IF predicate selects a completed pair, the coordinated
 * follow-up must keep the same scope as when IF combines first. */
export function guardedFollowUp(target: HpsgSynsem, condition: HpsgConditionFeature): AdviceFrame | undefined {
  const frames = condition.frames;
  if (condition.relation !== AdviceRelation.If || !condition.predicate || frames.length !== 2 ||
      frames[1].polaritySource !== "shared" || condition.sourceEnd > condition.targetStart) return undefined;
  const second = frames[1], preceding = selectedActionPredecessor(second);
  if (!preceding || preceding.force !== AdviceForce.Sequence || preceding.polarity === AdvicePolarity.Negate ||
      preceding.args !== second.args) return undefined;
  const firstOrigin = selectedActionOrigin(frames[0]), secondOrigin = selectedActionOrigin(second);
  const directives = target.valence.instructionDirectives;
  if (!directives?.length) return undefined;
  for (const edge of target.valence.instructionCoordinations ?? []) {
    if (edge.implicit || edge.coordination !== "conjunction" || selectedActionOrigin(edge.left) !== firstOrigin ||
        selectedActionOrigin(edge.right) !== secondOrigin) continue;
    let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
    for (const directive of directives) {
      const origin = selectedActionOrigin(directive.frame);
      if (origin === firstOrigin) before = directive;
      else if (origin === secondOrigin) after = directive;
    }
    if (before?.explicit && !before.dependent && !before.complementRelation && after &&
        medicationFollowUp(frames[0], preceding, after))
      return preserveSelectedActionOrigin(second, { ...preceding });
  }
  return undefined;
}

function guardedReference(value: HpsgSynsem, origin: AdviceFrame): boolean {
  for (const condition of value.valence.instructionConditionAntecedents ?? []) {
    if (condition.relation !== AdviceRelation.If || !condition.predicate) continue;
    for (const frame of condition.frames) if (selectedActionOrigin(frame) === origin) return true;
  }
  return false;
}

/** The closed recipient must not be a fragment ending just before an
 * original overt connector in the same authored list. */
function followUpEnd(context: HpsgUnificationContext, action: AdviceFrame): boolean {
  const source = context.sourceTokens;
  if (!source) return false;
  const end = exactSourceTokenIndex(source, "ends", action.span.end);
  if (end < 0) return false;
  const next = source[end + 1], link = next?.original === "," ? source[end + 2] : next;
  return !link || coordinationConnectorKind(link.original) === "unknown";
}

export function isFollowUpAction(to: AdviceFrame): boolean {
  if (to.predicate.semanticClass === "medical_advice") return true;
  if (to.predicate.semanticClass !== "communicate") return false;
  for (let i = 0; i < to.args.length; i++) {
    const argument = to.args[i];
    const role = argument.role;
    if ((role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme ||
        role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Site ||
        role === AdviceArgumentRole.Container) &&
        !isMedicationDosageFormConcept(argument.conceptId)) return true;
  }
  return false;
}

function hasAnchorBlockedByDirective(
  daughter: HpsgSynsem, edgeEnd: number, headStart: number, to: AdviceFrame
): boolean {
  // A Clock between the marker and the next head is an operand of
  // that list. Its marker cannot simultaneously carry polarity to a
  // different directive beyond it.
  if (daughter.valence.temporal?.clocks?.some(clock =>
      edgeEnd <= clock.sourceRange.start && clock.sourceRange.end <= headStart &&
      !clock.arguments?.some(arg => to.args.indexOf(arg) >= 0))) return true;
  const anchors = daughter.valence.temporal?.eventAnchors;
  if (!anchors) return false;
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    if (edgeEnd <= anchor.sourceRange.start && anchor.sourceRange.end <= headStart) {
      let covered = false;
      for (let j = 0; j < to.args.length; j++) {
        const argument = to.args[j];
        if (argument.role === AdviceArgumentRole.Time && argument.span &&
            argument.span.start <= anchor.sourceRange.start && anchor.sourceRange.end <= argument.span.end) {
          covered = true;
          break;
        }
      }
      if (!covered) return true;
    }
  }
  return false;
}

function replaceSelectedAction(selected: ReadonlyMap<AdviceFrame, AdviceFrame>, frame: AdviceFrame): AdviceFrame {
  const current = selected.get(selectedActionOrigin(frame));
  return current && selectedActionDescendsFrom(current, frame) ? current : frame;
}

function isNegativeDoseReference(selected: ReadonlyMap<AdviceFrame, AdviceFrame>, dose: HpsgSynsem["head"]["dose"]): boolean {
  const binding = dose?.actionBinding;
  if (!binding?.administration) return false;
  const adminOrigin = selectedActionOrigin(binding.administration);
  const frameOrigin = selectedActionOrigin(binding.frame);
  if (adminOrigin === frameOrigin) return false;
  return replaceSelectedAction(selected, binding.administration).polarity === AdvicePolarity.Negate &&
    replaceSelectedAction(selected, binding.frame).polarity !== AdvicePolarity.Negate;
}

function hasNegativeReferenceInSynsem(selected: ReadonlyMap<AdviceFrame, AdviceFrame>, synsem: HpsgSynsem): boolean {
  if (isNegativeDoseReference(selected, synsem.head.dose)) return true;
  const amounts = synsem.valence.instructionAmounts;
  if (amounts) {
    for (let i = 0; i < amounts.length; i++) {
      if (isNegativeDoseReference(selected, amounts[i].dose)) return true;
    }
  }
  return false;
}

function scopeDirectiveDose(selected: ReadonlyMap<AdviceFrame, AdviceFrame>, dose: HpsgSynsem["head"]["dose"]): HpsgSynsem["head"]["dose"] {
  const binding = dose?.actionBinding;
  if (!binding) return dose;
  const owner = binding.administration ?? binding.frame;
  if (replaceSelectedAction(selected, owner).polarity === AdvicePolarity.Negate) {
    return Object.assign({}, dose, { attachmentClass: "procedure" as const });
  }
  return dose;
}

/** A local Event row is a direct view of its owner. Both the private
 * construction edge and the actual selected Event must still be present. */
function retainedDirectiveEventRow(
  synsem: HpsgSynsem, row: CanonicalAdditionalInstructionExpr, local: AdviceFrame, owner: AdviceFrame,
  occurrences: ReturnType<typeof selectedActionOccurrences> | undefined
): boolean {
  return selectedActionPredecessor(local) === owner && !occurrences?.current(local) &&
    owner.force === local.force && owner.polarity === local.polarity &&
    owner.polaritySource === local.polaritySource && owner.modality === local.modality &&
    Boolean(synsem.cont.eventSelections?.some(event => event.instruction === row && event.owner === owner &&
      selectedEventBindingClosed(owner, event)));
}

const noDirectiveMembers: readonly never[] = [];

/** With one current Action per ordered origin and no polarity governor,
 * an external row member survives exactly when neither daughter can
 * replace it. A different occurrence of a present origin still requires
 * full scope unless it is the closed local view of its own Event. */
function retainsDirectiveOwners(
  synsem: HpsgSynsem, actions: readonly AdviceFrame[],
  local: readonly AdviceFrame[], other: readonly AdviceFrame[]
): boolean {
  const dose = synsem.head.dose?.actionBinding;
  if (dose && (dose.administration || actions.indexOf(dose.frame) < 0)) return false;
  const amounts = synsem.valence.instructionAmounts;
  if (amounts) for (const member of amounts) {
    const binding = member.dose.actionBinding;
    if (binding && (binding.administration || actions.indexOf(binding.frame) < 0)) return false;
  }
  let slot = 0;
  const rows = synsem.valence.instructions;
  if (rows) for (const row of rows) {
    const frames = row.frames;
    if (!frames?.length) {
      if (synsem.valence.instructionDirectives?.some(d => d.unresolvedCoordinationTail?.closed &&
          d.unresolvedCoordinationTail.instruction === row)) return false;
      continue;
    }
    for (const frame of frames) {
      // A row can skip Actions. Source order is only a hint to find an
      // exact current member. Reordered or widened frames still use the
      // full origin and Event checks when this position misses.
      while (slot < local.length && local[slot].span.end <= frame.span.start) slot++;
      if (actions[slot] === frame) continue;
      const origin = selectedActionOrigin(frame);
      const index = originPosition(local, origin);
      if (index < 0) {
        if (originPosition(other, origin) >= 0) return false;
        continue;
      }
      const owner = actions[index];
      if (frame === owner) continue;
      if (frames.length !== 1 || row.attachment !== "administration" || row.coding ||
          !retainedDirectiveEventRow(synsem, row, frame, owner, selectedActionOccurrences(actions))) return false;
    }
  }
  return true;
}

/** Original directive head constructor, shared by its dense and source inputs. */
export function scopeDirectiveHead(head: HpsgSynsem["head"],
  selected?: ReadonlyMap<AdviceFrame, AdviceFrame>, localDirectiveHead = false, negativeMethod = false
): HpsgSynsem["head"] {
  return Object.assign({}, head, {
    method: localDirectiveHead ? undefined : negativeMethod ? Object.assign({}, head.method!, { headClass: "procedure" as const, doseReference: undefined }) : head.method,
    dose: selected ? scopeDirectiveDose(selected, head.dose) : head.dose,
    route: localDirectiveHead ? undefined : negativeMethod && head.route ? Object.assign({}, head.route, { attachmentClass: "procedure" as const }) : head.route
  });
}

function scopeDirectiveSynsem(
  synsem: HpsgSynsem,
  keepCoordinations: boolean,
  coordinations: readonly HpsgInstructionCoordination[],
  selected: ReadonlyMap<AdviceFrame, AdviceFrame> | undefined,
  shareActions: boolean
): HpsgSynsem {
  // A coordination may change the rows or Events without changing any
  // Action. Keep that precise immutable sequence and its occurrence index
  // until a selected member changes. Providers retain fresh containers.
  const original = synsem.valence.instructionActions;
  let actions = shareActions ? original : original?.slice();
  let changedActions = false;
  if (selected && original && actions) for (let i = 0; i < original.length; i++) {
    const frame = replaceSelectedAction(selected, original[i]);
    if (frame === original[i]) continue;
    if (actions === original) actions = original.slice();
    actions[i] = frame;
    changedActions = true;
  }
  const occurrences = selected && actions?.length ? selectedActionOccurrences(actions) : undefined;
  let negativeMethod = false, localDirectiveHead = false;
  if (selected && synsem.head.method && actions) {
    for (let i = 0; i < actions.length; i++) {
      if (actions[i].polarity === AdvicePolarity.Negate && selectedActionOwnsMethod(actions[i], synsem.head.method)) {
        negativeMethod = true;
        // Both associations of a shared prohibition retain this Action in
        // valence. Its own lexical Method and co-introduced default Route
        // cannot fill the medication slots of the receiving administration.
        const { method, route } = synsem.head, range = method.sourceRange;
        localDirectiveHead = actions[i].polaritySource === "shared" && actions[i] !== original![i] &&
          !!range && !method.sourceRanges && route?.sourceRange === range && !route.sourceRanges?.length &&
          !synsem.head.dose && !synsem.head.schedule && !synsem.valence.prn &&
          !synsem.valence.instructionCondition && !synsem.cont.guard && !synsem.cont.condition &&
          !!synsem.valence.instructionDirectives?.some(directive => directive.frame === original![i] &&
            directive.head.start === range.start && directive.head.end === range.end);
        break;
      }
    }
  }
  const origAmounts = synsem.valence.instructionAmounts;
  let scopedAmounts: Array<NonNullable<HpsgSynsem["valence"]["instructionAmounts"]>[number]> | undefined;
  if (origAmounts) {
    scopedAmounts = new Array(origAmounts.length);
    for (let i = 0; i < origAmounts.length; i++) {
      const value = origAmounts[i];
      scopedAmounts[i] = Object.assign({}, value, { dose: selected ? scopeDirectiveDose(selected, value.dose)! : value.dose });
    }
  }
  const origRows = synsem.valence.instructions;
  let scopedRows = shareActions ? origRows : origRows?.slice();
  let changedRows = false;
  if (selected && origRows) {
    for (let i = 0; i < origRows.length; i++) {
      const row = origRows[i];
      const rowFrames = row.frames;
      if (rowFrames?.length === 1 && row.attachment === "administration" && !row.coding) {
        const local = rowFrames[0];
        const owner = selected.get(selectedActionOrigin(local));
        if (owner && retainedDirectiveEventRow(synsem, row, local, owner, occurrences)) continue;
      }
      let anyDiff = false;
      if (rowFrames) {
        for (let j = 0; j < rowFrames.length; j++) {
          if (replaceSelectedAction(selected, rowFrames[j]) !== rowFrames[j]) { anyDiff = true; break; }
        }
      }
      if (!anyDiff || !rowFrames) continue;
      if (!changedRows) {
        changedRows = true;
        // A retained native prefix shares its actual rows. Allocate the
        // array only when this original scope operation changes a row.
        if (scopedRows === origRows) scopedRows = origRows.slice();
      }
      const frames = new Array<AdviceFrame>(rowFrames.length);
      for (let j = 0; j < rowFrames.length; j++) {
        const frame = rowFrames[j];
        const rep = replaceSelectedAction(selected, frame);
        const current = occurrences?.current(frame);
        frames[j] = current ?? (rep === frame ? frame : preserveSelectedActionOrigin(frame, Object.assign({}, frame, {
          polarity: rep.polarity, polaritySource: rep.polaritySource,
          force: rep.force, modality: rep.modality
        })));
      }
      const coding = row.coding;
      let dropCoding = false;
      if (coding?.code) {
        const sys = coding.system ?? "http://snomed.info/sct";
        if (composedAdviceCodingDefinition(sys, coding.code)) {
          const matched = matchComposedAdviceCodings(frames);
          dropCoding = true;
          for (let j = 0; j < matched.length; j++) {
            const def = matched[j];
            if (def.coding?.code === coding.code && (def.coding?.system ?? "http://snomed.info/sct") === sys) {
              dropCoding = false;
              break;
            }
          }
        }
      }
      if (dropCoding) {
        const { wordingIntent, ...retained } = row;
        scopedRows![i] = { ...retained, frames, coding: undefined, i18n: undefined,
          ...(frames.length === 1 ? { wordingIntent: "selected-advice-or-source" as const } : {}) };
      } else scopedRows![i] = { ...row, frames };
    }
  }
  const head = scopeDirectiveHead(synsem.head, selected, localDirectiveHead, negativeMethod);
  const valence = Object.assign({}, synsem.valence, {
    instructionActions: actions,
    instructionCoordinations: keepCoordinations ? coordinations : undefined,
    instructionAmounts: scopedAmounts,
    instructions: scopedRows
  });
  let replacements: Map<CanonicalAdditionalInstructionExpr, CanonicalAdditionalInstructionExpr> | undefined;
  if (changedRows && origRows && scopedRows) {
    const observed = new Set<CanonicalAdditionalInstructionExpr>();
    // Preserve the first actual occurrence if a row was already shared
    // more than once in the incoming instruction column.
    for (let i = 0; i < origRows.length; i++) {
      const original = origRows[i], scoped = scopedRows[i];
      if (observed.has(original)) continue;
      observed.add(original);
      if (original !== scoped) (replacements ??= new Map()).set(original, scoped);
    }
  }
  const manners = synsem.valence.instructionManners;
  if (replacements && manners?.length) {
    let next: Array<(typeof manners)[number]> | undefined;
    for (let i = 0; i < manners.length; i++) {
      const manner = manners[i], instruction = replacements.get(manner.instruction);
      if (instruction) (next ??= manners.slice())[i] = Object.assign({}, manner, { instruction });
    }
    if (next) valence.instructionManners = next;
  }
  let cont = synsem.cont;
  let eventChanges: SelectedEventChange[] | undefined;
  if (replacements && cont.eventSelections) {
    const events = cont.eventSelections;
    let selectedEvents: Array<(typeof events)[number]> | undefined;
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      const instruction = event.instruction && replacements.get(event.instruction);
      if (!instruction) continue;
      // This constructor scoped this exact row. Keep the Event on the same
      // row so native valence closure can discharge the provisional view.
      const selectedEvent = { ...event, instruction };
      (selectedEvents ??= events.slice())[i] = selectedEvent;
      (eventChanges ??= []).push({ before: event, after: selectedEvent });
    }
    if (selectedEvents) cont = { ...cont, eventSelections: selectedEvents };
  }
  const scopes = cont.scopedAdministrations;
  if (replacements && scopes) {
    let selectedScopes: typeof scopes | undefined;
    for (let i = 0; i < scopes.length; i++) {
      const scope = scopes[i], rows = scope.instructions;
      if (!rows) continue;
      let instructions: typeof rows | undefined;
      for (let j = 0; j < rows.length; j++) {
        const instruction = replacements.get(rows[j]);
        if (instruction) (instructions ??= rows.slice())[j] = instruction;
      }
      if (instructions) (selectedScopes ??= scopes.slice())[i] = { ...scope, instructions };
    }
    if (selectedScopes) cont = { ...cont, scopedAdministrations: selectedScopes };
  }
  const result = Object.assign({}, synsem, { head, valence, cont });
  return changedActions || eventChanges?.length
    ? publishSelectedActionOccurrences(result, result.head.method, result.valence.instructionActions, eventChanges)
    : result;
}

function appendImplicitCommaCoordinations(
  relations: HpsgSynsem["cont"]["instructionRelations"],
  leftTokens: SourceVector<SourceToken>, rightTokens: SourceVector<SourceToken>,
  coordinations: readonly HpsgInstructionCoordination[]
): readonly HpsgInstructionCoordination[] {
  if (!relations) return coordinations;
  for (let i = 0; i < relations.length; i++) {
    const relation = relations[i];
    if (!relation.implicit || !relation.from.action || !relation.to.action) continue;
    if (!hasCommaTokenAt(leftTokens, relation.sourceRange.start, relation.sourceRange.end) &&
        !hasCommaTokenAt(rightTokens, relation.sourceRange.start, relation.sourceRange.end)) continue;
    coordinations = mergeInstructionCoordinations(coordinations, [{
      left: relation.from.action, right: relation.to.action, coordination: "conjunction",
      sourceRange: relation.sourceRange, implicit: true
    }])!;
  }
  return coordinations;
}

/** A preposed predicate on the right action interrupts a preceding
 * directive. A PRN reading must additionally own the selected dose
 * and its exact predicate source to license the measured conjunct. */
function independentlyGuarded(
  right: HpsgSynsem, marker: TextRange, target: AdviceFrame,
  indication?: { source: TextRange; owner: AdviceFrame }
): boolean {
  const actions = right.valence.instructionActions, conditions = right.valence.instructionConditionAntecedents;
  if (!actions?.length || !conditions?.length) return false;
  const occurrences = selectedActionOccurrences(actions);
  const selected = occurrences.current(target);
  if (!selected || indication && occurrences.current(indication.owner) !== selected) return false;
  for (const condition of conditions) {
    if (marker.end > condition.sourceStart || condition.sourceEnd > condition.targetStart ||
        condition.targetStart > target.span.start || target.span.end > condition.targetEnd) continue;
    if (indication && (!condition.prnReading?.conditional || condition.sourceStart !== indication.source.start ||
        indication.source.end > condition.sourceEnd)) continue;
    for (const frame of condition.frames)
      if (occurrences.current(frame) === selected) return true;
  }
  return false;
}

export function guardedPrnConjunct(right: HpsgSynsem, marker: TextRange, target: AdviceFrame): boolean {
  const prn = right.valence.prn;
  const binding = right.head.dose?.actionBinding;
  const owner = binding?.administration ?? binding?.frame;
  // A common lexical ancestor cannot establish that this input's guard
  // and Amount chose the same independently administered conjunct.
  return !!owner && !!prn?.enabled && !!prn.sourceRange &&
    independentlyGuarded(right, marker, target, { owner, source: prn.sourceRange });
}

type SelectedGuard = NonNullable<HpsgSynsem["valence"]["instructionConditionAntecedents"]>[number];
const selectedPostposedGuards = new WeakMap<readonly SelectedGuard[], Map<AdviceFrame, SelectedGuard[]>>();

function ownPostposedGuards(synsem: HpsgSynsem, frame: AdviceFrame): readonly SelectedGuard[] | undefined {
  const source = synsem.valence.instructionConditionAntecedents;
  if (!source?.length) return;
  let owners = selectedPostposedGuards.get(source);
  if (!owners) {
    owners = new Map();
    for (const guard of source) for (const owner of guard.frames) {
      const origin = selectedActionOrigin(owner);
      let rows = owners.get(origin);
      if (!rows) owners.set(origin, rows = []);
      rows.push(guard);
    }
    selectedPostposedGuards.set(source, owners);
  }
  return owners.get(selectedActionOrigin(frame));
}

/** A predicate selected on this exact head closed before the next overt marker. */
export function hasPostfixGuard(synsem: HpsgSynsem, before: HpsgInstructionDirective, end: number): boolean {
  for (const guard of ownPostposedGuards(synsem, before.frame) ?? [])
    if (before.head.end <= guard.sourceStart && guard.sourceEnd <= end) return true;
  return false;
}

function beginsPostposedCondition(synsem: HpsgSynsem, after: HpsgInstructionDirective, start: number): boolean {
  if (!synsem.cont.scopeClosed) return false;
  for (const guard of ownPostposedGuards(synsem, after.frame) ?? [])
    if (guard.predicate && !guard.alternative && start <= guard.targetStart &&
        guard.targetStart <= after.head.start && after.head.end <= guard.targetEnd &&
        guard.targetEnd <= guard.sourceStart) return true;
  return false;
}

/** Only a finite administration with its own selected dose and timing
 * can follow a nominal activity list as a new timed command. The same
 * constraint holds for a typed list and a partially opaque one. */
export function timedAdministrationAfterActivity(
  before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective, right: HpsgSynsem
): boolean {
  if (before?.activityForm !== "nonfinite" || after.activityForm || after.dependent || after.complementRelation) return false;
  const target = after.frame, { dose, method, schedule } = right.head;
  return target.force === AdviceForce.Sequence && !target.polarity && !target.modality &&
    target.predicate.semanticClass === "administration" && dose?.actionBinding?.frame === target &&
    !!method && selectedActionOwnsMethod(target, method) &&
    !!schedule?.sourceRanges?.length && schedule.sourceRanges.every(range => after.head.end <= range.start);
}

/** A separately selected comma and conjunction can link a new command
 * after an opaque warning list or an already guarded Action. The same
 * boundary limits inherited polarity and a later postfix condition. */
export function closesDirectiveScope(
  edge: HpsgInstructionCoordination, before: HpsgInstructionDirective | undefined,
  after: HpsgInstructionDirective, left: HpsgSynsem, right: HpsgSynsem, tokens: SourceVector<SourceToken>,
  postfix?: HpsgSynsem["valence"]["instructionCondition"]
): boolean {
  if (edge.implicit || !before || edge.sourceRange.end > after.head.start) return false;
  // A new predicate on the next action closes a previous directive
  // for either conjunction or disjunction. Mere adjacency cannot do so.
  if (independentlyGuarded(right, edge.sourceRange, after.frame)) return true;
  // Once both original Actions own separate postposed predicates, the
  // boundary remains closed even when a later join has both in one daughter.
  if (!after.dependent &&
      (hasPostfixGuard(left, before, edge.sourceRange.start) ||
       left !== right && hasPostfixGuard(right, before, edge.sourceRange.start)) &&
      (beginsPostposedCondition(left, after, edge.sourceRange.end) ||
       left !== right && beginsPostposedCondition(right, after, edge.sourceRange.end))) return true;
  // A nominal activity list can continue with another such activity.
  // A separately bound finite command after AND starts a new directive.
  if (edge.coordination === "conjunction" && before.activityForm === "nonfinite" &&
      !after.activityForm && !after.dependent && !after.complementRelation &&
      (isFollowUpAction(after.frame) || timedAdministrationAfterActivity(before, after, right))) return true;
  const separate = postfix?.predicate && !postfix.alternative && after.head.end <= postfix.sourceStart;
  if (!separate && edge.coordination !== "conjunction") return false;
  const tail = before.unresolvedCoordinationTail, instruction = tail?.instruction;
  const opaque = tail?.closed && instruction && !instruction.frames?.length &&
    tail.sourceRange.end <= edge.sourceRange.start &&
    ((left.valence.instructions?.indexOf(instruction) ?? -1) >= 0 ||
     (right.valence.instructions?.indexOf(instruction) ?? -1) >= 0);
  if (!opaque) {
    if (!left.valence.instructionConditionAntecedents?.length &&
        !right.valence.instructionConditionAntecedents?.length) return false;
    if (!hasPostfixGuard(left, before, edge.sourceRange.start) &&
        (left === right || !hasPostfixGuard(right, before, edge.sourceRange.start))) return false;
    // A second postposed predicate belongs to the following conjunct.
    // The earlier head has already closed its own predicate before the edge.
    if (separate) return true;
    // An independently guarded follow-up can close a prohibition.
    // Separate predicates on two ordinary warnings do not lift negation.
    if (left !== right && isFollowUpAction(after.frame) &&
        right.valence.instructionConditionAntecedents?.some(guard =>
          guard.predicate && !guard.alternative && after.head.end <= guard.targetEnd &&
          guard.targetEnd <= guard.sourceStart && edge.sourceRange.end <= guard.targetStart &&
          guard.frames.some(frame => selectedActionOrigin(frame) === selectedActionOrigin(after.frame)))) return true;
  }
  if (edge.coordination !== "conjunction") return false;
  let comma = false, conjunction = false;
  const cursor = new SourceCursor(tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    if (token.sourceStart < edge.sourceRange.start || token.sourceEnd > edge.sourceRange.end) continue;
    if (!comma) {
      if (token.original !== "," || token.sourceStart !== edge.sourceRange.start) return false;
      comma = true;
    } else {
      if (conjunction || coordinationConnectorKind(token.original) !== "conjunction" ||
          token.sourceEnd !== edge.sourceRange.end) return false;
      conjunction = true;
    }
  }
  return comma && conjunction;
}

function hasImplicitCommaCandidate(
  markers: readonly HpsgInstructionRelationMarker[] | undefined,
  left: HpsgConditionInput, right: HpsgConditionInput
): boolean {
  if (markers) for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    if (marker.kind !== AdviceRelation.Then || !marker.implicit) continue;
    const range = marker.sourceRange;
    if (hasCommaTokenAt(left.tokens, range.start, range.end) ||
        hasCommaTokenAt(right.tokens, range.start, range.end)) return true;
  }
  return false;
}

function hasBareHeadAt(
  directives: readonly HpsgInstructionDirective[] | undefined, start: number | undefined
): boolean {
  if (directives) for (let i = 0; i < directives.length; i++) {
    const value = directives[i];
    if (!value.explicit && value.head.start === start) return true;
  }
  return false;
}

/** Without an overt or inherited list, a new edge needs either an actual
 * implicit comma marker or the boundary of two selected heads. Merging
 * directive lists only removes duplicates. Check both input lists because
 * a head and its selected occurrence may belong to different daughters. */
export function mayLinkImplicitDirectives(
  left: HpsgConditionInput, right: HpsgConditionInput, a: HpsgSynsem, b: HpsgSynsem,
  actions: readonly AdviceFrame[]
): boolean {
  if (hasImplicitCommaCandidate(a.cont.instructionRelationMarkers, left, right) ||
      hasImplicitCommaCandidate(b.cont.instructionRelationMarkers, left, right)) return true;
  const start = conditionInputToken(right.tokens, 0)?.sourceStart;
  if (!hasBareHeadAt(b.valence.instructionDirectives, start) &&
      !hasBareHeadAt(a.valence.instructionDirectives, start)) return false;
  const last = conditionInputToken(left.tokens, left.tokens.length - 1);
  for (let i = actions.length - 1; i >= 0; i--) {
    const end = selectedActionOrigin(actions[i]).span.end;
    if (last?.sourceEnd === end || last?.original === "," && last.sourceStart === end) return true;
  }
  return false;
}

/** Only a selected negative, avoidance warning, or WITHOUT complement
 * licenses the warning-domain checks. Keep the actual edges and still
 * publish row and Event replacements even in a purely affirmative list. */
export function hasDirectiveGovernor(actions: readonly AdviceFrame[] | undefined): boolean {
  if (actions) for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (action.polarity === AdvicePolarity.Negate ||
        action.force === AdviceForce.Warning && action.predicate.semanticClass === "avoidance") return true;
    for (let j = 0; j < action.args.length; j++) {
      if (action.args[j].relation === AdviceRelation.Without) return true;
    }
  }
  return false;
}

export function hasWithoutComplement(directives: readonly HpsgInstructionDirective[]): boolean {
  for (const directive of directives) if (directive.complementRelation === AdviceRelation.Without) return true;
  return false;
}

/** The original selected boundary link, before endpoint publication. */
export function selectedDirectiveCoordination(left: AdviceFrame, right: AdviceFrame,
  coordination: HpsgInstructionCoordination["coordination"],
  sourceRange: HpsgInstructionCoordination["sourceRange"], implicit?: boolean
): HpsgInstructionCoordination {
  return implicit ? { left, right, coordination, sourceRange, implicit: true }
    : { left, right, coordination, sourceRange };
}

/** Scope and argument completion consume the same actual endpoints. A
 * different reading of either lexical head cannot license either write. */
function selectedDirectivePair(edge: HpsgInstructionCoordination,
  from: AdviceFrame, to: AdviceFrame, directive: HpsgInstructionDirective): boolean {
  return selectedActionDescendsFrom(from, edge.left) && selectedActionDescendsFrom(to, edge.right) &&
    selectedActionDescendsFrom(to, directive.frame);
}

/** Retain the original link data while publishing its actual directive endpoints. */
export function selectedDirectiveEdge(edge: HpsgInstructionCoordination,
  left: AdviceFrame, right: AdviceFrame): HpsgInstructionCoordination {
  const from = selectedActionDescendsFrom(left, edge.left) ? left : edge.left;
  const to = selectedActionDescendsFrom(right, edge.right) ? right : edge.right;
  return from === edge.left && to === edge.right ? edge : Object.assign({}, edge, { left: from, right: to });
}

/** Keep the actual links when a mother already inherits source order. */
function ascendingDirectiveEdges(source: readonly HpsgInstructionCoordination[]): readonly HpsgInstructionCoordination[] {
  for (let i = 1; i < source.length; i++) {
    if (source[i - 1].sourceRange.start > source[i].sourceRange.start)
      return source.slice().sort((a, b) => a.sourceRange.start - b.sourceRange.start);
  }
  return source;
}

/** A composed directive list can refine the endpoints of a selected
 * connector. The written marker is not permission to choose new heads
 * nearest to it once its original daughters have already been selected. */
function directiveEdges(
  coordinations: readonly HpsgInstructionCoordination[],
  left: readonly HpsgInstructionDirective[], right?: readonly HpsgInstructionDirective[]
): readonly HpsgInstructionCoordination[] {
  const edges = ascendingDirectiveEdges(coordinations);
  if (!edges.length) return edges;
  const actions: AdviceFrame[] = [];
  for (const directive of left) actions.push(directive.frame);
  if (right) for (const directive of right) actions.push(directive.frame);
  const occurrences = selectedActionOccurrences(actions);
  let changed: HpsgInstructionCoordination[] | undefined;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const from = occurrences.current(edge.left) ?? edge.left;
    const to = occurrences.current(edge.right) ?? edge.right;
    if (from !== edge.left || to !== edge.right)
      (changed ??= edges.slice())[i] = selectedDirectiveEdge(edge, from, to);
  }
  return changed ?? edges;
}

/** A selected weekday may still need its calendar sign. That single
 * named slot cannot separate the surrounding signed directive from
 * its explicit coordinator. No implicit link is licensed across it. */
function coordinatedWarningSlot(left: HpsgConditionInput, right: HpsgConditionInput, marker: HpsgSynsem["cont"]["coordinationMarker"]): boolean {
  if (!marker?.sourceRange || marker.implicit || left.span.end !== right.span.start ||
      conditionInputCoverage(right).length !== right.span.end - right.span.start ||
      !left.selectedScheduleDaughters?.length) return false;
  const source = marker.sourceRange;
  const explicit = new Set<AdviceFrame>();
  for (const directive of left.synsem.valence.instructionDirectives ?? [])
    if (directive.explicit && !directive.dependent) explicit.add(selectedActionOrigin(directive.frame));
  if (!explicit.size) return false;
  return selectsWithholdingTime(left, (slot, consumed) =>
    conditionInputCoverage(left).length + slot.tokenIndices.length === left.span.end - left.span.start &&
    left.span.start <= slot.span.start && slot.span.end <= left.span.end &&
    !slot.tokenIndices.some(index => consumed.has(index)),
    ({ frame, requiresNegation }) => frame.polarity === AdvicePolarity.Negate && frame.span.end <= source.start &&
      !requiresNegation && explicit.has(selectedActionOrigin(frame)));
}

/** A native complete signed list proves which implicit head-to-head
 * relation is open. The ordinary Action composition still owns its scope. */
type SignedActionMarker = NonNullable<HpsgSynsem["cont"]["coordinationMarker"]>;
/** A native Action can own the end of a coordinated list without coding
 * its last wording as another Action. Only a selected, fully closed
 * directive whose actual opaque row is still present has this port. */
export function selectedOpaqueActionEnd(valence: HpsgSynsem["valence"], directive: HpsgInstructionDirective,
  end: number) {
  const tail = directive.unresolvedCoordinationTail, row = tail?.instruction;
  if (tail?.closed && row && !row.frames?.length && !row.coding &&
      tail.sourceRange.start >= directive.frame.span.end && tail.sourceRange.end === end &&
      tail.argument.span?.end === end && tail.argument.span.start >= tail.sourceRange.start &&
      (valence.instructions?.indexOf(row) ?? -1) >= 0) return tail;
}
type OpaqueActionEnd = NonNullable<ReturnType<typeof selectedOpaqueActionEnd>>;

interface SignedActionContinuations {
  readonly firsts: Set<AdviceFrame>;
  readonly selectedGroups: Map<number, HpsgSign>;
  readonly peers: Set<AdviceFrame>;
  readonly opaqueEnds: WeakMap<AdviceFrame, OpaqueActionEnd>;
  readonly markers: Set<SignedActionMarker>;
  readonly edges: WeakMap<AdviceFrame, HpsgInstructionCoordination>;
  readonly measuredPeers: WeakMap<SignedActionMarker, AdviceFrame>;
}
const signedActionContinuations = new WeakMap<HpsgUnificationContext, SignedActionContinuations>();
export function selectedSignedActionContinuations(context?: HpsgUnificationContext): SignedActionContinuations | undefined {
  return context && signedActionContinuations.get(context);
}

/** One original selected signed scope publishes its own receipt. Separate
 * scopes in the same input can neither replace it nor borrow its opaque
 * endpoint. An overlapping competing selection remains an ordinary reading. */
export function publishSignedActionContinuations(context: HpsgUnificationContext,
  members: readonly AdviceFrame[], markers: readonly SignedActionMarker[], opaqueEnd?: OpaqueActionEnd, group?: HpsgSign): void {
  if (!members.length) return;
  let index = signedActionContinuations.get(context);
  if (!index) {
    index = { firsts: new Set(), selectedGroups: new Map(), peers: new Set(), opaqueEnds: new WeakMap(),
      markers: new Set(), edges: new WeakMap(), measuredPeers: new WeakMap() };
    signedActionContinuations.set(context, index);
  }
  // The first certified receipt owns its interval. Do not replace an
  // original exact observation with a rival overlapping group.
  for (const member of members) if (index.firsts.has(member) || index.peers.has(member)) return;
  for (const marker of markers) if (index.markers.has(marker)) return;
  index.firsts.add(members[0]);
  if (group) index.selectedGroups.set(group.span.start, group);
  for (let i=1;i<members.length;i++) index.peers.add(members[i]);
  if (opaqueEnd) index.opaqueEnds.set(members[members.length-1],opaqueEnd);
  for (let i = 0; i < markers.length; i++) {
    const mark = markers[i];
    index.markers.add(mark);
    if (mark.implicit && members[i+1]?.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity))
      index.measuredPeers.set(mark, members[i+1]);
    if (mark.implicit && mark.sourceRange && (mark.coordination === "conjunction" || mark.coordination === "disjunction"))
      index.edges.set(members[i], selectedDirectiveCoordination(members[i], members[i + 1],
        mark.coordination, mark.sourceRange, true));
  }
}

/** Only actual head/connective daughters establish a shared directive. Intrinsic
 * argument candidates cannot establish a relation to a neighboring command. */
export function actionDirectiveDaughters(left: HpsgConditionInput, right: HpsgConditionInput,
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem, coordinate: boolean,
  context: HpsgUnificationContext, shareActions = false
): { left: HpsgSynsem; right: HpsgSynsem; sourceOwned?: CanonicalSourceSpan } | null | undefined {
  const { sourceText } = context;
  const leftDirectives = leftSynsem.valence.instructionDirectives;
  const rightDirectives = rightSynsem.valence.instructionDirectives;
  if (!leftDirectives?.length && !rightDirectives?.length) return undefined;
  const leftCoords = leftSynsem.valence.instructionCoordinations;
  const rightCoords = rightSynsem.valence.instructionCoordinations;
  const leftActions = leftSynsem.valence.instructionActions;
  const rightActions = rightSynsem.valence.instructionActions;
  let first = shareActions && leftDirectives?.length && rightDirectives?.length
    ? orderedDirectiveOrigins(leftDirectives) : undefined;
  let second = first ? orderedDirectiveOrigins(rightDirectives!) : undefined;
  const adjacent = left.span.end === right.span.start &&
    conditionInputCoverage(left).length === left.span.end - left.span.start &&
    conditionInputCoverage(right).length === right.span.end - right.span.start;
  const explicit = coordinate && !adjacent && leftDirectives?.length && rightDirectives?.length &&
    coordinatedWarningSlot(left, right, leftSynsem.cont.coordinationMarker ?? rightSynsem.cont.coordinationMarker);
  if (!leftCoords?.length && !rightCoords?.length) {
    if (!adjacent && !explicit || !leftActions?.length || !rightActions?.length) return undefined;
    if (!coordinate && !mayLinkImplicitDirectives(left, right, leftSynsem, rightSynsem, leftActions))
      return undefined;
  }
  let joined: readonly HpsgInstructionDirective[] | undefined;
  // Every directive then belongs to precisely one current Action on its
  // own side. Nearest heads at this split are the last and first columns.
  const lastHead = leftDirectives?.[leftDirectives.length - 1];
  const nextHead = rightDirectives?.[0];
  const aligned = Boolean(first && second && first[first.length - 1].span.end <= second[0].span.start &&
    lastHead!.head.end <= nextHead!.head.start &&
    alignedDirectiveActions(leftDirectives!, leftActions) && alignedDirectiveActions(rightDirectives!, rightActions));
  let coordinations = mergeInstructionCoordinations(leftCoords, rightCoords);
  if (coordinate && (adjacent || explicit) && leftActions?.length && rightActions?.length) {
    const marker = leftSynsem.cont.coordinationMarker ?? rightSynsem.cont.coordinationMarker;
    const range = marker?.sourceRange;
    if (range && (marker?.coordination === "conjunction" || marker?.coordination === "disjunction")) {
      let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
      if (aligned && lastHead!.head.end <= range.start && range.start <= range.end && range.end <= nextHead!.head.start) {
        before = lastHead;
        after = nextHead;
      } else {
        const directives = joined ??= mergeInstructionDirectives(leftDirectives, rightDirectives)!;
        for (let i = 0; i < directives.length; i++) {
          const directive = directives[i];
          const canBeBefore = directive.head.end <= range.start && (!before || before.head.end < directive.head.end);
          const canBeAfter = range.end <= directive.head.start && (!after || directive.head.start < after.head.start);
          if (!canBeBefore && !canBeAfter) continue;
          if (canBeBefore && selectedActionOccurrences(leftActions).current(directive.frame)) before = directive;
          if (canBeAfter && selectedActionOccurrences(rightActions).current(directive.frame)) after = directive;
        }
      }
      if (before && after) coordinations = mergeInstructionCoordinations(coordinations, [
        selectedDirectiveCoordination(before.frame, after.frame, marker.coordination, range, marker.implicit)
      ]);
    }
  }
  // Adjacent complete action daughters can form an asyndetic list. The
  // eventual closed coordination, not adjacency alone, licenses a directive.
  if (adjacent && leftActions?.length && rightActions?.length) {
    let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
    if (aligned) {
      before = lastHead;
      after = nextHead;
    } else {
      const directives = joined ??= mergeInstructionDirectives(leftDirectives, rightDirectives)!;
      for (let i = 0; i < directives.length; i++) {
        const value = directives[i];
        const canBeBefore = !before || value.head.start > before.head.start;
        const canBeAfter = !after || value.head.start < after.head.start;
        if (!canBeBefore && !canBeAfter) continue;
        if (canBeBefore && selectedActionOccurrences(leftActions).current(value.frame)) before = value;
        if (canBeAfter && selectedActionOccurrences(rightActions).current(value.frame)) after = value;
      }
    }
    if (before && after && !after.explicit) {
      const from = aligned ? leftActions[leftActions.length - 1]
        : selectedActionOccurrences(leftActions).current(before.frame);
      if (from) {
        const fromEnd = selectedActionOrigin(from).span.end;
        const afterStart = after.head.start;
        const commaMarker = findCommaMarker(leftSynsem.cont.instructionRelationMarkers, fromEnd, afterStart, left.tokens, right.tokens) ??
          findCommaMarker(rightSynsem.cont.instructionRelationMarkers, fromEnd, afterStart, left.tokens, right.tokens);
        if (commaMarker) coordinations = mergeInstructionCoordinations(coordinations, [{
          left: before.frame, right: after.frame, coordination: "conjunction", implicit: true,
          sourceRange: commaMarker.sourceRange
        }]);
        const boundary = conditionInputToken(right.tokens, 0)?.sourceStart;
        if (boundary === afterStart) {
          const last = conditionInputToken(left.tokens, left.tokens.length - 1);
          const comma = last?.original === "," && last.sourceStart === fromEnd;
          if ((last?.sourceEnd === fromEnd || comma) &&
              !hasMarkerWithinGap(leftSynsem, before.head.end, afterStart) &&
              !hasMarkerWithinGap(rightSynsem, before.head.end, afterStart)) {
            coordinations = mergeInstructionCoordinations(coordinations, [{ left: before.frame, right: after.frame,
              coordination: "conjunction", implicit: true, sourceRange: comma
                ? { start: last.sourceStart, end: last.sourceEnd } : { start: boundary, end: boundary } }]);
          }
        }
      }
    }
  }
  if (!coordinations?.length) return undefined;
  // A previously completed punctuation relation still supplies its actual
  // connective daughter when another action extends the selected list.
  coordinations = appendImplicitCommaCoordinations(leftSynsem.cont.instructionRelations, left.tokens, right.tokens, coordinations);
  coordinations = appendImplicitCommaCoordinations(rightSynsem.cont.instructionRelations, left.tokens, right.tokens, coordinations);
  const governed = hasDirectiveGovernor(leftActions) || hasDirectiveGovernor(rightActions);
  // A completed sequence can also meet a daughter with no Actions.
  // That daughter supplies no directive heads, but its rows may still
  // name a member of the sequence. Check both domains before scoping.
  let orderedHeads = aligned;
  if (shareActions && !governed && !aligned) {
    if (!rightDirectives?.length && !rightActions?.length) {
      first = orderedDirectiveOrigins(leftDirectives!);
      orderedHeads = !!first && alignedDirectiveActions(leftDirectives!, leftActions);
    } else if (!leftDirectives?.length && !leftActions?.length) {
      second = orderedDirectiveOrigins(rightDirectives!);
      orderedHeads = !!second && alignedDirectiveActions(rightDirectives!, rightActions);
    }
  }
  if (orderedHeads && !governed &&
      !hasWithoutComplement(leftDirectives ?? noDirectiveMembers) && !hasWithoutComplement(rightDirectives ?? noDirectiveMembers) &&
      retainsDirectiveOwners(leftSynsem, leftActions ?? noDirectiveMembers, first ?? noDirectiveMembers, second ?? noDirectiveMembers) &&
      retainsDirectiveOwners(rightSynsem, rightActions ?? noDirectiveMembers, second ?? noDirectiveMembers, first ?? noDirectiveMembers)) {
    const ordered = directiveEdges(coordinations, leftDirectives ?? noDirectiveMembers, rightDirectives ?? noDirectiveMembers);
    return {
      left: scopeDirectiveSynsem(leftSynsem, true, ordered, undefined, shareActions),
      right: scopeDirectiveSynsem(rightSynsem, false, ordered, undefined, shareActions)
    };
  }
  // At least one daughter has a directive. Non-aligned heads still need
  // the original merged order, including its first-occurrence rule.
  const directives = joined ?? mergeInstructionDirectives(leftDirectives, rightDirectives)!;
  const facts = governed || hasWithoutComplement(directives) ? new Map<AdviceFrame, HpsgInstructionDirective>() : undefined;
  const owners = new Map<AdviceFrame, AdviceFrame>();
  if (leftActions) for (let i = 0; i < leftActions.length; i++)
    owners.set(aligned ? first![i] : selectedActionOrigin(leftActions[i]), leftActions[i]);
  if (rightActions) for (let i = 0; i < rightActions.length; i++)
    owners.set(aligned ? second![i] : selectedActionOrigin(rightActions[i]), rightActions[i]);
  let actual = directives;
  if (!aligned || facts) {
    const present: HpsgInstructionDirective[] = [];
    for (let i = 0; i < directives.length; i++) {
      const value = directives[i];
      const origin = selectedActionOrigin(value.frame);
      const owner = owners.get(origin);
      if (!owner || !selectedActionDescendsFrom(owner, value.frame)) continue;
      if (facts) facts.set(origin, value);
      present.push(value);
    }
    actual = present;
  }
  const edges = aligned && actual.length === directives.length
    ? directiveEdges(coordinations, leftDirectives!, rightDirectives!)
    : directiveEdges(coordinations, actual);
  coordinations = edges;
  if (!facts) {
    if (hasNegativeReferenceInSynsem(owners, leftSynsem) ||
        hasNegativeReferenceInSynsem(owners, rightSynsem)) return null;
    return {
      left: scopeDirectiveSynsem(leftSynsem, true, coordinations, owners, shareActions),
      right: scopeDirectiveSynsem(rightSynsem, false, coordinations, owners, shareActions)
    };
  }
  const selected = owners;
  const unresolved = sourceText && unresolvedWarningDaughters(left, right, leftSynsem, rightSynsem,
    edges, selected, facts, sourceText);
  if (unresolved !== undefined) return unresolved;
  const tokens = new JoinedVector(left.tokens, right.tokens);
  const closed = new Set<AdviceFrame>();
  const certified = selectedSignedActionContinuations(context)?.edges;
  for (let i = 0; i < actual.length; i++) {
    const fact = actual[i];
    const origin = selectedActionOrigin(fact.frame);
    const frame = selected.get(origin)!;
    if (opaqueDirectiveTerminal(frame, fact, tokens)) closed.add(origin);
  }
  const edgeOriginsLeft = new Array<AdviceFrame>(edges.length);
  const edgeOriginsRight = new Array<AdviceFrame>(edges.length);
  const lastOutgoing = new Map<AdviceFrame, number>();
  for (let index = edges.length - 1; index >= 0; index--) {
    const edge = edges[index];
    const from = selectedActionOrigin(edge.left), to = selectedActionOrigin(edge.right);
    edgeOriginsLeft[index] = from;
    edgeOriginsRight[index] = to;
    if (!lastOutgoing.has(from)) lastOutgoing.set(from, index);
    const end = facts.get(to);
    if (end?.explicit) {
      if (edge.coordination === "disjunction" && !edge.implicit &&
          explicitWarningEnd(facts.get(from), selected.get(from), end, selected.get(to))) closed.add(from);
      continue;
    }
    const local = certified?.get(from);
    if (!edge.implicit || closed.has(to) || local && local.right === to &&
        local.coordination === edge.coordination && local.sourceRange.start === edge.sourceRange.start &&
        local.sourceRange.end === edge.sourceRange.end) { closed.add(from); closed.add(to); }
  }
  const directiveScope = new Map<AdviceFrame, "directive" | "without">();
  for (let i = 0; i < actual.length; i++) {
    const fact = actual[i];
    const origin = selectedActionOrigin(fact.frame);
    if (selected.get(origin)?.polarity === AdvicePolarity.Negate) {
      if (fact.complementRelation === AdviceRelation.Without) directiveScope.set(origin, "without");
      else if (fact.explicit && !fact.dependent) directiveScope.set(origin, "directive");
    }
  }
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const fromOrigin = edgeOriginsLeft[i], toOrigin = edgeOriginsRight[i];
    const from = selected.get(fromOrigin), to = selected.get(toOrigin);
    const directive = facts.get(toOrigin);
    if (!from || !to || !directive || !selectedDirectivePair(edge, from, to, directive)) continue;
    let fromHasWithout = facts.get(fromOrigin)?.complementRelation === AdviceRelation.Without;
    if (!fromHasWithout) {
      for (let j = 0; j < from.args.length; j++) {
        if (from.args[j].relation === AdviceRelation.Without) { fromHasWithout = true; break; }
      }
    }
    if (fromHasWithout) {
      const independent = isIndependentWithoutTarget(to, directive, edge.coordination);
      // A subordinate action closes the selected WITHOUT body's coordination.
      // It cannot also be an independent command coordinated with its governor.
      if (directive.activityForm === "nonfinite" || directive.activityForm === "dual-use" && !independent) return null;
      // A finite independent command is outside that complement and keeps its
      // own polarity even when the governing command itself is negative.
      continue;
    }
    if (from.polarity !== AdvicePolarity.Negate) continue;
    const scope = directiveScope.get(fromOrigin);
    if (!scope) continue;
    if (scope === "directive" && closesDirectiveScope(
      edge, facts.get(fromOrigin), directive, leftSynsem, rightSynsem, tokens)) continue;
    if (scope === "directive" && edge.implicit && !closed.has(toOrigin)) continue;
    // Closing a prohibition cannot leave an unowned material of the first
    // preparatory Action as a positive administration on the other branch.
    // A material linked to the actual head retains its own selected Event.
    if (scope === "directive" && !edge.implicit && from.predicate.semanticClass === "prepare" &&
        rightSynsem.cont.eventSelections?.some(event => !event.owner && event.kind === "complement" &&
          from.span.end <= event.source.start && event.source.end <= edge.sourceRange.start &&
          event.arguments?.some(a => a.role === AdviceArgumentRole.Substance || a.role === AdviceArgumentRole.Material)))
      return null;
    if (scope === "without") {
      // A subordinate verbal form can share WITHOUT. A finite command retains
      // its own polarity, including an independently authored material object.
      const independent = isIndependentWithoutTarget(to, directive, edge.coordination);
      if (directive.activityForm !== "nonfinite" &&
          !(directive.activityForm === "dual-use" && !independent)) continue;
    }
    if (directive.explicit) {
      if (to.polarity === AdvicePolarity.Negate) directiveScope.set(toOrigin, scope);
      continue;
    }
    const withholding = hasWithholdingOrigin(leftSynsem.valence.instructionWithholding, fromOrigin) ||
      hasWithholdingOrigin(rightSynsem.valence.instructionWithholding, fromOrigin);
    if (scope === "directive" && edge.coordination === "conjunction") {
      if (withholding && isFollowUpAction(to)) continue;
      // A guarded administration can refer to the medication without
      // identifying a scheduled dose. Only a separately selected final
      // follow-up may leave the prohibition here, never an open list.
      const before = facts.get(fromOrigin);
      if (!edge.implicit && before?.explicit && (lastOutgoing.get(toOrigin) ?? -1) <= i &&
          (medicationFollowUp(from, to, directive) &&
            (guardedReference(leftSynsem, fromOrigin) || guardedReference(rightSynsem, fromOrigin)) ||
           // The exact prior Action already closed its own postfix guard.
           // The adjacent finite recipient keeps its own polarity; a
           // subordinate or open continuation still belongs to the list.
           isFollowUpAction(to) && !directive.dependent && !directive.complementRelation &&
            followUpEnd(context, to) && (hasPostfixGuard(leftSynsem, before, edge.sourceRange.start) ||
             hasPostfixGuard(rightSynsem, before, edge.sourceRange.start)))) continue;
    }
    // An independently measured administration with its own cadence can
    // follow a complete negative procedure. It is not an elliptical second
    // object of that procedure or a withheld dose alternative.
    if (scope === "directive" && !withholding && edge.coordination === "conjunction" && !edge.implicit &&
        !directive.dependent && to.polarity !== AdvicePolarity.Negate &&
        from.predicate.semanticClass !== to.predicate.semanticClass &&
        from.args.some(arg => isCadenceArgument(arg) &&
          arg.span && arg.span.end <= edge.sourceRange.start &&
          (arg.span.end === from.span.end || internalPreparationCadence(from, arg.span, arg))) &&
        rightSynsem.head.method?.headClass === "administration" &&
        selectedActionOwnsMethod(to, rightSynsem.head.method) &&
        rightSynsem.head.dose?.actionBinding?.frame === to &&
        rightSynsem.valence.temporal?.independentCadence &&
        rightSynsem.valence.temporal.recurrenceRanges?.some(range => range.start >= to.span.end)) continue;
    directiveScope.set(toOrigin, scope);
    if (to.polarity !== AdvicePolarity.Negate || to.polaritySource !== "shared" || !to.modality && from.modality)
      selected.set(toOrigin, refineSelectedAction(context, to, {
        polarity: AdvicePolarity.Negate, polaritySource: "shared", force: AdviceForce.Warning,
        modality: to.modality ?? from.modality
      }));
    // A Time inside this actual closed warning-list member belongs to its
    // selected action. A shorter action cannot leave that complement as an
    // independent administration schedule. WITHOUT keeps its separate scope.
    if (scope === "directive" && (
        hasAnchorBlockedByDirective(leftSynsem, edge.sourceRange.end, directive.head.start, to) ||
        hasAnchorBlockedByDirective(rightSynsem, edge.sourceRange.end, directive.head.start, to)))
      return null;
  }
  // Closing a negative directive cannot reuse a quantity already owned by a
  // distinct affirmative action. The compatible open directive daughter keeps
  // that earlier administration and its quantity separate.
  if (hasNegativeReferenceInSynsem(selected, leftSynsem) ||
      hasNegativeReferenceInSynsem(selected, rightSynsem)) return null;
  return {
    left: scopeDirectiveSynsem(leftSynsem, true, coordinations, selected, shareActions),
    right: scopeDirectiveSynsem(rightSynsem, false, coordinations, selected, shareActions)
  };
}


interface OriginalTokenSpan {
  readonly first: SourceToken;
  readonly last: SourceToken;
}
const sourceTokenRows = new WeakMap<readonly SourceToken[], WeakMap<object, OriginalTokenSpan | false>>();
const completeCoverageRows = new WeakMap<object, { start: number; end: number; complete: boolean }>();

/** The registered sources already point at the original lexical array.
 * Certify exact token identities and nonoverlapping ordinal order without
 * forcing the token vectors of every retained prefix. */
function originalTokenSpan(input: HpsgConditionInput, universe: readonly SourceToken[]): OriginalTokenSpan | undefined {
  const { start, end } = input.span;
  if (input.tokens.length !== end - start) return;
  const coverage = conditionInputCoverage(input);
  let complete = completeCoverageRows.get(coverage);
  if (!complete || complete.start !== start || complete.end !== end) {
    complete = { start, end, complete: completeConditionInput(input) };
    completeCoverageRows.set(coverage, complete);
  }
  if (!complete.complete) return;
  let rows = sourceTokenRows.get(universe);
  if (!rows) sourceTokenRows.set(universe, rows = new WeakMap());
  const merge = (left: OriginalTokenSpan | false, right: OriginalTokenSpan | false): OriginalTokenSpan | false =>
    left && right && left.last.index + 1 === right.first.index && left.last.sourceEnd <= right.first.sourceStart
      ? { first: left.first, last: right.last } : false;
  const selected = foldPhaseRow(input.tokens, rows, (prior, token) => {
    if (prior === false || universe[token.index] !== token || token.sourceStart >= token.sourceEnd) return false;
    const span = { first: token, last: token };
    return prior ? merge(prior, span) : span;
  }, merge);
  return selected && selected.first.index === start && selected.last.index + 1 === end ? selected : undefined;
}

function isConsumedSpan(
  span: TextRange | undefined,
  tokens: SourceVector<SourceToken>,
  consumed: ReadonlySet<number>
): boolean {
  if (!span) return false;
  let firstStart = -1, lastEnd = -1;
  const cursor = new SourceCursor(tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    if (span.start <= token.sourceStart && token.sourceEnd <= span.end) {
      if (!consumed.has(token.index)) return false;
      if (firstStart < 0) firstStart = token.sourceStart;
      lastEnd = token.sourceEnd;
    }
  }
  return firstStart === span.start && lastEnd === span.end;
}

/** Registered advice reads the actual selected condition alongside its Action.
 * These are temporary predicate views; native complements already belong to
 * the selected Action. Indices retain exact current owners. */
export function selectedAdviceCodingFrames(
  frames: readonly AdviceFrame[], ...contexts: readonly HpsgSynsem[]
): readonly AdviceFrame[] | undefined {
  let scoped: AdviceFrame[] | undefined;
  let occurrences: ReturnType<typeof selectedActionOccurrences> | undefined;
  const applied: { frame: AdviceFrame; predicate: object; relation: AdviceRelation }[] = [];
  const positionOf = (target: AdviceFrame) => {
    occurrences ??= selectedActionOccurrences(frames);
    const frame = occurrences.current(target);
    return frame ? frames.indexOf(frame) : -1;
  };
  const scope = (condition: {
    frames: readonly AdviceFrame[]; predicate?: NonNullable<HpsgSynsem["cont"]["condition"]>["predicate"];
    relation: AdviceRelation; sourceStart: number; sourceEnd: number
  }): boolean => {
    for (const target of condition.frames) {
      const position = positionOf(target);
      if (position < 0) continue;
      const predicate = condition.predicate, frame = frames[position];
      if (!predicate || "operator" in predicate) return false;
      let repeated = false;
      for (const value of applied) if (value.frame === frame && value.predicate === predicate &&
          value.relation === condition.relation) { repeated = true; break; }
      if (repeated) continue;
      applied.push({ frame, predicate, relation: condition.relation });
      scoped ??= frames.slice();
      const previous = scoped[position];
      scoped[position] = { ...previous, relation: condition.relation,
        args: previous.args.concat({ ...predicate, relation: condition.relation,
          span: predicate.span ?? { start: condition.sourceStart, end: condition.sourceEnd } }) };
    }
    return true;
  };
  for (const context of contexts) {
    for (const condition of context.valence.instructionConditionAntecedents ?? [])
      if (!scope(condition)) return undefined;
    for (const value of context.cont.scopedAdministrations ?? [])
      if (!scope(value.condition)) return undefined;

  }
  return scoped ?? frames;
}

/** An opaque instruction can supply the selected head's exact recipient.
 * Once that argument has closed, its nominal is no longer an independent
 * instruction. Keep coded, coordinated and only partly overlapping rows. */
function selectedRecipientNominal(
  row: CanonicalAdditionalInstructionExpr, selected: HpsgSynsem, actions: readonly AdviceFrame[]
): boolean {
  const directives = selected.valence.instructionDirectives;
  if (!directives?.length || row.coding || row.i18n || row.unresolvedMaximum || row.textualMaximum ||
      row.attachment !== "administration" || row.evidence?.length !== 1) return false;
  const evidence = row.evidence[0];
  if (evidence.lexicalCategory !== "instruction" || evidence.spans?.length !== 1) return false;
  const span = evidence.spans[0];
  for (const directive of directives) {
    if (directive.directObjectCategory !== "recipient" || directive.directObjectCoordinations?.length ||
        directive.head.end > span.start) continue;
    // Neither an ambiguous predecessor nor a sibling refinement can own this row.
    const action = selectedActionOccurrences(actions).current(directive.frame);
    if (action) {
      for (const argument of action.args) {
        if (argument.role === AdviceArgumentRole.Object && !argument.relation && argument.conceptId &&
            argument.span?.start === span.start && argument.span.end === span.end) return true;
      }
    }
  }
  return false;
}

/** A preparation can close through two local Event views. Neither alone is
 * the complete instruction. Offer their actual shared Action to the existing
 * scoped matcher, retaining the local Event daughters as source evidence. */
function nativeAdvicePartitions(
  selected: HpsgInstructionFeature, locale: string | undefined,
  scoped: readonly AdviceFrame[], containersUseAction: boolean
): HpsgInstructionFeature[] {
  const rows: HpsgInstructionFeature[] = [];
  for (const { instruction, wording } of selectAdviceInstructionPartitions(selected, locale, scoped)) {
    if (wording === "retained") { rows.push(instruction); continue; }
    // A replacement label must not inherit the previous row's presentation.
    const { wordingIntent, ...rest } = instruction as HpsgInstructionFeature;
    if (wording === "registered") { rows.push(rest); continue; }
    rows.push({ ...rest, wordingIntent: containersUseAction &&
      wording.frame.args.some(arg => arg.role === AdviceArgumentRole.Container && !arg.relation)
      ? "selected-action" : "selected-advice-or-source" });
  }
  return rows;
}

function completedPreparationRows(
  selected: HpsgSynsem, actions: readonly AdviceFrame[], rows: CanonicalAdditionalInstructionExpr[], locale?: string
): CanonicalAdditionalInstructionExpr[] {
  const events = selected.cont.eventSelections;
  if (!events?.length) return rows;
  // Once an independent preparation selects its Event, the lexical
  // Manner is an argument of that same occurrence. Its provisional row
  // no longer represents the complete instruction. Keep the local Event
  // and the complete Action, as for a preparation with a Container.
  const manners = selected.valence.instructionManners;
  if (manners) for (const manner of manners) {
    const owner = manner.frame, row = manner.instruction;
    if (owner.predicate.semanticClass !== "prepare" || actions.indexOf(owner) < 0 ||
        row.attachment !== "independent" || row.frames?.length !== 1 || row.frames[0] !== owner ||
        owner.args.indexOf(manner.argument) < 0 || rows.indexOf(row) < 0) continue;
    for (const event of events) {
      const local = event.instruction;
      if (event.owner !== owner || event.kind !== "complement" || event.representation !== "instruction" ||
          !local || local.attachment !== "administration" || local.coding || local.i18n ||
          rows.indexOf(local) < 0 || event.arguments?.length !== 1 ||
          owner.args.indexOf(event.arguments[0]) < 0 || local.frames?.[0]?.args[0] !== event.arguments[0]) continue;
      rows = rows.filter(value => value !== row);
      break;
    }
  }
  for (const event of events) {
    const owner = event.owner;
    if (owner?.predicate.semanticClass !== "prepare" || actions.indexOf(owner) < 0 ||
        event.arguments?.[0]?.role !== AdviceArgumentRole.Activity || !event.instruction) continue;
    // A supplied, coded or independently worded instruction is not a local
    // placeholder. The nominal argument must be shared by reference throughout.
    const ownsComplement = (candidate: typeof event): boolean => {
      if (candidate.owner !== owner || candidate.kind !== "complement" ||
          candidate.representation !== "instruction" || candidate.arguments?.length !== 1 ||
          owner.args.indexOf(candidate.arguments[0]) < 0) return false;
      const row = candidate.instruction;
      return !row || row.attachment === "administration" && !row.coding && !row.i18n &&
        !row.unresolvedMaximum && !row.textualMaximum && rows.indexOf(row) >= 0 && row.frames?.length === 1 &&
        row.frames[0].args.length === 1 && row.frames[0].args[0] === candidate.arguments[0];
    };
    if (!ownsComplement(event)) continue;
    const material = events.find(value =>
      value.arguments?.[0]?.role === AdviceArgumentRole.Substance && ownsComplement(value));
    // The preparation may have selected its material lexically,
    // not through a second Event row. Read it from the same original
    // Action and let the existing advice rule test the whole meaning.
    const origin = !material && events.length === 1 && selectedActionOrigin(owner);
    const lexical = origin && origin.args.some(argument => owner.args.indexOf(argument) >= 0 &&
      (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
      (argument.relation === AdviceRelation.In || argument.relation === AdviceRelation.With) && argument.span &&
      argument.span.start >= origin.span.start && argument.span.end <= event.source.start);
    if ((!material && !lexical) || rows.some(row => (row.frames?.indexOf(owner) ?? -1) >= 0)) continue;
    const frames = [owner], scoped = selectedAdviceCodingFrames(frames, selected);
    if (!scoped) continue;
    const complete = { ...event.instruction, text: owner.sourceText, frames };
    if (material?.instruction?.evidence)
      complete.evidence = material.instruction.evidence.concat(complete.evidence ?? []);
    const [coded] = nativeAdvicePartitions(complete, locale, scoped, false);
    if (!coded?.coding?.code) continue;
    const first = material?.instruction ?? event.instruction;
    const next: CanonicalAdditionalInstructionExpr[] = [];
    for (const row of rows) {
      if (row === first) next.push(coded);
      else if (row !== event.instruction) next.push(row);
    }
    rows = next;
  }
  return rows;
}

/** Only the actual full selected Action rows receive support partitions here.
 * Local Event views and independently supplied rows keep their own authority. */
function completeSelectedDirectiveRows(
  synsem: HpsgSynsem, locale?: string, changedArguments = false,
  left?: HpsgSynsem, right?: HpsgSynsem
): HpsgSynsem {
  const selected = changedArguments ? publishSelectedActionOccurrences(synsem) : synsem;
  const original = selected.valence.instructions, actions = selected.valence.instructionActions;
  if (!original?.length || !actions?.length) return selected;
  const rows = completedPreparationRows(selected, actions, original, locale);
  if (rows === original && !changedArguments &&
      instructionRowsFromSources(rows, left?.valence.instructions, right?.valence.instructions)) return selected;
  let result: CanonicalAdditionalInstructionExpr[] | undefined = rows === original ? undefined : [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index], frames = row.frames;
    if (!frames?.length && selectedRecipientNominal(row, selected, actions)) {
      if (!result) result = rows.slice(0, index);
      continue;
    }
    // An unchanged daughter already retains its lexical or earlier composed
    // support. Only this constructor's new row needs registered partitioning.
    if (row.coding?.code || !frames?.length ||
        !changedArguments && ((left?.valence.instructions?.indexOf(row) ?? -1) >= 0 ||
          (right?.valence.instructions?.indexOf(row) ?? -1) >= 0)) {
      if (result) result.push(row);
      continue;
    }
    let current = true;
    for (const frame of frames) if (actions.indexOf(frame) < 0) { current = false; break; }
    if (!current) { if (result) result.push(row); continue; }
    const scoped = selectedAdviceCodingFrames(frames, selected);
    if (!scoped) { if (result) result.push(row); continue; }
    const next = nativeAdvicePartitions(row, locale, scoped, true);
    if (!result && (next.length !== 1 || next[0] !== row)) result = rows.slice(0, index);
    if (result) for (const value of next) result.push(value);
  }
  return result ? { ...selected, valence: { ...selected.valence, instructions: result.length ? result : undefined } } : selected;
}

/** A complete trailing complement selects the already coordinated directive.
 * This runs at its actual binary mother, after that complement has bound. */
export function completeDirectiveArguments(left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  context: HpsgUnificationContext): HpsgSynsem {
  const { sourceText, sourceLocale } = context;
  const coordinations = synsem.valence.instructionCoordinations;
  let directives = synsem.valence.instructionDirectives;
  const actions = synsem.valence.instructionActions;
  if (!directives?.length || !actions?.length) return completeSelectedDirectiveRows(synsem, sourceLocale, false, left.synsem, right.synsem);
  const occurrences = selectedActionOccurrences(actions);
  let hasSharedNegate = false;
  let hasIngestAction = false;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    if (a.polarity === AdvicePolarity.Negate && a.polaritySource === "shared") hasSharedNegate = true;
    if (a.polarity !== AdvicePolarity.Negate && a.predicate.semanticClass === "ingest") hasIngestAction = true;
  }
  let references: { index: number; frame: AdviceFrame; argument: AdviceArgument }[] | undefined;
  if (hasIngestAction) {
    for (let index = 0; index < directives.length; index++) {
      // An explicit head already licenses its own positive instruction.
      // Only implicit medication references await an administration/negative mother.
      if (directives[index].explicit) continue;
      const dirFrame = directives[index].frame;
      const dirOrigin = selectedActionOrigin(dirFrame);
      const frame = occurrences.current(dirFrame);
      if (!frame || frame.polarity === AdvicePolarity.Negate || frame.predicate.semanticClass !== "ingest") continue;
      let blocked = false;
      let matchedArg: AdviceArgument | undefined;
      for (let j = 0; j < frame.args.length; j++) {
        const arg = frame.args[j];
        if (arg.quantity || arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Amount) {
          blocked = true;
          break;
        }
        if (!matchedArg && !arg.relation &&
            (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
            (arg.conceptId === "product" || arg.conceptId === "medication-dose" ||
              isMedicationDosageFormConcept(arg.conceptId))) {
          matchedArg = arg;
        }
      }
      if (!blocked && matchedArg) (references ??= []).push({ index, frame, argument: matchedArg });
    }
  }
  if ((!coordinations?.length || !hasSharedNegate) && !references?.length) return completeSelectedDirectiveRows(synsem, sourceLocale, false, left.synsem, right.synsem);
  let ownsRange: ((range: TextRange) => boolean) | undefined;
  const ownsSpan = (span: TextRange | undefined): boolean => {
    if (!span) return false;
    if (!ownsRange) {
      const universe = context.sourceTokens;
      const first = universe && originalTokenSpan(left, universe), last = universe && originalTokenSpan(right, universe);
      if (first && last && first.last.index + 1 === last.first.index && first.last.sourceEnd <= last.first.sourceStart) {
        const original = universe!, start = first.first.index, end = last.last.index + 1;
        ownsRange = range => {
          let lo = start, hi = end;
          while (lo < hi) {
            const mid = lo + Math.floor((hi - lo) / 2);
            if (original[mid].sourceStart < range.start) lo = mid + 1;
            else hi = mid;
          }
          if (lo === end || original[lo].sourceStart !== range.start) return false;
          hi = end;
          while (lo < hi) {
            const mid = lo + Math.floor((hi - lo) / 2);
            if (original[mid].sourceEnd < range.end) lo = mid + 1;
            else hi = mid;
          }
          return lo < end && original[lo].sourceEnd === range.end;
        };
      } else {
        const consumed = new Set<number>();
        const coverage = new SourceCursor(new JoinedVector(conditionInputCoverage(left), conditionInputCoverage(right)));
        for (let index = coverage.next(); index !== undefined; index = coverage.next()) consumed.add(index);
        const tokens = new JoinedVector(left.tokens, right.tokens);
        ownsRange = range => isConsumedSpan(range, tokens, consumed);
      }
    }
    return ownsRange(span);
  };
  // A selected medication nominal requires its own administration head. The
  // generic instruction and bare procedural head must retain the same pending
  // directive as the complete nominal alternative until that head is selected.
  let resolvedDirectives: HpsgInstructionDirective[] | undefined;
  if (references) {
    const method = synsem.head.method;
    for (let i = 0; i < references.length; i++) {
      const reference = references[i];
      if (!ownsSpan(reference.argument.span)) continue;
      const requiredPolarity = method?.headClass === "administration" &&
        selectedActionOwnsMethod(reference.frame, method) ? undefined : AdvicePolarity.Negate;
      if (directives[reference.index].requiredPolarity === requiredPolarity) continue;
      (resolvedDirectives ??= directives.slice())[reference.index] = Object.assign({}, directives[reference.index], { requiredPolarity });
    }
  }
  if (resolvedDirectives) {
    directives = resolvedDirectives;
    synsem = Object.assign({}, synsem, { valence: Object.assign({}, synsem.valence, { instructionDirectives: directives }) });
  }
  if (!coordinations?.length || !hasSharedNegate) return completeSelectedDirectiveRows(synsem, sourceLocale, false, left.synsem, right.synsem);
  const selected = new Map<AdviceFrame, AdviceFrame>(), sources = new Map<AdviceFrame, AdviceFrame>();
  for (const action of actions) { selected.set(action, action); sources.set(action, action); }
  const occurrence = (frame: AdviceFrame) => sources.get(frame) ?? occurrences.current(frame);
  const facts = new Map<AdviceFrame, HpsgInstructionDirective[]>();
  for (const directive of directives) {
    const owner = occurrence(directive.frame);
    if (!owner) continue;
    const values = facts.get(owner);
    if (!values) facts.set(owner, [directive]);
    else if (values.indexOf(directive) < 0) values.push(directive);
  }
  const directiveAt = (frame: AdviceFrame | undefined) => {
    const values = frame && facts.get(frame);
    return values?.length === 1 ? values[0] : undefined;
  };
  const current = (frame: AdviceFrame) => {
    const owner = occurrence(frame);
    return owner && selected.get(owner);
  };
  // Exact owner and row incidence belong to the original Event
  // graph. Project them once instead of searching the full Event list
  // for each adjacent Action/argument or inherited instruction row.
  type SelectedEvents = NonNullable<HpsgSynsem["cont"]["eventSelections"]>[number];
  let eventsByOwner: Map<AdviceFrame, SelectedEvents[]> | undefined;
  let eventsByRow: Map<CanonicalAdditionalInstructionExpr, SelectedEvents[]> | undefined;
  function publishEventIncidence(): void {
    if (eventsByOwner) return;
    eventsByOwner = new Map();
    eventsByRow = new Map();
    for (const event of synsem.cont.eventSelections ?? []) {
      const owner = event.owner && occurrence(event.owner);
      if (owner) {
        const events = eventsByOwner.get(owner);
        if (events) events.push(event);
        else eventsByOwner.set(owner, [event]);
      }
      if (event.instruction) {
        const events = eventsByRow.get(event.instruction);
        if (events) events.push(event);
        else eventsByRow.set(event.instruction, [event]);
      }
    }
  }
  function ownerEvents(owner: AdviceFrame): readonly SelectedEvents[] | undefined {
    if (!synsem.cont.eventSelections?.length) return;
    publishEventIncidence();
    const original = occurrence(owner);
    return original && eventsByOwner!.get(original);
  }
  // Earlier peers are also original daughters when the signed series
  // grows. Read their own clock and measured occurrence, not the
  // newly combined mother's single head.
  type Clock = NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"]>[number];
  let signedClocks: Map<AdviceFrame, Clock[]> | undefined;
  function measuredClocks(receiver: AdviceFrame): readonly Clock[] | undefined {
    if (signedClocks) return signedClocks.get(receiver);
    if (!left.synsem.valence.temporal?.clocks?.length && !right.synsem.valence.temporal?.clocks?.length) return;
    signedClocks = new Map();
    for (const daughter of [left.synsem, right.synsem]) {
      const clocks = daughter.valence.temporal?.clocks;
      if (!clocks?.length) continue;
      const measured = new Set<AdviceFrame>();
      function add(dose: HpsgSynsem["head"]["dose"]): void {
        const binding = dose?.actionBinding;
        const owner = binding && !binding.preparation && occurrence(binding.administration ?? binding.frame);
        if (owner) measured.add(owner);
      }
      add(daughter.head.dose);
      for (const amount of daughter.valence.instructionAmounts ?? []) add(amount.dose);
      for (const clock of clocks) {
        const owner = clock.owner && occurrence(clock.owner);
        if (!owner || !measured.has(owner)) continue;
        const row = signedClocks.get(owner);
        if (row) row.push(clock); else signedClocks.set(owner, [clock]);
      }
    }
    return signedClocks.get(receiver);
  }
  // A genuine inner Clock OR belongs to the measured Action that
  // selected both original Clock daughters. Sharing polarity at the
  // outer coordinator supplies neither a second owner nor another Time.
  const earlierClockChoice = clockAlternativeSelection(left.synsem);
  const laterClockChoice = clockAlternativeSelection(right.synsem);
  const earlierClockOwner = earlierClockChoice && occurrence(earlierClockChoice.owner);
  const laterClockOwner = laterClockChoice && occurrence(laterClockChoice.owner);
  let changed = false, changedArguments = false;
  const edges = coordinations.length > 1
    ? coordinations.slice().sort((a, b) => b.sourceRange.start - a.sourceRange.start)
    : coordinations;
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    const toSource = occurrence(edge.right), fromSource = occurrence(edge.left);
    const to = toSource && selected.get(toSource), from = fromSource && selected.get(fromSource);
    const directive = directiveAt(toSource);
    if (!to || !from || !directive || directive.explicit || to.polaritySource !== "shared" ||
        to.polarity !== AdvicePolarity.Negate || from.polarity !== AdvicePolarity.Negate ||
        !selectedDirectivePair(edge, from, to, directive)) continue;
    // A measured activity in a nominal prohibition owns its own
    // recurrence, even if a later action extends the instruction list.
    const measured = directive.activityForm === "nonfinite" &&
      to.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity) &&
      !from.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity);
    // A clock already selected by this measured sister is not a common
    // argument of the coordination. Shared negation changes its polarity,
    // not the owner of a clock selected inside the positive daughter.
    const localClocks = toSource && measuredClocks(toSource);
    const qualification: AdviceArgument[] = [];
    for (let j = 0; j < to.args.length; j++) {
      const argument = to.args[j];
      if (!ownsSpan(argument.span) || directive.head.end > argument.span!.start || !temporalArgument(argument, to)) continue;
      if (measured && isCadenceArgument(argument)) continue;
      if (argument.role === AdviceArgumentRole.Time &&
          (earlierClockOwner === toSource && earlierClockChoice?.argument === argument ||
           laterClockOwner === toSource && laterClockChoice?.argument === argument)) continue;
      if (localClocks && argument.role === AdviceArgumentRole.Time &&
          localClocks.some(clock => clock.owner && occurrence(clock.owner) === toSource &&
            clock.arguments?.some(a => a === argument || a.role === argument.role && a.normalized === argument.normalized &&
              !!a.span && a.span.start === argument.span!.start && a.span.end === argument.span!.end))) continue;
      // A recipient's own urgency stays local even when the
      // coordinated commands share a prohibition.
      if (directive.directObjectCategory === "recipient" &&
          argument.role === AdviceArgumentRole.Time && !argument.relation && to.args.some(isClinicalContact) &&
          (argument.conceptId === "immediacy" || argumentEventTiming(argument) === EventTiming.Immediate)) continue;
      const needsRel = !argument.relation && argument.role !== AdviceArgumentRole.Duration &&
        (relationHasSemanticClass(to.relation, "temporal") || argument.role === AdviceArgumentRole.Time && relationHasGrammarFeature(to.relation, "timeComplement"));
      qualification.push(needsRel ? Object.assign({}, argument, { relation: to.relation }) : argument);
    }
    if (!qualification.length) continue;
    let ownTemporal = false;
    for (let j = 0; j < from.args.length; j++) {
      const argument = from.args[j];
      if (ownsSpan(argument.span) && temporalArgument(argument, from) &&
          (argument.span!.start >= selectedActionOrigin(from).span.start && argument.span!.end <= selectedActionOrigin(from).span.end ||
            // A selected recurrence may have extended the lexical frame
            // before the coordinator. It is already this occurrence's Time.
            isCadenceArgument(argument) && from.span.start <= argument.span!.start &&
              argument.span!.end <= from.span.end && from.span.end <= edge.sourceRange.start ||
            ownerEvents(from)?.some(event => event.owner && current(event.owner) === from &&
              (event.arguments?.indexOf(argument) ?? -1) >= 0 && event.source.start <= argument.span!.start &&
              argument.span!.end <= event.source.end))) {
        ownTemporal = true;
        break;
      }
    }
    if (ownTemporal) continue;
    const missing: AdviceArgument[] = [];
    for (let j = 0; j < qualification.length; j++) {
      const argument = qualification[j];
      let exists = false;
      for (let k = 0; k < from.args.length; k++) {
        const existing = from.args[k];
        if (existing.role === argument.role &&
            existing.span?.start === argument.span?.start && existing.span?.end === argument.span?.end &&
            existing.relation === argument.relation) {
          exists = true;
          break;
        }
      }
      if (!exists) missing.push(argument);
    }
    if (!missing.length) continue;
    const next = refineSelectedAction(context, from, { args: from.args.concat(missing) });
    selected.set(fromSource!, next); sources.set(next, fromSource!);
    changed = changedArguments = true;
  }
  let instructions = synsem.valence.instructions;
  if (sourceText) {
    interface SignedRows {
      readonly ordinal: number;
      readonly members: Set<AdviceFrame>;
      readonly frames: AdviceFrame[];
    }
    const groups: SignedRows[] = [];
    const firstGroup = new Map<AdviceFrame, SignedRows>();
    const ascEdges = ascendingDirectiveEdges(coordinations);
    for (let i = 0; i < ascEdges.length; i++) {
      const edge = ascEdges[i];
      const from = current(edge.left), to = current(edge.right);
      if (!from || !to || from.polarity !== AdvicePolarity.Negate || to.polarity !== AdvicePolarity.Negate ||
          to.polaritySource !== "shared") continue;
      let group = firstGroup.get(from);
      if (!group) {
        group = { ordinal: groups.length, members: new Set([from]), frames: [from] };
        groups.push(group);
        firstGroup.set(from, group);
      }
      if (!group.members.has(to)) {
        group.members.add(to);
        group.frames.push(to);
        const earlier = firstGroup.get(to);
        if (!earlier || group.ordinal < earlier.ordinal) firstGroup.set(to, group);
      }
    }
    for (const { frames: group, members } of groups) {
      const first = group[0], last = group[group.length - 1];
      const firstOrigin = selectedActionOrigin(first);
      const root = directiveAt(occurrence(first));
      if (!root?.explicit || root.dependent) continue;
      let end = selectedActionOrigin(last).span.end;
      // The final head can already own a complete Event beyond the lexical
      // frame. Keep that daughter's actual source in the shared warning.
      for (const event of ownerEvents(last) ?? []) {
        if (event.owner && current(event.owner) === last && event.source.end > end &&
            event.source.end <= last.span.end && event.arguments?.length &&
            event.arguments.every(arg => last.args.indexOf(arg) >= 0)) end = event.source.end;
      }
      const extendedByEvent = end > selectedActionOrigin(last).span.end;
      const terminal = directiveAt(occurrence(last)), tail = terminal?.unresolvedCoordinationTail;
      if (tail?.closed) for (const nominal of terminal?.directObjectCoordinations ?? []) {
        // The completed nominal belongs to this actual current Action even
        // when its lexical predecessor ended at the first operand.
        if (nominal.right === tail.argument && last.args.indexOf(nominal.argument) >= 0 &&
            nominal.argument.span && nominal.argument.span.end > end) end = nominal.argument.span.end;
      }
      const range = { start: firstOrigin.span.start, end };
      if (!ownsSpan(range)) continue;
      // An Event row is a projection of this group only if this exact
      // daughter, including all arguments, is already on its selected head.
      const coveredEventRow = (row: CanonicalAdditionalInstructionExpr) => {
        if (row.attachment !== "administration" || row.coding || row.i18n) return false;
        if (!synsem.cont.eventSelections?.length) return false;
        publishEventIncidence();
        for (const event of eventsByRow!.get(row) ?? []) {
          if (!event.owner || !event.arguments?.length ||
              event.source.start < range.start || event.source.end > range.end) continue;
          const owner = current(event.owner);
          if (owner && members.has(owner) &&
              event.arguments.every(arg => owner.args.indexOf(arg) >= 0)) return true;
        }
        return false;
      };
      // Index the actual frame incidence, not the text or semantic
      // predicate. Equal but distinct actions remain independent.
      const ownedRows = new Set<CanonicalAdditionalInstructionExpr>();
      const represented = new Set<AdviceFrame>();
      let complete = false, compound = false;
      for (const row of instructions ?? []) {
        if (!row.frames?.length) continue;
        let owned = true, intersects = false, exact = row.frames.length === group.length;
        for (let j = 0; j < row.frames.length; j++) {
          const authored = row.frames[j], selected = current(authored);
          if (members.has(authored)) { represented.add(authored); intersects = true; }
          if (!selected || !members.has(selected)) owned = false;
          if (authored !== group[j]) exact = false;
        }
        if (owned) ownedRows.add(row);
        if (intersects && !owned) compound = true;
        if (owned && exact && (!extendedByEvent || row.coding || row.i18n ||
            row.text === sourceText(range.start, range.end))) { complete = true; break; }
      }
      // Do not replace a complete source or duplicate its current frames
      // when a larger original scope already owns the whole subgroup.
      if (complete || compound && represented.size === group.length) continue;
      const text = sourceText(range.start, range.end);
      const row: CanonicalAdditionalInstructionExpr = { text, frames: group,
        attachment: "independent", evidence: [{ rule: "hpsg.cx.action-directive", lexicalCategory: "instruction",
          spans: [{ start: range.start, end: range.end, text }] }] };
      const kept: CanonicalAdditionalInstructionExpr[] = [];
      if (instructions) {
        for (let i = 0; i < instructions.length; i++) {
          if (!ownedRows.has(instructions[i]) && !coveredEventRow(instructions[i])) kept.push(instructions[i]);
        }
      }
      kept.push(row);
      instructions = kept;
      changed = true;
    }
  }
  if (!changed) return completeSelectedDirectiveRows(synsem, sourceLocale, false, left.synsem, right.synsem);
  const nextActions = changedArguments ? actions.map(action => selected.get(action)!) : actions;
  return completeSelectedDirectiveRows(
    { ...synsem, valence: { ...synsem.valence, instructions, instructionActions: nextActions } },
    sourceLocale, changedArguments, left.synsem, right.synsem);
}

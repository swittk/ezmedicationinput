import { selectedSignedActionContinuations } from "./action-directives";
import { DOSE_TARGET_EVENT_MEMBERS } from "../timing-period";
import type { NativeUnificationSource } from "./unification";
import { conditionInputToken } from "./condition-input";
import { bareConditionOperand, type HpsgConstructionInput } from "./constructions";
import { conditionTargetIsAdministration, conditionTargetToken, permitsIndicationCadence, unguardedIndication } from "./action-scope";
import { EventTiming } from "../types";
import type { HpsgDaughterRelation } from "./signature";
import type { HpsgClauseContext } from "./rule-context";
import { isNativeUnificationContext } from "./native-unification-context";
import { administrationMeasure, calendarDisjunction, BoundaryRole, implicitBoundaryRoles, independentTiming,
  commandRole, pendingConditionalTarget, pendingMedicationCalendarTarget } from "./unification";

// Both sides can supply a position and constrain the opposite position.
// Independent roles for a selected Dose and a trailing Condition.
const dosePosition = 32;
const conditionPosition = 64;
const instructionOnly = 128;
const predicatePosition = 256;
const indicationOnly = 512;
const fields = 10;
const mask = BoundaryRole.Timing | BoundaryRole.Commands | dosePosition | conditionPosition | instructionOnly | predicatePosition | indicationOnly;

// A postposed predicate can only select a coordinated target whose
// marker ends at its final argument. A free marker can still combine
// directly with the predicate through the head-marker production.
function excludesPostposedCondition(sign: HpsgConstructionInput): boolean {
  const marker = sign.synsem.cont.coordinationMarker;
  if (!marker || sign.type === "connector-sign" || sign.synsem.valence.instructionCondition) return false;
  const last = conditionInputToken(sign.tokens, sign.tokens.length - 1)!;
  return !marker.sourceRange || !!last && last.sourceEnd !== marker.sourceRange.end && conditionTargetToken(last);
}

// A bare predicate without a clinical guard or PRN reading has
// instruction scope only. Marked and selected predicates retain their
// own alternatives in the full construction.
function predicateRoles(sign: HpsgConstructionInput): number {
  const c = sign.synsem.valence.instructionCondition;
  if (!c?.predicate || c.alternative || sign.type !== "medication-guard-phrase" ||
      !bareConditionOperand(sign) || c.sourceEnd > conditionInputToken(sign.tokens, sign.tokens.length - 1)!.sourceEnd) return 0;
  return predicatePosition | (c.clinicalGuard || c.prnReading ? 0 : instructionOnly) |
    (unguardedIndication(c) ? indicationOnly : 0);
}

function excludedPredicates(sign: HpsgConstructionInput, left: boolean): number {
  const { head, valence, cont } = sign.synsem;
  // A bare instruction with a single Action and no administration
  // head cannot discharge a postposed indication. Repeat and negation
  // can still license a cadence after the nominal.
  if (left && sign.type === "instruction-sign" && !head.dose && !head.method && !head.schedule &&
      !valence.instructionCondition && !cont.condition && !cont.coordinationMarker && !cont.eventSyntax &&
      valence.instructionActions?.length === 1 && !permitsIndicationCadence(valence.instructionActions[0]))
    return indicationOnly;
  // A positive Method can carry its prospective withholding target.
  // It selects no prohibition until a negative directive supplies it.
  if (!head.dose && (left || sign.type !== "method-sign") ||
      sign.type === "connector-sign" || sign.type === "head-marker-phrase" ||
      valence.instructionCondition || valence.instructionWithholding?.some(member => !member.requiresNegation) ||
      valence.instructionReferences?.length || cont.condition || cont.coordinationMarker || cont.eventSyntax) return 0;
  const actions = valence.instructionActions;
  if (!actions?.length) {
    // An unbound medication Amount is an administration. A bound Amount
    // still needs its own selected Action to be a condition target at all.
    const dose = head.dose;
    if (!dose || dose.attachmentClass === "procedure" || dose.actionBinding?.preparation) return 0;
    return dose.actionBinding ? predicatePosition : instructionOnly;
  }
  if (actions.length !== 1) return 0;
  const frame = actions[0], last = conditionInputToken(sign.tokens, sign.tokens.length - 1)!;
  // A frame extending past the Method can overlap a following predicate
  // but a preceding predicate cannot discharge that right-hand complement.
  if (!left && sign.type === "method-sign" && frame.span.end > last.sourceEnd) return predicatePosition;
  if (!head.dose || head.dose.attachmentClass === "procedure" || head.dose.actionBinding?.preparation ||
      head.method?.headClass !== "administration" || frame.span.start < conditionInputToken(sign.tokens, 0)!.sourceStart ||
      frame.span.end > last.sourceEnd || !conditionTargetToken(conditionInputToken(sign.tokens, 0)!) || !conditionTargetToken(last)) return 0;
  return conditionTargetIsAdministration(sign.synsem, actions) ? instructionOnly : 0;
}

function project(sign: HpsgConstructionInput, left: boolean, positions: Uint8Array | undefined, ctx: HpsgClauseContext): number | undefined {
  const value = sign.synsem;
  // Rate and duration arguments may absorb a delimiter when their
  // complementary Amount is selected. Keep those dependent pairs live.
  if (administrationMeasure(value)) return;
  const marker = value.cont.coordinationMarker;
  const measuredPeer = left && marker && selectedSignedActionContinuations(ctx.deps)?.measuredPeers.get(marker);
  const edge = implicitBoundaryRoles(sign, left) & (measuredPeer ? ~BoundaryRole.Administration : -1);
  const timing = independentTiming(value, left);
  const dose = value.head.dose && value.head.dose.attachmentClass !== "procedure";
  const target = (value.cont.clinicalAdjunct || value.valence.instructionWithholding?.length) &&
    (pendingConditionalTarget(value, !left) || pendingMedicationCalendarTarget(sign) &&
      !(left && calendarDisjunction(sign)));
  const excludes = edge | (target ? dosePosition : 0) |
    (left && excludesPostposedCondition(sign) ? conditionPosition : 0) |
    (positions && (positions[left ? sign.span.end : sign.span.start] & (left ? 1 : 2)) ?
      excludedPredicates(sign, left) : 0);
  const offers = timing | commandRole(sign, left) | (dose ? dosePosition : 0) |
    (!left && bareConditionOperand(sign) ? conditionPosition : 0) |
    (positions ? predicateRoles(sign) : 0);
  return (excludes << fields | offers) || undefined;
}

/** Resolve the independent boundary, guarded calendar and position
 * obligations on typed daughter domains before enumerating members. */
export function scheduleDaughterRelation(context: HpsgClauseContext): HpsgDaughterRelation | undefined {
  if (!isNativeUnificationContext(context.deps)) return;
  // Restrict the extra role partition to boundaries incident on a
  // real predicate. Every other position keeps its original posting.
  let positions: Uint8Array | undefined;
  if (context.clinicalCache?.conditionLookahead)
    for (const signs of context.clinicalCache.conditionLookahead.values())
      for (const sign of signs) if (predicateRoles(sign)) {
        positions ??= new Uint8Array(context.limit + 1);
        positions[sign.span.start] |= 1;
        positions[sign.span.end] |= 2;
      }
  return {
    left: sign => project(sign, true, positions, context),
    right: sign => project(sign, false, positions, context),
    sourceTerm(payload, left) {
      const source = payload as NativeUnificationSource;
      const input = source.nativeSign ?? ("conditionInput" in source ? source.conditionInput : undefined);
      if (input) return project(input, left, positions, context);
      // Only the retained independent Action operation has no Dose,
      // Method, Schedule, condition or clinical adjunct. Its terminal
      // marker leaves the original command predicate as the sole role.
      return commandRole(source, left) || undefined;
    },
    admits(left, right) {
      const a = left as number, b = right as number;
      return !((a >> fields & b | b >> fields & a) & mask);
    }
  };
}

/** Two unowned positions can share one schedule only if both
 * displacements agree. Their unresolved connectors also compete for
 * one slot. Keep head selection, clock refinement and daypart
 * specialization open for the actual selecting construction. */
export function eventPositionRelation(context: HpsgClauseContext): HpsgDaughterRelation {
  const marker = {}, unmeasured = {}, open = {};
  const marked = new Map<number | undefined, { offset?: number }>();

  function project(sign: HpsgConstructionInput) {
    const { head, valence: v, cont, nonlocal } = sign.synsem;
    const s = head.schedule, link = cont.coordinationMarker;
    if ((!s?.when?.length && !link) || head.method || head.dose || head.route || v.site ||
        v.instructionActions?.length || v.instructionDirectives?.length || v.instructionReferences?.length ||
        v.instructionWithholding?.length || v.instructionCondition || v.instructionConditionAntecedents?.length ||
        v.prn || v.opaqueInstruction || v.relativeInterval || v.patientInstruction || v.instructions?.length ||
        cont.guard || cont.condition || cont.clinicalAdjunct || cont.regimenAdjustment ||
        cont.siteRelativeMarker || cont.sitePredicate || cont.siteRestriction || nonlocal?.scopeRequirements?.length ||
        v.temporal?.clocks?.length || v.temporal?.constraints?.length || v.temporal?.durations?.length ||
        v.temporal?.recurrenceRanges?.length) return;
    if (link && (link.implicit || !link.sourceRange || !(context.tokens[sign.span.start]?.sourceStart <= link.sourceRange.start &&
        link.sourceRange.start < link.sourceRange.end && link.sourceRange.end <= context.tokens[sign.span.end - 1]?.sourceEnd))) return;
    for (const e of cont.eventSelections ?? []) {
      if (e.owner || e.administration || e.condition || e.representation !== "schedule" ||
          e.daughters.some(d => d.nominal.action || d.nominal.actionSynsem)) return;
    }
    if (!s) return link && sign.type === "connector-sign" ? marker : undefined;
    if (!s.when?.length || s.attachmentClass === "procedure" || s.timeOfDay?.length ||
        s.activityTiming?.length || s.eventAlternatives?.length || s.offsetMin !== undefined || s.offsetMax !== undefined) return;
    if (s.when.length === 1 && s.offset === undefined &&
        (s.when[0] === EventTiming.Night || DOSE_TARGET_EVENT_MEMBERS.has(s.when[0]))) return link ? marker : undefined;
    if (!link) return s.offset ?? unmeasured;
    let term = marked.get(s.offset);
    if (!term) marked.set(s.offset, term = { offset: s.offset });
    return term;
  }

  function free(term: object | number) { return term === unmeasured || typeof term === "number"; }
  function value(term: object | number) {
    return free(term) ? term : (term as { offset?: number }).offset ?? unmeasured;
  }
  return {
    left: project,
    right: project,
    sourceTerm(payload) {
      const source = payload as NativeUnificationSource;
      const input = source.nativeSign ?? ("conditionInput" in source ? source.conditionInput : undefined);
      // The original project rejects retained independent Actions.
      return input ? project(input) : undefined;
    },
    keys(term, left, emit) {
      // A marker alone can only select the opposite unmarked role.
      if (term === marker) { emit(left ? marker : open); return; }
      if (free(term)) emit(left ? open : marker);
      emit(value(term));
    },
    admits(a, b) {
      return (free(a) || free(b)) && (a === marker || b === marker || value(a) === value(b));
    }
  };
}

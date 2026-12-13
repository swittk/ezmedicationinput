import { bareConditionOperand } from "./constructions";
import { conditionTargetToken } from "./action-scope";
import { EventTiming } from "../types";
import { DOSE_TARGET_EVENT_MEMBERS } from "./lexical-classes";
import type { HpsgDaughterRelation, HpsgSign } from "./signature";
import type { HpsgClauseContext } from "./rule-context";
import { isNativeUnificationContext } from "./native-unification-context";
import { administrationMeasure, calendarDisjunction, BoundaryTiming, implicitScheduleBoundary, independentTiming,
  pendingConditionalTarget, pendingMedicationCalendarTarget } from "./unification";

// Both sides can supply a position and constrain the opposite position.
// Independent roles for a selected Dose and a trailing Condition.
const dosePosition = 8;
const conditionPosition = 16;
const fields = 5;
const mask = BoundaryTiming.Independent | dosePosition | conditionPosition;

// A postposed predicate can only select a coordinated target whose
// marker ends at its final argument. A free marker can still combine
// directly with the predicate through the head-marker production.
function excludesPostposedCondition(sign: HpsgSign): boolean {
  const marker = sign.synsem.cont.coordinationMarker;
  if (!marker || sign.type === "connector-sign" || sign.synsem.valence.instructionCondition) return false;
  const last = sign.tokens[sign.tokens.length - 1];
  return !marker.sourceRange || !!last && last.sourceEnd !== marker.sourceRange.end && conditionTargetToken(last);
}

function project(sign: HpsgSign, left: boolean): number | undefined {
  const value = sign.synsem;
  // Rate and duration arguments may absorb a delimiter when their
  // complementary Amount is selected. Keep those dependent pairs live.
  if (administrationMeasure(value)) return;
  const edge = implicitScheduleBoundary(sign, left);
  const timing = independentTiming(value);
  const dose = value.head.dose && value.head.dose.attachmentClass !== "procedure";
  const target = (value.cont.clinicalAdjunct || value.valence.instructionWithholding?.length) &&
    (pendingConditionalTarget(value, !left) || pendingMedicationCalendarTarget(sign) &&
      !(left && calendarDisjunction(sign)));
  const excludes = edge | (target ? dosePosition : 0) |
    (left && excludesPostposedCondition(sign) ? conditionPosition : 0);
  const offers = timing | (dose ? dosePosition : 0) |
    (!left && bareConditionOperand(sign) ? conditionPosition : 0);
  return (excludes << fields | offers) || undefined;
}

/** Resolve the independent boundary, guarded calendar and position
 * obligations on typed daughter domains before enumerating members. */
export function scheduleDaughterRelation(context: HpsgClauseContext): HpsgDaughterRelation | undefined {
  if (!isNativeUnificationContext(context.deps)) return;
  return {
    left: sign => project(sign, true),
    right: sign => project(sign, false),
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

  function project(sign: HpsgSign) {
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

import { selectedActionOrigin } from "../action-origin";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, type AdviceArgument, type AdviceFrame } from "../types";
import { equalStructuredValues } from "../stable-structure";
import { selectedActionDoseArgument, selectedActionOwnsMethod } from "./action-binding";
import { unboundConjunctiveClockPositions } from "./action-scope";
import { sole } from "./procedure-sequence-domains";
import { exactSourceTokenIndex } from "./source-ranges";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgSign } from "./signature";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
type EndOfCourse = (context: HpsgClauseContext, starts: Inventory, at: number) => boolean;
interface Receipt { site: HpsgSign; clock: HpsgSign; bound: HpsgSign; cap?: HpsgSign }
const indices = new WeakMap<HpsgClauseContext, Map<AdviceFrame, Receipt>>();

/** Inspect only the original positive opening, not a partial chart head
 * that happens to carry some of its selected arguments. */
export function observePositionedCourseInventory(context: HpsgClauseContext, starts: Inventory, endOfCourse: EndOfCourse) {
  for (const { sign } of starts[0] ?? []) {
    if (sign?.type !== "method-sign" || !sign.synsem.head.method ||
        !sign.synsem.valence.instructionWithholding?.[0]?.target.site?.coding ||
        (sign.synsem.valence.instructionWithholding[0].target.timeOfDay?.length ?? 0) < 2) continue;
    const owners = sign.synsem.valence.instructionActions, owner = owners?.length === 1 ? owners[0] : undefined;
    if (!owner || owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality ||
        !selectedActionOwnsMethod(owner, sign.synsem.head.method)) continue;
    const match = receipt(context, starts, sign, owner, endOfCourse);
    if (!match) continue;
    let index = indices.get(context);
    if (!index) indices.set(context, index = new Map());
    index.set(owner, match);
  }
}

/** Read the original Method's named Site and ordered point arguments. The
 * counted qualification must terminate that same Action's actual source.
 * The lexical target is only an ownership witness, never a prohibition. */
function receipt(context: HpsgClauseContext, starts: Inventory, head: HpsgSign, owner: AdviceFrame,
  closedOrSequenced: EndOfCourse): Receipt | undefined {
  const targets = head.synsem.valence.instructionWithholding;
  const target = targets?.length === 1 && selectedActionOrigin(targets[0].frame) === owner ? targets[0].target : undefined;
  const amount = selectedActionDoseArgument(owner), points = target?.timeOfDay;
  // A fragment under an exterior condition, permission or independent medicine
  // is not a positively selected initial course. Do not activate that inner reading.
  if (owner.span.start !== context.tokens[0]?.sourceStart || !amount?.span || !target ||
      amount.quantity !== target.dose || !target.site?.coding || target.hasUnconsumedSource ||
      !points || points.length < 2 || owner.args.length !== points.length + 2) return;
  let siteArg: AdviceArgument | undefined, seenAmount = false;
  const times: AdviceArgument[] = [];
  for (const arg of owner.args) {
    if (arg === amount) seenAmount = true;
    else if (arg.role === AdviceArgumentRole.Site && !siteArg) siteArg = arg;
    else if (arg.role === AdviceArgumentRole.Time && arg.relation === AdviceRelation.On && arg.span &&
        arg.normalized === points[times.length]) times.push(arg);
    else return;
  }
  if (!seenAmount || !siteArg?.span || times.length !== points.length) return;
  const at = exactSourceTokenIndex(context.tokens, "ends", amount.span.end);
  const site = at >= 0 && sole(starts[at + 1], s => s.type === "site-sign" &&
    equalStructuredValues(s.synsem.valence.site?.range, siteArg!.span) &&
    equalStructuredValues(s.synsem.valence.site?.coding, target.site!.coding));
  const clock = site && sole(starts[site.span.end], s => {
    const clocks = unboundConjunctiveClockPositions(s.synsem);
    if (!clocks) return false;
    let i = 0;
    for (const group of clocks) for (const arg of group.arguments ?? []) {
      if (!times[i] || !equalStructuredValues(times[i++].span, arg.span)) return false;
    }
    return i === times.length;
  });
  if (!site || !clock) return;
  const ends = (s: HpsgSign) => s.tokens[s.tokens.length - 1].sourceEnd === owner.span.end;
  const course = sole(starts[clock.span.end], s => {
    const t = s.synsem.valence.temporal, q = s.synsem.head.schedule;
    if (s.type !== "schedule-sign" || !q?.duration || t?.durations?.length !== 1 ||
        q.durationUnit !== FhirPeriodUnit.Day && q.durationUnit !== FhirPeriodUnit.Week &&
        q.durationUnit !== FhirPeriodUnit.Month && q.durationUnit !== FhirPeriodUnit.Year) return false;
    return t.durations[0].relation === AdviceRelation.Within ? !!q.count && ends(s) &&
      t.constraints?.length === 1 && t.constraints[0].value?.count === q.count :
      t.durations[0].relation === AdviceRelation.For && !q.count && !t.constraints?.length;
  });
  if (!course) return;
  if (course.synsem.head.schedule?.count)
    return closedOrSequenced(context, starts, course.span.end) ? { site, clock, bound: course } : undefined;
  const marker = sole(starts[course.span.end], s => s.type === "connector-sign" &&
    s.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then &&
    s.synsem.cont.instructionRelationMarkers[0].implicit === true);
  const cap = sole(starts[marker?.span.end ?? course.span.end], s => {
    const c = s.synsem.valence.temporal?.constraints;
    return s.type === "schedule-sign" && ends(s) && !!s.synsem.head.schedule?.occurrenceCap &&
      c?.length === 1 && c[0].occurrenceScope === "medication" && !!c[0].value?.occurrenceCap;
  });
  return cap && closedOrSequenced(context, starts, cap.span.end) ? { site, clock, bound: course, cap } : undefined;
}

/** Admit only the intervening original daughters of this same measured
 * Action. Exterior clauses and competing readings remain ordinary work. */
export function positionedCourseDaughters(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign): boolean {
  const index = indices.get(context);
  if (!index) return false;
  const l = left.synsem, r = right.synsem, b = l.head.dose?.actionBinding;
  if (!b || b.preparation || !l.head.method || l.valence.instructionActions?.length !== 1 ||
      right.type !== "site-sign" && !r.head.schedule || l.cont.utterance || r.cont.utterance) return false;
  const action = l.valence.instructionActions[0], owner = selectedActionOrigin(action);
  if (owner.force !== AdviceForce.Sequence || owner.polarity || owner.modality || l.valence.prn ||
      l.cont.guard || l.valence.instructionCondition || !selectedActionOwnsMethod(action, l.head.method) ||
      selectedActionOrigin(b.administration ?? b.frame) !== owner) return false;
  const match = index.get(owner);
  if (!match || b.argument !== selectedActionDoseArgument(owner)) return false;
  if (!l.valence.site) return right === match.site;
  if (l.valence.site.actionOwner !== action || !equalStructuredValues(l.valence.site.range, match.site.synsem.valence.site?.range)) return false;
  if (!l.head.schedule) return right === match.clock;
  const held = l.valence.temporal?.clocks;
  if (!held?.length || !equalStructuredValues(l.head.schedule.timeOfDay, match.clock.synsem.head.schedule?.timeOfDay)) return false;
  for (const c of held) if (c.owner !== action) return false;
  if (right === match.bound) return true;
  const cap = match.cap;
  return !!cap && right.span.end === cap.span.end && left.span.end === match.bound.span.end &&
    right.consumedTokenIndices.length === right.span.end - right.span.start &&
    equalStructuredValues(r.valence.temporal?.constraints, cap.synsem.valence.temporal?.constraints) &&
    equalStructuredValues(l.valence.temporal?.durations, match.bound.synsem.valence.temporal?.durations);
}

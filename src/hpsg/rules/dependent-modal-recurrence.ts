import type { ScalarAdministrationReceivingRead } from "../utterance";
import { selectedActionOrigin } from "../../action-origin";
import { measuredModalRepeat } from "../../instruction-concept-terminology";
import { equalStructuredValues } from "../../stable-structure";
import { AdviceRelation, EventTiming, type AdviceFrame } from "../../types";
import { selectedActionOccurrences, selectedActionOwnsMethod, selectedPrnRepeatTime } from "../action-binding";
import { modalRepeatCadence } from "../cadence-argument";
import type { HpsgClauseContext } from "../rule-context";
import type { HpsgSign, HpsgSynsem } from "../signature";
import { memberSigns, type HpsgUtterance } from "../utterance-model";
import { selectedActionRecurrence, selectedModalCadenceOperand, measuredModalCadenceSource, scheduledModalBound, selectedDirectiveClosure, unifySynsem } from "../unification";

type Edge = NonNullable<HpsgUtterance["pending"]>;
interface Body {
  readonly sign: HpsgSign;
  readonly frame: AdviceFrame;
  readonly actual: ReturnType<typeof measuredModalCadenceSource>;
}
export interface MarkedModal {
  readonly body: Body;
  readonly marker: HpsgSign;
  readonly edge: Edge;
}
type MarkerSource = (edge: Edge) => HpsgSign | undefined;

const originalBodies = new WeakMap<HpsgSign, Body | null>();
// Two alternative lexical signs at the same range remain different supports.
const observedIds = new WeakMap<HpsgClauseContext, { ids: WeakMap<object, number>; next: number }>();
function id(context: HpsgClauseContext, sign: HpsgSign) {
  let index = observedIds.get(context);
  if (!index) observedIds.set(context, index = { ids: new WeakMap(), next: 0 });
  let value = index.ids.get(sign);
  if (value === undefined) index.ids.set(sign, value = ++index.next);
  return value;
}

export function dependentModalOwner(value: HpsgSynsem, binding = value.head.dose?.actionBinding): AdviceFrame | undefined {
  const frame = value.valence.instructionActions?.[0];
  if (binding && !binding.administration && frame && value.valence.instructionActions?.length === 1 &&
      selectedActionOrigin(binding.frame) === selectedActionOrigin(frame) && (measuredModalRepeat(binding.frame) ||
        modalRepeatCadence(binding.frame) || binding.frame.modality && selectedPrnRepeatTime(binding.frame))) return frame;
}

function body(sign: HpsgSign): Body | undefined {
  const cached = originalBodies.get(sign);
  if (cached !== undefined) return cached || undefined;
  const operand = selectedModalCadenceOperand(sign.synsem), actual = operand?.source;
  const frame = actual?.frame ?? dependentModalOwner(sign.synsem);
  const value = frame && (actual || measuredModalRepeat(frame)) && !sign.warnings?.length &&
    frame.span.start === sign.tokens[0].sourceStart && (operand?.limit?.sourceRange.end ?? frame.span.end) === sign.tokens[sign.tokens.length - 1].sourceEnd &&
    selectedDirectiveClosure(sign).closed ? { sign, actual, frame } : undefined;
  originalBodies.set(sign, value ?? null);
  return value;
}
function accepts(edge: HpsgUtterance["pending"]): edge is Edge {
  return !!edge?.implicit && !edge.condition && (edge.kind === "coordination" || edge.kind === "independent");
}
function mark(link: HpsgSign | undefined, edge: HpsgUtterance["pending"], sign: HpsgSign | undefined, origin: MarkerSource): MarkedModal | undefined {
  if (!link || !sign || !accepts(edge) || origin(edge) !== link || link.span.end !== sign.span.start ||
      edge.sourceRange.start !== link.tokens[0].sourceStart || edge.sourceRange.end !== link.tokens[link.tokens.length - 1].sourceEnd) return;
  const selected = body(sign);
  return selected && { body: selected, edge, marker: link };
}
function pending(sign: HpsgSign, origin: MarkerSource) {
  const p = sign.synsem.cont.utterance, edge = p?.pending;
  return p?.members.length === 1 && edge && !p.links.length && !p.adjuncts?.length ?
    mark(origin(edge), edge, memberSigns.get(p.members[0]), origin) : undefined;
}
function standing(sign: HpsgSign) {
  const { head, cont, valence } = sign.synsem;
  return !cont.utterance && head.dose?.unit && !head.dose.defaulted && head.dose.attachmentClass !== "procedure" &&
    head.schedule && !head.schedule.when?.some(t => t === EventTiming.Immediate) && !valence.prn && !cont.guard && !sign.warnings?.length;
}
function assemble(context: HpsgClauseContext, first: HpsgSign, tail: HpsgSign, origin: MarkerSource): HpsgSynsem | undefined {
  const selected = pending(tail, origin);
  if (!selected || first.span.end !== selected.marker.span.start || !standing(first)) return;
  const prior = first.synsem, edge = selected.edge;
  const { sign: body, actual: source } = selected.body;
  if (!source || !prior.head.dose) return;
  const local = body.synsem.head.schedule ? scheduledModalBound(prior, body.synsem, context.deps, edge.sourceRange) :
    source.frame.span.end === body.tokens[body.tokens.length - 1].sourceEnd ? body.synsem : undefined;
  const joined = local && unifySynsem(prior, local, context.deps);
  if (!joined || joined.head.dose !== prior.head.dose || !equalStructuredValues(joined.head.schedule, prior.head.schedule) ||
      !equalStructuredValues(joined.valence.site, prior.valence.site) || !joined.valence.instructionActions) return;
  const occurrences = selectedActionOccurrences(joined.valence.instructionActions);
  const owner = prior.head.dose.actionBinding?.administration ?? prior.head.dose.actionBinding?.frame;
  const primary = owner && occurrences.current(owner), current = occurrences.current(source.frame);
  if (!primary || !current || !prior.head.method || !selectedActionOwnsMethod(primary, prior.head.method) ||
      current.args.indexOf(source.amount) < 0 || current.args.indexOf(source.cadence) < 0) return;
  return edge.kind === "coordination" ? { ...joined, valence: { ...joined.valence,
    instructionCoordinations: [...(joined.valence.instructionCoordinations ?? []), { left: primary, right: current,
      coordination: "conjunction", implicit: true, sourceRange: edge.sourceRange }] } } :
    { ...joined, cont: { ...joined.cont, instructionRelations: [...(joined.cont.instructionRelations ?? []), {
      kind: AdviceRelation.Then, implicit: true, sourceRange: edge.sourceRange,
      from: { action: primary, sourceRange: selectedActionOrigin(primary).span },
      to: { action: current, sourceRange: selectedActionOrigin(current).span }
    }] } };
}

export const dependentModalRecurrence = {
  rule: "hpsg.cx.utterance.dependent-modal-recurrence",
  body, accepts, mark, assemble, id,
  localDaughter(context: HpsgClauseContext, left: HpsgSign, right: HpsgSign) {
    const value = left.synsem, frame = value.valence.instructionActions?.[0];
    return left.span.start > 0 && context.clinicalCache.localRepeatHeads?.has(left.span.start) && frame &&
      value.valence.instructionActions?.length === 1 && !value.valence.prn && !value.cont.guard &&
      (measuredModalRepeat(frame) && selectedActionRecurrence(value, right.synsem, context.options) ||
        body(left)?.actual && right.synsem.head.schedule?.countMax && right.synsem.valence.temporal?.constraints?.length === 1);
  },
  nominates(first: HpsgSign, next: HpsgSign, edge: HpsgUtterance["pending"], origin: MarkerSource) {
    return edge ? !!mark(first, edge, next, origin)?.body.actual :
      !!(next.synsem.cont.utterance?.pending && standing(first) && pending(next, origin)?.body.actual);
  },
  receivesMarker(selected: MarkedModal, original: HpsgSign | undefined, edge: Edge, actual: Body) {
    return selected.marker === original && selected.body === actual && accepts(edge) &&
      selected.edge.kind === edge.kind && selected.edge.sourceRange.start === edge.sourceRange.start &&
      selected.edge.sourceRange.end === edge.sourceRange.end;
  },
  placed(context: HpsgClauseContext, selected: MarkedModal, selectedRead: ScalarAdministrationReceivingRead,
      original: MarkedModal, read: ScalarAdministrationReceivingRead, start: number, split: number, end: number) {
    const dose = read.doseRange;
    if (!dose || original.body !== selected.body || original.marker !== selected.marker ||
        selectedRead !== read && (selectedRead.doseRange !== dose || !equalStructuredValues(selectedRead, read)) ||
        !read.bound || !read.directiveClosed || read.guarded || read.incoming || read.outgoing) return false;
    return selected.body.actual && selected.marker.span.start === split && selected.marker.span.end === selected.body.sign.span.start &&
      selected.body.sign.span.end === end && start < split && context.tokens[start].sourceStart <= dose.start &&
      dose.start < dose.end && dose.end <= selected.edge.sourceRange.start;
  }
};

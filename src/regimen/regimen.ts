import type { BoundaryPlan, BoundaryRelation } from "../hpsg/signature";
import type { HpsgSigSegment } from "../hpsg/segmenter";
import type { ParserState } from "../parser-state";
import type { CanonicalSigClause, FhirQuantity } from "../types";

export interface RegimenPhase {
  id: number;
  members: number[];
  /** Cycle agreed by every typed administration member in this phase. */
  repeatCycle?: FhirQuantity;
  repeatCount?: number;
}
export interface PhaseEdge { from: number; to: number; relation: BoundaryRelation }
export interface RegimenGraph {
  /** Per-administration dependencies within a repeating phase. */
  administrationDependencies?: Array<{ from: number; to: number; delayMinutes: number }>;
  phases: RegimenPhase[];
  sequences: PhaseEdge[];
  /** Whole-course interval contributed by a typed recurring cycle sign. */
  repeatCycle?: FhirQuantity;
  /** Explicit finite number of whole-course repetitions. */
  repeatCount?: number;
}
export interface InheritanceEvidence { rule: string; phase: number; sources: number[]; target: number; fields: string[] }

/** The selected utterance already owns phase membership and successor links. */
export function buildRegimenGraph(
  plan: BoundaryPlan, segments: readonly HpsgSigSegment[], _states?: readonly ParserState[]
): RegimenGraph {
  const selected = plan.selectedHpsgSign?.synsem;
  const utterance = selected?.cont.utterance;
  if (!utterance || utterance.pending) {
    const graph: RegimenGraph = { phases: segments.length ? [{ id: 0,
      members: segments.map((_segment, index) => index) }] : [], sequences: [] };
    // The selected whole-course daughter already owns its repeated window.
    const schedule = !utterance ? selected?.head.schedule : undefined;
    if (schedule?.repeatCycle) {
      graph.repeatCycle = schedule.repeatCycle;
      if (schedule.repeatCount !== undefined) graph.repeatCount = schedule.repeatCount;
    }
    return graph;
  }
  const phases: RegimenPhase[] = [];
  for (let index = 0; index < utterance.members.length; index++) {
    const phase = utterance.members[index].phase;
    (phases[phase] ??= { id: phase, members: [] }).members.push(index);
  }
  for (const phase of phases) {
    const schedule = utterance.members[phase.members[0]].synsem.head.schedule;
    const cycle = schedule?.repeatCycle, count = schedule?.repeatCount;
    if (!cycle) continue;
    let agreed = true;
    for (let index = 1; index < phase.members.length; index++) {
      const other = utterance.members[phase.members[index]].synsem.head.schedule;
      const interval = other?.repeatCycle;
      if (!interval || interval.value !== cycle.value || interval.comparator !== cycle.comparator ||
          interval.unit !== cycle.unit || interval.system !== cycle.system || interval.code !== cycle.code ||
          other?.repeatCount !== count) {
        agreed = false;
        break;
      }
    }
    if (agreed) {
      phase.repeatCycle = cycle;
      if (count !== undefined) phase.repeatCount = count;
    }
  }
  const sequences: PhaseEdge[] = [];
  for (const link of utterance.links) {
    if (link.kind !== "sequence" || !link.phaseBoundary) continue;
    const from = utterance.members[link.from].phase, to = utterance.members[link.to].phase;
    sequences.push({ from, to, relation: { from: link.from, to: link.to, kind: "sequence",
      connectorKind: "unknown", rule: "hpsg.phrase.utterance", range: link.sourceRange } });
  }
  const graph: RegimenGraph = { phases, sequences };
  const cycle = phases.length === 1 ? phases[0].repeatCycle : undefined;
  // One actual cycle daughter shared by every coordinated member owns the
  // course header. Equal-valued independent or branch-local cycles do not.
  if (cycle && utterance.links.every(link => link.kind === "coordination" && !link.phaseBoundary) &&
      utterance.members.every(member => !member.choice &&
        member.synsem.head.schedule?.repeatCycle === cycle &&
        member.synsem.head.schedule.repeatCount === phases[0].repeatCount)) {
    graph.repeatCycle = cycle;
    if (phases[0].repeatCount !== undefined) graph.repeatCount = phases[0].repeatCount;
  }
  return graph;
}

/** Whether the authored endpoints identify one exact course duration. */
export function hasExactScheduleDuration(
  schedule: CanonicalSigClause["schedule"]
): schedule is NonNullable<CanonicalSigClause["schedule"]> & { duration: number } {
  return Boolean(schedule && schedule.duration !== undefined &&
    !schedule.durationComparator && !schedule.durationMaxComparator &&
    (!schedule.durationIsRange || schedule.durationMax !== undefined) &&
    (schedule.durationMax === undefined || schedule.durationMax === schedule.duration &&
      (!schedule.durationMaxUnit || schedule.durationMaxUnit === schedule.durationUnit)));
}

/**
 * A date-anchored whole-day or calendar-month duration has one inclusive window.
 * Its exclusive end is also the next phase's start on a selected sequence.
 */
export function anchoredScheduleDurationEnd(
  schedule: CanonicalSigClause['schedule'],
  boundary: "inclusive" | "exclusive" = "inclusive"
): string | undefined {
  if (!hasExactScheduleDuration(schedule) || !schedule.boundsStart) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.boundsStart) || schedule.duration <= 0) {
    return undefined;
  }
  const date = new Date(`${schedule.boundsStart}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return undefined;
  const lastDayOffset = boundary === "inclusive" ? 1 : 0;
  const months = schedule.durationUnit === 'mo' ? schedule.duration :
    schedule.durationUnit === 'a' ? schedule.duration * 12 : undefined;
  if (months !== undefined) {
    if (!Number.isInteger(months)) return undefined;
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    // Clamp the exclusive anniversary before converting it to an inclusive day.
    date.setUTCDate(Math.min(day, lastDay) - lastDayOffset);
  } else {
    const factor = schedule.durationUnit === 'd' ? 1 : schedule.durationUnit === 'wk' ? 7 : undefined;
    if (factor === undefined || !Number.isInteger(schedule.duration * factor)) return undefined;
    date.setUTCDate(date.getUTCDate() + schedule.duration * factor - lastDayOffset);
  }
  return date.toISOString().slice(0, 10);
}


/** Sequence belongs to the typed graph, before FHIR projection. */
export function regimenMemberSequences(graph: RegimenGraph): number[] {
  if (!graph.sequences.length) return [];
  const phaseSequence = graph.phases.map(() => 1);
  for (const edge of graph.sequences) {
    phaseSequence[edge.to] = Math.max(phaseSequence[edge.to], phaseSequence[edge.from] + 1);
  }
  const members: number[] = [];
  for (const phase of graph.phases) {
    for (const member of phase.members) members[member] = phaseSequence[phase.id];
  }
  return members;
}

import type { BoundaryPlan, BoundaryRelation } from "../hpsg/signature";
import type { HpsgSigSegment } from "../hpsg/segmenter";
import type { ParserState } from "../parser-state";
import type { FhirQuantity } from "../types";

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

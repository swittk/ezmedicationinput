import type { ParseOptions } from "../types";
import type { ParserState } from "../parser-state";
import { parseClauseState } from "../parser";
import type { HpsgSigSegment } from "../hpsg/segmenter";
import type { BoundaryPlan, PlannerOptions, StructuralClaim } from "../hpsg/signature";
import { frameActionDefinition } from "../instruction-graph-ownership";
import { hasAdviceArgumentFacts } from "../advice";

const selectedStates = new WeakMap<BoundaryPlan, ParserState>();

/** Transfer the exact state projected from this plan's one selected chart. */
export function takeBoundaryParsedState(
  plan: BoundaryPlan, start: number, end: number, text: string
): ParserState | undefined {
  const state = selectedStates.get(plan);
  if (!state || start !== 0 || end !== state.input.length || text !== state.input) return undefined;
  selectedStates.delete(plan);
  return state;
}

/** A source view of one selected HPSG utterance, with no independent boundary grammar. */
export function planBoundaries(
  input: string, options?: ParseOptions, _experiment: PlannerOptions = {}
): BoundaryPlan {
  const state = parseClauseState(input, options);
  const claims: StructuralClaim[] = [];
  // The selected native Action already owns these argument extents. This
  // source view neither discovers boundaries nor interprets their contents.
  for (const frame of state.selectedHpsgSign?.synsem.valence.instructionActions ?? []) {
    if (!frameActionDefinition(frame, options)?.procedural) continue;
    for (const argument of frame.args) {
      const span = argument.span;
      if (!span || span.start < frame.span.start || span.end > frame.span.end) continue;
      claims.push({ ...span, id: "hpsg.procedural-argument:" + frame.span.start + ":" + span.start + ":" + span.end,
        kind: "procedural-argument", policy: "no-external-split",
        producer: "hpsg.selected.action-argument", resolved: hasAdviceArgumentFacts(argument) });
    }
  }
  const plan: BoundaryPlan = {
    experimental: true,
    selectedHpsgSign: state.selectedHpsgSign,
    segments: input.trim() ? [{ text: input, start: 0, end: input.length }] : [],
    claims,
    decisions: [],
    relations: [],
    metrics: {
      lexicalPasses: 1, dateScans: 1, actionScans: 0, clauseProbes: 1,
      siteCoordinationProbes: 0, probeCacheHits: 0, probedTokens: state.tokens.length,
      candidates: 0, claimedCandidates: 0
    }
  };
  selectedStates.set(plan, state);
  return plan;
}

/** Raw source views; clinical boundaries belong to selected utterance daughters. */
export function parseSigSegments(input: string, options?: ParseOptions): HpsgSigSegment[] {
  return planBoundaries(input, options).segments;
}

export { planBoundaries as createBoundaryPlan };

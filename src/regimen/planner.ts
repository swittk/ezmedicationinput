import type { ParseOptions } from "../types";
import type { ParserState } from "../parser-state";
import { parseClauseState } from "../parser";
import type { HpsgSigSegment } from "../hpsg/segmenter";
import type { BoundaryPlan, PlannerOptions } from "../hpsg/signature";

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

/**
 * A source view of one selected HPSG utterance, with no independent boundary
 * grammar. Orchestration owns the single parse per input: it calls the parser
 * once here, hands that same state on, and does not interpret its frames.
 */
export function planBoundaries(
  input: string, options?: ParseOptions, _experiment: PlannerOptions = {}
): BoundaryPlan {
  const state = parseClauseState(input, options);
  const plan: BoundaryPlan = {
    experimental: true,
    selectedHpsgSign: state.selectedHpsgSign,
    segments: input.trim() ? [{ text: input, start: 0, end: input.length }] : [],
    claims: [],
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

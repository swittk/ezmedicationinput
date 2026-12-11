import { selectedActionOrigin } from "./hpsg/action-binding";
import { AdviceForce, type AdviceFrame, type CanonicalSigClause } from "./types";

function bindAuthoredOccurrence(frame: AdviceFrame, sourceOffset: number): void {
  const origin = selectedActionOrigin(frame);
  frame.authoredOccurrenceId ??= origin.authoredOccurrenceId ??
    (sourceOffset + origin.span.start) + ":" + (sourceOffset + origin.span.end) + ":" + origin.predicate.lemma;
}

/** Give each selected action its authored identity before regimen constructions
 * inherit or rebase it. Identities are scoped to one original course; the same
 * wording at another source range is a different occurrence. */
export function bindAuthoredInstructionOccurrences(clause: CanonicalSigClause, sourceOffset: number): void {
  const actions = clause.instructionGraph?.actions;
  for (const action of actions ?? []) bindAuthoredOccurrence(action, sourceOffset);
  let positions: Map<AdviceFrame, number | undefined> | undefined;
  for (const instruction of clause.additionalInstructions ?? []) {
    for (const frame of instruction.frames ?? []) {
      bindAuthoredOccurrence(frame, sourceOffset);
      if (!actions || actions.length < 2) continue;
      // A projected row is a separate shell of the same authored occurrence.
      // Preserve its ordinal in the selected graph, including repeated words.
      if (!positions) {
        positions = new Map();
        for (const action of actions) {
          const origin = selectedActionOrigin(action);
          positions.set(origin, positions.has(origin) ? undefined : action.sequenceIndex);
        }
      }
      const position = positions.get(selectedActionOrigin(frame));
      if (position !== undefined) frame.sequenceIndex = position;
    }
  }
}

/** A selected cessation or withholding can retain sequence force.
 * Splitting an administration by recipient or event still inherits one
 * authored directive. A separately written directive has its own ID. */
export function authoredWarningOccurrence(action: AdviceFrame): string | undefined {
  return action.force === AdviceForce.Warning || action.predicate.semanticClass === "withhold-administration" ||
    action.predicate.semanticClass === "stop"
    ? action.authoredOccurrenceId : undefined;
}

/** Emission records only the selected authored warning, never its proof graph. */
export function rememberDisplayedWarning(displayed: Set<string>, action: AdviceFrame): void {
  const occurrence = authoredWarningOccurrence(action);
  if (occurrence !== undefined) displayed.add(occurrence);
}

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
  for (const action of clause.instructionGraph?.actions ?? []) bindAuthoredOccurrence(action, sourceOffset);
  for (const instruction of clause.additionalInstructions ?? [])
    for (const frame of instruction.frames ?? []) bindAuthoredOccurrence(frame, sourceOffset);
}

/** Emission records only the selected authored warning, never its proof graph. */
export function rememberDisplayedWarning(displayed: Set<string>, action: AdviceFrame): void {
  if (action.force === AdviceForce.Warning && action.authoredOccurrenceId !== undefined)
    displayed.add(action.authoredOccurrenceId);
}

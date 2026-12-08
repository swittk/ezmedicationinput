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

/** Registered withholding may retain sequence force. Its selected authored
 * occurrence is still the same advisory action across recipient views. */
export function authoredWarningOccurrence(action: AdviceFrame): string | undefined {
  return action.force === AdviceForce.Warning || action.predicate.semanticClass === "withhold-administration"
    ? action.authoredOccurrenceId : undefined;
}

/** Emission records only the selected authored warning, never its proof graph. */
export function rememberDisplayedWarning(displayed: Set<string>, action: AdviceFrame): void {
  const occurrence = authoredWarningOccurrence(action);
  if (occurrence !== undefined) displayed.add(occurrence);
}

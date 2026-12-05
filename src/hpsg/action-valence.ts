import type {
  AdviceArgument, AdviceFrame, MedicationInstructionActionDefinition, TextRange
} from "../types";
import type { HpsgDoseFeature } from "./signature";

export type HpsgAttachmentClass = "administration" | "procedure";
export interface ActionComplementSelection {
  argument: AdviceArgument;
  span?: TextRange;
  attachmentClass: HpsgAttachmentClass;
}

/** Intrinsic lexical head and argument candidates; chart mothers select their scope. */
export interface ActionValenceSelection {
  frame: AdviceFrame;
  definition?: MedicationInstructionActionDefinition;
  /** The selected head can govern adjacent daughters until the next head or clause boundary. */
  governorSpan: TextRange;
  attachmentClass: HpsgAttachmentClass;
  /** A selected temporal reference is an action daughter of this governor, not a dosing head. */
  reference?: { owner: AdviceFrame };
  /** A declared Amount license; only a selected head and its daughter discharge it. */
  dose?: HpsgDoseFeature;
  complements: readonly ActionComplementSelection[];
}

export interface InstructionValenceSelection {
  actions: readonly ActionValenceSelection[];
  opaque: readonly TextRange[];
}

export function actionValenceCovering(
  actions: readonly ActionValenceSelection[], start: number, end: number
): ActionValenceSelection | undefined {
  let selected: ActionValenceSelection | undefined;
  for (const action of actions) {
    const span = action.frame.span;
    if (span.start > start || end > span.end) continue;
    if (!selected || span.end - span.start < selected.frame.span.end - selected.frame.span.start)
      selected = action;
  }
  return selected;
}

import type {
  AdviceArgument, AdviceFrame, MedicationInstructionActionDefinition, TextRange
} from "../types";
import type { HpsgDoseFeature } from "./signature";

export type HpsgAttachmentClass = "administration" | "procedure";
export type ActionDaughterKind = "ordinary" | "nominal" | "schedule" | "phase-onset";

/** A construction selects its complete daughter, including a governed source lead. */
export interface ActionAttachmentInterval {
  span: TextRange;
  attachmentClass: HpsgAttachmentClass;
  kinds?: readonly ActionDaughterKind[];
  /** A complete daughter may include its governor; its right boundary stays exact. */
  required?: TextRange;
  match?: "inside" | "complete" | "covers" | "head";
}

export interface ActionComplementSelection {
  argument: AdviceArgument;
  span?: TextRange;
  attachmentClass: HpsgAttachmentClass;
}

/** One head and its selected valence. Consumers do not reopen lexical alternatives. */
export interface ActionValenceSelection {
  frame: AdviceFrame;
  definition?: MedicationInstructionActionDefinition;
  /** The selected head can govern adjacent daughters until the next head or clause boundary. */
  governorSpan: TextRange;
  attachmentClass: HpsgAttachmentClass;
  /** A selected temporal reference is an action daughter of this governor, not a dosing head. */
  reference?: { owner: AdviceFrame };
  /** An unquantified repeated generic head refines this selected administration. */
  refinesAdministration?: AdviceFrame;
  /** A declared Amount license; only a selected head and its daughter discharge it. */
  dose?: HpsgDoseFeature;
  complements: readonly ActionComplementSelection[];
  intervals: readonly ActionAttachmentInterval[];
}

export interface InstructionValenceSelection {
  actions: readonly ActionValenceSelection[];
  opaque: readonly TextRange[];
  detached: readonly ActionAttachmentInterval[];
  /** Complete schedule daughters can explicitly license a following phase onset. */
  admittedScheduleStarts: ReadonlySet<number>;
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

function matchesDaughter(
  interval: ActionAttachmentInterval, start: number, end: number, kind: ActionDaughterKind
): boolean {
  if (interval.kinds && interval.kinds.indexOf(kind) < 0) return false;
  const span = interval.span;
  if (span.start > start || end > span.end) return false;
  if (interval.match === "head") return start === span.start;
  if (interval.match === "covers") return !interval.required ||
    start <= interval.required.start && interval.required.end <= end;
  if (interval.match !== "complete") return true;
  return end === span.end && (!interval.required ||
    start <= interval.required.start && interval.required.end <= end);
}

/** Pure source/feature compatibility against selected construction output. */
export function selectedValenceAttachment(
  selection: InstructionValenceSelection, start: number, end: number, kind: ActionDaughterKind
): HpsgAttachmentClass {
  for (const opaque of selection.opaque) {
    if (opaque.start <= start && end <= opaque.end &&
        !(kind === "phase-onset" && selection.admittedScheduleStarts.has(opaque.start))) return "procedure";
  }
  for (const interval of selection.detached)
    if (matchesDaughter(interval, start, end, kind)) return interval.attachmentClass;
  const action = actionValenceCovering(selection.actions, start, end);
  if (!action) return "administration";
  for (const interval of action.intervals)
    if (matchesDaughter(interval, start, end, kind)) return interval.attachmentClass;
  return action.attachmentClass;
}

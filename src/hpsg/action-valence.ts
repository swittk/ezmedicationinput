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
  attachmentClass: HpsgAttachmentClass;
  /** A declared Amount license; only a selected head and its daughter discharge it. */
  dose?: HpsgDoseFeature;
  /** Exact intrinsic Duration argument of this procedural head. */
  localDuration?: AdviceArgument;
  complements: readonly ActionComplementSelection[];
}

export interface InstructionValenceSelection {
  actions: readonly ActionValenceSelection[];
  opaque: readonly TextRange[];
}

/** Each subtree bounds a contiguous run of declared readings. Searching
 * left first keeps the earliest tied reading even for crossing spans. */
class ActionRange {
  readonly start: number;
  readonly end: number;
  private readonly left?: ActionRange;
  private readonly right?: ActionRange;
  constructor(frames: readonly AdviceFrame[], private readonly lo: number, hi: number) {
    if (hi === lo + 1) {
      this.start = frames[lo].span.start;
      this.end = frames[lo].span.end;
    } else {
      const mid = lo + Math.floor((hi - lo) / 2);
      this.left = new ActionRange(frames, lo, mid);
      this.right = new ActionRange(frames, mid, hi);
      this.start = Math.min(this.left.start, this.right.start);
      this.end = Math.max(this.left.end, this.right.end);
    }
  }

  collect<T>(rows: readonly T[], start: number, end: number, result: T[]): void {
    if (start < this.start || end > this.end) return;
    if (this.left && this.right) {
      this.left.collect(rows, start, end, result);
      this.right.collect(rows, start, end, result);
    } else result.push(rows[this.lo]);
  }
}

const EMPTY: readonly number[] = [];

/** Frames and their valences have the same declaration ordinals.
 * A source query selects the requested rows without rebuilding frames. */
export class ActionPositions {
  private readonly starts = new Map<number, number[]>();
  private readonly range?: ActionRange;

  constructor(frames: readonly AdviceFrame[]) {
    for (let i = 0; i < frames.length; i++) {
      const start = frames[i].span.start, positions = this.starts.get(start);
      if (positions) positions.push(i);
      else this.starts.set(start, [i]);
    }
    if (frames.length) this.range = new ActionRange(frames, 0, frames.length);
  }

  at(start: number): readonly number[] {
    return this.starts.get(start) ?? EMPTY;
  }

  covering<T>(rows: readonly T[], start: number, end: number): T[] {
    const result: T[] = [];
    this.range?.collect(rows, start, end, result);
    return result;
  }
}

export function mostSpecificAction(actions: readonly ActionValenceSelection[]): ActionValenceSelection | undefined {
  let selected: ActionValenceSelection | undefined;
  for (const action of actions) {
    const span = action.frame.span;
    if (!selected || span.end - span.start < selected.frame.span.end - selected.frame.span.start)
      selected = action;
  }
  return selected;
}

import type { HpsgUnificationContext } from "./unification-contracts";
import type { AdviceFrame, FhirCoding, TextRange } from "../types";
import type { HpsgInstructionFeature, HpsgInstructionRelationMarker } from "./signature";
import { JoinedVector, foldPhaseRow, phasePrefixes } from "./source-history";

export const AUTHORED_QUALIFIED_MATERIAL_RULE = "hpsg.lex.instruction.authoredQualifiedMaterial";

/** Source-only wording whose registered material qualifier could not close.
 * The unresolved local nominal does not contribute an Action or schedule. */
export function authoredQualifiedMaterialSpan(row: HpsgInstructionFeature): TextRange | undefined {
  if (row.attachment !== "administration" || row.frames?.length ||
      row.evidence?.length !== 1 || row.evidence[0].rule !== AUTHORED_QUALIFIED_MATERIAL_RULE) return;
  return instructionOccurrenceSpan(row);
}

// A provisional opaque lexical reading cannot outrank a coextensive typed
// warning. The selecting lexical frontier records its sole original row
// and exact selected boundary for the registered adjunct equation.
const soleOpaqueBoundaries = new WeakMap<HpsgUnificationContext, WeakMap<HpsgInstructionRelationMarker, HpsgInstructionFeature>>();
export function recordSoleOpaqueBoundary(context: HpsgUnificationContext, marker: HpsgInstructionRelationMarker,
  row: HpsgInstructionFeature): void {
  let byMarker = soleOpaqueBoundaries.get(context);
  if (!byMarker) soleOpaqueBoundaries.set(context, byMarker = new WeakMap());
  byMarker.set(marker, row);
}
export function ownsSoleOpaqueBoundary(context: HpsgUnificationContext, marker: HpsgInstructionRelationMarker,
  row: HpsgInstructionFeature): boolean {
  return soleOpaqueBoundaries.get(context)?.get(marker) === row;
}

/** A positive lexical span is the sole disjointness witness when
 * either instruction has no selected frames. */
export function instructionOccurrenceSpan(row: HpsgInstructionFeature): TextRange | undefined {
  const evidence = row.evidence;
  if (evidence?.length !== 1 || evidence[0].lexicalCategory !== "instruction" ||
      evidence[0].spans.length !== 1) return undefined;
  const span = evidence[0].spans[0];
  return span.start < span.end ? span : undefined;
}

/** Keep separately selected occurrences across framed and provisional instruction rows. */
export function sameInstructionSourceOccurrence(
  left: HpsgInstructionFeature,
  right: HpsgInstructionFeature
): boolean {
  const leftFrames = left.frames;
  const rightFrames = right.frames;
  if (!leftFrames?.length || !rightFrames?.length) {
    // Event rows can reach this merge before their owner supplies a
    // frame. Separate instruction daughters still have exact source
    // witnesses. Overlapping or unlocated views may be one occurrence.
    const x = instructionOccurrenceSpan(left), y = instructionOccurrenceSpan(right);
    return !x || !y || (x.end > y.start && y.end > x.start);
  }
  return leftFrames.length === rightFrames.length && leftFrames.every((frame, index) =>
    frame.span.start === rightFrames[index].span.start &&
    frame.span.end === rightFrames[index].span.end
  );
}

// A positive frame span separates every occurrence/refinement predicate in
// mergeInstructions. Preserve the actual row order and the full extent of
// each row, including several nested or differently ordered frames.
const orderedRowSpans = new WeakMap<object, TextRange | false>();
const joinedRowSources = new WeakMap<HpsgInstructionFeature[], JoinedVector<HpsgInstructionFeature>>();

function appendRowSpan(prior: TextRange | false | undefined, row: HpsgInstructionFeature): TextRange | false {
  if (prior === false || !row.frames?.length) return false;
  let start = Infinity, end = -Infinity;
  for (const frame of row.frames) {
    const span = frame.span;
    if (!(span.start < span.end) || prior && span.start < prior.end) return false;
    if (span.start < start) start = span.start;
    if (span.end > end) end = span.end;
  }
  return { start: prior ? prior.start : start, end };
}

/** With no consumed rows, two disjoint framed sources have no duplicate,
 * refinement or provisional Object-tail interaction. Fold immutable input
 * rows once and transport the original records across their source boundary. */
export function joinDisjointInstructionSources(
  left: HpsgInstructionFeature[], right: HpsgInstructionFeature[]
): HpsgInstructionFeature[] | undefined {
  const first = foldPhaseRow(left, orderedRowSpans, appendRowSpan, (left, right) => left === false || right === false || left.end > right.start
    ? false : { start: left.start, end: right.end });
  if (!first) return;
  const second = foldPhaseRow(right, orderedRowSpans, appendRowSpan, (left, right) => left === false || right === false || left.end > right.start
    ? false : { start: left.start, end: right.end });
  if (!second || first.end > second.start) return;
  const rows = left.concat(right);
  orderedRowSpans.set(rows, { start: first.start, end: second.end });
  phasePrefixes.set(rows, left);
  joinedRowSources.set(rows, new JoinedVector(left, right));
  return rows;
}

/** The constructor retained every original positive-framed row from this
 * exact pair. A later unchanged-row consumer need not search them again. */
export function instructionRowsFromSources(
  rows: HpsgInstructionFeature[],
  left: HpsgInstructionFeature[] | undefined,
  right: HpsgInstructionFeature[] | undefined
): boolean {
  const source = joinedRowSources.get(rows);
  return !!source && source.left === left && source.right === right;
}

interface InstructionOccurrence {
  group: InstructionOccurrenceGroup;
  range?: TextRange;
  framed: boolean;
  frameKey?: object;
  position: number;
  retained: number;
}

/** Fixed source positions allow live retained membership to change at one
 * leaf. A prefix maximum answers strict interval intersection. */
class InstructionOccurrenceGroup {
  private readonly located: InstructionOccurrence[] = [];
  private readonly frames = new Map<object, number>();
  private size = 1;
  private ends: number[] = [];
  private unframedEnds: number[] = [];
  private count = 0;
  private unframed = 0;
  private unlocated = 0;
  private unframedUnlocated = 0;

  include(value: InstructionOccurrence): void {
    if (value.range) this.located.push(value);
  }

  prepare(): void {
    this.located.sort((a, b) => a.range!.start - b.range!.start);
    while (this.size < this.located.length) this.size *= 2;
    this.ends = new Array<number>(this.size * 2).fill(-Infinity);
    this.unframedEnds = new Array<number>(this.size * 2).fill(-Infinity);
    for (let i = 0; i < this.located.length; i++) this.located[i].position = i;
  }

  change(value: InstructionOccurrence, delta: 1 | -1): void {
    value.retained += delta;
    this.count += delta;
    if (!value.framed) this.unframed += delta;
    if (value.frameKey) {
      const count = (this.frames.get(value.frameKey) ?? 0) + delta;
      if (count) this.frames.set(value.frameKey, count);
      else this.frames.delete(value.frameKey);
    }
    if (!value.range) {
      this.unlocated += delta;
      if (!value.framed) this.unframedUnlocated += delta;
      return;
    }
    let index = this.size + value.position;
    this.ends[index] = value.retained ? value.range.end : -Infinity;
    this.unframedEnds[index] = value.retained && !value.framed ? value.range.end : -Infinity;
    for (index = Math.floor(index / 2); index > 0; index = Math.floor(index / 2)) {
      this.ends[index] = Math.max(this.ends[index * 2], this.ends[index * 2 + 1]);
      this.unframedEnds[index] = Math.max(this.unframedEnds[index * 2], this.unframedEnds[index * 2 + 1]);
    }
  }

  private intersects(range: TextRange, ends: readonly number[]): boolean {
    let lo = 0, hi = this.located.length;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (this.located[mid].range!.start < range.end) lo = mid + 1;
      else hi = mid;
    }
    let left = this.size, right = this.size + lo;
    while (left < right) {
      if (left % 2) {
        if (ends[left] > range.start) return true;
        left++;
      }
      if (right % 2) {
        right--;
        if (ends[right] > range.start) return true;
      }
      left = Math.floor(left / 2);
      right = Math.floor(right / 2);
    }
    return false;
  }

  has(value: InstructionOccurrence): boolean {
    if (value.framed) {
      if (value.frameKey && this.frames.has(value.frameKey)) return true;
      return value.range ? this.unframedUnlocated > 0 ||
        this.intersects(value.range, this.unframedEnds) : this.unframed > 0;
    }
    return value.range ? this.unlocated > 0 ||
      this.intersects(value.range, this.ends) : this.count > 0;
  }
}

interface InstructionHeader {
  fields?: Map<string | undefined, InstructionHeader>;
  group?: InstructionOccurrenceGroup;
}
interface FrameSpanNode {
  following?: Map<number, FrameSpanNode>;
}

/** Duplicate queries observe exactly the currently retained rows. Source
 * overlap stays a predicate over those rows, including unlocated witnesses. */
export class InstructionOccurrenceIndex {
  private readonly rows = new Map<HpsgInstructionFeature, InstructionOccurrence>();
  private readonly frameRoot: FrameSpanNode = {};
  private readonly frameKeys = new WeakMap<readonly AdviceFrame[], object | false>();

  constructor(left: readonly HpsgInstructionFeature[] | undefined,
    right: readonly HpsgInstructionFeature[] | undefined, retained: readonly HpsgInstructionFeature[]) {
    const groups: InstructionOccurrenceGroup[] = [];
    const headers: InstructionHeader = {};
    for (const source of [left, right]) for (const row of source ?? []) {
      if (this.rows.has(row)) continue;
      const coding = row.coding, code = coding?.code;
      const system = code ? coding!.system ?? "http://snomed.info/sct" : undefined;
      const version = code ? (coding as FhirCoding & { version?: string }).version : undefined;
      let header = headers;
      for (const field of [row.text, code, system, version]) {
        let next = header.fields?.get(field);
        if (!next) {
          next = {};
          (header.fields ??= new Map()).set(field, next);
        }
        header = next;
      }
      let group = header.group;
      if (!group) {
        header.group = group = new InstructionOccurrenceGroup();
        groups.push(group);
      }
      const framed = Boolean(row.frames?.length);
      const value: InstructionOccurrence = {
        group, range: instructionOccurrenceSpan(row), framed,
        frameKey: framed ? this.frameKey(row.frames!) : undefined, position: -1, retained: 0
      };
      this.rows.set(row, value);
      group.include(value);
    }
    for (const group of groups) group.prepare();
    for (const row of retained) this.add(row);
  }

  private frameKey(frames: readonly AdviceFrame[]): object | undefined {
    const known = this.frameKeys.get(frames);
    if (known !== undefined) return known || undefined;
    let node = this.frameRoot;
    for (const frame of frames) for (const endpoint of [frame.span.start, frame.span.end]) {
      // Strict span equality never equates a NaN coordinate.
      if (endpoint !== endpoint) {
        this.frameKeys.set(frames, false);
        return undefined;
      }
      let next = node.following?.get(endpoint);
      if (!next) {
        next = {};
        (node.following ??= new Map()).set(endpoint, next);
      }
      node = next;
    }
    this.frameKeys.set(frames, node);
    return node;
  }

  add(row: HpsgInstructionFeature): void {
    const value = this.rows.get(row)!;
    value.group.change(value, 1);
  }

  remove(row: HpsgInstructionFeature): void {
    const value = this.rows.get(row)!;
    value.group.change(value, -1);
  }

  has(row: HpsgInstructionFeature): boolean {
    const value = this.rows.get(row)!;
    return value.group.has(value);
  }
}

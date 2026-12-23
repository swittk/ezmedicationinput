import type { HpsgUtterance, HpsgUtteranceMember, HpsgUtteranceLink } from "./utterance-model";
import type { HpsgSign, HpsgSynsem } from "./signature";
import type { IndependentActionSource, NativePayloadSource, NativeUnificationSource, NativeProcedureSequenceSource } from "./unification-contracts";

// Keep source order on the same binary support as the proof. Reading
// a root must not force the arrays of every intermediate prefix.
export type SourceToken = HpsgSign["tokens"][number];
export type SourceVector<T> = T[] | JoinedVector<T>;
export class JoinedVector<T> {
  values?: T[];
  length: number;
  readonly first: T | undefined;
  readonly last: T | undefined;

  constructor(readonly left: PhaseList<T>, readonly right: PhaseList<T>) {
    this.length = left.length + right.length;
    this.first = sourceFirst(left.length ? left : right);
    this.last = sourceLast(right.length ? right : left);
  }
}

/** Actual immutable endpoints are inherited once per join. Repeated boundary
 * observations never revisit a growing prefix or force its interior. */
export function sourceFirst<T>(source: PhaseList<T>): T | undefined {
  return source instanceof JoinedVector ? source.first : source[0];
}

export function sourceLast<T>(source: PhaseList<T>): T | undefined {
  return source instanceof JoinedVector ? source.last : source[source.length - 1];
}

export function materialize<T>(source: SourceVector<T>): T[];
export function materialize<T>(source: PhaseList<T>): readonly T[];
export function materialize<T>(source: PhaseList<T>): readonly T[] {
  if (!(source instanceof JoinedVector)) return source;
  if (source.values) return source.values;
  const values = new Array<T>(source.length);
  const stack: PhaseList<T>[] = [source];
  let at = 0;
  while (stack.length) {
    const node = stack.pop()!;
    if (node instanceof JoinedVector && !node.values) {
      stack.push(node.right, node.left);
      continue;
    }
    for (const item of node instanceof JoinedVector ? node.values! : node) values[at++] = item;
  }
  return source.values = values;
}

// The actual member and link vectors are independent of the observer.
// Only the originating deduction scope can reuse cadence closure.
interface SequenceExtension {
  scope: object;
  members: JoinedVector<HpsgUtteranceMember>;
  links: JoinedVector<HpsgUtteranceLink>;
  donor: HpsgUtteranceMember;
  target: HpsgUtteranceMember;
}

export const phaseSequences = new WeakMap<HpsgUtterance, SequenceExtension>();
export type PhaseList<T> = JoinedVector<T> | readonly T[];

/** Read actual retained items without forcing a vector or any of its prefixes. */
export class SourceCursor<T> {
  private readonly pending: PhaseList<T>[];
  private leaf?: readonly T[];
  private index = 0;

  constructor(source: PhaseList<T>) { this.pending = [source]; }

  next(): T | undefined {
    for (;;) {
      if (this.leaf && this.index < this.leaf.length) return this.leaf[this.index++];
      const node = this.pending.pop();
      if (!node) return;
      if (node instanceof JoinedVector && !node.values) {
        this.pending.push(node.right, node.left);
        this.leaf = undefined;
      } else {
        this.leaf = node instanceof JoinedVector ? node.values! : node;
        this.index = 0;
      }
    }
  }
}

// Phase vectors append one member or edge. Their materialized arrays
// can share the same immutable prefix even when a local adjunct changes
// the last item. Never infer this relationship from a digest or length.
export const phasePrefixes = new WeakMap<readonly unknown[], PhaseList<unknown>>();

// Consumers that publish a dense result can preserve both immutable
// daughters without retaining the dense arrays of every growing prefix.
const joinedPhaseColumns = new WeakMap<readonly unknown[], JoinedVector<unknown>>();

export function recordPhaseAppend<T>(result: readonly T[], left: readonly T[], right: readonly T[]): void {
  joinedPhaseColumns.set(result, new JoinedVector(
    joinedPhaseColumns.get(left) as JoinedVector<T> | undefined ?? left,
    joinedPhaseColumns.get(right) as JoinedVector<T> | undefined ?? right));
}

export function phaseArray<T>(source: JoinedVector<T>): T[] {
  if (source.values) return source.values;
  const items = materialize(source);
  phasePrefixes.set(items, source.left);
  return items;
}

// Retain each actual immutable branch once per observational namespace.
// append and compose implement the same ordered fold. Empty branches are
// identities; false retains the original absorbing necessary-predicate result.
export function foldPhaseRow<T, R extends object | number | false>(
  input: PhaseList<T>, rows: WeakMap<object, R>, append: (row: R | undefined, item: T) => R,
  compose: (left: R, right: R) => R
): R | undefined {
  if (!input.length) return;
  const work: PhaseList<T>[] = [input];
  while (work.length) {
    const source = work[work.length - 1];
    let row = rows.get(source) ??
      (source instanceof JoinedVector && source.values ? rows.get(source.values) : undefined);
    if (row === undefined && !(source instanceof JoinedVector)) {
      const joined = joinedPhaseColumns.get(source) as JoinedVector<T> | undefined;
      if (joined) {
        row = rows.get(joined);
        if (row === undefined) {
          work.push(joined);
          continue;
        }
      }
    }
    if (row === undefined && source instanceof JoinedVector && source.values) {
      // A published coverage may be a union, not raw child concatenation.
      work.push(source.values);
      continue;
    }
    if (row === undefined && source instanceof JoinedVector) {
      const left = rows.get(source.left) ??
        (source.left instanceof JoinedVector && source.left.values ? rows.get(source.left.values) : undefined);
      if (source.left.length && left === undefined) {
        work.push(source.left);
        continue;
      }
      if (left === false) row = left;
      else {
        const right = rows.get(source.right) ??
          (source.right instanceof JoinedVector && source.right.values ? rows.get(source.right.values) : undefined);
        if (source.right.length && right === undefined) {
          work.push(source.right);
          continue;
        }
        row = left === undefined ? right : right === undefined ? left : compose(left, right);
      }
    } else if (row === undefined) {
      const list = source as readonly T[];
      const prefix = phasePrefixes.get(list) as PhaseList<T> | undefined;
      let index = 0;
      if (prefix?.length) {
        row = rows.get(prefix) ?? (prefix instanceof JoinedVector && prefix.values ? rows.get(prefix.values) : undefined);
        if (row === undefined) {
          // This is the certified actual prefix. Its published values may
          // differ from raw children, so resolve it on the same work stack.
          work.push(prefix);
          continue;
        }
        index = prefix.length;
      }
      for (; row !== false && index < list.length; index++) row = append(row, list[index]);
    }
    if (row !== undefined) {
      rows.set(source, row);
      if (source instanceof JoinedVector && source.values) rows.set(source.values, row);
    }
    work.pop();
  }
  return rows.get(input);
}

export function isStrictlyAscending(indices: readonly number[]): boolean {
  let previous = -1;
  for (let index = 0; index < indices.length; index++) {
    const value = indices[index];
    // Consumable positions are nonnegative integers in canonical Set order.
    if (!Number.isSafeInteger(value) || value <= previous || Object.is(value, -0)) return false;
    previous = value;
  }
  return true;
}

type Coverage = number[] | JoinedCoverage;
const orderedIndices = new WeakMap<readonly number[], boolean>();
export function recordAscendingCoverage(source: readonly number[]): void { orderedIndices.set(source, true); }
export function ascendingCoverage(source: readonly number[] | JoinedCoverage): boolean {
  if (source instanceof JoinedCoverage) return source.ascending;
  let known = orderedIndices.get(source);
  if (known === undefined) orderedIndices.set(source, known = isStrictlyAscending(source));
  return known;
}

export class JoinedCoverage extends JoinedVector<number> {
  readonly disjoint: boolean;
  readonly ascending: boolean;
  declare readonly first: number;
  declare readonly last: number;

  constructor(left: Coverage, right: Coverage) {
    super(left, right);
    const first = Array.isArray(right) ? right[0] : right.first;
    const last = Array.isArray(left) ? left[left.length - 1] : left.last;
    this.disjoint = ascendingCoverage(left) && ascendingCoverage(right) && (!left.length || !right.length || last < first);
    if (this.disjoint) {
      this.ascending = true;
      this.first = left.length ? Array.isArray(left) ? left[0] : left.first : first;
      this.last = right.length ? Array.isArray(right) ? right[right.length - 1] : right.last : last;
    } else {
      const consumed = new Set(materialize(left));
      for (const index of materialize(right)) consumed.add(index);
      this.values = Array.from(consumed);
      this.length = this.values.length;
      this.ascending = isStrictlyAscending(this.values);
      this.first = this.values[0];
      this.last = this.values[this.length - 1];
    }
  }
}

// Competing connectors with the same immutable operands share the
// result. Token identity and consumed coverage vary independently.
function sourcePairs<T extends object, U>(join: (left: T, right: T) => U) {
  const pairs = new WeakMap<T, WeakMap<T, U>>();
  return (left: T, right: T) => {
    let row = pairs.get(left);
    if (!row) pairs.set(left, row = new WeakMap());
    let result = row.get(right);
    if (!result) row.set(right, result = join(left, right));
    return result;
  };
}
// An eager original mother must not force a deferred native proof with
// the same daughters. Share its arrays across semantic selections only.
export const originalTokens = sourcePairs<SourceToken[], SourceToken[]>((left, right) => left.concat(right));
export const originalOrderedCoverage = sourcePairs<number[], number[]>((left, right) => {
  const indices = left.concat(right);
  recordAscendingCoverage(indices);
  return indices;
});
export const joinedTokens = sourcePairs<SourceVector<SourceToken>, JoinedVector<SourceToken>>(
  (left, right) => new JoinedVector(left, right));
export const joinedCoverage = sourcePairs<Coverage, JoinedCoverage>((left, right) => new JoinedCoverage(left, right));
export const motherSources = new WeakMap<object, {
  tokens: JoinedVector<SourceToken>; coverage: JoinedCoverage;
  /** The one actual native source whose requested Sign this record owns. */
  nativePayload?: NativeUnificationSource;
}>();

/** Materializing one native source must not create a second table witness.
 * Ordinary/native leaf Signs retain their identity. The already-existing
 * source record binds a constructed payload to its one eventual actual Sign. */
export function nativeSourceIdentity(value: HpsgSign | NativeUnificationSource): HpsgSign | NativeUnificationSource;
export function nativeSourceIdentity(value: Pick<HpsgSign, "synsem"> | NativePayloadSource): object;
export function nativeSourceIdentity(value: Pick<HpsgSign, "synsem"> | NativePayloadSource): object {
  const sign = "synsem" in value ? value : value.nativeSign;
  return sign ? motherSources.get(sign)?.nativePayload ?? sign : value;
}


/** Read the original semantic record or its explicitly typed retained source.
 * No daughter, Synsem or vector is constructed by this observation. */
export function nativeSourceMeaning(value: HpsgSign | HpsgSynsem | NativeUnificationSource):
  HpsgSynsem | IndependentActionSource | NativeProcedureSequenceSource {
  if ("synsem" in value) return value.synsem;
  if (!("producing" in value)) return value;
  if (value.nativeSign) return value.nativeSign.synsem;
  // Bound procedure sources also have Action columns; their actual semantic
  // record is authoritative before any independent-Action shape observation.
  if ("semantic" in value) return value.semantic;
  return value;
}

// Ordinary leaf signs already store both arrays. For an utterance
// mother, neither a count nor an exact interval needs a flat copy.
export function consumedCount(sign: HpsgSign): number {
  if (sign.type === "utterance-phrase" || sign.type === "utterance-coordination-tail") {
    const source = motherSources.get(sign);
    if (source) return source.coverage.length;
  }
  return sign.consumedTokenIndices.length;
}

// Ascending index vectors contain distinct token ordinals. The two
// endpoints and cardinality therefore prove there are no holes.
export function coversInterval(indices: readonly number[], start: number, end: number): boolean {
  if (indices.length !== end - start) return false;
  if (indices.length <= 1) return !indices.length || indices[0] === start;
  return indices[0] === start && indices[indices.length - 1] === end - 1 && ascendingCoverage(indices);
}

export function completeCoverage(sign: HpsgSign | NativeUnificationSource): boolean {
  const coverage = "producing" in sign ? sign.coverage :
    motherSources.get(sign)?.coverage ?? sign.consumedTokenIndices;
  if (coverage instanceof JoinedCoverage) return coverage.ascending && coverage.first === sign.span.start &&
    coverage.last + 1 === sign.span.end && coverage.length === sign.span.end - sign.span.start;
  return coversInterval(coverage, sign.span.start, sign.span.end);
}

// A plan has one lexical inventory. Certify actual token identity
// against it once per immutable vector. The offset of a complete
// nonempty sequence is intrinsic, independent of parent bracketing.
export function canonicalSource(tokens: readonly SourceToken[]) {
  const starts = new WeakMap<PhaseList<SourceToken>, number>();
  function startOf(source: PhaseList<SourceToken>): number {
    const prior = starts.get(source);
    if (prior !== undefined) return prior;
    const stack = [source];
    while (stack.length) {
      const node = stack[stack.length - 1];
      let start: number;
      if (!(node instanceof JoinedVector)) {
        start = node.length ? node[0].index : 0;
        for (let i = 0; i < node.length; i++) {
          if (node[i].index !== start + i || tokens[start + i] !== node[i]) { start = -1; break; }
        }
      } else {
        const left = starts.get(node.left);
        if (left === undefined) { stack.push(node.left); continue; }
        const right = starts.get(node.right);
        if (right === undefined) { stack.push(node.right); continue; }
        start = !node.left.length ? right :
          !node.right.length || right === left + node.left.length ? left : -1;
      }
      starts.set(node, start);
      stack.pop();
    }
    return starts.get(source)!;
  }
  return (sign: HpsgSign | NativeUnificationSource) => {
    const source = "producing" in sign ? sign.tokens : motherSources.get(sign)?.tokens ?? sign.tokens;
    return source.length > 0 && source.length === sign.span.end - sign.span.start &&
      startOf(source) === sign.span.start && completeCoverage(sign);
  };
}

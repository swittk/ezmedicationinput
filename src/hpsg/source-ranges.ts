import type { LexToken } from "../lexer/token-types";
import type { TextRange } from "../types";
import { conditionInputCoverage, type HpsgConditionInput } from "./condition-input";
import { SourceCursor } from "./source-history";

// Source positions are not token ordinals. Both lexical and phrase
// selection require the first exact occurrence, including on a miss.
const sourcePositions = new WeakMap<readonly LexToken[], {
  starts: Map<number, number>; ends: Map<number, number>; next: number
}>();

export function exactSourceTokenIndex(tokens: readonly LexToken[], side: "starts" | "ends", offset: number): number {
  let positions = sourcePositions.get(tokens);
  if (!positions) sourcePositions.set(tokens, positions = { starts: new Map(), ends: new Map(), next: 0 });
  const { starts, ends } = positions;
  const prior = positions[side].get(offset);
  if (prior !== undefined) return prior;
  while (positions.next < tokens.length) {
    const index = positions.next++, token = tokens[index];
    if (!starts.has(token.sourceStart)) starts.set(token.sourceStart, index);
    if (!ends.has(token.sourceEnd)) ends.set(token.sourceEnd, index);
    if ((side === "starts" ? token.sourceStart : token.sourceEnd) === offset) return index;
  }
  return -1;
}

/** Priority search tree on authored ranges. Each node keeps the farthest
 * end, removed from both subtrees. A query descends at most one split path
 * for its start, plus the ranges reported. Equal or crossing ranges keep
 * their own source ordinals. */
export function containingRanges(ranges: readonly TextRange[]) {
  const order = ranges.map(({ start, end }, index) => ({ start, end, index }))
    .sort((a, b) => a.start - b.start);
  interface Node {
    first: number;
    owner: typeof order[number];
    left?: Node;
    right?: Node;
  }
  const used = new Set<number>();
  function build(lo: number, hi: number): Node | undefined {
    let winner = -1;
    for (let i = lo; i < hi; i++) {
      if (!used.has(i) && (winner < 0 || order[i].end > order[winner].end)) winner = i;
    }
    if (winner < 0) return;
    used.add(winner);
    const node: Node = { first: order[lo].start, owner: order[winner] };
    if (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2);
      node.left = build(lo, mid);
      node.right = build(mid, hi);
    }
    return node;
  }
  const root = build(0, order.length);
  return (start: number, end: number, emit?: (index: number) => void): boolean => {
    function visit(node?: Node): boolean {
      if (!node || node.first > start || node.owner.end < end) return false;
      const matches = node.owner.start <= start;
      if (matches) {
        if (!emit) return true;
        emit(node.owner.index);
      }
      const left = visit(node.left);
      if (left && !emit) return true;
      return visit(node.right) || left || matches;
    }
    return visit(root);
  };
}


/** Selection is a relation between authored tokens and a source extent.
 * Exact endpoint maps prove both boundaries. A suffix minimum over the
 * unconsumed tokens rejects any omitted token contained by the extent.
 * Build once per operation and answer each later extent in logarithmic work. */
export function selectedSourceTokens(daughters: readonly HpsgConditionInput[]) {
  const first = new Map<number, number>(), last = new Map<number, number>();
  const missing: TextRange[] = [];
  for (const daughter of daughters) {
    const consumed = new Set<number>(), coverage = new SourceCursor(conditionInputCoverage(daughter));
    for (let index = coverage.next(); index !== undefined; index = coverage.next()) consumed.add(index);
    const tokens = new SourceCursor(daughter.tokens);
    for (let token = tokens.next(); token !== undefined; token = tokens.next()) {
      const start = token.sourceStart, end = token.sourceEnd;
      const priorEnd = first.get(start), priorStart = last.get(end);
      if (priorEnd === undefined || end < priorEnd) first.set(start, end);
      if (priorStart === undefined || start > priorStart) last.set(end, start);
      if (!consumed.has(token.index)) missing.push({ start, end });
    }
  }
  missing.sort((a, b) => a.start - b.start);
  for (let i = missing.length - 2; i >= 0; i--)
    missing[i].end = Math.min(missing[i].end, missing[i + 1].end);
  return ({ start, end }: TextRange): boolean => {
    const begins = first.get(start), ends = last.get(end);
    if (begins === undefined || begins > end || ends === undefined || ends < start) return false;
    let low = 0, high = missing.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (missing[middle].start < start) low = middle + 1;
      else high = middle;
    }
    return low === missing.length || missing[low].end > end;
  };
}

export function tokenSpanForSource(
  context: { readonly tokens: readonly { sourceStart: number; sourceEnd: number }[]; readonly limit: number }, source: TextRange
): { start: number; end: number } | undefined {
  let low = 0, high = context.limit;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (context.tokens[middle].sourceStart < source.start) low = middle + 1;
    else high = middle;
  }
  const start = low;
  if (context.tokens[start]?.sourceStart !== source.start) return undefined;
  high = context.limit;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (context.tokens[middle].sourceEnd < source.end) low = middle + 1;
    else high = middle;
  }
  return context.tokens[low]?.sourceEnd === source.end ? { start, end: low + 1 } : undefined;
}

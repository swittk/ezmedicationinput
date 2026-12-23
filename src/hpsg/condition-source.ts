import { hasAdviceArgumentFacts } from "../advice";
import { selectedActionOrigin } from "../action-origin";
import { AdviceArgumentRole, type CanonicalInstructionCondition, type AdviceArgument, type AdviceFrame, type TextRange } from "../types";
import { dottedDoseUnitAt } from "./quantity-lexicon";
import type { HpsgSign, HpsgSynsem } from "./signature";
import type { HpsgConditionInput } from "./condition-input";
import type { NativePayloadSource } from "./unification-contracts";
import { nativeSourceIdentity, SourceCursor, type SourceVector } from "./source-history";

export function collectPredicateRanges(
  value: CanonicalInstructionCondition, ranges: TextRange[],
  start: number, end: number
): void {
  if (!("operator" in value)) {
    // A predicate marker and its overt syntax survive an unknown
    // complement. Its untyped interior cannot cover clinical facts.
    const span = value.span;
    if (value.measurement || value.aspect || hasAdviceArgumentFacts(value) ||
        !span || span.start < start || span.end > end) ranges.push({ start, end });
    else {
      if (start < span.start) ranges.push({ start, end: span.start });
      if (span.end < end) ranges.push({ start: span.end, end });
    }
    return;
  }
  let cursor = start;
  for (const operand of value.operands) {
    const span = operand.span;
    if (!span || span.start < cursor || span.end > end) {
      ranges.push({ start, end });
      return;
    }
    if (cursor < span.start) ranges.push({ start: cursor, end: span.start });
    collectPredicateRanges(operand, ranges, span.start, span.end);
    cursor = span.end;
  }
  if (cursor < end) ranges.push({ start: cursor, end });
}

/** A proof retains its authored extent for display. Only actual typed
 * operands own clinical source inside that extent when roots compete. */
export function conditionEvidenceSource(range: TextRange, predicate: CanonicalInstructionCondition | undefined) {
  const ranges = [range];
  if (!predicate) return { ranges };
  const ownedRanges: TextRange[] = [];
  collectPredicateRanges(predicate, ownedRanges, range.start, range.end);
  return ownedRanges.length === 1 && ownedRanges[0].start === range.start && ownedRanges[0].end === range.end
    ? { ranges } : { ranges, ownedRanges };
}

/** An occurrence or measured medication limit can take an indication even
 * before an administration amount is supplied. A bare Time cannot. */
export function medicationLimit(schedule: HpsgSign["synsem"]["head"]["schedule"]): boolean {
  return !!schedule && schedule.attachmentClass !== "procedure" && !!schedule.sourceRanges?.length &&
    (schedule.countMax !== undefined || !!schedule.occurrenceCap || !!schedule.maxDosePerPeriod?.length);
}

/** Scope of an implicit medication recipient cannot cross the preceding command. */
export function initialConditionTarget(start: number, targetStart: number, conditional: boolean,
  sourceTokens?: HpsgSign["tokens"]): boolean {
  return conditionCommandStart(Math.min(start, targetStart), conditional, sourceTokens);
}

/** The first constituent of a local indication may be its predicate or its limit. */
export function conditionCommandStart(start: number, conditional: boolean, sourceTokens?: HpsgSign["tokens"]): boolean {
  const before = sourceTokens?.[start - 1], precedingUnit = sourceTokens?.[start - 2];
  return start === 0 || conditional && !!before &&
    hardConditionDelimiter(before) && !(before.original === "." && precedingUnit && sourceTokens &&
      (precedingUnit.clockSuffixLength === 2 || precedingUnit.dottedCanonical || dottedDoseUnitAt(sourceTokens, start - 2)));
}

export function hardConditionDelimiter(token: HpsgSign["tokens"][number]): boolean {
  return /^[;.!?]$/u.test(token.original);
}
export function conditionTargetToken(token: HpsgSign["tokens"][number]): boolean {
  return !/^[,;.!?:]$/u.test(token.original);
}

const clauseBoundaries = new WeakMap<readonly HpsgSign["tokens"][number][], boolean>();
export function conditionSourceCanSeparate(tokens: readonly HpsgSign["tokens"][number][]): boolean {
  let exists = clauseBoundaries.get(tokens);
  if (exists !== undefined) return exists;
  let lexicalBefore = false, pending = false;
  exists = false;
  for (const token of tokens) {
    if (conditionTargetToken(token)) {
      if (pending) { exists = true; break; }
      lexicalBefore = true;
    } else if (lexicalBefore && hardConditionDelimiter(token)) pending = true;
  }
  clauseBoundaries.set(tokens, exists);
  return exists;
}

interface ConditionBarriers {
  last: number;
  strict: number;
  terminal: number;
  finalPeriod: boolean;
  source?: ConditionSourceRow;
}
const sourceBarriers = new WeakMap<object, ConditionBarriers | HpsgConditionInput>();

/** The first lexical token is fixed. A selected abbreviation can extend
 * the right edge. Keep the earliest uncovered stop both with and without
 * permission for the Amount to end exactly at its action boundary. */
export function nonlocalConditionTarget(sign: ConditionSource, end?: number, terminalPeriod = true): boolean {
  const barriers = conditionBarriers(sign);
  return (terminalPeriod ? barriers.terminal : barriers.strict) < (end ?? barriers.last);
}

export function selectedFinalArgumentPeriod(sign: ConditionSource): boolean {
  return conditionBarriers(sign).finalPeriod;
}

function conditionBarriers(source: ConditionSource): ConditionBarriers {
  const identity = conditionSourceIdentity(source);
  const existing = sourceBarriers.get(identity);
  if (existing) {
    if (!("synsem" in existing)) return existing;
    const observed = sourceConditionBarriers(compileConditionSourceRow(existing));
    sourceBarriers.set(identity, observed);
    return observed;
  }
  const sign = "synsem" in source ? source : source.nativeSign;
  if (!sign) throw new TypeError("Native condition source was not published by its original constructor");
  const tokens = sign.tokens;
  let first = Infinity, last = -Infinity, delimiter = false;
  const cursor = new SourceCursor(tokens);
  for (let t = cursor.next(); t !== undefined; t = cursor.next()) {
    if (conditionTargetToken(t)) {
      if (first === Infinity) first = t.sourceStart;
      last = t.sourceEnd;
    } else if (t.sourceStart > first && hardConditionDelimiter(t)) delimiter = true;
  }
  const result = { last, strict: Infinity, terminal: Infinity, finalPeriod: false };
  if (delimiter) projectConditionDelimiters(sign, first, result);
  sourceBarriers.set(identity, result);
  return result;
}

/** The original producing operation owns this stable semantic/source input.
 * Publish that actual input without traversing its tokens or retaining parents.
 * Its first real observer evaluates and caches the original full equation. */
export function recordConditionInput(source: NativePayloadSource, input: HpsgConditionInput): void {
  sourceBarriers.set(conditionSourceIdentity(source), input);
}

type ConditionSource = HpsgConditionInput | NativePayloadSource;

function conditionSourceIdentity(source: ConditionSource): object {
  if ("synsem" in source) return nativeSourceIdentity(source);
  return source.nativeSign ? nativeSourceIdentity(source.nativeSign) : source;
}
type ConditionToken = HpsgSign["tokens"][number];
interface AmountPeriod { strict: number; terminal: number; }
interface DelimiterPoint { end: number; period: boolean; unit?: string; unitStart: number; }

/** Source-coordinate facts of this selected operand, not a second source
 * history. Coverage can extend beyond its current token boundary. A sparse
 * immutable tree keeps that fact without copying or rescanning old prefixes. */
interface ConditionNode {
  covered: boolean;
  hard: number;
  strict: number;
  terminal: number;
  left?: ConditionNode;
  right?: ConditionNode;
  point?: DelimiterPoint;
  amounts?: ReadonlyMap<string, AmountPeriod>;
}
interface ConditionSourceRow {
  root?: ConditionNode;
  limit: number;
  first: number;
  last: number;
  firstToken: ConditionToken;
  secondToken?: ConditionToken;
  beforeLast?: ConditionToken;
  lastToken: ConditionToken;
}

function conditionNode(covered: boolean, left?: ConditionNode, right?: ConditionNode,
  point?: DelimiterPoint, amounts?: ReadonlyMap<string, AmountPeriod>): ConditionNode {
  const hard = Math.min(left?.hard ?? Infinity, right?.hard ?? Infinity,
    point && !point.period ? point.end : Infinity);
  const bound = point?.unit ? amounts?.get(point.unit) : undefined;
  const strict = covered ? hard : Math.min(left?.strict ?? Infinity, right?.strict ?? Infinity,
    point && (!point.period || !bound || bound.strict >= point.unitStart) ? point.end : Infinity);
  const terminal = covered ? hard : Math.min(left?.terminal ?? Infinity, right?.terminal ?? Infinity,
    point && (!point.period || !bound || bound.terminal >= point.unitStart) ? point.end : Infinity);
  return { covered, hard, strict, terminal, left, right, point, amounts };
}

function conditionExtent(row: ConditionSourceRow, through: number): void {
  while (through > row.limit) {
    if (row.root) row.root = conditionNode(false, row.root);
    row.limit *= 2;
  }
}

/** A point update or selected Time interval visits only its coordinate
 * spines. Existing nodes remain immutable for previously published operands. */
function updateConditionNode(root: ConditionNode | undefined, limit: number,
  from: number, after: number, update?: (node: ConditionNode | undefined) => ConditionNode
): ConditionNode | undefined {
  if (from >= after) return root;
  const pending: { node?: ConditionNode; low: number; high: number; stage: number; left?: ConditionNode }[] =
    [{ node: root, low: 0, high: limit, stage: 0 }];
  let result: ConditionNode | undefined;
  while (pending.length) {
    const frame = pending[pending.length - 1], old = frame.node;
    if (!frame.stage) {
      if (after <= frame.low || frame.high <= from || !update && old?.covered) {
        result = old;
        pending.pop();
        continue;
      }
      if (!update && from <= frame.low && frame.high <= after) {
        result = conditionNode(true, old?.left, old?.right, old?.point, old?.amounts);
        pending.pop();
        continue;
      }
      if (frame.high - frame.low === 1) {
        result = update!(old);
        pending.pop();
        continue;
      }
      frame.stage = 1;
      pending.push({ node: old?.left, low: frame.low, high: (frame.low + frame.high) / 2, stage: 0 });
    } else if (frame.stage === 1) {
      frame.left = result;
      frame.stage = 2;
      pending.push({ node: old?.right, low: (frame.low + frame.high) / 2, high: frame.high, stage: 0 });
    } else {
      result = conditionNode(old?.covered ?? false, frame.left, result, old?.point, old?.amounts);
      pending.pop();
    }
  }
  return result;
}

function mergeAmountPeriods(a: ReadonlyMap<string, AmountPeriod> | undefined,
  b: ReadonlyMap<string, AmountPeriod> | undefined): ReadonlyMap<string, AmountPeriod> | undefined {
  if (!a || a === b) return b;
  if (!b) return a;
  const result = new Map(a);
  for (const [unit, value] of b) {
    const prior = result.get(unit);
    result.set(unit, prior ? { strict: Math.min(prior.strict, value.strict),
      terminal: Math.min(prior.terminal, value.terminal) } : value);
  }
  return result;
}

/** Union selected coverage and delimiter facts, including intervals which
 * cross the join. Only overlapping sparse spines need new nodes. */
function joinConditionNodes(a: ConditionNode | undefined, b: ConditionNode | undefined): ConditionNode | undefined {
  const pending: { a?: ConditionNode; b?: ConditionNode; stage: number; left?: ConditionNode }[] =
    [{ a, b, stage: 0 }];
  let result: ConditionNode | undefined;
  while (pending.length) {
    const frame = pending[pending.length - 1], one = frame.a, two = frame.b;
    if (!frame.stage) {
      if (!one || !two || one === two) {
        result = one && two ? one : one ?? two;
        pending.pop();
        continue;
      }
      frame.stage = 1;
      pending.push({ a: one.left, b: two.left, stage: 0 });
    } else if (frame.stage === 1) {
      frame.left = result;
      frame.stage = 2;
      pending.push({ a: one!.right, b: two!.right, stage: 0 });
    } else {
      result = conditionNode(one!.covered || two!.covered, frame.left, result,
        one!.point ?? two!.point, mergeAmountPeriods(one!.amounts, two!.amounts));
      pending.pop();
    }
  }
  return result;
}

function conditionStop(row: ConditionSourceRow, terminal: boolean): number {
  // A hard delimiter is one ASCII source character. Its sourceStart must
  // be strictly after the first lexical token's sourceStart.
  const from = row.first + 2;
  const pending: { node?: ConditionNode; low: number; high: number; covered: boolean }[] =
    [{ node: row.root, low: 0, high: row.limit, covered: false }];
  while (pending.length) {
    const { node, low, high, covered } = pending.pop()!;
    if (!node || high <= from) continue;
    const ownsPeriod = covered || node.covered;
    const stop = ownsPeriod ? node.hard : terminal ? node.terminal : node.strict;
    if (stop === Infinity) continue;
    if (from <= low || high - low === 1) return stop;
    const mid = (low + high) / 2;
    pending.push({ node: node.right, low: mid, high, covered: ownsPeriod },
      { node: node.left, low, high: mid, covered: ownsPeriod });
  }
  return Infinity;
}

function conditionFinalPeriod(row: ConditionSourceRow): boolean {
  const token = row.lastToken;
  if (token.original !== "." || token.sourceStart <= row.first) return false;
  let low = 0, high = row.limit, node = row.root, covered = false;
  while (node) {
    covered = covered || node.covered;
    if (high - low === 1) {
      const point = node.point, bound = point?.unit ? node.amounts?.get(point.unit) : undefined;
      return covered || !!point && !!bound && bound.terminal < point.unitStart;
    }
    const mid = (low + high) / 2;
    if (token.sourceEnd < mid) { node = node.left; high = mid; }
    else { node = node.right; low = mid; }
  }
  return covered;
}

function sourceConditionBarriers(row: ConditionSourceRow): ConditionBarriers {
  return { last: row.last, strict: conditionStop(row, false), terminal: conditionStop(row, true),
    finalPeriod: conditionFinalPeriod(row), source: row };
}

function recordDelimiter(row: ConditionSourceRow, tokens: readonly ConditionToken[], index: number): void {
  const token = tokens[index];
  if (!hardConditionDelimiter(token)) return;
  const point: DelimiterPoint = { end: token.sourceEnd, period: token.original === ".",
    unit: token.original === "." ? dottedDoseUnitAt(tokens, index - 1) : undefined,
    unitStart: tokens[index - 1]?.sourceStart ?? Infinity };
  conditionExtent(row, token.sourceEnd + 1);
  row.root = updateConditionNode(row.root, row.limit, token.sourceEnd, token.sourceEnd + 1,
    node => conditionNode(node?.covered ?? false, node?.left, node?.right, point, node?.amounts));
}

/** The original argument-ownership equation is shared by dense and native
 * source observations. A copied Time is insufficient; retain exact membership
 * in its selected original Action before licensing its authored period. */
function projectConditionArguments(actions: readonly AdviceFrame[],
  time: (span: TextRange) => void,
  amount: (span: TextRange, unit: string, strict: boolean) => void): void {
  const originals = new Map<AdviceFrame, Set<AdviceArgument>>();
  for (const frame of actions) {
    const origin = selectedActionOrigin(frame);
    for (const arg of frame.args) {
      const span = arg.span;
      if (!span) continue;
      if (arg.role === AdviceArgumentRole.Time && arg.authoredPhrase) {
        if (origin !== frame) {
          let args = originals.get(origin);
          if (!args) originals.set(origin, args = new Set(origin.args));
          if (!args.has(arg)) continue;
        }
        time(span);
      } else if ((arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Object && !arg.relation) &&
          arg.quantity?.unit && frame.span.end >= span.end) {
        amount(span, arg.quantity.unit, frame.span.end > span.end);
      }
    }
  }
}

function nativeConditionRow(source: NativePayloadSource): ConditionSourceRow {
  const identity = conditionSourceIdentity(source), existing = sourceBarriers.get(identity);
  if (existing && !("synsem" in existing) && existing.source) return existing.source;
  const input = existing && "synsem" in existing ? existing : source.nativeSign;
  if (!input) throw new TypeError("Native condition source was not published by its original constructor");
  const row = compileConditionSourceRow(input);
  sourceBarriers.set(identity, sourceConditionBarriers(row));
  return row;
}

/** Consume the actual selected token and Action source once. Scalar C
 * records the source view; ordered C can extend that same row without
 * materializing its daughter or maintaining a second delimiter reader. */
function compileConditionSourceRow(sign: HpsgConditionInput): ConditionSourceRow {
  const cursor = new SourceCursor(sign.tokens);
  const firstToken = cursor.next();
  if (!firstToken) throw new TypeError("A selected condition source requires a token");
  const row: ConditionSourceRow = { limit: 1, first: Infinity, last: -Infinity,
    firstToken, lastToken: firstToken };
  const local: ConditionToken[] = [firstToken];
  let first = true;
  for (let token: ConditionToken | undefined = firstToken; token; token = cursor.next()) {
    if (conditionTargetToken(token)) {
      if (row.first === Infinity) row.first = token.sourceStart;
      row.last = token.sourceEnd;
    }
    if (!first) {
      if (!row.secondToken) row.secondToken = token;
      row.beforeLast = row.lastToken;
      row.lastToken = token;
      if (local.length === 3) { local[0] = local[1]; local[1] = local[2]; local[2] = token; }
      else local.push(token);
    }
    first = false;
    recordDelimiter(row, local, local.length - 1);
  }
  projectConditionArguments(sign.synsem.valence.instructionActions ?? [], span => {
    // The original strict start and inclusive end, expressed on the
    // sourceEnd coordinate of a one-character period.
    conditionExtent(row, span.end + 1);
    row.root = updateConditionNode(row.root, row.limit, span.start + 2, span.end + 1);
  }, (span, unit, strict) => {
    const amount = { terminal: span.start, strict: strict ? span.start : Infinity };
    conditionExtent(row, span.end + 1);
    row.root = updateConditionNode(row.root, row.limit, span.end, span.end + 1, node => {
      const values = new Map(node?.amounts), value = values.get(unit);
      values.set(unit, value ? { strict: Math.min(value.strict, amount.strict),
        terminal: Math.min(value.terminal, amount.terminal) } : amount);
      return conditionNode(node?.covered ?? false, node?.left, node?.right, node?.point, values);
    });
  });
  return row;
}

/** Publish the exact same observer at the original native join. No parent
 * graph is retained, and neither operand is materialized. */
export function recordConditionSource(source: NativePayloadSource,
  left: NativePayloadSource, right: NativePayloadSource): void {
  const a = nativeConditionRow(left), b = nativeConditionRow(right);
  const limit = Math.max(a.limit, b.limit);
  const one = { ...a }, two = { ...b };
  conditionExtent(one, limit);
  conditionExtent(two, limit);
  const row: ConditionSourceRow = {
    root: joinConditionNodes(one.root, two.root), limit,
    first: a.first === Infinity ? b.first : a.first,
    last: b.last === -Infinity ? a.last : b.last,
    firstToken: a.firstToken, secondToken: a.secondToken ?? b.firstToken,
    beforeLast: b.beforeLast ?? a.lastToken, lastToken: b.lastToken
  };
  // Only the first two tokens can acquire a different lexical unit
  // context after this join. These are actual token records, not an array
  // facade for a source or a re-recognized instruction.
  const boundary: ConditionToken[] = [];
  if (a.beforeLast) boundary.push(a.beforeLast);
  boundary.push(a.lastToken, b.firstToken);
  recordDelimiter(row, boundary, boundary.length - 1);
  if (b.secondToken) recordDelimiter(row, [a.lastToken, b.firstToken, b.secondToken], 2);
  sourceBarriers.set(source, sourceConditionBarriers(row));
}

function sourceIntervals() {
  const ranges: TextRange[] = [];
  let ordered = false, position = 0, through = -Infinity;
  return {
    add(range: TextRange, strict = false) {
      ranges.push({ start: range.start + (strict ? 1 : 0), end: range.end });
    },
    at(start: number): number {
      if (!ordered) {
        ranges.sort((a, b) => a.start - b.start);
        ordered = true;
      }
      while (position < ranges.length && ranges[position].start <= start) {
        through = Math.max(through, ranges[position].end);
        position++;
      }
      return through;
    }
  };
}

/** Each lexical token needs a single covering source. Sweep the actual
 * source intervals in order without materializing a native token vector. */
export function coversConditionTarget(tokens: SourceVector<ConditionToken>, ranges: readonly TextRange[]): boolean {
  const cover = sourceIntervals();
  for (const range of ranges) cover.add(range);
  const cursor = new SourceCursor(tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    const through = cover.at(token.sourceStart);
    if (conditionTargetToken(token) && token.sourceEnd > through) return false;
  }
  return true;
}

/** A selected Clock or Dose can contain any delimiter. A calendar
 * or an authored Time must start strictly before its own period.
 * Project each source interval once, irrespective of daughter order. */
function projectConditionDelimiters(sign: HpsgConditionInput, first: number, result: ConditionBarriers) {
  const { tokens, synsem: { head, valence } } = sign;
  const temporal = sourceIntervals(), periods = sourceIntervals();
  for (const clock of valence.temporal?.clocks ?? []) temporal.add(clock.sourceRange);
  for (const clock of sign.choiceClockStops ?? []) temporal.add(clock.sourceRange);
  for (const range of valence.temporal?.doseRanges ?? []) temporal.add(range);
  const schedule = head.schedule;
  if (schedule?.unresolvedCalendar || schedule?.calendarEvents?.length || schedule?.boundsStart || schedule?.boundsEnd)
    for (const range of schedule.sourceRanges ?? []) periods.add(range, true);

  // Only an exact original argument owns an authored period. For an
  // abbreviated quantity the unit, argument end and action end all matter.
  const amounts = new Map<number, Map<string, { strict: number; terminal: number }>>();
  projectConditionArguments(valence.instructionActions ?? [], span => periods.add(span, true), (span, unit, strict) => {
    let units = amounts.get(span.end);
    if (!units) amounts.set(span.end, units = new Map());
    let bound = units.get(unit);
    if (!bound) units.set(unit, bound = { strict: Infinity, terminal: Infinity });
    bound.terminal = Math.min(bound.terminal, span.start);
    if (strict) bound.strict = Math.min(bound.strict, span.start);
  });
  // An exact clock can end on the suffix unit. A directed bound
  // consumes its period. Require the same Hold to extend beyond it.
  const exact = new Map<number, number>(), directed = new Map<number, number>();
  for (const { frame, target } of valence.instructionWithholding ?? []) for (const arg of frame.args) {
    if (!arg.span) continue;
    const end = arg.span.end;
    if (target.timeOfDay?.length === 1 && (arg.role === AdviceArgumentRole.Time || arg.conceptId === "medication-dose"))
      exact.set(end, Math.max(exact.get(end) ?? -Infinity, frame.span.end));
    if (target.clockLimit && arg.role === AdviceArgumentRole.Time && arg.relation === target.clockLimit.relation &&
        arg.normalized === target.clockLimit.time)
      directed.set(end, Math.max(directed.get(end) ?? -Infinity, frame.span.end));
  }

  const cursor = new SourceCursor(tokens);
  let previous: ConditionToken | undefined, beforePrevious: ConditionToken | undefined, index = -1;
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    const unit = previous, quantity = beforePrevious;
    beforePrevious = previous;
    previous = token;
    index++;
    const through = temporal.at(token.sourceStart), period = periods.at(token.sourceStart);
    const end = token.sourceEnd;
    if (!hardConditionDelimiter(token) || token.sourceStart <= first) continue;
    let strict = false, terminal = false;
    if (token.original === ".") {
      const abbreviation = amounts.has(end) && unit && quantity &&
        dottedDoseUnitAt([quantity, unit, token], 1);
      const bound = abbreviation && amounts.get(end)?.get(abbreviation);
      strict = end <= period || unit?.clockSuffixLength === 2 &&
        ((exact.get(unit.sourceEnd) ?? -Infinity) > end || (directed.get(end) ?? -Infinity) > end) ||
        !!bound && bound.strict < unit.sourceStart;
      terminal = strict || !!bound && bound.terminal < unit.sourceStart;
      if (index === tokens.length - 1) result.finalPeriod = terminal;
    }
    if (end <= through || strict) continue;
    result.strict = Math.min(result.strict, end);
    if (!terminal) result.terminal = Math.min(result.terminal, end);
  }
}

/** Plain scope observes an outstanding coordination marker without changing it.
 * Rates, selected Conditions and Events instead have their own preselection. */
export function plainScopeTarget(synsem: HpsgSynsem): boolean {
  return !synsem.valence.instructionCondition && !synsem.cont.condition && !synsem.cont.eventSyntax &&
    synsem.head.dose?.clinicalQuantity?.representation !== "rate-quantity";
}

/** Open coordination on a target needs a postposed indication to close
 * it. A native marked Amount or rate can consume that marker before
 * scope; its construction must not use this unchanged-marker proof. */
export function conditionCanCloseMarker(indication: boolean, markerPrecedesPredicate: boolean | undefined): boolean {
  return markerPrecedesPredicate === undefined || indication && markerPrecedesPredicate;
}

export function markerPrecedesPredicate(markerEnd: number | null | undefined, predicateStart: number): boolean | undefined {
  return markerEnd === undefined ? undefined : markerEnd !== null && markerEnd <= predicateStart;
}

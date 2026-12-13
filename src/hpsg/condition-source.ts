import { tokenBoundaryAtOrAfter } from "../lexer/lex";
import { AdviceArgumentRole, type AdviceArgument, type AdviceFrame, type TextRange } from "../types";
import { selectedActionOrigin } from "./action-binding";
import { dottedDoseUnitAt } from "./quantity-lexicon";
import type { HpsgSign } from "./signature";

/** An occurrence or measured medication limit can take an indication even
 * before an administration amount is supplied. A bare Time cannot. */
export function medicationLimit(schedule: HpsgSign["synsem"]["head"]["schedule"]): boolean {
  return !!schedule && schedule.attachmentClass !== "procedure" && !!schedule.sourceRanges?.length &&
    (schedule.countMax !== undefined || !!schedule.occurrenceCap || !!schedule.maxDosePerPeriod?.length);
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
}
const sourceBarriers = new WeakMap<HpsgSign, ConditionBarriers>();

/** The first lexical token is fixed. A selected abbreviation can extend
 * the right edge. Keep the earliest uncovered stop both with and without
 * permission for the Amount to end exactly at its action boundary. */
export function nonlocalConditionTarget(sign: HpsgSign, end?: number, terminalPeriod = true): boolean {
  const barriers = conditionBarriers(sign);
  return (terminalPeriod ? barriers.terminal : barriers.strict) < (end ?? barriers.last);
}

export function selectedFinalArgumentPeriod(sign: HpsgSign): boolean {
  return conditionBarriers(sign).finalPeriod;
}

function conditionBarriers(sign: HpsgSign): ConditionBarriers {
  const existing = sourceBarriers.get(sign);
  if (existing) return existing;
  const tokens = sign.tokens;
  let first = Infinity, last = -Infinity, delimiter = false;
  for (const t of tokens) {
    if (conditionTargetToken(t)) {
      if (first === Infinity) first = t.sourceStart;
      last = t.sourceEnd;
    } else if (t.sourceStart > first && hardConditionDelimiter(t)) delimiter = true;
  }
  const result = { last, strict: Infinity, terminal: Infinity, finalPeriod: false };
  if (delimiter) projectConditionDelimiters(sign, first, result);
  sourceBarriers.set(sign, result);
  return result;
}

function sourceIntervals(tokens: HpsgSign["tokens"]) {
  const starts = new Map<number, number>();
  for (let i = tokens.length - 1; i >= 0; i--) {
    const start = tokens[i].sourceStart;
    starts.set(start, i);
    if (!starts.has(start + 1)) starts.set(start + 1, i + 1);
  }
  return (range: TextRange, index: number[], strict = false) => {
    const from = range.start + (strict ? 1 : 0);
    let at = starts.get(from);
    if (at === undefined) {
      at = tokenBoundaryAtOrAfter(tokens, "sourceStart", from);
      starts.set(from, at);
    }
    index[at] = Math.max(index[at] ?? -Infinity, range.end);
  };
}

/** Each lexical token needs a single covering source. The greatest
 * endpoint among ranges beginning at or before it is sufficient. */
export function coversConditionTarget(tokens: HpsgSign["tokens"], ranges: readonly TextRange[]): boolean {
  const cover = sourceIntervals(tokens);
  const ends: number[] = [];
  for (const range of ranges) cover(range, ends);
  let through = -Infinity;
  for (let i = 0; i < tokens.length; i++) {
    through = Math.max(through, ends[i] ?? -Infinity);
    if (conditionTargetToken(tokens[i]) && tokens[i].sourceEnd > through) return false;
  }
  return true;
}

/** A selected Clock or Dose can contain any delimiter. A calendar
 * or an authored Time must start strictly before its own period.
 * Project each source interval once, irrespective of daughter order. */
function projectConditionDelimiters(sign: HpsgSign, first: number, result: ConditionBarriers) {
  const { tokens, synsem: { head, valence } } = sign;
  const cover = sourceIntervals(tokens);
  const temporal: number[] = [], periods: number[] = [];
  for (const clock of valence.temporal?.clocks ?? []) cover(clock.sourceRange, temporal);
  for (const clock of sign.choiceClockStops ?? []) cover(clock.sourceRange, temporal);
  for (const range of valence.temporal?.doseRanges ?? []) cover(range, temporal);
  const schedule = head.schedule;
  if (schedule?.unresolvedCalendar || schedule?.calendarEvents?.length || schedule?.boundsStart || schedule?.boundsEnd)
    for (const range of schedule.sourceRanges ?? []) cover(range, periods, true);

  // Only an exact original argument owns an authored period. For an
  // abbreviated quantity the unit, argument end and action end all matter.
  const originals = new Map<AdviceFrame, Set<AdviceArgument>>();
  const amounts = new Map<number, Map<string, { strict: number; terminal: number }>>();
  for (const frame of valence.instructionActions ?? []) {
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
        cover(span, periods, true);
      } else if ((arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Object && !arg.relation) &&
          arg.quantity?.unit && frame.span.end >= span.end) {
        let units = amounts.get(span.end);
        if (!units) amounts.set(span.end, units = new Map());
        let bound = units.get(arg.quantity.unit);
        if (!bound) units.set(arg.quantity.unit, bound = { strict: Infinity, terminal: Infinity });
        bound.terminal = Math.min(bound.terminal, span.start);
        if (frame.span.end > span.end) bound.strict = Math.min(bound.strict, span.start);
      }
    }
  }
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

  let through = -Infinity, period = -Infinity;
  for (let i = 0; i < tokens.length; i++) {
    through = Math.max(through, temporal[i] ?? -Infinity);
    period = Math.max(period, periods[i] ?? -Infinity);
    const token = tokens[i], end = token.sourceEnd;
    if (!hardConditionDelimiter(token) || token.sourceStart <= first) continue;
    let strict = false, terminal = false;
    if (token.original === ".") {
      const unit = tokens[i - 1];
      const abbreviation = amounts.has(end) && dottedDoseUnitAt(tokens, i - 1);
      const bound = abbreviation && amounts.get(end)?.get(abbreviation);
      strict = end <= period || unit?.clockSuffixLength === 2 &&
        ((exact.get(unit.sourceEnd) ?? -Infinity) > end || (directed.get(end) ?? -Infinity) > end) ||
        !!bound && bound.strict < unit.sourceStart;
      terminal = strict || !!bound && bound.terminal < unit.sourceStart;
      if (i === tokens.length - 1) result.finalPeriod = terminal;
    }
    if (end <= through || strict) continue;
    result.strict = Math.min(result.strict, end);
    if (!terminal) result.terminal = Math.min(result.terminal, end);
  }
}

/** Open coordination on a target needs a postposed indication to close
 * it. A native marked Amount or rate can consume that marker before
 * scope; its construction must not use this unchanged-marker proof. */
export function conditionCanCloseMarker(
  sourceStart: number, indication: boolean, markerEnd: number | null | undefined
): boolean {
  return markerEnd === undefined || markerEnd !== null && indication && markerEnd <= sourceStart;
}

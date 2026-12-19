import { unboundConjunctiveClockPositions } from "./action-scope";
import type { ForestSpanAdmission } from "./constraint-forest";
import type { PredicateBoundaryConstraint, PreparedConjunctionConstraint, ScalarUnificationConstraint } from "./guarded-directive-domains";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgActiveConstraint, HpsgRestrictedProduction, HpsgSign } from "./signature";

type Rows = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** For a closed associative argument with one receiving port, every lexical
 * cell and both exposed frontiers stay live. A strictly interior group of
 * three or more cells does not have an exterior receiver on either side:
 * its original ordered inputs can enter the same prefix/suffix directly.
 * No span or split crossing the argument boundary is restricted. */
export function associativeArgumentFrontiers(stops: number[], limit: number): ForestSpanAdmission {
  const last = stops[stops.length - 1];
  const local = new Int32Array(last);
  const closing: number[][] = [], opening: number[][] = [];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1], to = stops[i], next = stops[i + 1] ?? to;
    local.fill(next, from, to);
    if (i > 2) closing[to] = [from, stops[i - 2]];
    if (i + 2 < stops.length) opening[from] = [to, next];
  }
  const admits = (start: number, end: number) =>
    start === 0 || end >= last || end <= local[start];
  const splits = (start: number, end: number) =>
    start === 0 && end <= last ? closing[end] : end === last && start < last ? opening[start] : undefined;
  return Object.assign(admits, { sealed: { admits, end: () => limit, splits,
    admitsOperation(_op: object, start: number, split: number, end: number) {
      if (!admits(start, end)) return false;
      const edges = splits(start, end);
      return !edges || split === edges[0] || split === edges[1];
    }
  } });
}

function only(record: object, ...fields: string[]): boolean {
  for (const key in record) if (record[key as keyof typeof record] !== undefined && fields.indexOf(key) < 0) return false;
  return true;
}

function exactPoint(sign: HpsgSign) {
  const s = sign.synsem;
  if (sign.type !== "schedule-sign" || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !only(s.head, "schedule") || !only(s.valence, "temporal") || !only(s.cont, "clauseKind") ||
      s.nonlocal && !only(s.nonlocal) || s.head.schedule?.attachmentClass === "procedure") return;
  const points = unboundConjunctiveClockPositions(s);
  const point = points?.length === 1 && points[0];
  return point && point.values.length === 1 && only(point, "values", "arguments", "sourceRange") &&
    only(point.arguments![0], "role", "text", "normalized", "span", "relation") &&
    point.sourceRange.start === sign.tokens[0].sourceStart &&
    point.sourceRange.end === sign.tokens[sign.tokens.length - 1].sourceEnd ? point : undefined;
}

/** The native receiver declares a point/link/point equation. Use the two
 * bracketings of the registered producer, not a second coordinate operation.
 * Distinct arguments retain their sources in order; same-valued times, other
 * governors, disjunction, conditions and alternate lexical interfaces do not
 * license this association. Only a complete actual receiving port closes it. */
export function witnessedPositionArgument(context: HpsgClauseContext, starts: Rows,
  production: HpsgRestrictedProduction<HpsgClauseContext>): ForestSpanAdmission | undefined {
  const sole = (at: number) => starts[at]?.length === 1 ? starts[at]![0].sign : undefined;
  const term = (s: HpsgSign) => production.classify(context, s, 0);
  const first = sole(0);
  if (!first || !exactPoint(first)) return;
  const stops = [0], values = new Set<string>();
  let run: HpsgActiveConstraint | undefined;
  let marker: HpsgActiveConstraint | undefined, markerStart = 0, at = 0;
  for (;;) {
    const leaf = sole(at);
    if (!leaf) return;
    const point = exactPoint(leaf);
    const item = point && term(leaf);
    if (!point || !item || (item as ScalarUnificationConstraint).displacedClock !== "point" || values.has(point.values[0])) return;
    values.add(point.values[0]);
    const end = leaf.span.end;
    if (end <= at) return;
    // A shorter registered clock inside its own introducer stays available.
    // An independently typed nominal, competing source or crossing entry
    // gives the ordinary native agenda all of its original split points.
    for (let i = at + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
      const alias = sign && exactPoint(sign);
      if (!sign || !alias || sign.span.end !== end || alias.values[0] !== point.values[0] ||
          alias.arguments![0].span!.start !== point.arguments![0].span!.start ||
          alias.arguments![0].span!.end !== point.arguments![0].span!.end) return;
    }
    if (marker && run) {
      const a = production.compose(context, run, marker, 0, markerStart, at, true);
      const b = production.compose(context, marker, item, markerStart, at, end, true);
      const l = a && production.compose(context, a, item, 0, at, end, true);
      const r = b && production.compose(context, run, b, 0, markerStart, end, true);
      if (!l || !r || l.key !== r.key || (l as ScalarUnificationConstraint).displacedClock !== "point") return;
      run = l;
    } else run = item;
    stops.push(end);
    const next = sole(end);
    const edge = next && term(next) as PreparedConjunctionConstraint | undefined;
    if (edge?.kind !== "conjunction-marker" || !next) { at = end; break; }
    if (next.span.end <= end || next.warnings?.length || next.selectedScheduleDaughters?.length ||
        next.consumedTokenIndices.length !== next.span.end - end) return;
    for (let i = end + 1; i < next.span.end; i++) if (starts[i]?.length) return;
    marker = edge;
    markerStart = end;
    at = next.span.end;
    stops.push(at);
  }
  // Fewer than three operands have no strict interior subtree to share.
  if (values.size < 3 || !run) return;
  let target = sole(at);
  if (!target) return;
  let receiving = term(target) as PredicateBoundaryConstraint | ScalarUnificationConstraint | undefined;
  if (receiving?.kind === "predicate-boundary" && receiving.localDelimiter) {
    const next = production.compose(context, run, receiving, 0, at, target.span.end, true);
    if (!next || (next as ScalarUnificationConstraint).displacedClock !== "delimited-point") return;
    run = next;
    at = target.span.end;
    target = sole(at);
    if (!target) return;
    receiving = term(target) as ScalarUnificationConstraint | undefined;
  }
  const result = receiving && production.compose(context, run, receiving, 0, at, target.span.end, true) as ScalarUnificationConstraint | undefined;
  if (result?.kind !== "scalar-unification" || !result.signedNegative || !result.scopeOwner ||
      (result.measuredProhibition !== "time" && result.measuredProhibition !== "both")) return;
  return associativeArgumentFrontiers(stops, context.limit);
}

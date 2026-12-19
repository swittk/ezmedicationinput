import { eventDaughterRelation } from "./event-constituents";
import { unboundConjunctiveClockPositions } from "./action-scope";
import type { ForestSpanAdmission } from "./constraint-forest";
import type { PredicateBoundaryConstraint, PreparedConjunctionConstraint, ScalarUnificationConstraint } from "./guarded-directive-domains";
import type { HpsgClauseContext } from "./rule-context";
import { ProhibitionSlot, type HpsgActiveConstraint, type HpsgDaughterJoin, type HpsgRestrictedProduction, type HpsgSign } from "./signature";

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

/** Event registration is sentence-wide. A later Date can make an open
 * Event head visible alongside a Clock introducer, and a connector can mark
 * either grammar. Inside this island only the original Clock supplies the
 * head's adjacent complement. If its native Event port is live, or a second
 * clinical meaning exists, the ordinary chart keeps all associations.
 * An Event connector plus open head stays in the retained two local cells. */
function isolatedOperand(rows: Rows, at: number, events: () => HpsgDaughterJoin): HpsgSign | undefined {
  const row = rows[at];
  if (row?.length === 1) return row[0].sign;
  if (row?.length !== 2) return;
  const a = row[0].sign, b = row[1].sign;
  if (!a || !b) return;
  const other = a.synsem.cont.eventSyntax ? a : b;
  const sign = other === a ? b : a;
  const s = other.synsem, syntax = s.cont.eventSyntax;
  if (!syntax || other.warnings?.length || other.selectedScheduleDaughters?.length || other.construction ||
      other.consumedTokenIndices.length !== other.span.end - at || !only(s.head) || !only(s.valence) ||
      !only(s.cont, "eventSyntax") || s.nonlocal && !only(s.nonlocal)) return;
  if (syntax.kind === "connector" && other.type === "event-coordinator-sign" && sign.type === "connector-sign" &&
      other.span.end === sign.span.end && only(syntax, "kind", "connector", "coordination") &&
      syntax.coordination === "conjunction" && sign.synsem.cont.coordinationMarker?.coordination === syntax.coordination) return sign;
  const head = syntax.kind === "head" && syntax.heads.length === 1 && syntax.heads[0], point = head && exactPoint(sign);
  if (!head || !point || other.type !== "event-head-sign" || !head.argumentRelation ||
      !only(syntax, "kind", "heads") || !only(head, "start", "end", "argumentRelation") ||
      head.start !== at || head.end !== other.span.end || head.end >= sign.span.end ||
      head.argumentRelation !== point.arguments![0].relation) return;
  const relation = events(), need = relation.left(other);
  if (relation.admits(need, relation.right(sign))) return;
  const following = rows[head.end];
  if (following?.length !== 1) return;
  const number = following[0].sign;
  if (number && number.span.end === sign.span.end && exactPoint(number) &&
      !relation.admits(need, relation.right(number))) return sign;
}

/** The native receiver declares a point/link/point equation. Use the two
 * bracketings of the registered producer, not a second coordinate operation.
 * Distinct arguments retain their sources in order; same-valued times, other
 * governors, disjunction, conditions and alternate lexical interfaces do not
 * license this association. Only a complete actual receiving port closes it. */
export function witnessedPositionArgument(context: HpsgClauseContext, starts: Rows,
  production: HpsgRestrictedProduction<HpsgClauseContext>): ForestSpanAdmission | undefined {
  let eventPorts: HpsgDaughterJoin | undefined;
  const events = () => eventPorts ??= eventDaughterRelation(context);
  const sole = (at: number) => isolatedOperand(starts, at, events);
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
      !((result.measuredProhibition ?? 0) & ProhibitionSlot.Time)) return;
  return associativeArgumentFrontiers(stops, context.limit);
}

import { AdviceArgumentRole, EventTiming, type AdviceFrame, type TextRange } from "../types";
import { lexicalCompanionTime } from "./schedule-recurrence";
import { selectedActionOrigin } from "../action-origin";
import { registeredNativeDaughter } from "./daughter-relation";
import { joinIndependentOperands } from "./closed-native-product";
import { equalStructuredValues } from "../stable-structure";
import { selectHpsgConstruction } from "./constructions";
import { eventDaughterRelation, eventNominalValence, fixedMealOperand, lexicalEventComplement, localPositionBoundary, type HpsgEventNominal } from "./event-constituents";
import { unboundConjunctiveClockPositions } from "./action-scope";
import type { scalarEventAt as scalarEventLookup } from "./utterance";
import type { ForestSpanAdmission } from "./constraint-forest";
import { scalarUnificationConstraint, type PredicateBoundaryConstraint, type PreparedConjunctionConstraint, type ScalarUnificationConstraint } from "./guarded-directive-domains";
import type { HpsgClauseContext } from "./rule-context";
import { ProhibitionSlot, type HpsgActiveConstraint, type HpsgMotherAcceptance, type HpsgDaughterJoin, type HpsgRestrictedProduction, type HpsgPhraseRule, type HpsgSign } from "./signature";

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

/** An Action's actual Site argument can select one homogeneous coordination.
 * Only original lexical daughters with a unique cover can establish the
 * island. Numeric alternatives, instructions and mixed operator scope keep
 * their original chart. Marking and joining remain registered deductions. */
export function witnessedSiteArgument(context: HpsgClauseContext, rows: Rows,
  rule: HpsgPhraseRule<HpsgClauseContext>, scalarEventAt: typeof scalarEventLookup, terminalDelimiter: (sign: HpsgSign) => boolean,
  eventRule?: HpsgPhraseRule<HpsgClauseContext>): ForestSpanAdmission | undefined {
  let owner: AdviceFrame | undefined, range: TextRange | undefined;
  for (const { sign } of rows[0] ?? []) {
    if (!sign) return;
    for (const action of sign.synsem.valence.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (owner && owner !== origin) return;
      owner = origin;
    }
  }
  if (!owner || owner.polarity || owner.modality) return;
  for (const arg of owner.args) if (arg.role === AdviceArgumentRole.Site) {
    if (range || !arg.span) return;
    range = arg.span;
  }
  if (!range) return;

  let first: HpsgSign | undefined;
  for (let i = 0; i < context.limit && context.tokens[i].sourceStart <= range.start; i++)
    for (const { sign } of rows[i] ?? []) {
      const site = sign?.synsem.valence.site;
      if (sign?.type === "site-sign" && site?.range?.start === range.start &&
          (site.range.end < range.end || site.locativeGovernor && site.range.end === range.end)) {
        if (first && first.span.end !== sign.span.end) return;
        first ??= sign;
      }
    }
  if (!first) return;

  const terms: HpsgSign[] = [], links: HpsgSign[] = [], parts: HpsgSign[][] = [];
  const lo = first.span.start, governor = first.synsem.valence.site?.locativeGovernor;
  const shortSource = first.synsem.valence.site?.range?.end === range.end;
  const islandEnd = shortSource ? owner.span.end : range.end;
  let adjunct: HpsgSign | undefined;
  let at = lo, kind: "conjunction" | "disjunction" | undefined;
  function localAtom(start: number, allowEventHead: boolean) {
    let atom: HpsgSign | undefined;
    for (const { sign } of rows[start] ?? []) {
      if (!sign || sign.span.end <= start || sign.warnings?.length || sign.selectedScheduleDaughters?.length) return;
      const s = sign.synsem, site = s.valence.site;
      if (allowEventHead && sign.type === "event-head-sign" && s.cont.eventSyntax?.kind === "head" &&
          only(s.cont, "eventSyntax") && only(s.head) && only(s.valence) && (!s.nonlocal || only(s.nonlocal))) continue;
      if (atom || sign.type !== "site-sign" || !site?.range || !site.coding ||
          site.actionOwner && selectedActionOrigin(site.actionOwner) !== owner ||
          site.administrationOwner && selectedActionOrigin(site.administrationOwner) !== owner ||
          site.range.end > islandEnd || site.coordination || site.lateralComplementRequired || site.spatialRelation ||
          site.restrictions?.length || s.nonlocal?.scopeRequirements?.length) return;
      atom = sign;
    }
    return atom;
  }
  while (at < context.limit) {
    const head = localAtom(at, false);
    if (!head) return;
    let term = head, leaves = [head];
    if (shortSource) {
      if (!governor || head.synsem.valence.site?.locativeGovernor !== governor) return;
      const location = localAtom(head.span.end, true);
      if (!location?.synsem.valence.site?.locativeGovernor) return;
      const located = registeredNativeDaughter(rule, context, head, location);
      if (located?.construction?.operation !== "locate-site" || !located.synsem.valence.site?.spatialRelation ||
          located.synsem.valence.site.range?.end !== location.synsem.valence.site.range?.end) return;
      term = located;
      leaves = [head, location];
    }
    parts.push(leaves);
    terms.push(term);
    at = term.span.end;
    if (term.synsem.valence.site!.range!.end === islandEnd) break;
    let link: HpsgSign | undefined, eventLink: HpsgSign | undefined, competing = false;
    for (const { sign } of rows[at] ?? []) {
      if (sign?.type === "connector-sign" && !link) link = sign;
      else if (shortSource && sign?.type === "event-coordinator-sign" && !eventLink) eventLink = sign;
      else competing = true;
    }
    if (!link && shortSource) {
      // Only a complete original schedule may remain outside the selected
      // argument. A relative, restriction or another unclosed source can
      // still depend on the final operand rather than the whole list.
      let clock = false, open = false;
      for (const { sign } of rows[at] ?? []) {
        if (sign && lexicalCompanionTime(sign) && context.tokens[sign.span.end - 1].sourceEnd === islandEnd) clock = true;
        else if (eventRule && sign?.type === "event-complement-phrase" &&
            context.tokens[sign.span.end - 1].sourceEnd === islandEnd &&
            closedPlainEvent(scalarEventAt, context, rows, at, sign.span.end, "terminal")?.term === sign) adjunct = sign;
        else if (sign?.type !== "event-head-sign") {
          // This is an unresolved lexical competitor, not a licensed
          // independent predicate on an exterior prohibition.
          const syntax = sign?.synsem.cont.eventSyntax;
          if (!eventRule || syntax?.kind !== "phrase" || syntax.selection.representation !== "condition") return;
          open = true;
        }
      }
      if (!clock && !adjunct || clock && open) return;
      break;
    }
    const marker = link?.synsem.cont.coordinationMarker;
    if (competing || !link || !marker?.sourceRange || marker.implicit || kind && kind !== marker.coordination ||
        link.span.end <= at || link.synsem.cont.instructionRelationMarkers?.length || link.synsem.cont.eventSyntax ||
        eventLink && (eventLink.span.end !== link.span.end || eventLink.synsem.cont.eventSyntax?.kind !== "connector" ||
          eventLink.synsem.cont.eventSyntax.coordination !== marker.coordination)) return;
    kind = marker.coordination;
    links.push(link);
    at = link.span.end;
  }
  if (terms.length < (shortSource ? 2 : 3) || links.length + 1 !== terms.length || !kind ||
      !shortSource && terms[terms.length - 1].synsem.valence.site!.range!.end !== range.end) return;
  const hi = at, limit = context.limit;
  // Every repeated governor is an exclusive lexical interface. A shorter
  // reading inside one lexical daughter can never span that governor;
  // temporal heads with a reachable nominal or any other source keep the
  // original unrestricted associations.
  let member = 0;
  const event = eventDaughterRelation(context);
  for (let i = 0; i < hi; i++) {
    while (member + 1 < terms.length && terms[member].span.end <= i) member++;
    for (const { sign } of rows[i] ?? []) {
      if (!sign || i < lo && sign.span.end > lo || i >= lo && sign.span.end > hi) return;
      if (i < lo) continue;
      if (sign.type === "site-sign") {
        const term = terms[member];
        if (shortSource && sign.span.end > term.span.end) return;
        continue;
      }
      if (sign.type === "connector-sign" && sign.synsem.cont.coordinationMarker?.coordination === kind) continue;
      const syn = sign.synsem, syntax = syn.cont.eventSyntax;
      if (!shortSource || !syntax || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
          !only(syn.cont, "eventSyntax") || !only(syn.head) || !only(syn.valence) ||
          syn.nonlocal && !only(syn.nonlocal)) return;
      if (syntax.kind !== "head" && syntax.kind !== "modifier" &&
          !(syntax.kind === "connector" && syntax.coordination === kind)) return;
      for (const { sign: next } of rows[sign.span.end] ?? []) {
        if (!eventRule || !next || event.admits(event.left(sign), event.right(next)) &&
            registeredNativeDaughter(eventRule, context, sign, next)) return;
      }
    }
  }
  const spans: Map<number, number[]>[] = [];
  const add = (a: number, b: number, split?: number) => {
    const row = spans[a] ??= new Map();
    row.set(b, split === undefined ? [] : [split]);
  };
  for (const leaves of parts) {
    for (const leaf of leaves) add(leaf.span.start, leaf.span.end);
    if (leaves.length > 1) add(leaves[0].span.start, leaves[1].span.end, leaves[1].span.start);
  }
  for (const edge of links) add(edge.span.start, edge.span.end);
  const group = selectedSiteOperands(context, rule, terms, links, kind, add);
  if (!group) return;
  if (adjunct) {
    const rest = rows[adjunct.span.end];
    if (adjunct.span.end !== limit && (rest?.length !== 1 || !rest[0].sign || rest[0].sign.span.end !== limit ||
        !terminalDelimiter(rest[0].sign))) return;
    if (!independentTerminalAdjunct(context, rows, rule, terms, links, group, owner, adjunct)) return;
  }
  const admits = (a: number, b: number) =>
    b <= lo || a >= hi || a <= lo && b >= hi || a >= lo && b <= hi && !!spans[a]?.has(b);
  return Object.assign(admits, { sealed: { admits, end: (a: number) => a > lo && a < hi ? hi : limit,
    splits: (a: number, b: number) => spans[a]?.get(b) } });
}

/** Reuse the original marking and coordination on independently selected
 * Site daughters. The result has to preserve every typed target in order. */
export function selectedSiteOperands(context: HpsgClauseContext, rule: HpsgPhraseRule<HpsgClauseContext>,
  terms: readonly HpsgSign[], links: readonly HpsgSign[], kind: "conjunction" | "disjunction",
  add?: (start: number, end: number, split: number) => void): HpsgSign | undefined {
  const group = joinIndependentOperands(terms.slice(), (left, i, right) => {
    const edge = links[i - 1];
    const marked = registeredNativeDaughter(rule, context, edge, right);
    const joined = marked && registeredNativeDaughter(rule, context, left, marked);
    if (!joined || joined.type !== "site-coordination-phrase" || joined.warnings?.length ||
        joined.synsem.valence.site?.coordination?.coordination !== kind) return;
    add?.(edge.span.start, right.span.end, edge.span.end);
    add?.(left.span.start, right.span.end, edge.span.start);
    return joined;
  });
  const targets = group?.synsem.valence.site?.coordination?.targets;
  if (!group || !targets || targets.length !== terms.length) return;
  for (let i = 0; i < terms.length; i++) {
    const site = terms[i].synsem.valence.site!;
    if (!equalStructuredValues(targets[i], site)) return;
  }
  return group;
}

/** A terminal modifier stays outside an associative argument only if the
 * original rule proves that the modifier does not change its final member,
 * the marked result cannot feed that coordination, and both remaining
 * bracketings discharge the same adjunct against the same measured owner. */
function independentTerminalAdjunct(context: HpsgClauseContext, rows: Rows, rule: HpsgPhraseRule<HpsgClauseContext>,
  terms: readonly HpsgSign[], links: readonly HpsgSign[], group: HpsgSign, owner: AdviceFrame, adjunct: HpsgSign): boolean {
  let method: HpsgSign | undefined, dose: HpsgSign | undefined;
  for (let i = 0; i < group.span.start; i++) for (const {sign} of rows[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.selectedScheduleDaughters?.length) return false;
    if (!i && sign.type === "method-sign" && !method) method = sign;
    else if (sign.type === "dose-sign" && !dose) dose = sign;
    else if (sign.synsem.cont.eventSyntax?.kind !== "nominal" || !only(sign.synsem.head) || !only(sign.synsem.valence) ||
        !only(sign.synsem.cont, "eventSyntax")) return false;
  }
  if (!method || !dose || method.span.end !== dose.span.start || dose.span.end !== group.span.start) return false;
  const join = (a?: HpsgSign, b?: HpsgSign) => a && b && registeredNativeDaughter(rule, context, a, b);
  const last = terms[terms.length - 1];
  const event = adjunct.synsem.cont.eventSelections?.[0];
  const attached = join(last, adjunct);
  if (!event || event.owner || event.administration || attached?.synsem.valence.site !== last.synsem.valence.site ||
      attached?.synsem.cont.eventSelections?.[0] !== event) return false;
  const marked = join(links[links.length - 1], attached);
  if (!marked || marked.synsem.cont.eventSelections?.[0] !== event) return false;
  // A generic unification can at most carry an existing Site; it cannot
  // discharge this authored conjunction into an additional target. Read
  // the immutable schema, never a negative result from a live chart join.
  for (let i = 0; i < terms.length; i++) {
    const selection = selectHpsgConstruction(i + 1 === terms.length ? group : terms[i], marked);
    if (selection && selection.construction.kind !== "generic") return false;
  }
  const governor = join(method, dose), complete = join(join(governor, group), adjunct), other = join(governor, join(group, adjunct));
  const selected = complete?.synsem.cont.eventSelections;
  return !!complete && !!other && selected?.length === 1 && !!selected[0].owner &&
    selectedActionOrigin(selected[0].owner) === owner && !!selected[0].administration &&
    selected[0].daughters === event.daughters && complete.synsem.valence.site?.coordination === group.synsem.valence.site?.coordination &&
    equalStructuredValues(complete.synsem, other.synsem);
}

/** Mark and join groups through the actual registered production; a scope
 * that observes mutable state cannot certify a permanent chart interior. */
function closedCoordination(context: HpsgClauseContext, rule: HpsgPhraseRule<HpsgClauseContext>,
  terms: HpsgSign[], links: (HpsgSign | undefined)[]): HpsgSign | undefined {
  let live = false;
  const accept: HpsgMotherAcceptance = Object.assign(() => true, { observeLive() { live = true; } });
  const group = joinIndependentOperands(terms, (left, firstRight, right) => {
    const marker = links[firstRight - 1];
    const operand = marker ? registeredNativeDaughter(rule, context, marker, right, accept) : right;
    return operand && registeredNativeDaughter(rule, context, left, operand, accept);
  });
  return live ? undefined : group;
}

/** A bare registered Event and its actual exclusive head/nominal leaves. */
function closedPlainEvent(scalarEventAt: typeof scalarEventLookup, context: HpsgClauseContext, rows: Rows, at: number, hi: number, mode?: "position" | "terminal") {
  const localPosition = mode === "position";
  const allowUnowned = mode === "terminal";
  const row = rows[at];
  if (!row || row.length < 2 || !mode && row.length !== 2) return;
  let prefixes: Set<HpsgEventNominal> | undefined;
  let head: HpsgSign | undefined, term: HpsgSign | undefined, noun: HpsgSign | undefined;
  for (const {sign} of row) {
    if (!sign) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "head" && syntax.heads.length === 1 && !head) head = sign;
    else if (syntax?.kind === "phrase" && syntax.selection.kind === "complement" &&
        (syntax.selection.representation === "schedule" || allowUnowned && syntax.selection.representation === "instruction") &&
        syntax.selection.daughters.length === 1 && syntax.selection.timing?.arguments.length === 1 && !term) term = sign;
    else if (allowUnowned && syntax?.kind === "phrase" && syntax.selection.representation === "condition" &&
        syntax.selection.daughters.length === 1 && sign.span.end < hi && !sign.warnings?.length &&
        !sign.selectedScheduleDaughters?.length && only(sign.synsem.head) && only(sign.synsem.valence) &&
        only(sign.synsem.cont, "eventSyntax") && (!sign.synsem.nonlocal || only(sign.synsem.nonlocal))) {
      const nominal = syntax.selection.daughters[0].nominal;
      if (nominal.end !== sign.span.end || prefixes?.has(nominal)) return;
      (prefixes ??= new Set()).add(nominal);
    }
    else if (!localPosition || sign.type !== "instruction-sign" && sign.type !== "connector-sign") return;
  }
  if (!head || !term || head.span.end >= term.span.end) return;
  const event = term.synsem.cont.eventSelections?.[0];
  const argument = event?.timing?.arguments[0];
  if (head.warnings?.length || term.warnings?.length || head.span.start !== at || term.span.end > hi ||
      !argument?.span ||
      (!event || !event.daughters[0].nominal.event && !(allowUnowned && event.daughters[0].nominal.argument)) || event.daughters[0].bare || event.daughters[0].quantity ||
      event.daughters[0].nominal.adjuncts?.length || event.daughters[0].nominal.locations?.length) return;
  if (localPosition) for (const { sign } of row) {
    if (sign === head || sign === term) continue;
    if (!sign || sign.warnings?.length || sign.construction || !only(sign.synsem.head) ||
        sign.synsem.nonlocal && !only(sign.synsem.nonlocal)) return;
    const { valence, cont } = sign.synsem;
    if (sign.type === "instruction-sign" && sign.span.end === term.span.end &&
        valence.patientInstruction?.text === event.sourceText && only(valence.patientInstruction, "text") &&
        only(valence, "patientInstruction") && only(cont, "clauseKind")) continue;
    const relation = cont.instructionRelationMarkers?.[0];
    if (sign.type !== "connector-sign" || sign.span.end !== head.span.end || !only(valence) ||
        !only(cont, "instructionRelationMarkers") || cont.instructionRelationMarkers?.length !== 1 ||
        !relation || relation.implicit || (event.daughters[0].relation ?? event.daughters[0].argumentRelation ??
          event.daughters[0].nominalRelation) !== relation.kind) return;
  }
  const operand = event.daughters[0].nominal, compound = localPosition && fixedMealOperand(context, operand);
  const syntaxHead = head.synsem.cont.eventSyntax;
  if (syntaxHead?.kind !== "head") return;
  // A partial lexical Event can remain open on a registered multiword noun.
  // Check every interior lexical port; a real Action or a composable pair
  // leaves this source in the full native chart. A pure, still-open prefix
  // cannot modify preceding Sites: its actual target is a *following* Action.
  const interior = allowUnowned && event.representation === "instruction" && head.span.end + 1 < term.span.end
    ? eventDaughterRelation(context) : undefined;
  for (let i = at + 1; i < term.span.end; i++) for (const {sign} of rows[i] ?? []) {
    if (!sign) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (interior) {
      const s = sign.synsem;
      if (i < head.span.end || sign.span.end > term.span.end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
          !only(s.head) || !only(s.valence) || !only(s.cont, "eventSyntax") || s.nonlocal && !only(s.nonlocal)) return;
      if (syntax?.kind === "nominal") {
        if (syntax.nominal.action || syntax.nominal.actionSynsem) return;
        if (i === head.span.end && sign.span.end === term.span.end) {
          if (noun) return;
          noun = sign;
        } else if (i === head.span.end) {
          const receipt = eventNominalValence(context, syntaxHead.heads, syntax.nominal);
          if (receipt === "complement" || receipt === "condition" && !prefixes?.delete(syntax.nominal)) return;
        }
      } else if (syntax?.kind !== "modifier" || syntax.article) return;
      if (sign.span.end < term.span.end) for (const { sign: right } of rows[sign.span.end] ?? [])
        if (!right || interior.admits(interior.left(sign), interior.right(right))) return;
      continue;
    }
    if (i === head.span.end && sign.span.end === term.span.end) {
      if (syntax?.kind === "nominal" && !noun) { noun = sign; continue; }
      // A stock nominal can also supply an ungoverned schedule. The existing
      // scalar operand proof checks that exact bare anchor against this noun.
      if (sign.type === "schedule-sign" && scalarEventAt(rows, at, true, true) === term) continue;
      if (syntax?.kind === "modifier" && !syntax.article && only(sign.synsem.head) &&
          only(sign.synsem.valence) && only(sign.synsem.cont, "eventSyntax") &&
          (!sign.synsem.nonlocal || only(sign.synsem.nonlocal))) continue;
    }
    if (!compound || sign.warnings?.length || sign.synsem.nonlocal && !only(sign.synsem.nonlocal)) return;
    const part = i === operand.start && sign.span.end === compound.cut ? compound.head :
      i === compound.cut && sign.span.end === operand.end ? compound.tail :
      i === operand.start && sign.span.end === operand.end ? operand.event!.timing : undefined;
    if (!part || i !== operand.start && i !== compound.cut) return;
    const { head: partialHead, valence, cont } = sign.synsem;
    if (syntax?.kind === "nominal" && only(partialHead) && only(valence) && only(cont, "eventSyntax") &&
        (syntax.nominal.event?.timing === part || i === operand.start && sign.span.end === compound.cut &&
          syntax.nominal.kind === "substance" && !syntax.nominal.action && !syntax.nominal.adjuncts?.length &&
          !syntax.nominal.locations?.length && !syntax.nominal.argument?.quantity)) continue;
    const schedule = partialHead.schedule, anchors = valence.temporal?.eventAnchors;
    if (sign.type !== "schedule-sign" || sign.construction || schedule?.when?.length !== 1 || schedule.when[0] !== part ||
        !only(partialHead, "schedule") || !only(schedule, "when", "sourceRanges") || !only(valence, "temporal") ||
        !valence.temporal || !only(valence.temporal, "eventAnchors") || anchors?.length !== 1 || anchors[0].event !== part ||
        !only(cont, "clauseKind")) return;
  }
  if (prefixes?.size || !noun || lexicalEventComplement(context, head, noun) !== term ||
      context.clinicalCache.eventDaughters?.observations?.has(term)) return;
  return { head, term, noun };
}

/** A measured Event still uses the same two registered receiving operations.
 * Its quantity must uniquely own the exact preceding intrinsic leaves. */
function closedMeasuredEvent(scalarEventAt: typeof scalarEventLookup, context: HpsgClauseContext, rows: Rows, at: number, hi: number,
  rule: HpsgPhraseRule<HpsgClauseContext>, measure: HpsgSign, localPosition = false): HpsgSign | undefined {
  const measured = measure.synsem.cont.eventSyntax;
  const end = measure.span.end;
  if (measure.span.start !== at || end >= hi || measure.warnings?.length ||
      measured?.kind !== "measure" || measured.start !== at) return;
  // A second lexical reading or competing hook must still enter the chart.
  for (let i = at + 1; i < end; i++) for (const { sign } of rows[i] ?? []) {
    const syntax = sign?.synsem.cont.eventSyntax;
    if (!sign || sign.warnings?.length || sign.span.end !== end ||
        syntax?.kind !== "modifier" || syntax.article ||
        !only(sign.synsem.head) || !only(sign.synsem.valence) || !only(sign.synsem.cont, "eventSyntax") ||
        sign.synsem.nonlocal && !only(sign.synsem.nonlocal)) return;
  }
  const plain = closedPlainEvent(scalarEventAt, context, rows, end, hi, localPosition ? "position" : undefined);
  const head = plain?.head.synsem.cont.eventSyntax;
  if (!plain || head?.kind !== "head" || head.heads[0].relation !== "before" && head.heads[0].relation !== "after") return;
  let live = false;
  const accept: HpsgMotherAcceptance = Object.assign(() => true, { observeLive() { live = true; } });
  const directed = registeredNativeDaughter(rule, context, measure, plain.head, accept);
  const result = directed && registeredNativeDaughter(rule, context, directed, plain.noun, accept);
  const event = result?.synsem.cont.eventSelections?.[0];
  if (live || !result || event?.representation !== "schedule" || event.daughters.length !== 1 ||
      event.daughters[0].quantity !== measured.quantity || !event.daughters[0].nominal.event ||
      event.daughters[0].nominal.adjuncts?.length || event.daughters[0].nominal.locations?.length ||
      event.timing?.arguments.length !== 1 || result.span.start !== at || result.span.end !== plain.term.span.end) return;
  return result;
}

/** The actual lexical Immediate is a scope modifier only when the
 * original Event construction selects it on this exact Time daughter. */
function closedImmediateEvent(scalarEventAt: typeof scalarEventLookup, context: HpsgClauseContext, rows: Rows, at: number, hi: number,
  rule: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const row = rows[at];
  if (row?.length !== 2) return;
  let immediate: HpsgSign | undefined, schedule: HpsgSign | undefined;
  for (const { sign } of row) {
    if (!sign || sign.warnings?.length) return;
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "nominal" && syntax.nominal.event?.timing === EventTiming.Immediate) immediate = sign;
    else if (sign.type === "schedule-sign" && sign.synsem.head.schedule?.when?.length === 1 &&
        sign.synsem.head.schedule.when[0] === EventTiming.Immediate) schedule = sign;
    else return;
  }
  if (!immediate || schedule?.span.end !== immediate.span.end) return;
  const term = closedPlainEvent(scalarEventAt, context, rows, immediate.span.end, hi, "position")?.term;
  if (!term) return;
  let live = false;
  const accept: HpsgMotherAcceptance = Object.assign(() => true, { observeLive() { live = true; } });
  const selected = registeredNativeDaughter(rule, context, immediate, term, accept);
  const event = selected?.synsem.cont.eventSelections?.[0], daughter = event?.daughters[0];
  return !live && event?.daughters.length === 1 && daughter?.quantity?.minutes === 0 && daughter.immediateSource
    ? selected : undefined;
}

/** Return the actual closed homogeneous Event built by the original registered
 * rule, not permission to hide its interior from the rest of the grammar.
 * A consumer must separately establish that it owns this entire frontier. */
export function closedEventCoordination(scalarEventAt: typeof scalarEventLookup, context: HpsgClauseContext, rows: Rows, lo: number, hi: number,
  rule: HpsgPhraseRule<HpsgClauseContext>, mode: "conjunction" | "disjunction", allowSingle = false,
  acceptsPostposed?: (end: number) => boolean,
  inactiveMeasureReading?: (sign: HpsgSign, measure: HpsgSign) => boolean, unmarked = false, positionSeriesOwner?: HpsgSign): HpsgSign | undefined {
  const terms: HpsgSign[] = [], links: (HpsgSign | undefined)[] = [];
  let at = lo, finish = hi;
  while (at < hi) {
    const row = rows[at];
    if (!row) return;
    let measure = row.length === 1 ? row[0].sign : undefined;
    if (!measure && inactiveMeasureReading) {
      for (const {sign} of row) if (sign?.synsem.cont.eventSyntax?.kind === "measure") {
        if (measure) return;
        measure = sign;
      }
      if (measure) for (const {sign} of row)
        if (sign !== measure && (!sign || !inactiveMeasureReading(sign, measure))) return;
    }
    const term = measure ? closedMeasuredEvent(scalarEventAt, context, rows, at, hi, rule, measure, unmarked)
      : closedPlainEvent(scalarEventAt, context, rows, at, hi, unmarked ? "position" : undefined)?.term ??
        (unmarked ? closedImmediateEvent(scalarEventAt, context, rows, at, hi, rule) : undefined);
    if (!term) return;
    terms.push(term);
    at = term.span.end;
    if (at === hi) break;
    // An independently proven right qualifier can use this exact
    // frontier. The caller still invokes the actual registered receiver.
    if (acceptsPostposed?.(at)) { finish = at; break; }
    let link: HpsgSign | undefined, twinEnd: number | undefined;
    if (unmarked && rows[at]?.some(({ sign }) => sign?.synsem.cont.eventSyntax?.kind === "measure" ||
        sign?.synsem.cont.eventSyntax?.kind === "head")) {
      links.push(undefined);
      continue;
    }
    for (const {sign} of rows[at] ?? []) {
      if (!sign) return;
      if (unmarked && !link && rows[at]!.length === 1) {
        const boundary = positionSeriesOwner && sign.type === "connector-sign" ? { ...sign, positionSeriesOwner } : sign;
        if (localPositionBoundary(boundary)) { link = boundary; continue; }
      }
      const syntax = sign.synsem.cont.eventSyntax, marker = sign.synsem.cont.coordinationMarker;
      if (syntax?.kind === "connector" && syntax.coordination === mode && !link) link = sign;
      else if (marker?.coordination !== mode || !marker.sourceRange ||
          marker.sourceRange.start !== context.tokens[at].sourceStart || marker.sourceRange.end !== context.tokens[sign.span.end - 1].sourceEnd ||
          twinEnd !== undefined || !only(sign.synsem.head) ||
          !only(sign.synsem.valence) || !only(sign.synsem.cont, "coordinationMarker", "instructionRelationMarkers") ||
          marker.implicit && (!unmarked || sign.synsem.cont.instructionRelationMarkers?.length !== 1 ||
            !sign.synsem.cont.instructionRelationMarkers[0].implicit ||
            !equalStructuredValues(sign.synsem.cont.instructionRelationMarkers[0].sourceRange, marker.sourceRange)) ||
          !marker.implicit && sign.synsem.cont.instructionRelationMarkers?.length ||
          sign.synsem.nonlocal && !only(sign.synsem.nonlocal)) return;
      else twinEnd = sign.span.end;
    }
    if (!link || link.warnings?.length || link.span.end <= at || twinEnd !== undefined && twinEnd !== link.span.end) return;
    for (let i = at + 1; i < link.span.end; i++) if (rows[i]?.length) return;
    links.push(link);
    at = link.span.end;
  }
  if (at !== finish) return;
  if (!links.length) return allowSingle ? terms[0] : undefined;
  const group = closedCoordination(context, rule, terms, links);
  return group?.span.start === lo && group.span.end === finish ? group : undefined;
}

/** Share a constituent, not a sentence verdict. All registered operations
 * outside its two closed frontiers still compete, with the original HPSG sign. */
export function closedArgumentConstituents(signs: readonly HpsgSign[], limit: number,
  rows: readonly (readonly { sign?: Pick<HpsgSign, "span"> }[] | undefined)[]): ForestSpanAdmission | undefined {
  if (!signs.length) return;
  const interior = new Int32Array(limit + 1);
  let previousEnd = 0;
  for (let i = 0; i < signs.length; i++) {
    const { start, end } = signs[i].span;
    // Overlapping certificates are not independent outside frontiers.
    if (start < previousEnd || start >= end || end > limit) return;
    interior.fill(i + 1, start + 1, end);
    previousEnd = end;
  }
  // A registered multi-token lexeme may enter or leave an otherwise
  // closed interval. Its original exterior reading must remain available.
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    for (const { sign } of row) {
      if (!sign) return;
      const { start, end } = sign.span;
      const left = interior[start], right = interior[end];
      if (left && end > signs[left - 1].span.end || right && start < signs[right - 1].span.start) return;
    }
  }
  const admits = (i: number, j: number) => !interior[i] && !interior[j];
  return Object.assign(admits, {sealed: {constituents: signs, admits,
    end: (i: number) => interior[i] ? i : limit,
    // A selected non-adjacent daughter can start beyond the left operand.
    admitsOperands: (left: Pick<HpsgSign, "span">, right: Pick<HpsgSign, "span">) =>
      admits(left.span.start, left.span.end) && admits(right.span.start, right.span.end),
    admitsOperation: (_rule: object, i: number, split: number, j: number) => !interior[split] && admits(i, j)
  }});
}

/** A registered governor already requires one exact ordered Time argument.
 * Certify that every local alternative is a daughter of that argument, not
 * another scope. Use the registered constituent rule for every actual join
 * and the unifier's own receiving identity for the complete result. */
export function witnessedSelectedEventArgument(scalarEventAt: typeof scalarEventLookup, context: HpsgClauseContext, rows: Rows,
  rule: HpsgPhraseRule<HpsgClauseContext>): ForestSpanAdmission | undefined {
  let owner: AdviceFrame | undefined, identity: string | undefined;
  for (const {sign} of rows[0] ?? []) {
    if (!sign) return;
    for (const action of sign.synsem.valence.instructionActions ?? []) {
      const origin = selectedActionOrigin(action);
      if (origin.args.length < 2 || origin.args[origin.args.length - 2].role !== AdviceArgumentRole.Time ||
          origin.args[origin.args.length - 1].role !== AdviceArgumentRole.Time) return;
      if (owner && origin !== owner) return;
      owner = origin;
      const slot = scalarUnificationConstraint(sign, context);
      if (slot?.kind !== "scalar-unification" || !slot.localTimeIdentity ||
          identity && identity !== slot.localTimeIdentity) return;
      identity = slot.localTimeIdentity;
    }
  }
  if (!identity || !owner || owner.span.end !== context.tokens[context.limit - 1].sourceEnd) return;
  let firstTime = 0;
  while (firstTime < owner.args.length && owner.args[firstTime].role !== AdviceArgumentRole.Time) firstTime++;
  if (owner.args.length - firstTime < 2) return;
  // Every other lexical reading in the prefix must be either an inert
  // Event word or this very Action's selected Site. A registered competing
  // Dose, Method, schedule or cross-boundary lexeme keeps its full chart.
  let lo = -1;
  for (let i = 0; i < context.limit && lo < 0; i++) {
    for (const {sign} of rows[i] ?? []) {
      if (!sign) return;
      if (sign.synsem.cont.eventSyntax?.kind === "phrase") { lo = i; break; }
    }
  }
  if (lo < 0) return;
  for (let i = 0; i < lo; i++) for (const {sign} of rows[i] ?? []) {
    if (!sign || sign.warnings?.length || sign.span.end > lo) return;
    const s = sign.synsem, syntax = s.cont.eventSyntax;
    if (s.nonlocal && !only(s.nonlocal)) return;
    if (s.valence.instructionActions?.length) {
      if (i !== 0 || !only(s.head, "method", "route") ||
          !only(s.valence, "instructionActions", "instructionDirectives") || !only(s.cont, "clauseKind")) return;
      for (const action of s.valence.instructionActions) if (selectedActionOrigin(action) !== owner) return;
    } else if (only(s.head) && only(s.valence) && only(s.cont, "eventSyntax") && syntax &&
        (syntax.kind === "modifier" || syntax.kind === "nominal" && i === 0 &&
          syntax.nominal.kind === "activity" && !syntax.nominal.action && !syntax.nominal.siteValence)) {
      continue;
    } else {
      const site = s.valence.site, range = site?.range;
      if (!site?.coding?.code || !range || !only(s.head, "route") || !only(s.valence, "site") || !only(s.cont, "clauseKind") ||
          site.coordination || site.restrictions?.length || site.lateralComplementRequired || site.spatialRelation) return;
      let selected = false;
      for (let j = 0; j < firstTime; j++) {
        const arg = owner.args[j];
        if (arg.role === AdviceArgumentRole.Site && arg.coding?.code === site.coding.code &&
            arg.coding.system === site.coding.system && arg.span && arg.span.start <= range.start &&
            arg.span.end === range.end) { selected = true; break; }
      }
      if (!selected) return;
    }
  }
  const group = closedEventCoordination(scalarEventAt, context, rows, lo, context.limit, rule, "conjunction");
  if (!group) return;
  const supply = scalarUnificationConstraint(group, context);
  return supply?.kind === "scalar-unification" && supply.localTimeIdentity === identity
    ? closedArgumentConstituents([group], context.limit, rows) : undefined;
}

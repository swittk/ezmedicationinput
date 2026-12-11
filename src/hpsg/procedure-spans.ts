import { bindTreatmentSiteDaughters } from "./action-scope";
import { equalStructuredValues } from "../stable-structure";
import { AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import type { HpsgMotherAcceptance, HpsgSign, HpsgInstructionRelationMarker } from "./signature";

/** Per-chart actual, contiguous directive projections. A chain can be
 * shared only after native unification has admitted that precise meaning. */
interface ProcedureRun {
  sign: HpsgSign;
  firstMarker?: HpsgInstructionRelationMarker;
  lastMarker?: HpsgInstructionRelationMarker;
  tail?: HpsgSign;
  warning?: AdviceFrame;
  measured: boolean;
}

export interface ProcedureSpans {
  accept: HpsgMotherAcceptance;
  tails: Map<number, HpsgSign[]>;
  shareQualifiedEdges?: boolean;
  pending?: [HpsgSign, HpsgSign][];
  runs: Map<HpsgSign, ProcedureRun | null>;
  admitted: Map<number, ProcedureRun[]>;
}

function onlyFields(source: object, ...keys: string[]): boolean {
  for (const key in source) if ((source as Record<string, unknown>)[key] !== undefined &&
      keys.indexOf(key) === -1) return false;
  return true;
}

/** Group immutable bound instruction Events by their projection. Share
 * expensive comparisons once per immutable sign. Different row, Method,
 * temporal or Event selections keep their own native projection. */
function procedureTail(table: ProcedureSpans, sign: HpsgSign): HpsgSign {
  const a = sign.synsem;
  let tails = table.tails.get(sign.span.end);
  if (!tails) table.tails.set(sign.span.end, tails = []);
  for (const tail of tails) {
    const b = tail.synsem;
    if (a.head.method === b.head.method && equalStructuredValues(a.head.schedule, b.head.schedule) &&
        equalStructuredValues(a.valence.temporal, b.valence.temporal) &&
        equalStructuredValues(a.valence.instructions, b.valence.instructions) &&
        equalStructuredValues(a.cont.eventSelections, b.cont.eventSelections)) return tail;
  }
  tails.push(sign);
  return sign;
}

export function procedureRun(table: ProcedureSpans, sign: HpsgSign): ProcedureRun | undefined {
  const known = table.runs.get(sign);
  if (known !== undefined) return known ?? undefined;
  table.runs.set(sign, null);
  const { head, valence, cont, nonlocal } = sign.synsem;
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  const links = cont.instructionRelations, markers = cont.instructionRelationMarkers;
  const binding = head.dose?.actionBinding;
  const measured = !!table.shareQualifiedEdges && binding?.preparation === "amount" && !binding.administration &&
    !!actions?.length && actions.indexOf(binding.frame) >= 0 && binding.frame.args.indexOf(binding.argument) >= 0 &&
    valence.instructionAmounts?.length === 1 && valence.instructionAmounts[0].dose === head.dose;
  const terminal = !measured && !!cont.eventSelections?.length;
  if (sign.warnings?.length || !measured && sign.siteTokenIndices?.length || sign.selectedScheduleDaughters?.length ||
      sign.span.end - sign.span.start !== sign.consumedTokenIndices.length ||
      sign.tokens.length !== sign.consumedTokenIndices.length || nonlocal && !onlyFields(nonlocal) ||
      !sign.tokens.length || head.method && (!terminal || head.method.headClass !== "procedure") ||
      (measured ? !onlyFields(head, "dose", "schedule") ||
        !onlyFields(valence, "site", "temporal", "instructions", "instructionActions", "instructionDirectives", "instructionAmounts")
        : !onlyFields(head, "method", "schedule") ||
          !onlyFields(valence, "instructions", "temporal", "instructionActions", "instructionDirectives")) ||
      !onlyFields(cont, "clauseKind", "instructionRelations", "instructionRelationMarkers", "eventSelections")) return;
  const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
  for (let i = 0; i < sign.tokens.length; i++)
    if (sign.tokens[i].index !== sign.span.start + i || sign.consumedTokenIndices[i] !== sign.span.start + i) return;
  for (const marker of markers ?? []) if (marker.kind !== AdviceRelation.Then) return;
  if (!terminal && !measured && (valence.instructions || valence.temporal)) return;
  // A procedure-local schedule can travel with an instruction when
  // its source is the very same timing daughter. The Event loop below
  // still requires its owner and every argument on this exact chain.
  if (head.schedule && !measured) {
    const ranges = head.schedule.sourceRanges;
    if (!table.shareQualifiedEdges || !terminal || head.schedule.attachmentClass !== "procedure" ||
        ranges?.length !== 1 || !cont.eventSelections?.some(event =>
          event.source === ranges[0] && event.timing?.schedule.activityTiming?.length)) return;
  }
  let warning: AdviceFrame | undefined;
  if (!actions?.length) {
    if (sign.type !== "connector-sign" || markers?.length !== 1 || links || directives || terminal ||
        markers[0].sourceRange.start !== first || markers[0].sourceRange.end !== last) return;
  } else {
    if (directives?.length !== actions.length || cont.clauseKind !== "administration") return;
    const linkCount = links?.length ?? 0;
    if (linkCount !== actions.length - 1) {
      // An already selected, independently delimited prohibition is not
      // another THEN target. Preserve this exact warning as part of the
      // immutable right suffix, with no new edge into or through it.
      if (!table.shareQualifiedEdges || !terminal || linkCount !== actions.length - 2) return;
      const end = actions.length - 1, frame = actions[end], directive = directives[end];
      if (frame.force !== AdviceForce.Warning || frame.polarity !== AdvicePolarity.Negate ||
          !directive.explicit || !onlyFields(directive, "head", "frame", "explicit") ||
          directive.frame !== frame || directive.head.start < frame.span.start ||
          directive.head.end > frame.span.end || frame.span.end !== last) return;
      const preceding = actions[end - 1];
      for (let i = sign.tokens.length - 1; i >= 0; i--) {
        const token = sign.tokens[i];
        if (token.sourceEnd > frame.span.start) continue;
        if (token.sourceStart >= preceding.span.end && /^[.!?]$/u.test(token.original)) warning = frame;
        break;
      }
      if (!warning) return;
    }
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i], directive = directives[i];
      if (action === warning && i === actions.length - 1) break;
      if (directive.frame !== action || directive.head.start !== action.span.start ||
          directive.head.end > action.span.end || action.predicate.semanticClass === "ingest" ||
          !onlyFields(directive, "head", "frame") ||
          action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
          !action.args.length || action.span.start < first || action.span.end > last) return;
      for (const arg of action.args) {
        if (!arg.span || arg.span.start < action.span.start || arg.span.end > action.span.end) return;
        if ((arg.quantity || !arg.conceptId) && !(measured && action === binding.frame && arg === binding.argument)) return;
      }
      if (!i) continue;
      const link = links![i - 1];
      if (link.kind !== AdviceRelation.Then || link.from.administration || link.to.administration ||
          !equalStructuredValues(link.from.sourceRange, selectedActionOrigin(actions[i - 1]).span) ||
          !equalStructuredValues(link.to.sourceRange, selectedActionOrigin(action).span) || link.from.action !== actions[i - 1] || link.to.action !== action ||
          link.sourceRange.start < actions[i - 1].span.end || link.sourceRange.end > action.span.start) return;
    }
    for (const event of cont.eventSelections ?? []) {
      if (measured && event.source.end > binding.frame.span.start &&
          (event.source.start < binding.frame.span.end || !event.owner || event.owner.span.start < binding.frame.span.end)) return;
      if (!event.owner || event.representation !== "instruction" || actions.indexOf(event.owner) < 0 ||
          !event.arguments?.length || !event.arguments.every(arg => event.owner!.args.indexOf(arg) >= 0)) return;
    }
  }
  const firstMarker = !actions?.length || first < actions[0].span.start;
  const lastMarker = !actions?.length || last > actions[actions.length - 1].span.end;
  if (actions?.length && (markers?.length ?? 0) !== Number(firstMarker) + Number(lastMarker)) return;
  if (firstMarker && markers![0].sourceRange.start !== first ||
      lastMarker && markers![markers!.length - 1].sourceRange.end !== last) return;
  const run = {
    sign,
    firstMarker: firstMarker ? markers![0] : undefined,
    lastMarker: lastMarker ? markers![markers!.length - 1] : undefined,
    tail: terminal ? procedureTail(table, sign) : undefined, warning, measured
  };
  table.runs.set(sign, run);
  return run;
}

function sameMembers(a?: readonly unknown[], b?: readonly unknown[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Selected arguments travel with their own Action. Discharge a split
 * only if the admitted sign contains the exact two ordered projections,
 * with neither a new instruction nor an omitted or reassigned argument. */
function samePartition(actual: readonly unknown[] | undefined,
  left: readonly unknown[] | undefined, right: readonly unknown[] | undefined): boolean {
  const first = left?.length ?? 0, second = right?.length ?? 0;
  if (!actual || !left && !right) return !actual && !left && !right;
  if (actual.length !== first + second) return false;
  for (let i = 0; i < actual.length; i++) {
    const source = i < first ? left![i] : right![i - first];
    if (actual[i] !== source && !equalStructuredValues(actual[i], source)) return false;
  }
  return true;
}

/** Match every Action and directive in order, and each already closed
 * edge. The sole new edge is fixed by the intervening actual marker. */
export function hasProcedureSpan(a: ProcedureRun, b: ProcedureRun, run: ProcedureRun): boolean {
  const left = a.sign, right = b.sign, existing = run.sign;
  if (b.measured || a.measured !== run.measured || b.warning && !left.synsem.valence.instructionActions?.length)
    return false;
  if (existing.score !== left.score + right.score + 1 ||
      existing.evidence.length !== left.evidence.length + right.evidence.length + 1 ||
      a.firstMarker !== run.firstMarker || b.lastMarker !== run.lastMarker ||
      (!a.tail && !a.measured && b.tail !== run.tail) ||
      b.warning !== run.warning) return false;
  const s = existing.synsem, l = left.synsem, r = right.synsem;
  if (a.measured) {
    // A continuation cannot replace the actual preparation, Destination,
    // or schedule. Preserve all of their original witnesses.
    if (!r.valence.instructionActions?.length || s.head.dose !== l.head.dose ||
        s.head.schedule !== l.head.schedule || r.head.schedule ||
        !sameMembers(s.valence.instructionAmounts, l.valence.instructionAmounts) ||
        s.valence.site !== l.valence.site ||
        !equalStructuredValues(existing.siteTokenIndices, left.siteTokenIndices)) return false;
    if (!b.tail && (s.valence.temporal !== l.valence.temporal ||
        !sameMembers(s.valence.instructions, l.valence.instructions) ||
        !sameMembers(s.cont.eventSelections, l.cont.eventSelections))) return false;
  }
  if (a.tail || a.measured && b.tail) {
    if (!b.tail || a.warning || !a.measured && (!run.tail || l.head.schedule || r.head.schedule || s.head.schedule) ||
        l.head.method && r.head.method || s.head.method !== (l.head.method ?? r.head.method)) return false;
    // Disjoint temporal projections may each arrive only on their own
    // side. Shared or otherwise dependent fields need normal unification.
    const u = l.valence.temporal, v = r.valence.temporal, w = s.valence.temporal;
    if (u && !onlyFields(u, "doseRanges") || v && !onlyFields(v, "eventAnchors") ||
        w && !onlyFields(w, "doseRanges", "eventAnchors") ||
        !sameMembers(w?.doseRanges, u?.doseRanges) ||
        !equalStructuredValues(w?.eventAnchors, v?.eventAnchors) ||
        !samePartition(s.valence.instructions, l.valence.instructions, r.valence.instructions) ||
        !samePartition(s.cont.eventSelections, l.cont.eventSelections, r.cont.eventSelections)) return false;
  }
  const actions = s.valence.instructionActions!, n = l.valence.instructionActions?.length ?? 0;
  if (actions.length !== n + (r.valence.instructionActions?.length ?? 0) || !a.tail && s.head.method !== r.head.method) return false;
  for (let i = 0; i < actions.length; i++) {
    const child = i < n ? l : r, j = i < n ? i : i - n;
    const other = child.valence.instructionActions![j];
    if (actions[i] !== other && (selectedActionOrigin(actions[i]) !== selectedActionOrigin(other) ||
        !equalStructuredValues(actions[i], other))) return false;
    const expected = s.valence.instructionDirectives![i].head;
    const observed = child.valence.instructionDirectives![j].head;
    if (expected.start !== observed.start || expected.end !== observed.end) return false;
    if (!i || i === actions.length - 1 && run.warning) continue;
    const edge = s.cont.instructionRelations![i - 1];
    const part = j ? child.cont.instructionRelations![j - 1] : a.lastMarker ?? b.firstMarker!;
    if (edge.implicit !== part.implicit || edge.sourceRange.start !== part.sourceRange.start ||
        edge.sourceRange.end !== part.sourceRange.end) return false;
  }
  return true;
}

type Boundaries = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** Stage only edges joining two independently closed operands. Marker
 * attachment and all local constructions stay in the ordinary agenda. */
export function deferProcedurePair(table: ProcedureSpans, left: HpsgSign, right: HpsgSign): boolean {
  if (!left.synsem.valence.instructionActions?.length || !right.synsem.valence.instructionActions?.length)
    return false;
  const a = procedureRun(table, left);
  if (!a || a.tail) return false;
  const b = procedureRun(table, right);
  if (!b || !!a.lastMarker === !!b.firstMarker || !(a.lastMarker ?? b.firstMarker)?.implicit) return false;
  table.pending!.push([left, right]);
  return true;
}

interface Operand {
  bare: HpsgSign;
  marked: HpsgSign;
}

/** Prove a single ordered series of complete edges at the saturated
 * boundaries. A partial Method with its argument still to the right
 * cannot cross a different actual head. An unrelated sign at either
 * interface restores all deferred joins, including their original order. */
export function resolveProcedurePairs(
  table: ProcedureSpans, limit: number, starts: Boundaries, ends: Boundaries,
  closed: (sign: HpsgSign) => boolean, blockedLeft: (sign: HpsgSign) => boolean,
  open: (sign: HpsgSign) => boolean,
  offer: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined
): boolean {
  const pending = table.pending!;
  table.pending = undefined;
  const resume = () => {
    for (const [left, right] of pending) offer(left, right);
    return false;
  };
  const prefix: Operand[] = [];
  let start = 0, previous: HpsgSign | undefined;
  const terminal: HpsgSign[] = [];
  while (start < limit) {
    let bare: HpsgSign | undefined, marked: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (!sign) continue;
      if (open(sign)) continue;
      const run = procedureRun(table, sign);
      if (!run || run.firstMarker || sign.synsem.valence.instructionActions?.length !== 1) return resume();
      // A terminal Event may retain an additional instruction row
      // for its Method. Keep this whole sign as a distinct tail;
      // prefix closure must not require aliasing those two rows.
      if (sign.span.end === limit && !run.lastMarker && (closed(sign) ||
          run.tail && !sign.synsem.valence.temporal)) {
        terminal.push(sign);
      } else if (run.tail) return resume();
      else if (run.lastMarker) {
        if (marked) return resume();
        marked = sign;
      } else {
        if (bare || !closed(sign)) return resume();
        bare = sign;
      }
    }
    if (terminal.length) {
      if (bare || marked) return resume();
      break;
    }
    if (!bare || !marked) return resume();
    const end = bare.span.end, next = marked.span.end;
    const frame = bare.synsem.valence.instructionActions![0];
    if (frame !== marked.synsem.valence.instructionActions![0] || next <= end) return resume();
    let link: HpsgSign | undefined;
    for (const { sign } of starts[end] ?? []) {
      if (!sign || sign.type !== "connector-sign") continue;
      const marker = procedureRun(table, sign)?.firstMarker;
      if (link || sign.span.end !== next || !marker?.implicit || marker !== procedureRun(table, marked)!.lastMarker)
        return resume();
      link = sign;
    }
    if (!link || !hasProcedureSpan(procedureRun(table, bare)!, procedureRun(table, link)!, procedureRun(table, marked)!))
      return resume();

    for (const { sign } of ends[end] ?? []) {
      if (!sign || sign === bare) continue;
      const syntax = sign.synsem.cont.eventSyntax;
      if (syntax?.kind === "phrase" && syntax.selection.daughters.every(d => d.relation === "without"))
        return resume();
      if (blockedLeft(sign)) continue;
      const run = procedureRun(table, sign);
      if (!previous || !run || run.firstMarker !== procedureRun(table, previous)!.firstMarker ||
          run.lastMarker || run.tail || sign.synsem.valence.instructionActions?.[0] !== frame) return resume();
    }
    for (const { sign } of ends[next] ?? []) {
      if (!sign || sign === link || sign === marked) continue;
      const run = procedureRun(table, sign);
      if (!previous || !run || run.firstMarker !== procedureRun(table, previous)!.firstMarker ||
          run.lastMarker !== procedureRun(table, link)!.firstMarker || run.tail ||
          sign.synsem.valence.instructionActions?.[0] !== frame) return resume();
    }
    prefix.push({ bare, marked });
    previous = link;
    start = next;
  }
  if (!prefix.length || !terminal.length) return resume();

  // Leading punctuation can itself select a different Event daughter.
  // Keep every such edge. Any extra interface reopens the product.
  const markedTerminal: HpsgSign[] = [];
  for (let i = 0; i < prefix.length; i++) {
    const end = prefix[i].bare.span.end;
    for (const { sign } of starts[end] ?? []) {
      if (!sign || sign.type === "connector-sign" || open(sign)) continue;
      const run = procedureRun(table, sign);
      if (!run?.firstMarker || sign.synsem.valence.instructionActions?.length !== 1) return resume();
      const next = prefix[i + 1];
      if (next) {
        if (run.tail || sign.synsem.valence.instructionActions[0] !== next.bare.synsem.valence.instructionActions![0] ||
            sign.span.end !== (run.lastMarker ? next.marked : next.bare).span.end) return resume();
      } else if (sign.span.end === limit && !run.lastMarker) markedTerminal.push(sign);
      else return resume();
    }
  }

  // Every interior split projects the same ordered Actions, source
  // coverage, marker endpoints and additive rank. Demand a balanced
  // witness using native constructions, checking each actual mother
  // against both daughters. No new Action or Event is manufactured here.
  const build = (first: number, end: number): Operand | undefined => {
    if (first + 1 === end) return prefix[first];
    const split = first + Math.floor((end - first) / 2);
    const a = build(first, split), b = build(split, end);
    if (!a || !b) return;
    const bare = offer(a.marked, b.bare);
    if (!bare) return;
    const result = procedureRun(table, bare);
    if (!result || !hasProcedureSpan(procedureRun(table, a.marked)!, procedureRun(table, b.bare)!, result)) return;
    const link = starts[bare.span.end]!.find(entry => entry.sign?.type === "connector-sign")!.sign!;
    const marked = offer(bare, link);
    const completed = marked && procedureRun(table, marked);
    if (!marked || !completed || !hasProcedureSpan(result, procedureRun(table, link)!, completed)) return;
    return { bare, marked };
  };
  const root = build(0, prefix.length);
  if (!root) return resume();
  let complete = false;
  for (const sign of terminal) if (offer(root.marked, sign)) complete = true;
  for (const sign of markedTerminal) if (offer(root.bare, sign)) complete = true;
  return complete || resume();
}

/** A run starts with a live chart sign. A new binding is indivisible.
 * Extend a prefix only through actual immutable daughter identities,
 * including the connectors, so a span with many readings never scans
 * their Cartesian product to find its own witness. */
interface ProcedurePrefix {
  next?: Map<HpsgSign, ProcedurePrefix>;
  witness?: HpsgSign;
}

interface SelectedRun {
  prefix: ProcedurePrefix;
  parts: HpsgSign[];
}

export interface SelectedProcedureRuns {
  /** An agenda rewind discards admissions made in the discarded suffix. */
  accept?: HpsgMotherAcceptance;
  selected: Map<HpsgSign, SelectedRun | null>;
}

function closedRunMember(sign: HpsgSign): boolean {
  const { head, valence, cont, nonlocal } = sign.synsem;
  const scoped = cont.scopeClosed && cont.scopedAdministrations?.length &&
    valence.instructionConditionAntecedents?.length && !valence.instructionCondition;
  if (sign.warnings?.length || nonlocal?.scopeRequirements?.length ||
      sign.consumedTokenIndices.length !== sign.span.end - sign.span.start ||
      !onlyFields(head, "method", "route", "dose", "schedule") ||
      !onlyFields(valence, "site", "instructions", "temporal", "instructionActions", "instructionDirectives",
        "instructionCoordinations", "instructionAmounts", "instructionWithholding",
        "instructionConditionAntecedents", "patientInstruction") ||
      !scoped && (valence.instructionConditionAntecedents || valence.patientInstruction ||
        cont.scopeClosed || cont.scopedAdministrations) ||
      !onlyFields(cont, "clauseKind", "instructionRelations", "instructionRelationMarkers",
        "eventSelections", "coordinationMarker", "scopedAdministrations", "scopeClosed")) return false;
  if (sign.type === "connector-sign") return true;
  if (scoped) {
    // Closed guard rows and their antecedents must travel together.
    // A later PRN, clinical target or dose must still discharge normally.
    if (head.dose || valence.site || cont.scopedAdministrations!.length !== valence.instructionConditionAntecedents!.length)
      return false;
    for (const scope of cont.scopedAdministrations!) {
      if (scope.head.dose || scope.prn || scope.clinicalAdjunct || !scope.condition.frames.length) return false;
    }
  }
  const site = valence.site, actions = valence.instructionActions;
  if (site && (site.attachmentClass !== "procedure" || !site.actionOwner || site.administrationOwner ||
      !actions || actions.indexOf(site.actionOwner) < 0)) return false;
  if (!actions?.length || actions.length !== valence.instructionDirectives?.length ||
      (cont.instructionRelations?.length ?? 0) + (valence.instructionCoordinations?.length ?? 0) !== actions.length - 1)
    return false;
  const first = sign.tokens[0].sourceStart, last = sign.tokens[sign.tokens.length - 1].sourceEnd;
  let relation = 0, coordination = 0;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (i) {
      // Every edge must select its two observed neighbours. A grouped
      // coordination, gap or nonlocal endpoint keeps its normal search.
      const link = cont.instructionRelations?.[relation];
      const pair = valence.instructionCoordinations?.[coordination];
      const prior = actions[i - 1];
      if (link && link.from.action === prior && link.to.action === action &&
          link.sourceRange.start >= prior.span.end && link.sourceRange.end <= action.span.start) relation++;
      else if (pair && pair.left === prior && pair.right === action &&
          pair.sourceRange.start >= prior.span.end && pair.sourceRange.end <= action.span.start) coordination++;
      else return false;
    }
    if (action !== valence.instructionDirectives[i].frame || action.span.start < first || action.span.end > last ||
        action.modality || (action.polarity || action.force !== AdviceForce.Sequence) &&
          !(i === actions.length - 1 && action.force === AdviceForce.Warning &&
            valence.instructionDirectives[i].explicit)) return false;
    for (const arg of action.args) if (!arg.span || arg.span.start < first || arg.span.end > last) return false;
  }
  for (const event of cont.eventSelections ?? []) {
    if (scoped && event.timing && !event.owner) continue;
    if ((!scoped && event.timing) || !event.owner || actions.indexOf(event.owner) < 0 || !event.arguments?.length) return false;
    for (const arg of event.arguments) if (event.owner.args.indexOf(arg) < 0) return false;
  }
  return true;
}

function fixedParts(table: SelectedProcedureRuns, sign: HpsgSign): SelectedRun | null {
  const known = table.selected.get(sign);
  if (known !== undefined) return known;
  const result = closedRunMember(sign) ? { prefix: {}, parts: [sign] } : null;
  table.selected.set(sign, result);
  return result;
}

function unchangedMembers(all: readonly unknown[] | undefined, left: readonly unknown[] | undefined,
  right: readonly unknown[] | undefined): boolean {
  const n = left?.length ?? 0;
  if ((all?.length ?? 0) !== n + (right?.length ?? 0)) return false;
  for (let i = 0; i < n; i++) if (all![i] !== left![i]) return false;
  if (right) for (let i = 0; i < right.length; i++) if (all![n + i] !== right[i]) return false;
  return true;
}

export function recordSelectedProcedure(table: SelectedProcedureRuns,
  left: HpsgSign, right: HpsgSign, sign: HpsgSign): void {
  if (sign.type === "clause-sign" || sign.type === "phrase-sign" || !closedRunMember(sign)) return;
  const a = fixedParts(table, left);
  if (!a) return;
  const b = fixedParts(table, right);
  if (!b) return;
  const m = sign.synsem, l = left.synsem, r = right.synsem;
  // A new Event binding, Action refinement or directive replacement
  // creates a new atom, even when the eventual wording is identical.
  if ((m.cont.scopedAdministrations || l.cont.scopedAdministrations || r.cont.scopedAdministrations) && (
      !unchangedMembers(m.cont.scopedAdministrations, l.cont.scopedAdministrations, r.cont.scopedAdministrations) ||
      !unchangedMembers(m.valence.instructionConditionAntecedents, l.valence.instructionConditionAntecedents,
        r.valence.instructionConditionAntecedents))) return;
  if (l.valence.site && r.valence.site || m.valence.site !== (l.valence.site ?? r.valence.site) ||
      !unchangedMembers(m.valence.instructionActions, l.valence.instructionActions, r.valence.instructionActions) ||
      !unchangedMembers(m.valence.instructionDirectives, l.valence.instructionDirectives, r.valence.instructionDirectives) ||
      !unchangedMembers(m.valence.instructions, l.valence.instructions, r.valence.instructions) ||
      !unchangedMembers(m.cont.eventSelections, l.cont.eventSelections, r.cont.eventSelections)) return;
  let prefix = a.prefix;
  for (const part of b.parts) {
    const next: Map<HpsgSign, ProcedurePrefix> = prefix.next ??= new Map();
    let item = next.get(part);
    if (!item) next.set(part, item = {});
    prefix = item;
  }
  prefix.witness = sign;
  table.selected.set(sign, { prefix, parts: a.parts.concat(b.parts) });
}

export function admittedSelectedProcedure(table: SelectedProcedureRuns,
  left: HpsgSign, right: HpsgSign): boolean {
  const a = table.selected.get(left);
  if (!a?.prefix.next) return false;
  const b = table.selected.get(right);
  let prefix = a.prefix;
  // An unknown right daughter can still be the last indivisible sign.
  if (b) {
    for (const part of b.parts) {
      const next = prefix.next?.get(part);
      if (!next) return false;
      prefix = next;
    }
  } else {
    const next = prefix.next?.get(right);
    if (!next) return false;
    prefix = next;
  }
  const sign = prefix.witness;
  if (!sign || sign.score !== left.score + right.score + 1 ||
      sign.evidence.length !== left.evidence.length + right.evidence.length + 1) return false;
  const site = left.synsem.valence.site;
  // A treatment Site can select a preparation even if its own owner
  // stays identical. Preserve both readings when that dependency exists.
  return !(site && right.synsem.valence.site) &&
    sign.synsem.valence.site === (site ?? right.synsem.valence.site) &&
    (!site?.treatmentLocus || !bindTreatmentSiteDaughters(left, right));
}

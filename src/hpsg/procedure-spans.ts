import { selectedActionOrigin, selectedActionDescendsFrom } from "../action-origin";
import { procedureMethodRecordIdentity, procedureMethodSourceIdentity } from "./procedure-method-source";
import { evidenceLength } from "./evidence-history";
import { equalSynsemMeaning, NativeRelationAdmissionHash } from "./native-relation-admission";
import type { HpsgSynsem, HpsgCoordinationMarkerFeature } from "./signature";
import { hasTreatmentSiteDaughters, scopeSelectedSite } from "./action-scope";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOwnsMethod } from "./action-binding";
import type { HpsgMotherAcceptance, HpsgSign, HpsgInstructionRelationMarker } from "./signature";
import type { BoundProcedureEventSource, NativeUnificationSource } from "./unification";
import { JoinedVector, SourceCursor, foldPhaseRow, nativeSourceIdentity, nativeSourceMeaning, canonicalSource } from "./source-history";
import type { PhaseList, SourceVector } from "./source-history";

/** Per-chart actual, contiguous directive projections. A chain can be
 * shared only after native unification has admitted that precise meaning. */
interface ProcedureRun {
  sign: ProcedureOperand;
  semantic: HpsgSynsem;
  firstMarker?: HpsgInstructionRelationMarker;
  lastMarker?: HpsgInstructionRelationMarker;
  tail?: ProcedureOperand;
  warning?: AdviceFrame;
  scheduled?: AdviceFrame;
  measured: boolean;
  siteOwner?: AdviceFrame;
}

export interface ProcedureSpans {
  accept: HpsgMotherAcceptance;
  source: ReturnType<typeof canonicalSource>;
  tails: Map<number, ProcedureOperand[]>;
  shareQualifiedEdges?: boolean;
  pending?: [HpsgSign, HpsgSign][];
  /** A declined proof may have put its new operands on the ordinary agenda. */
  offered?: WeakMap<ProcedureOperand, WeakSet<ProcedureOperand>>;
  runs: Map<ProcedureOperand, ProcedureRun | null>;
  admitted: Map<number, ProcedureRun[]>;
  recipients?: Map<number, HpsgSign[]>;
}

function onlyFields(source: object, ...keys: string[]): boolean {
  for (const key in source) if ((source as Record<string, unknown>)[key] !== undefined &&
      keys.indexOf(key) === -1) return false;
  return true;
}

/** Group immutable bound instruction Events by their projection. Share
 * expensive comparisons once per immutable sign. Different row, Method,
 * temporal or Event selections keep their own native projection. */
function procedureTail(table: ProcedureSpans, sign: ProcedureOperand, a: HpsgSynsem): ProcedureOperand {
  let tails = table.tails.get(sign.span.end);
  if (!tails) table.tails.set(sign.span.end, tails = []);
  for (const tail of tails) {
    const b = sourceSynsem(tail)!;
    if (a.head.method === b.head.method && equalStructuredValues(a.head.schedule, b.head.schedule) &&
        equalStructuredValues(a.valence.temporal, b.valence.temporal) &&
        equalStructuredValues(a.valence.instructions, b.valence.instructions) &&
        equalStructuredValues(a.cont.eventSelections, b.cont.eventSelections)) return tail;
  }
  tails.push(sign);
  return sign;
}

/** A Time may project a new owner without moving its lexical
 * relation endpoint. Require the actual endpoint in its lineage. */
function ownsProcedureEndpoint(action: AdviceFrame, endpoint?: AdviceFrame): boolean {
  if (action === endpoint) return true;
  if (!endpoint || selectedActionOrigin(action) !== selectedActionOrigin(endpoint)) return false;
  return selectedActionDescendsFrom(action, endpoint);
}

/** A lexical Directive can still point at its unrefined Time arguments.
 * Their selected Event daughters supply the codes. Keep the actual owner
 * and check every argument position before sharing the refined projection. */
function projectedTimeHead(action: AdviceFrame, prior: AdviceFrame, events: HpsgSynsem["cont"]["eventSelections"]): boolean {
  if (!events || events.length !== action.args.length || !ownsProcedureEndpoint(action, prior) ||
      prior.args.length !== action.args.length || prior.force !== action.force ||
      prior.polarity !== action.polarity || prior.modality !== action.modality ||
      action.predicate !== prior.predicate || action.relation !== prior.relation ||
      action.span.start !== prior.span.start || action.span.end !== prior.span.end) return false;
  for (let i = 0; i < action.args.length; i++) {
    const a = action.args[i], b = prior.args[i], event = events[i];
    if (event.owner !== action || event.arguments?.length !== 1 || event.arguments[0] !== a ||
        a.role !== AdviceArgumentRole.Time || b.role !== a.role || a.quantity || b.quantity ||
        !a.normalized || a.normalized !== b.normalized || a.relation !== b.relation ||
        !a.span || a.span.start !== b.span?.start || a.span.end !== b.span.end || a.text !== b.text ||
        !onlyFields(b, "role", "span", "text", "normalized", "relation")) return false;
  }
  return true;
}

/** A closed Site belongs to one selected Action. Preserve every
 * Method and Route projection of that Action. An open target, competing
 * Site or unbound nominal still needs ordinary attachment. */
export function selectedLocalSite(synsem: Pick<HpsgSynsem, "valence">, allowProceduralLocus = false): AdviceFrame | undefined {
  const site = synsem.valence.site, owner = site?.actionOwner, range = site?.range;
  const actions = synsem.valence.instructionActions;
  if (!owner || !range || !actions || site.administrationOwner || site.treatmentLocus && !(allowProceduralLocus && site.attachmentClass === "procedure") ||
      site.destination || site.coordination || site.lateralComplement || site.lateralComplementRequired ||
      site.restrictions || site.distributive || site.administrationTargetCount ||
      actions.indexOf(owner) < 0) return;
  let selected = false;
  for (const arg of owner.args) {
    if (arg.role !== AdviceArgumentRole.Site) continue;
    if (selected || !arg.span || arg.span.start > range.start || arg.span.end !== range.end) return;
    selected = true;
  }
  return selected ? owner : undefined;
}

function procedureMarkers(sign: ProcedureOperand): HpsgSynsem["cont"]["instructionRelationMarkers"] {
  const meaning = nativeSourceMeaning(sign);
  return "valence" in meaning ? meaning.cont.instructionRelationMarkers : meaning.terminal;
}

function procedureSiteIndices(sign: ProcedureOperand): PhaseList<number> | undefined {
  if ("synsem" in sign) return sign.siteTokenIndices;
  return "siteIndices" in sign ? sign.siteIndices ?? sign.traits.siteTokenIndices : sign.traits.siteTokenIndices;
}

/** Read the last original token before the boundary without flattening a
 * joined source. This is the same reverse token observation as a native Sign. */
function procedurePreviousToken(sign: ProcedureOperand, end: number): HpsgSign["tokens"][number] | undefined {
  const pending: PhaseList<HpsgSign["tokens"][number]>[] = [sign.tokens];
  while (pending.length) {
    const source = pending.pop()!;
    if (source instanceof JoinedVector && !source.values) {
      pending.push(source.left, source.right);
      continue;
    }
    const values = source instanceof JoinedVector ? source.values! : source;
    for (let i = values.length - 1; i >= 0; i--)
      if (values[i].sourceEnd <= end) return values[i];
  }
  return undefined;
}

export function procedureRun(table: ProcedureSpans, operand: ProcedureOperand): ProcedureRun | undefined {
  const sign = nativeSourceIdentity(operand);
  const known = table.runs.get(sign);
  if (known !== undefined) return known ?? undefined;
  table.runs.set(sign, null);
  const semantic = sourceSynsem(sign);
  // The only retained source without an actual semantic record is the
  // declared coordinate Action source (including its leading marker).
  // Its admitted constructed operations contain coordination rows, which
  // this original procedure predicate excludes. Native leaves and fixed
  // bound Event, scope and preparation sources use their real semantics.
  if (!semantic) return;
  const traits = "synsem" in sign ? sign : sign.traits;
  const selectedScheduleDaughters = "synsem" in sign ? sign.selectedScheduleDaughters :
    "selectedScheduleDaughters" in sign ? sign.selectedScheduleDaughters : undefined;
  const { head, valence, cont, nonlocal } = semantic;
  const actions = valence.instructionActions, directives = valence.instructionDirectives;
  const links = cont.instructionRelations, markers = cont.instructionRelationMarkers;
  const binding = head.dose?.actionBinding;
  const measured = !!table.shareQualifiedEdges && binding?.preparation === "amount" &&
    !!actions?.length && actions.indexOf(binding.frame) >= 0 && binding.frame.args.indexOf(binding.argument) >= 0 &&
    valence.instructionAmounts?.length === 1 && valence.instructionAmounts[0].dose === head.dose;
  const terminal = (!measured || !!binding.administration) && !!cont.eventSelections?.length;
  // A selected administration may close the sequence on the right.
  // Every scheduled Event must select this actual head and source.
  // An already attached final warning can follow a selected administration.
  // Only its own empty scope with an explicit source boundary is inert.
  const scope = cont.clinicalAdjunct, boundary = scope?.programBoundary;
  if (scope && (!boundary?.implicit || boundary.kind !== AdviceRelation.Then ||
      scope.localRanges?.length || scope.evidence?.length || !onlyFields(scope, "programBoundary", "localRanges", "evidence") ||
      !actions || actions.length < 2)) return;
  const scheduled = table.shareQualifiedEdges && terminal && head.method?.headClass === "administration" &&
    head.schedule?.attachmentClass === "administration" && actions?.length ? actions[actions.length - (scope ? 2 : 1)] : undefined;

  // A completed Amount is a witness only when the selected administration
  // owns every schedule daughter and the measured preparation is retained.
  if (measured && binding.administration) {
    const method = valence.instructionAmounts![0].method;
    if (!scheduled || scheduled !== binding.administration || !method ||
        method.sourceRange !== head.method!.sourceRange || method.sourceRanges?.length !== 1 ||
        method.sourceRanges[0] !== method.sourceRange || method.verb !== head.method!.verb ||
        method.headClass !== head.method!.headClass) return;
  }
  const siteOwner = table.shareQualifiedEdges && !measured && valence.site
    ? selectedLocalSite(semantic) : undefined;
  // A separate warning can also follow a procedure with a local Site
  // and bound instruction Events. The terminal owner must still close
  // before the warning and retain those same rows.
  const terminalOwner = scheduled ?? (siteOwner && terminal && actions && !head.schedule
    ? actions[actions.length - 2] : undefined);
  if (scope && !terminalOwner) return;
  if (traits.warnings?.length || !measured && !siteOwner && procedureSiteIndices(sign)?.length || selectedScheduleDaughters?.length ||
      !table.source(sign) || nonlocal && !onlyFields(nonlocal) ||
      !sign.tokens.length || head.method && !scheduled && !siteOwner && (!terminal || head.method.headClass !== "procedure") ||
      (measured ? !onlyFields(head, "dose", "schedule", "method") ||
        !scheduled && (head.method || valence.instructionWithholding) ||
        !onlyFields(valence, "site", "temporal", "instructions", "instructionActions", "instructionDirectives", "instructionAmounts", "instructionWithholding")
        : siteOwner ? !onlyFields(head, "method", "schedule", "route") ||
          !onlyFields(valence, "site", "instructions", "temporal", "instructionActions", "instructionDirectives", "instructionWithholding")
        : !onlyFields(head, "method", "schedule") ||
          !onlyFields(valence, "instructions", "temporal", "instructionActions", "instructionDirectives", "instructionWithholding") ||
          !scheduled && valence.instructionWithholding) ||
      !onlyFields(cont, "clauseKind", "instructionRelations", "instructionRelationMarkers", "eventSelections", "clinicalAdjunct")) return;
  const first = "synsem" in sign ? sign.tokens[0].sourceStart : sign.firstToken.sourceStart;
  const last = "synsem" in sign ? sign.tokens[sign.tokens.length - 1].sourceEnd : sign.lastToken.sourceEnd;
  for (const marker of markers ?? []) if (marker.kind !== AdviceRelation.Then) return;
  const independent = table.shareQualifiedEdges && !terminal && !measured &&
    sign.type === "instruction-sign" && actions?.length === 1 && actions[0].force === AdviceForce.Warning &&
    !markers && !links && !valence.temporal && !cont.eventSelections && actions[0].span.start === first;
  if (!terminal && !measured && !independent && (valence.instructions || valence.temporal)) return;
  // A procedure-local schedule can travel with an instruction when
  // its source is the very same timing daughter. The Event loop below
  // still requires its owner and every argument on this exact chain.
  if (scheduled) {
    const ranges = head.schedule!.sourceRanges;
    if (!ranges?.length || !onlyFields(head.schedule!, "attachmentClass", "sourceRanges", "when") ||
        scheduled.span.start !== head.method!.sourceRange?.start ||
        valence.instructionWithholding?.some(hold => !hold.requiresNegation || !hold.targetComplete ||
          hold.frame.span.start !== scheduled.span.start || hold.frame.span.end !== scheduled.span.end)) return;
    let index = 0;
    for (const event of cont.eventSelections!) if (event.representation === "schedule") {
      if (event.owner !== scheduled || event.source !== ranges[index++] ||
          event.administration?.head.start !== scheduled.span.start ||
          event.administration.head.end !== scheduled.span.end) return;
    }
    if (index !== ranges.length) return;
  } else if (head.schedule && !measured) {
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
    if (independent || linkCount !== actions.length - 1) {
      // An already selected, independently delimited prohibition is not
      // another THEN target. Preserve this exact warning as part of the
      // immutable right suffix, with no new edge into or through it.
      if (!independent && (!table.shareQualifiedEdges || !cont.eventSelections?.length ||
          linkCount !== actions.length - 2)) return;
      const end = actions.length - 1, frame = actions[end], directive = directives[end];
      if (frame.force !== AdviceForce.Warning || frame.polarity !== AdvicePolarity.Negate ||
          !directive.explicit || !onlyFields(directive, "head", "frame", "explicit") ||
          directive.frame !== frame || directive.head.start < frame.span.start ||
          directive.head.end > frame.span.end || frame.span.end !== last) return;
      if (!independent) {
        const prior = procedurePreviousToken(sign, frame.span.start);
        if (!prior || prior.sourceStart < actions[end - 1].span.end ||
            !/^[.!?]$/u.test(prior.original)) return;
      }
      warning = frame;
    }
    if (boundary && (!warning || !terminalOwner || boundary.sourceRange.start < terminalOwner.span.end ||
        boundary.sourceRange.end > warning.span.start)) return;
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i], directive = directives[i];
      if (action === warning && i === actions.length - 1) break;
      if (directive.frame !== action && !(terminal && table.shareQualifiedEdges && actions.length === 1 &&
          !scheduled && !measured && projectedTimeHead(action, directive.frame, cont.eventSelections)) ||
          directive.head.start !== action.span.start ||
          directive.head.end > action.span.end || action.predicate.semanticClass === "ingest" ||
          !onlyFields(directive, "head", "frame") ||
          action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
          !action.args.length || action.span.start < first || action.span.end > last) return;
      for (const arg of action.args) {
        if (!arg.span || arg.span.start < action.span.start || arg.span.end > action.span.end) return;
        if (action === scheduled && arg.role === AdviceArgumentRole.Time && !arg.quantity) continue;
        if ((arg.quantity || !arg.conceptId) && !(measured && action === binding.frame && arg === binding.argument)) return;
      }
      if (!i) continue;
      const link = links![i - 1];
      if (link.kind !== AdviceRelation.Then || link.from.administration || link.to.administration ||
          !equalStructuredValues(link.from.sourceRange, selectedActionOrigin(actions[i - 1]).span) ||
          !equalStructuredValues(link.to.sourceRange, selectedActionOrigin(action).span) ||
          link.from.action !== actions[i - 1] || !ownsProcedureEndpoint(action, link.to.action) ||
          link.sourceRange.start < actions[i - 1].span.end || link.sourceRange.end > action.span.start) return;
    }
    for (const event of cont.eventSelections ?? []) {
      if (measured && event.source.end > binding.frame.span.start &&
          (event.source.start < binding.frame.span.end || !event.owner || event.owner.span.start < binding.frame.span.end)) return;
      if (scheduled && event.representation === "schedule") continue;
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
    sign, semantic,
    firstMarker: firstMarker ? markers![0] : undefined,
    lastMarker: lastMarker ? markers![markers!.length - 1] : undefined,
    tail: siteOwner || scheduled ? sign : terminal ? procedureTail(table, sign, semantic) : undefined, warning, measured, scheduled, siteOwner
  };
  table.runs.set(sign, run);
  return run;
}

function sameMembers(a?: PhaseList<unknown>, b?: PhaseList<unknown>): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  const left = new SourceCursor(a), right = new SourceCursor(b);
  for (let i = 0; i < a.length; i++) if (left.next() !== right.next()) return false;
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
export function hasProcedureSpan(a: ProcedureRun, b: ProcedureRun, run: ProcedureRun, connector?: ProcedureOperand,
  recipient?: HpsgSynsem): boolean {
  const left = a.sign, right = b.sign, existing = run.sign;
  if (a.scheduled || b.scheduled !== run.scheduled || a.siteOwner && b.siteOwner || (a.siteOwner ?? b.siteOwner) !== run.siteOwner) return false;
  if (b.measured || a.measured !== run.measured || b.warning && !a.semantic.valence.instructionActions?.length)
    return false;
  // A separately supplied connector first marks the right daughter.
  // Selecting an administration for the preparation adds one more proof.
  const mark = connector ? 1 : 0;
  const proofs = 1 + mark + Number(a.measured && !!b.scheduled);
  if (existing.score !== left.score + right.score + 1 + mark + (connector?.score ?? 0) ||
      sourceEvidenceLength(existing) !== sourceEvidenceLength(left) + sourceEvidenceLength(right) + proofs + (connector ? sourceEvidenceLength(connector) : 0) ||
      a.firstMarker !== run.firstMarker || b.lastMarker !== run.lastMarker ||
      (!a.tail && !a.measured && !b.scheduled && !b.siteOwner && b.tail !== run.tail) ||
      b.warning !== run.warning) return false;
  const s = run.semantic, l = a.semantic, r = b.semantic;
  if (recipient && recipient !== s) return false;
  // An exterior marker or independent prohibition may close the
  // right edge without replacing a selected local Site or its Method.
  if (a.siteOwner && (connector || recipient || b.tail ||
      r.valence.instructionActions?.length && !b.warning ||
      !sameMembers(procedureSiteIndices(left), procedureSiteIndices(existing)) ||
      !equalStructuredValues(l.valence.site, s.valence.site) || !equalStructuredValues(l.head, s.head) ||
      !sameMembers(l.valence.instructionWithholding, s.valence.instructionWithholding))) return false;
  // A bare prefix can contribute only its own Actions and links.
  // The complete Site-bearing daughter must survive in the admitted
  // mother, including all its clinical slots and instruction rows.
  if (b.siteOwner && (a.measured || a.tail || connector || recipient ||
      !sameMembers(procedureSiteIndices(right), procedureSiteIndices(existing)) ||
      !equalStructuredValues(r.valence.site, s.valence.site) || !equalStructuredValues(r.head, s.head) ||
      !sameMembers(r.valence.instructionWithholding, s.valence.instructionWithholding) ||
      !equalStructuredValues(r.valence.instructions, s.valence.instructions) ||
      !equalStructuredValues(r.cont.eventSelections, s.cont.eventSelections) ||
      !equalStructuredValues(r.valence.temporal, s.valence.temporal))) return false;
  if (l.cont.clinicalAdjunct || (s.cont.clinicalAdjunct || r.cont.clinicalAdjunct) &&
      (!b.warning || !b.scheduled || !(connector && a.measured || recipient && a.lastMarker) ||
       !equalStructuredValues(s.cont.clinicalAdjunct, r.cont.clinicalAdjunct))) return false;
  // A scheduled terminal is indivisible. A measured projection must
  // retain its original preparation, select that very terminal and
  // keep the timing arguments of both heads on their own sides.
  if (b.scheduled && !a.measured) {
    if (r.head.schedule !== s.head.schedule || r.valence.temporal !== s.valence.temporal ||
        !sameMembers(r.valence.instructionWithholding, s.valence.instructionWithholding)) return false;
    if (a.tail) {
      if (!recipient || l.head.schedule || l.valence.temporal ||
          !samePartition(s.valence.instructions, l.valence.instructions, r.valence.instructions) ||
          !samePartition(s.cont.eventSelections, l.cont.eventSelections, r.cont.eventSelections)) return false;
    } else if (!sameMembers(r.valence.instructions, s.valence.instructions) ||
        !sameMembers(r.cont.eventSelections, s.cont.eventSelections)) return false;
  }
  if (a.measured && b.scheduled) {
    const dose = l.head.dose!, bound = s.head.dose!;
    const before = dose.actionBinding!, after = bound.actionBinding!;
    if (before.frame !== after.frame || before.argument !== after.argument ||
        after.administration !== b.scheduled || before.administration ||
        dose.attachmentClass === "procedure" || bound.attachmentClass !== "administration" ||
        !onlyFields(dose, "actionBinding", "attachmentClass", "range", "unit", "value") ||
        !onlyFields(bound, "actionBinding", "attachmentClass", "range", "unit", "value") ||
        dose.unit !== bound.unit || dose.range !== bound.range || dose.value !== bound.value ||
        l.head.schedule && l.head.schedule.attachmentClass !== "procedure" ||
        !sameMembers(procedureSiteIndices(left), procedureSiteIndices(existing)) ||
        s.head.schedule !== r.head.schedule || s.head.method !== r.head.method ||
        !sameMembers(s.valence.instructionWithholding, r.valence.instructionWithholding)) return false;
    if (dose.attachmentClass !== "administration" || l.valence.site !== s.valence.site) {
      // Binding an Amount to a later administration can close its
      // Destination as a procedure Site. Prove the actual scoped Site
      // and preserve every Time, Amount source and instruction in order.
      const site = l.valence.site;
      if (!recipient || !site || site.actionOwner !== before.frame || site.administrationOwner ||
          !site.range || !site.coding?.code || s.valence.site?.attachmentClass !== "procedure" ||
          s.valence.site.actionOwner !== before.frame || !b.tail ||
          !before.frame.args.some(arg => arg.role === AdviceArgumentRole.Destination && arg.span &&
            arg.span.start <= site.range!.start && arg.span.end === site.range!.end &&
            arg.coding?.code === site.coding!.code && arg.coding!.system === site.coding!.system) ||
          !equalStructuredValues(scopeSelectedSite(site, s.valence.instructionActions, bound, s.head.method),
            s.valence.site)) return false;
    }
  } else if (a.measured) {
    // A continuation cannot replace the actual preparation, Destination,
    // or schedule. Preserve all of their original witnesses.
    if (!r.valence.instructionActions?.length || s.head.dose !== l.head.dose ||
        s.head.schedule !== l.head.schedule || r.head.schedule ||
        !sameMembers(s.valence.instructionAmounts, l.valence.instructionAmounts) ||
        s.valence.site !== l.valence.site ||
        !sameMembers(procedureSiteIndices(existing), procedureSiteIndices(left))) return false;
    if (!b.tail && (s.valence.temporal !== l.valence.temporal &&
        (!recipient || !equalStructuredValues(s.valence.temporal, l.valence.temporal)) ||
        !sameMembers(s.valence.instructions, l.valence.instructions) ||
        !sameMembers(s.cont.eventSelections, l.cont.eventSelections))) return false;
  }
  // An independent final warning may occupy a span of its own. The
  // admitted chain already proves the boundary and exact warning frame.
  if (a.warning && !a.tail) return false;
  const independent = b.warning && !b.tail;
  if (independent && (!a.tail || !a.lastMarker?.implicit || connector || recipient ||
      run.warning !== b.warning)) return false;
  if (a.tail && (!r.valence.instructionActions?.length || independent)) {
    // Neither an exterior marker nor an independent warning can change
    // a Time. Require the same terminal projection and ordered rows.
    if (a.warning || !run.tail || !independent && (!b.firstMarker || b.firstMarker !== run.lastMarker) ||
        l.head.schedule !== s.head.schedule || l.head.method !== s.head.method ||
        !equalStructuredValues(l.valence.temporal, s.valence.temporal) ||
        !samePartition(s.valence.instructions, l.valence.instructions, r.valence.instructions) ||
        !samePartition(s.cont.eventSelections, l.cont.eventSelections, undefined)) return false;
  } else if (a.tail && !b.scheduled || a.measured && b.tail) {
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
  if (actions.length !== n + (r.valence.instructionActions?.length ?? 0) ||
      (!a.tail || b.scheduled) && s.head.method !== r.head.method) return false;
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
    const part = j ? child.cont.instructionRelations![j - 1]
      : a.lastMarker ?? b.firstMarker ?? (connector ? procedureMarkers(connector)?.[0] : undefined);
    if (!part) return false;
    // A relation retained from an earlier projection must preserve
    // the selected predecessor and all its arguments.
    if (j) {
      const prior = child.cont.instructionRelations![j - 1].to.action;
      if (edge.to.action !== prior && (edge.to.action !== actions[i] || prior !== other)) {
        // A selected projection and its predecessor can coincide at every
        // argument. Both endpoints have already been checked against their
        // own Action lineages. Preserve the exact arguments and features.
        if (!prior || !edge.to.action || !sameMembers(prior.args, edge.to.action.args) ||
            !equalStructuredValues(prior, edge.to.action)) return false;
      }
    } else if (edge.to.action !== actions[i]) {
      // Projecting the marker on the opposite daughter can bind the
      // selected Time again. The new edge must point at that exact input.
      const endpoint = edge.to.action;
      if (!endpoint || !b.tail || b.scheduled || endpoint.args[0]?.role !== AdviceArgumentRole.Time ||
          !sameMembers(endpoint.args, actions[i].args) ||
          !equalStructuredValues(endpoint, actions[i])) return false;
    }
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
  submit: (left: HpsgSign, right: HpsgSign) => HpsgSign | undefined
): boolean {
  const pending = table.pending!;
  table.pending = undefined;
  // Only a real submission after local deferral ended consumes a pair.
  // A replacement has a new identity and must receive its own visit.
  let offered: ProcedureSpans["offered"];
  function offer(left: HpsgSign, right: HpsgSign) {
    const l = nativeSourceIdentity(left), r = nativeSourceIdentity(right);
    let row = offered?.get(l);
    if (!row) (offered ??= new WeakMap()).set(l, row = new WeakSet());
    if (row.has(r)) return;
    row.add(r);
    return submit(left, right);
  }
  const resume = () => {
    // Every pending operand existed before resolution. Index only its
    // start row, retaining entries so a later retirement is visible too.
    const rows = new Map<number, Map<HpsgSign, { sign?: HpsgSign }>>();
    function live(sign: HpsgSign) {
      const start = sign.span.start;
      let row = rows.get(start);
      if (!row) {
        rows.set(start, row = new Map());
        for (const entry of starts[start] ?? []) if (entry.sign) row.set(entry.sign, entry);
      }
      return row.get(sign)?.sign === sign;
    }
    // The chart already issued one pending occurrence per original pair.
    // Keep that order. A balanced link may also be a later agenda pair.
    table.offered = offered;
    for (const [left, right] of pending)
      if (!offered?.get(nativeSourceIdentity(left))?.has(nativeSourceIdentity(right)) && live(left) && live(right)) submit(left, right);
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
// Native terminals normalize to their actual Sign identity. Constructed scope,
// transfer and bound-Event sources retain their fixed semantics; only an
// independent Action source uses the original immutable vector observations.
type ProcedureOperand = HpsgSign | NativeUnificationSource | BoundProcedureEventSource;
interface ProcedurePrefix {
  next?: Map<ProcedureOperand, ProcedurePrefix>;
  witness?: ProcedureOperand;
  lifetime?: ReturnType<NonNullable<HpsgMotherAcceptance["retainResultWitness"]>>;
}

interface SelectedRun {
  prefix: ProcedurePrefix;
  parts: SourceVector<ProcedureOperand>;
}

export interface SelectedProcedureRuns {
  /** An agenda rewind discards admissions made in the discarded suffix. */
  accept?: HpsgMotherAcceptance;
  /** Publish through the current original chart, including nested charts. */
  writeLiveProperty?(target: object, key: unknown, before: unknown, after: unknown): void;
  selected: Map<ProcedureOperand, SelectedRun | null>;
  /** This consumer's immutable source observations, independent of extent. */
  sourceRows?: {
    arguments: WeakMap<object, { start: number; end: number } | false>;
    events: WeakMap<object, number | false>;
  };
  terminalSites?: boolean;
  /** A new Method, Amount or timing owner makes a new constituent. */
  preserveHead?: boolean;
  markers?: Map<HpsgCoordinationMarkerFeature, GuardOperands>;
  links?: Map<HpsgCoordinationMarkerFeature | HpsgInstructionRelationMarker, HpsgSign>;
  endpoints?: Map<AdviceFrame, ProcedureOperand[]>;
}

/** Fixed native semantics remain available before Sign publication. Coordinate
 * sources keep their existing vector observations and are not forced. */
function sourceSynsem(source: ProcedureOperand): HpsgSynsem | undefined {
  const meaning = nativeSourceMeaning(source);
  return "valence" in meaning ? meaning : undefined;
}

function closedRunMember(sign: ProcedureOperand, table: SelectedProcedureRuns, synsem: HpsgSynsem): boolean {
  const { terminalSites, preserveHead } = table;
  // A measured source can carry activity timing through its own
  // selected Action. Never treat a free timing row as a closed step.
  const measured = preserveHead || terminalSites;
  const { head, valence, cont, nonlocal } = synsem;
  const scoped = cont.scopeClosed && cont.scopedAdministrations?.length &&
    valence.instructionConditionAntecedents?.length && !valence.instructionCondition;
  const warnings = "synsem" in sign ? sign.warnings : sign.traits.warnings;
  const consumed = "synsem" in sign ? sign.consumedTokenIndices.length : sign.coverage.length;
  if (warnings?.length || nonlocal?.scopeRequirements?.length ||
      consumed !== sign.span.end - sign.span.start ||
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
  if (site) {
    const owner = site.actionOwner;
    if (!owner || site.administrationOwner || !actions || actions.indexOf(owner) < 0) return false;
    // A treatment Site is closed only on its selected terminal head.
    // An external administration, open argument or preparation still
    // requires native composition with each possible recipient.
    if (site.attachmentClass !== "procedure") {
      if (!terminalSites || site.attachmentClass !== "administration" || !site.range ||
          actions[actions.length - 1] !== owner || !head.method || !selectedActionOwnsMethod(owner, head.method) ||
          head.dose && head.dose.actionBinding?.frame !== owner) return false;
      let selected = false;
      for (const arg of owner.args) if (arg.role === AdviceArgumentRole.Site && arg.span &&
          arg.span.start <= site.range.start && arg.span.end === site.range.end) {
        selected = true;
        break;
      }
      if (!selected) return false;
    }
  }
  if (!actions?.length || actions.length !== valence.instructionDirectives?.length) return false;
  const first = "synsem" in sign ? sign.tokens[0].sourceStart : sign.firstToken.sourceStart;
  const last = "synsem" in sign ? sign.tokens[sign.tokens.length - 1].sourceEnd : sign.lastToken.sourceEnd;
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
          link.sourceRange.start >= prior.span.end && link.sourceRange.end <= action.span.start) {
        relation++;
        // An implicit Then and an implicit conjunction can select
        // the very same two directive occurrences at one boundary.
        if (preserveHead && link.implicit && link.kind === AdviceRelation.Then && pair?.implicit &&
            pair.coordination === "conjunction" && pair.left === prior && pair.right === action &&
            pair.sourceRange.start === action.span.start && pair.sourceRange.end === action.span.start)
          coordination++;
      } else if (pair && pair.left === prior && pair.right === action &&
          pair.sourceRange.start >= prior.span.end && pair.sourceRange.end <= action.span.start) coordination++;
      // A terminal explicit Warning with its own source can be a
      // separate directive. There is no implicit link to synthesize.
      else if (!measured || i !== actions.length - 1 || action.force !== AdviceForce.Warning ||
          !valence.instructionDirectives[i].explicit || action.span.start < prior.span.end ||
          action.span.end !== last || cont.instructionRelationMarkers?.some(link =>
            link.sourceRange.start >= prior.span.end)) return false;
    }
    if (action !== valence.instructionDirectives[i].frame || action.span.start < first || action.span.end > last ||
        action.modality || (action.polarity || action.force !== AdviceForce.Sequence) &&
          !(i === actions.length - 1 && action.force === AdviceForce.Warning &&
            valence.instructionDirectives[i].explicit)) return false;
    for (const arg of action.args) if (!arg.span || arg.span.start < first || arg.span.end > last) return false;
  }
  if (relation !== (cont.instructionRelations?.length ?? 0) ||
      coordination !== (valence.instructionCoordinations?.length ?? 0)) return false;
  for (const event of cont.eventSelections ?? []) {
    if (preserveHead && event.timing && event.administration && event.owner &&
        event.owner === head.dose?.actionBinding?.frame && actions.indexOf(event.owner) >= 0) continue;
    if (scoped && event.timing && !event.owner) continue;
    if (!measured && !scoped && event.timing || !event.owner ||
        actions.indexOf(event.owner) < 0 || !event.arguments?.length) return false;
    for (const arg of event.arguments) if (event.owner.args.indexOf(arg) < 0) return false;
  }
  return true;
}

type ProcedureHeadObservation = Pick<HpsgSynsem["head"], "dose" | "route" | "schedule"> & {
  readonly method: object | undefined;
};
// These original run readers compare Method identity; they do not read its
// scalar fields or ranges. Retained Method identity stays stable at publication.
function sourceHead(source: ProcedureOperand): ProcedureHeadObservation {
  const meaning = nativeSourceMeaning(source);
  if ("procedure" in meaning) return { method: procedureMethodSourceIdentity(meaning.procedure.method) };
  return { method: procedureMethodRecordIdentity(meaning.head.method),
    dose: meaning.head.dose, route: meaning.head.route, schedule: meaning.head.schedule };
}
function sourceSite(source: ProcedureOperand): HpsgSynsem["valence"]["site"] {
  const meaning = nativeSourceMeaning(source);
  return "valence" in meaning ? meaning.valence.site : "procedure" in meaning ? undefined : meaning.site;
}
function sourceEvidenceLength(source: ProcedureOperand): number {
  return "synsem" in source ? evidenceLength(source) : source.history.proof.length;
}
function sourceMembers(source: ProcedureOperand, field: "instructionActions" | "instructionDirectives" | "instructions"): PhaseList<unknown> | undefined {
  const meaning = nativeSourceMeaning(source);
  if ("valence" in meaning) return meaning.valence[field];
  const columns = "procedure" in meaning ? meaning.procedure : meaning;
  return field === "instructionActions" ? columns.actions :
    field === "instructionDirectives" ? columns.directives : columns.instructions;
}
function sourceEvents(source: ProcedureOperand): PhaseList<unknown> | undefined {
  const meaning = nativeSourceMeaning(source);
  return "valence" in meaning ? meaning.cont.eventSelections :
    "procedure" in meaning ? meaning.procedure.events : meaning.events;
}

function closedRunSource(source: ProcedureOperand, table: SelectedProcedureRuns): boolean {
  const meaning = nativeSourceMeaning(source);
  if ("valence" in meaning) return closedRunMember(source, table, meaning);
  if ("procedure" in meaning) {
    // This source's native leaf and boundary equations prove the same closed
    // member conditions: positive complete Actions/directives, local arguments,
    // actual owned material Events, neighbour-selected edges, no Site, scoped
    // condition or timing. The original consumer separately excludes a
    // selected technique path. Marker attachment changes none of these fields.
    return meaning.procedure.path === undefined;
  }
  // This original consumer excludes a defined technique path. The source
  // constructor otherwise preserves the certified closed field set, ordered
  // current Actions/directives and exact Site ownership. Its final native
  // coordination edges select those same actual current neighbours.
  if (meaning.path !== undefined) return false;
  const rows = table.sourceRows ??= { arguments: new WeakMap(), events: new WeakMap() };
  const bounds = foldPhaseRow(meaning.actions, rows.arguments, (prior, action) => {
    if (prior === false) return false;
    let start = prior?.start ?? Infinity, end = prior?.end ?? -Infinity;
    for (const argument of action.args) {
      if (!argument.span) return false;
      if (argument.span.start < start) start = argument.span.start;
      if (argument.span.end > end) end = argument.span.end;
    }
    return { start, end };
  }, (left, right) => left === false || right === false ? false :
    { start: Math.min(left.start, right.start), end: Math.max(left.end, right.end) });
  // An old right overhang can become contained by a later mother. Retain
  // the actual extrema, never a failed Boolean for an earlier extent.
  if (!bounds || bounds.start < meaning.firstToken.sourceStart || bounds.end > meaning.lastToken.sourceEnd) return false;
  const events = foldPhaseRow(meaning.events, rows.events, (_prior, event) => {
    const owner = event.owner;
    if (!owner || !event.arguments?.length) return false;
    for (const argument of event.arguments) if (owner.args.indexOf(argument) < 0) return false;
    return 1;
  }, (left, right) => left === false || right === false ? false : 1);
  // Actual retained Events have no timing and keep their original current
  // owner in the Action source; membership above is the remaining native read.
  return events !== false;
}

function fixedParts(table: SelectedProcedureRuns, value: ProcedureOperand): SelectedRun | null {
  const sign = nativeSourceIdentity(value);
  const known = table.selected.get(sign);
  if (known !== undefined) {
    table.accept?.observeLive?.(() => table.selected.get(sign), table.selected, sign);
    return known;
  }
  const result = closedRunSource(sign, table) ? { prefix: {}, parts: [sign] } : null;
  if (result && "synsem" in sign && sign.type === "connector-sign") {
    const { coordinationMarker, instructionRelationMarkers: markers } = sign.synsem.cont;
    const marker = coordinationMarker ?? markers?.[0];
    if (marker && !marker.implicit && !(coordinationMarker && markers) && (!markers || markers.length === 1)) {
      let links = table.links;
      if (!links) {
        table.links = links = new Map();
        table.writeLiveProperty?.(table, "links", undefined, links);
      }
      const previous = links.get(marker);
      links.set(marker, sign);
      table.writeLiveProperty?.(links, marker, previous, sign);
    }
  }
  table.selected.set(sign, result);
  table.writeLiveProperty?.(table.selected, sign, known, result);
  table.accept?.observeLive?.(() => table.selected.get(sign), table.selected, sign);
  return result;
}

function unchangedMembers(all: PhaseList<unknown> | undefined, left: PhaseList<unknown> | undefined,
  right: PhaseList<unknown> | undefined): boolean {
  const n = left?.length ?? 0, m = right?.length ?? 0;
  if ((all?.length ?? 0) !== n + m) return false;
  if (!n && !m) return true;
  if (all instanceof JoinedVector && all.left === left && all.right === right) return true;
  if (!(all instanceof JoinedVector) && !(left instanceof JoinedVector) && !(right instanceof JoinedVector)) {
    for (let i = 0; i < n; i++) if (all![i] !== left![i]) return false;
    for (let i = 0; i < m; i++) if (all![n + i] !== right![i]) return false;
    return true;
  }
  const output = new SourceCursor(all!);
  if (left) {
    const input = new SourceCursor(left);
    for (let i = 0; i < n; i++) if (output.next() !== input.next()) return false;
  }
  if (right) {
    const input = new SourceCursor(right);
    for (let i = 0; i < m; i++) if (output.next() !== input.next()) return false;
  }
  return true;
}


/** The same actual coordinator may be projected by either of two
 * independently closed guards. Index the two operands before the join.
 * The hash narrows lookup only. The native comparison and the original
 * Action occurrences must agree before a projection can share a row. */
interface GuardOperand {
  start: number;
  end: number;
  value: HpsgSynsem;
  next?: Map<GuardOperand, HpsgSign>;
}

class GuardOperands {
  private readonly rows = new Map<number, GuardOperand[]>();
  private readonly known = new Map<HpsgSign, GuardOperand | null>();
  private readonly hash = new NativeRelationAdmissionHash();

  get(sign: HpsgSign): GuardOperand | null {
    const row = this.known.get(sign);
    if (row !== undefined) return row;
    const selected = this.index(sign);
    this.known.set(sign, selected);
    return selected;
  }

  private index(sign: HpsgSign): GuardOperand | null {
    const { head, valence, cont } = sign.synsem;
    if (!cont.scopeClosed || cont.scopedAdministrations?.length !== 1 ||
        !valence.instructionConditionAntecedents?.length || !valence.instructionActions?.length ||
        head.dose || head.method || head.route || valence.site || valence.prn ||
        valence.instructionCondition || valence.instructionReferences?.length ||
        valence.instructionWithholding?.length || cont.instructionRelationMarkers?.length ||
        cont.clinicalAdjunct || cont.condition || cont.guard || sign.warnings?.length ||
        sign.synsem.nonlocal?.scopeRequirements?.length ||
        sign.consumedTokenIndices.length !== sign.span.end - sign.span.start) return null;
    const scope = cont.scopedAdministrations[0];
    if (scope.head.dose || scope.prn || scope.clinicalAdjunct || !scope.condition.frames.length) return null;
    const marker = cont.coordinationMarker, tokens = sign.tokens;
    let first = tokens[0], last = tokens[tokens.length - 1];
    if (marker) {
      const span = marker.sourceRange;
      if (!span || marker.implicit || tokens.length < 2) return null;
      if (span.start === first.sourceStart && span.end === first.sourceEnd) first = tokens[1];
      else if (span.start === last.sourceStart && span.end === last.sourceEnd) last = tokens[tokens.length - 2];
      else return null;
    }
    const start = first.sourceStart, end = last.sourceEnd;
    if (scope.condition.sourceStart !== start || scope.condition.targetEnd > end) return null;
    const actions = valence.instructionActions;
    for (const action of actions)
      if (action.span.start < start || action.span.end > end || action.modality || action.polarity ||
          action.force !== AdviceForce.Sequence) return null;
    const value = marker ? { ...sign.synsem, cont: { ...cont, coordinationMarker: undefined } } : sign.synsem;
    const key = this.hash.chartPartition(value);
    let rows = this.rows.get(key);
    if (!rows) this.rows.set(key, rows = []);
    search: for (const prior of rows) {
      if (prior.start !== start || prior.end !== end || !equalSynsemMeaning(prior.value, value)) continue;
      const other = prior.value.valence.instructionActions!;
      for (let i = 0; i < actions.length; i++)
        if (selectedActionOrigin(actions[i]) !== selectedActionOrigin(other[i])) continue search;
      return prior;
    }
    const fresh = { start, end, value };
    rows.push(fresh);
    return fresh;
  }
}

function guardedPair(table: SelectedProcedureRuns, left: HpsgSign, right: HpsgSign, mother?: HpsgSign): boolean {
  const a = left.synsem.cont.coordinationMarker, b = right.synsem.cont.coordinationMarker;
  const marker = a ?? b;
  if (!marker || marker.implicit || !marker.sourceRange || a && b ||
      a && marker.sourceRange.end !== left.tokens[left.tokens.length - 1].sourceEnd ||
      b && marker.sourceRange.start !== right.tokens[0].sourceStart) return false;
  let markers = table.markers;
  if (!markers) {
    table.markers = markers = new Map();
    table.writeLiveProperty?.(table, "markers", undefined, markers);
  }
  const markerRows = markers;
  let operands = markerRows.get(marker);
  if (!mother && !operands) table.accept?.observeLive?.(() => markerRows.get(marker), markerRows, marker);
  if (!operands) {
    if (!mother) return false;
    markerRows.set(marker, operands = new GuardOperands());
    table.writeLiveProperty?.(markerRows, marker, undefined, operands);
  }
  const first = operands.get(left);
  if (!first) return false;
  if (!mother) table.accept?.observeLive?.(() => first.next, first, "next");
  if (!mother && !first.next) return false;
  const second = operands.get(right);
  if (!second) return false;
  if (mother) {
    let next = first.next;
    if (!next) {
      first.next = next = new Map();
      table.writeLiveProperty?.(first, "next", undefined, next);
    }
    const previous = next.get(second);
    next.set(second, mother);
    table.writeLiveProperty?.(next, second, previous, mother);
    return false;
  }
  const next = first.next!;
  table.accept?.observeLive?.(() => next.get(second), next, second);
  const sign = next.get(second);
  return !!sign && sign.score === left.score + right.score + 1 &&
    evidenceLength(sign) === evidenceLength(left) + evidenceLength(right) + 1 &&
    sign.consumedTokenIndices.length === left.consumedTokenIndices.length + right.consumedTokenIndices.length;
}

/** An Event or measured administration can be closed before or after
 * attaching an exterior link on either side. Require the same admitted
 * local Action, its arguments and the actual lexical links. A new owner
 * projection must retain the original occurrence and Event sources. */
function boundEndpoint(table: SelectedProcedureRuns, sign: ProcedureOperand, synsem: HpsgSynsem): void {
  const { head, valence, cont } = synsem;
  const events = cont.eventSelections, actions = valence.instructionActions;
  if (actions?.length !== 1 || cont.scopeClosed || valence.site) return;
  if (head.dose) {
    const binding = head.dose.actionBinding;
    if (!head.schedule || !head.method || events || binding?.frame !== actions[0] ||
        actions[0].args.indexOf(binding.argument) < 0) return;
  } else if (!events?.length || head.schedule || valence.instructionWithholding || valence.temporal) return;
  const action = actions[0], origin = selectedActionOrigin(action);
  const markers = cont.instructionRelationMarkers;
  if (!cont.coordinationMarker && !markers?.length) {
    let endpoints = table.endpoints;
    if (!endpoints) {
      table.endpoints = endpoints = new Map();
      table.writeLiveProperty?.(table, "endpoints", undefined, endpoints);
    }
    let list = endpoints.get(origin);
    if (!list) {
      endpoints.set(origin, list = []);
      table.writeLiveProperty?.(endpoints, origin, undefined, list);
    }
    const length = list.length;
    list.push(sign);
    table.writeLiveProperty?.(list, "length", length, list.length);
    return;
  }
  const observe = table.accept?.observeLive;
  observe?.(() => table.links, table, "links");
  observe?.(() => table.endpoints, table, "endpoints");
  const links = table.links, endpoints = table.endpoints;
  if (!links || !endpoints) return;
  observe?.(() => endpoints.get(origin), endpoints, origin);
  const list = endpoints.get(origin);
  if (!list) return;
  const count = (markers?.length ?? 0) + (cont.coordinationMarker ? 1 : 0);
  // Only the two exterior positions can be factored. Internal links
  // or multiple markers on the same side need ordinary unification.
  let first: HpsgSign | undefined, last: HpsgSign | undefined;
  let start = sign.span.start, end = sign.span.end;
  let score = sign.score, evidence = sourceEvidenceLength(sign);
  for (let i = 0; i < count; i++) {
    const marker = markers && i < markers.length ? markers[i] : cont.coordinationMarker!;
    observe?.(() => links.get(marker), links, marker);
    const link = links.get(marker);
    if (!link) return;
    if (!first && link.span.start === start) {
      first = link;
      start = link.span.end;
    } else if (!last && link.span.end === end) {
      last = link;
      end = link.span.start;
    } else return;
    score -= link.score + 1;
    evidence -= evidenceLength(link) + 1;
  }
  const bare = { ...synsem, cont: { ...cont, coordinationMarker: undefined, instructionRelationMarkers: undefined } };
  search: for (const other of list) {
    if (other.span.start !== start || other.span.end !== end ||
        other.score !== score || sourceEvidenceLength(other) !== evidence) continue;
    const match = sourceSynsem(other)!, prior = match.cont.eventSelections;
    if (head.dose && (head.dose !== match.head.dose || head.schedule !== match.head.schedule ||
        action !== match.valence.instructionActions![0])) continue;
    if (events?.length !== prior?.length || !sameMembers(action.args, match.valence.instructionActions![0].args)) continue;
    if (events && prior) for (let i = 0; i < events.length; i++) if (events[i].source !== prior[i].source) continue search;
    if (!equalSynsemMeaning(match, bare)) continue;
    const local = fixedParts(table, other)!;
    if (first) recordParts(table, sign, fixedParts(table, first)!, last ? [other, last] : local.parts);
    else if (last) recordParts(table, sign, local, fixedParts(table, last)!.parts);
    return;
  }
  // A later appended endpoint can satisfy only an exhausted search. An
  // existing first match remains the same original witness after append.
  observe?.(() => list.length, list, "length");
}

export function recordSelectedProcedure(table: SelectedProcedureRuns,
  left: ProcedureOperand, right: ProcedureOperand, sign: ProcedureOperand): void {
  left = nativeSourceIdentity(left);
  right = nativeSourceIdentity(right);
  sign = nativeSourceIdentity(sign);
  const m = sourceSynsem(sign), l = sourceSynsem(left), r = sourceSynsem(right);
  if ("synsem" in sign && "synsem" in left && "synsem" in right &&
      sign.type === "coordination-phrase" && m!.cont.scopedAdministrations?.length === 2 &&
      !m!.cont.coordinationMarker && !m!.nonlocal?.scopeRequirements?.length &&
      l!.cont.scopeClosed && r!.cont.scopeClosed)
    guardedPair(table, left, right, sign);
  if (sign.type === "clause-sign" || sign.type === "phrase-sign" || !closedRunSource(sign, table)) return;
  // A newly bound Event is a one-Action endpoint even before its Sign is
  // requested. Publish it before testing whether both inputs are closed run
  // parts: its unowned Event daughter makes this binding a new atom.
  if (m && (m.cont.eventSelections || m.head.dose)) boundEndpoint(table, sign, m);
  const a = fixedParts(table, left);
  if (!a) return;
  const b = fixedParts(table, right);
  if (!b) return;
  // A new Event binding, Action refinement or directive replacement creates
  // a new atom, even when the eventual wording is identical.
  if ((m?.cont.scopedAdministrations || l?.cont.scopedAdministrations || r?.cont.scopedAdministrations) && (
      !unchangedMembers(m?.cont.scopedAdministrations, l?.cont.scopedAdministrations, r?.cont.scopedAdministrations) ||
      !unchangedMembers(m?.valence.instructionConditionAntecedents, l?.valence.instructionConditionAntecedents,
        r?.valence.instructionConditionAntecedents))) return;
  const mh = sourceHead(sign), lh = sourceHead(left), rh = sourceHead(right);
  if (table.preserveHead && (rh.dose || lh.dose !== mh.dose ||
      lh.method && mh.method !== lh.method || lh.schedule && mh.schedule !== lh.schedule)) return;
  const site = sourceSite(left), target = sourceSite(right);
  if (site && target || sourceSite(sign) !== (site ?? target) ||
      !unchangedMembers(sourceMembers(sign, "instructionActions"), sourceMembers(left, "instructionActions"), sourceMembers(right, "instructionActions")) ||
      !unchangedMembers(sourceMembers(sign, "instructionDirectives"), sourceMembers(left, "instructionDirectives"), sourceMembers(right, "instructionDirectives")) ||
      !unchangedMembers(sourceMembers(sign, "instructions"), sourceMembers(left, "instructions"), sourceMembers(right, "instructions")) ||
      !unchangedMembers(sourceEvents(sign), sourceEvents(left), sourceEvents(right))) return;
  recordParts(table, sign, a, b.parts);
}

function selectedPrefix(
  table: SelectedProcedureRuns, prefix: ProcedurePrefix,
  parts: SourceVector<ProcedureOperand>, create: boolean
): ProcedurePrefix | undefined {
  const reader = new SourceCursor(parts), observe = table.accept?.observeLive;
  for (let i = 0; i < parts.length; i++) {
    const part = nativeSourceIdentity(reader.next()!), parent = prefix;
    if (!create) observe?.(() => parent.next, parent, "next");
    const known = parent.next;
    if (!create && known) observe?.(() => known.get(part), known, part);
    let next = known?.get(part);
    if (!next) {
      if (!create) return;
      let rows = parent.next;
      if (!rows) {
        parent.next = rows = new Map();
        table.writeLiveProperty?.(parent, "next", undefined, rows);
      }
      rows.set(part, next = {});
      table.writeLiveProperty?.(rows, part, undefined, next);
    }
    prefix = next;
  }
  return prefix;
}

function recordParts(table: SelectedProcedureRuns, sign: ProcedureOperand, a: SelectedRun,
  tail: SourceVector<ProcedureOperand>): void {
  const prefix = selectedPrefix(table, a.prefix, tail, true)!;
  const witness = nativeSourceIdentity(sign), previousWitness = prefix.witness;
  prefix.witness = witness;
  prefix.lifetime = table.accept?.retainResultWitness?.(witness);
  table.writeLiveProperty?.(prefix, "witness", previousWitness, witness);
  const previous = table.selected.get(witness);
  const selected = { prefix, parts: new JoinedVector(a.parts, tail) };
  table.selected.set(witness, selected);
  table.writeLiveProperty?.(table.selected, witness, previous, selected);
}

export function admittedSelectedProcedure(table: SelectedProcedureRuns,
  left: ProcedureOperand, right: ProcedureOperand): boolean {
  left = nativeSourceIdentity(left);
  right = nativeSourceIdentity(right);
  if ("synsem" in left && "synsem" in right && left.synsem.cont.scopeClosed && right.synsem.cont.scopeClosed) {
    table.accept?.observeLive?.(() => table.markers, table, "markers");
    if (table.markers && guardedPair(table, left, right)) return true;
  }
  const observe = table.accept?.observeLive;
  observe?.(() => table.selected.get(left), table.selected, left);
  const a = table.selected.get(left);
  if (!a) return false;
  if (!a.prefix.next) {
    observe?.(() => a.prefix.next, a.prefix, "next");
    return false;
  }
  observe?.(() => table.selected.get(right), table.selected, right);
  const b = table.selected.get(right);
  // An unknown right daughter can still be the last indivisible source.
  const prefix = selectedPrefix(table, a.prefix, b ? b.parts : [right], false);
  if (!prefix) return false;
  observe?.(() => prefix.witness, prefix, "witness");
  const sign = prefix.witness, lifetime = prefix.lifetime;
  if (!sign || sign.score !== left.score + right.score + 1 ||
      sourceEvidenceLength(sign) !== sourceEvidenceLength(left) + sourceEvidenceLength(right) + 1) return false;
  // Equivalent native Work can leave its source record behind after
  // a chart grant releases. A dead or not-yet-published record cannot
  // suppress this exact join. A live one can be used only until retirement.
  if (lifetime && !lifetime.current(observe)) return false;
  // An endpoint recorded through its complement can have the same
  // argument sequence as the marked head. Keep both typed mothers.
  if (table.terminalSites && (left.type === "connector-sign" || right.type === "connector-sign") &&
      sign.type !== "head-marker-phrase") return false;
  const site = sourceSite(left), target = sourceSite(right);
  if (site?.attachmentClass === "administration") return false;
  if (target?.attachmentClass === "administration") {
    const l = sourceHead(left), r = sourceHead(right), bound = sourceHead(sign);
    if (l.method || l.dose || l.schedule || l.route || bound.method !== r.method || bound.dose !== r.dose ||
        bound.schedule !== r.schedule || bound.route !== r.route) return false;
  }
  return !(site && target) && sourceSite(sign) === (site ?? target) &&
    (!site?.treatmentLocus || !hasTreatmentSiteDaughters(left, right));
}

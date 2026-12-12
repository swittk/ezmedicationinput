import { equalSynsemMeaning } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import { prepareInstructionCandidates } from "./procedural-context";
import { selectedDirectiveClosure } from "./unification";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Step { start: number; end: number; origin: AdviceFrame; after?: HpsgSign }

function programLink(row: Inventory[number]): HpsgSign | undefined {
  const sign = row?.length === 1 ? row[0].sign : undefined;
  const markers = sign?.synsem.cont.instructionRelationMarkers;
  return sign?.type === "connector-sign" && !sign.synsem.cont.coordinationMarker && markers?.length === 1 &&
    markers[0].kind === AdviceRelation.Then ? sign : undefined;
}
function independent(sign: HpsgSign): boolean {
  const { head, valence: v, cont: c, nonlocal } = sign.synsem;
  const route = head.route, implied = head.method?.procedureHead ? head.method.sourceRange : sign.type === "site-sign" ? v.site?.range : undefined;
  return Boolean(!head.dose && !head.schedule && (!head.method || head.method.headClass === "procedure" || head.method.procedureHead) &&
    !head.method?.doseReference && (!route || route.sourceRange && implied && !route.productFormKey && !route.sourceRanges?.length &&
      route.sourceRange.start === implied.start && route.sourceRange.end === implied.end) &&
    !v.instructionAmounts?.length && !v.instructionSupports?.length && !v.prn && !v.instructionReferences?.length && !v.instructionCondition &&
    !v.instructionConditionAntecedents?.length && !v.instructionWithholding?.length && !v.relativeInterval &&
    !c.guard && !c.condition && !c.clinicalAdjunct && !c.scopedAdministrations?.length && !c.utterance &&
    !sign.selectedScheduleDaughters?.length && !nonlocal?.scopeRequirements?.length);
}

/** A local elapsed measure may also have a schedule reading. Outside that
 * bound complement, a competing dose, site, guard or clock needs its own chart. */
function closedProcedureStep(starts: Inventory, start: number, end: number, frame: AdviceFrame, first: boolean): boolean {
  let elapsedEnd = start;
  for (let i = start; i < end; i++) {
    const row = starts[i];
    if (!row) continue;
    for (const { sign } of row) {
      const argument = sign?.synsem.valence.nominalArgument;
      if (sign?.type === "procedure-duration-sign" && argument?.role === AdviceArgumentRole.Duration &&
          argument.quantity && frame.args.indexOf(argument) >= 0) elapsedEnd = sign.span.end;
    }
    for (const { sign } of row) {
      if (!sign) continue;
      const { head, valence, cont, nonlocal } = sign.synsem;
      if (sign.span.end > end || sign.warnings?.length || sign.selectedScheduleDaughters?.length ||
          head.method?.doseReference ||
          valence.site || valence.prn || valence.instructionCondition ||
          valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.modality || w.frame.polarity) ||
          cont.guard || cont.condition || cont.clinicalAdjunct ||
          cont.eventSelections?.some(e => !first || e.representation !== "instruction" || e.kind !== "complement" || e.daughters.length !== 1) ||
          cont.coordinationMarker || cont.eventSyntax?.kind === "connector" ||
          nonlocal?.scopeRequirements?.length || valence.instructionActions?.some(f =>
            selectedActionOrigin(f) !== selectedActionOrigin(frame))) return false;
      const route = head.route;
      if (route && !(head.method?.sourceRange && equalStructuredValues(route.sourceRange, head.method.sourceRange)) &&
          !(first && i === start && route.productFormKey && row.some(({ sign: method }) => method?.type === "method-sign" &&
            method.synsem.head.route?.code === route.code && equalStructuredValues(method.synsem.head.route.sourceRange, route.sourceRange))))
        return false;
      if (head.dose || head.schedule) {
        if (head.dose?.unit || head.dose?.actionBinding) return false;
        if (sign.span.end > elapsedEnd) {
          const duration = valence.temporal?.durations?.[0];
          if (duration?.kind !== "duration" || duration.relation !== AdviceRelation.For || duration.selectedScope ||
              !starts[i + 1]?.some(({ sign: measure }) => {
                const arg = measure?.synsem.valence.nominalArgument;
                return measure?.type === "procedure-duration-sign" && measure.span.end === sign.span.end &&
                  arg?.role === AdviceArgumentRole.Duration && arg.quantity && frame.args.indexOf(arg) >= 0;
              })) return false;
        }
      }
    }
  }
  return true;
}

interface PrecededProcedure {
  start: number;
  end: number;
  origin: AdviceFrame;
  before: HpsgSign;
  prefix: HpsgSign;
}

/** A sequence marker may select the next procedural Method. That signed
 * procedure can then take the following support boundary before the full
 * cadence attaches to the preceding program. */
function markedSupportRecipient(context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  tail: PrecededProcedure, boundary: HpsgSign): HpsgSign | undefined {
  let method: HpsgSign | undefined;
  for (const { sign } of starts[tail.start] ?? []) {
    if (sign?.type !== "method-sign" || sign.synsem.valence.instructionActions?.length !== 1 ||
        selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== tail.origin) continue;
    if (method || !sign.synsem.head.method?.procedureHead) return;
    method = sign;
  }
  if (!method) return;
  let marked = adjacent.combine(context, tail.before, method);
  if (!marked) return;
  if (method.span.end < tail.end) {
    let complement: HpsgSign | undefined;
    for (const { sign } of starts[method.span.end] ?? []) {
      if (sign?.type !== "instruction-sign" || sign.span.end !== tail.end) continue;
      if (complement) return;
      complement = sign;
    }
    if (!complement) return;
    marked = adjacent.combine(context, marked, complement);
    if (!marked) return;
  }
  return adjacent.combine(context, marked, boundary);
}

/** A specific procedural Method followed by an unqualified support Method
 * can take the latter's sole counted cadence. Complete each intervening
 * action at its own source, using the same HPSG productions as the agenda. */
export function scheduledProcedureRoot(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  if (!starts[0]?.some(({ sign }) => sign?.type === "method-sign" && sign.synsem.head.method?.procedureHead)) return;
  const actions = prepareInstructionCandidates(context).actions, last = actions[actions.length - 1];
  if (actions.length < 2 || last.frame.args.length || last.frame.modality || last.frame.polarity || last.dose) return;
  const { tokens, limit } = context, selected: AdviceFrame[] = [];
  let onset = limit;
  while (onset && tokens[onset - 1].sourceEnd > last.frame.span.end) onset--;
  if (!onset || onset === limit || tokens[onset - 1].sourceEnd !== last.frame.span.end) return;
  let cadence: HpsgSign | undefined;
  for (const { sign } of starts[onset] ?? []) {
    const s = sign?.synsem.head.schedule;
    if (sign?.type !== "schedule-sign" || sign.span.end !== limit || !s?.frequency || !s.period) continue;
    if (cadence || !s.sourceRanges?.length || Object.keys(s).some(k => s[k as keyof typeof s] !== undefined &&
      k !== "frequency" && k !== "period" && k !== "periodUnit" && k !== "sourceRanges" && k !== "timingCode")) return;
    cadence = sign;
  }
  if (!cadence) return;
  for (let i = onset; i < limit; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont } = sign.synsem;
    if (head.method || head.dose?.unit || valence.site || valence.prn || valence.instructionCondition ||
        cont.guard || cont.coordinationMarker || valence.instructionActions?.length || cont.eventSelections?.length) return;
  }
  let start = 0, root: HpsgSign | undefined, prefix: HpsgSign | undefined;
  let previous: PrecededProcedure | undefined;
  for (const action of actions) {
    const preceding = root;
    let before: HpsgSign | undefined;
    const frame = action.frame, first = !root, support = action === last;
    if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality || action.dose ||
        !support && (!action.definition?.procedural || !frame.args.length)) return;
    if (tokens[start]?.sourceStart !== frame.span.start) {
      const marker = programLink(starts[start]);
      if (!marker || !root || tokens[marker.span.end]?.sourceStart !== frame.span.start) return;
      before = marker;
      const marked = adjacent.combine(context, root, marker);
      if (!marked && support && previous) {
        root = markedSupportRecipient(context, starts, adjacent, previous, marker);
        prefix = previous.prefix;
      } else root = marked;
      if (!root) return;
      start = marker.span.end;
    }
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < frame.span.end) end++;
    if (tokens[end - 1]?.sourceEnd !== frame.span.end || !closedProcedureStep(starts, start, end, frame, first)) return;
    let step: HpsgSign | undefined;
    for (const { sign } of starts[start] ?? []) {
      if (!sign || sign.synsem.valence.instructionActions?.length !== 1 ||
          selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== selectedActionOrigin(frame)) continue;
      if (first || support) {
        if (sign.type !== "method-sign") continue;
        const method = sign.synsem.head.method;
        if (!method || (support ? !method.supportVerb || sign.span.end !== end :
          !method.procedureHead || method.supportVerb || method.headClass !== "administration")) return;
      } else if (sign.type !== "instruction-sign" || sign.span.end !== end ||
          sign.consumedTokenIndices.length !== end - start) continue;
      if (step) return;
      step = sign;
    }
    if (!step) return;
    if (step.span.end < end) {
      let argument: HpsgSign | undefined;
      for (const { sign } of starts[step.span.end] ?? []) {
        const events = sign?.synsem.cont.eventSelections;
        if (sign?.span.end !== end || events?.length !== 1 || events[0].representation !== "instruction") continue;
        if (argument) return;
        argument = sign;
      }
      if (!argument) return;
      step = adjacent.combine(context, step, argument);
      if (!step) return;
    }
    const local = step.synsem.valence.instructionActions;
    if (local?.length !== 1 || step.span.end !== end || selectedActionOrigin(local[0]) !== selectedActionOrigin(frame)) return;
    selected.push(local[0]);
    if (action === actions[actions.length - 2] && before && preceding)
      previous = { start, end, origin: selectedActionOrigin(frame), before, prefix: preceding };
    root = root ? adjacent.combine(context, root, step) : step;
    if (!root) return;
    start = end;
  }
  if (!root || start !== onset) return;
  let final = adjacent.combine(context, root, cadence);
  if (final && prefix) final = adjacent.combine(context, prefix, final);
  const s = final?.synsem, frames = s?.valence.instructionActions;
  if (!final || !s?.head.method || s.cont.utterance || s.head.dose || frames?.length !== selected.length ||
      !selectedActionOwnsMethod(selected[0], s.head.method) || !equalStructuredValues(s.head.schedule, cadence.synsem.head.schedule) ||
      frames.some((f, i) => selectedActionOrigin(f) !== selectedActionOrigin(selected[i]) ||
        !equalStructuredValues(f.args, selected[i].args)) || !selectedDirectiveClosure(final).closed) return;
  return final;
}

/** Explicitly empty nonlocal projection and absence expose no dependency. */
function emptyNonlocal(s: HpsgSynsem): boolean {
  const value = s.nonlocal;
  if (!value) return false;
  for (const key in value) if (value[key as keyof typeof value] !== undefined) return false;
  return true;
}

/** Closed actions expose only their real sequence links. Resolve all
 * local valence before connecting the independently authored steps. */
export function procedureSequenceDomains(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens, limit } = context, steps: Step[] = [];
  let trailing: HpsgSign | undefined;
  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, extent = 0;
    for (const { sign } of starts[start] ?? []) {
      const a = sign?.synsem.valence.instructionActions;
      if (!sign || !independent(sign) || a?.length !== 1 || a[0].span.start !== tokens[start].sourceStart ||
          !a[0].args.length || a[0].modality || a[0].polarity || a[0].force !== AdviceForce.Sequence) return;
      const owner = selectedActionOrigin(a[0]);
      if (origin && (origin !== owner || extent !== a[0].span.end)) return;
      origin = owner;
      extent = a[0].span.end;
    }
    if (!origin) return;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < extent) end++;
    if (tokens[end - 1].sourceEnd !== extent) return;
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || !independent(sign) || sign.synsem.cont.instructionRelationMarkers?.length) return;
      if (i !== start && sign.type === "site-sign" && sign.synsem.head.route) {
        const local = sign.synsem.valence.site;
        if (!local?.range || !origin.args.some(arg => arg.role === AdviceArgumentRole.Site &&
            arg.span && arg.span.start <= local.range!.start && arg.span.end === local.range!.end &&
            arg.coding?.code === local.coding?.code && arg.coding?.system === local.coding?.system)) return;
      }
      if (i !== start && sign.synsem.valence.instructionActions?.length) return;
    }
    const marker = programLink(starts[end]);
    if (end !== limit && !marker) return;
    if (marker?.span.end === limit) trailing = marker;
    steps.push({ start, end, origin, after: trailing ? undefined : marker });
    start = marker?.span.end ?? end;
  }
  if (steps.length < 2) return;

  const domain = new Int32Array(limit), ends = new Uint8Array(limit + 1);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    domain.fill(step.end, i ? steps[i - 1].end : 0, step.end);
    ends[step.end] = 1;
    if (step.after) ends[step.after.span.end] = 1;
  }
  ends[limit] = 1;
  let separated = true;
  return {
    completeProduct(inventory: Inventory, unique: (signs: HpsgSign[]) => HpsgSign | undefined) {
      separated = false;
      const terminals: HpsgSign[] = [];
      for (const step of steps) {
        const alternatives: HpsgSign[] = [], carrierViews: HpsgSign[] = [];
        for (const { sign } of inventory[step.start] ?? []) {
          if (!sign || sign.span.end !== step.end || !independent(sign) ||
              sign.consumedTokenIndices.length !== step.end - step.start || !selectedDirectiveClosure(sign).closed ||
              sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.instructionRelations?.length) continue;
          const frames = sign.synsem.valence.instructionActions;
          if (frames?.length !== 1 || selectedActionOrigin(frames[0]) !== step.origin) continue;
          (sign.synsem.head.method ? carrierViews : alternatives).push(sign);
        }
        let witness = unique(alternatives);
        if (!witness) {
          // A duplicate lexical view can already carry the same complete
          // Action without exposing its selected local Site in SYNSEM.
          // Keep the actual Site carrier, but never invent a new one.
          const signed = alternatives.filter(sign => !!sign.synsem.valence.site);
          const typed = unique(signed);
          if (!typed || !typed.synsem.valence.site?.actionOwner) return;
          const sem = typed.synsem;
          const local = sem.valence.site;
          const frame = sem.valence.instructionActions![0];
          const range = local!.range;
          if (!range || local!.treatmentLocus || local!.administrationOwner || local!.coordination ||
              local!.destination || local!.restrictions?.length || local!.actionOwner !== frame) return;
          const carried = frame.args.some(a => a.role === AdviceArgumentRole.Site &&
            a.span?.start === range.start && a.span.end === range.end &&
            a.coding?.system === local!.coding?.system && a.coding?.code === local!.coding?.code);
          if (!carried) return;
          const projected = { ...sem, valence: { ...sem.valence, site: undefined },
            nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal };
          for (const option of alternatives) {
            if (option === typed) continue;
            if (option.synsem.valence.site || option.warnings?.length ||
                !equalSynsemMeaning(emptyNonlocal(option.synsem)
                  ? { ...option.synsem, nonlocal: undefined } : option.synsem, projected)) return;
          }
          witness = typed;
        }
        const selected = witness.synsem.valence.instructionActions![0];
        // A procedural Method carrier cannot supply Time/Amount here. It
        // can be dropped only if the same native Action and all authored
        // arguments are retained by the complete methodless constituent.
        for (const view of carrierViews) {
          const frame = view.synsem.valence.instructionActions![0];
          if (frame.span.end !== selected.span.end ||
              !equalStructuredValues(frame.predicate, selected.predicate) ||
              !equalStructuredValues(frame.args, selected.args) || view.synsem.cont.eventSelections?.length) return;
        }
        const site = witness.synsem.valence.site;
        if (!site) { terminals.push(witness); continue; }
        const frame = witness.synsem.valence.instructionActions![0];
        if (!site.range || site.administrationOwner || site.treatmentLocus || site.coordination || site.restrictions?.length ||
            site.actionOwner && selectedActionOrigin(site.actionOwner) !== step.origin ||
            !frame.args.some(arg => arg.role === AdviceArgumentRole.Site &&
              arg.span?.start === site.range!.start && arg.span.end === site.range!.end &&
              arg.coding?.code === site.coding?.code && arg.coding?.system === site.coding?.system)) return;
        terminals.push(witness);
      }
      let root = terminals[0];
      for (let i = 1; i < steps.length; i++) {
        const marked = adjacent.combine(context, root, steps[i - 1].after!);
        const joined = marked && adjacent.combine(context, marked, terminals[i]);
        if (!joined) return;
        root = joined;
      }
      return trailing ? adjacent.combine(context, root, trailing) : root;
    },
    admits(start: number, end: number): boolean {
      return end <= domain[start] || !separated && (!start && !!ends[end] || domain[start] === 0);
    },
    unrestricted(start: number, end: number): boolean { return end <= domain[start]; },
    owns(sign: HpsgSign): boolean {
      const a = sign.synsem.valence.instructionActions, edges = sign.synsem.cont.instructionRelations;
      if (a?.length !== steps.length || edges?.length !== steps.length - 1 ||
          sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.valence.prn) return false;
      for (let i = 0; i < steps.length; i++) {
        if (selectedActionOrigin(a[i]) !== steps[i].origin || a[i].span.end !== tokens[steps[i].end - 1].sourceEnd) return false;
        if (!i) continue;
        const edge = edges[i - 1], anchor = steps[i - 1].after!.synsem.cont.instructionRelationMarkers![0];
        if (edge.implicit !== anchor.implicit || edge.kind !== AdviceRelation.Then || edge.sourceRange !== anchor.sourceRange ||
            edge.from.action !== a[i - 1] || edge.to.action !== a[i]) return false;
      }
      return true;
    }
  };
}

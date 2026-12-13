import { selectedUnitPeriod } from "./quantity-lexicon";
import { resolveMedicationInstructionAction } from "../instruction-action-terminology";
import { ownsSealedIndication } from "./sealed-indication";
import { implicitCoordinationDelimiter } from "./action-scope";
import { independentlyTimedAction, postposedNeed, terminalDelimiter, utteranceLink } from "./utterance";
import { completeClosedNativeProduct, joinIndependentOperands, joinLinkedOperands } from "./closed-native-product";
import { equalSynsemMeaning } from "./native-relation-admission";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../types";
import { intrinsicActionDirective, selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import { prepareInstructionCandidates } from "./procedural-context";
import { selectedDirectiveClosure } from "./unification";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Inventory = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Step { start: number; end: number; origin: AdviceFrame; cadence?: HpsgSign; link?: HpsgSign }

function programLink(row: Inventory[number]): HpsgSign | undefined {
  const sign = row?.length === 1 ? row[0].sign : undefined;
  const markers = sign?.synsem.cont.instructionRelationMarkers;
  return sign?.type === "connector-sign" && !sign.synsem.cont.coordinationMarker && markers?.length === 1 &&
    markers[0].kind === AdviceRelation.Then ? sign : undefined;
}

/** The Action already selects this terminal argument. A separate
 * cadence past the end of the Action still requires scope resolution. */
function localTime(frame: AdviceFrame) {
  const [object, time] = frame.args;
  return frame.args.length === 2 && object.role === AdviceArgumentRole.Object && !object.relation &&
    object.span && time.role === AdviceArgumentRole.Time && time.span && time.span.start >= object.span.end &&
    time.span.end === frame.span.end ? time : undefined;
}

function independent(sign: HpsgSign, owner?: AdviceFrame): boolean {
  const { head, valence: v, cont: c, nonlocal } = sign.synsem;
  const frame = v.instructionActions?.[0], method = head.method, route = head.route;
  // A short Method and its direct complement select the same signed
  // occurrence. The support port can refer only to that same head.
  const time = owner && localTime(owner);
  const projected = !!method && !!frame &&
    v.instructionActions?.length === 1 && (frame.args.length === 1 || !!time) && frame.args[0].role === AdviceArgumentRole.Object &&
    !frame.args[0].relation && (!!time || frame.args[0].span?.end === frame.span.end) && selectedActionOwnsMethod(frame, method) &&
    !!method.sourceRange && equalStructuredValues(method.sourceRange, intrinsicActionDirective(frame)?.head);
  const implied = method?.procedureHead || projected ? method?.sourceRange : sign.type === "site-sign" ? v.site?.range : undefined;
  const ranges = head.schedule?.sourceRanges;
  const local = owner && time && ranges?.length === 1 && ranges[0].start >= owner.args[0].span!.end &&
    ranges[0].end === owner.span.end && (head.schedule?.timeOfDay?.length === 1 &&
      v.temporal?.clocks?.length === 1 || head.schedule?.when?.length === 1 && v.temporal?.eventAnchors?.length === 1);
  return Boolean(!head.dose && (!head.schedule || local) && (!method || method.headClass === "procedure" || method.procedureHead || projected) &&
    !head.method?.doseReference && (!route || route.sourceRange && implied && !route.productFormKey && !route.sourceRanges?.length &&
      route.sourceRange.start === implied.start && route.sourceRange.end === implied.end) &&
    !v.instructionAmounts?.length && (!v.instructionSupports?.length ||
      projected && v.instructionSupports.length === 1 && v.instructionSupports[0].frame === frame &&
      equalStructuredValues(v.instructionSupports[0].sourceRange, method?.sourceRange)) &&
    !v.prn && !v.instructionReferences?.length && !v.instructionCondition &&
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

function ownsProcedureSite(argument: AdviceFrame["args"][number], site: NonNullable<HpsgSynsem["valence"]["site"]>): boolean {
  // An article-bearing nominal keeps its whole selected argument; the
  // anatomical nucleus may retain the narrower range for lookup.
  const span = argument.span, range = site.range, nominal = site.nominalRange;
  return !!(argument.role === AdviceArgumentRole.Site && span && range &&
    span.end === range.end && (span.start === range.start ||
      nominal?.start === span.start && nominal.end === span.end && nominal.start <= range.start) &&
    argument.coding?.code === site.coding?.code && argument.coding?.system === site.coding?.system);
}

function procedureEventView(sem: HpsgSynsem): HpsgSynsem {
  const actions = sem.valence.instructionActions, instructions = sem.valence.instructions;
  const action = actions?.length === 1 ? actions[0] : undefined;
  const selected = !action || !instructions ? instructions : instructions.filter(instruction =>
    instruction.attachment !== "independent" || instruction.text !== action.sourceText ||
    instruction.frames?.length !== 1 || !equalStructuredValues(instruction.frames[0], action) ||
    Object.keys(instruction).some(key => key !== "text" && key !== "attachment" && key !== "frames"));
  // Compare native closed carrier views only. A verbatim shadow of the
  // selected Action does not provide a second utterance or application.
  return { ...sem, valence: { ...sem.valence, site: undefined,
    instructions: selected?.length ? selected : undefined },
    nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal };
}

/** Closed actions expose only their real sequence links. Resolve all
 * local valence before connecting the independently authored steps. */
export function procedureSequenceDomains(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance?: HpsgPhraseRule<HpsgClauseContext>, native = false) {
  const { tokens, limit } = context, steps: Step[] = [];
  if (native && utterance && context.clinicalCache.explicitConjunction) {
    const product = closedCoordinatedProcedures(context, starts, adjacent, utterance);
    if (product) return product;
  }
  let mixedMethods = false, timed = false;
  let markedAction: AdviceFrame | undefined;
  let trailing: HpsgSign | undefined;
  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, extent = 0;
    for (const { sign } of starts[start] ?? []) {
      const a = sign?.synsem.valence.instructionActions;
      if (!sign || a?.length !== 1 || a[0].span.start !== tokens[start].sourceStart ||
          !a[0].args.length || a[0].modality || a[0].polarity || a[0].force !== AdviceForce.Sequence) return;
      const owner = selectedActionOrigin(a[0]);
      if (origin && (origin !== owner || extent !== a[0].span.end)) return;
      const method = sign.synsem.head.method;
      if (method && !method.procedureHead && method.headClass === "administration") mixedMethods = true;
      origin = owner;
      extent = a[0].span.end;
    }
    if (!origin || markedAction && markedAction !== origin) return;
    markedAction = undefined;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < extent) end++;
    if (tokens[end - 1].sourceEnd !== extent) return;
    let cadence: HpsgSign | undefined;
    if (utterance && origin.predicate.semanticClass === "administration" && origin.args.length === 1 &&
        (origin.args[0].role === AdviceArgumentRole.Object || origin.args[0].role === AdviceArgumentRole.Amount)) {
      for (const { sign } of starts[end] ?? []) {
        if (!sign || !sign.synsem.valence.temporal?.independentCadence ||
            sign.span.end !== limit && !starts[sign.span.end]?.some(d => d.sign && utteranceLink(d.sign))) continue;
        const ranges = sign.synsem.head.schedule?.sourceRanges;
        if (cadence || ranges?.length !== 1 || ranges[0].start !== tokens[end].sourceStart ||
            ranges[0].end !== tokens[sign.span.end - 1].sourceEnd) return;
        cadence = sign;
      }
    }
    if (steps.length && !!cadence !== timed) return;
    if (cadence) { timed = true; end = cadence.span.end; }
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || sign.synsem.cont.instructionRelationMarkers?.length) return;
      if (timed) {
        const v = sign.synsem.valence;
        if (v.instructionCondition || v.prn || v.instructionReferences?.length || sign.synsem.cont.guard ||
            sign.synsem.nonlocal?.scopeRequirements?.length || sign.warnings?.length ||
            v.instructionActions?.some(a => selectedActionOrigin(a) !== origin)) return;
        continue;
      }
      if (!independent(sign, origin)) return;
      if (i !== start && sign.type === "site-sign" && sign.synsem.head.route) {
        const local = sign.synsem.valence.site;
        if (!local?.range || !origin.args.some(arg => arg.role === AdviceArgumentRole.Site &&
            arg.span && arg.span.start <= local.range!.start && arg.span.end === local.range!.end &&
            arg.coding?.code === local.coding?.code && arg.coding?.system === local.coding?.system)) return;
      }
      if (i !== start && sign.synsem.valence.instructionActions?.length) return;
    }
    // A marker and its following instruction can form a lexical
    // constituent too. That view must still point to the next actual
    // Action. Keep its explicit link, including attached punctuation.
    let marker: HpsgSign | undefined;
    if (end < limit) {
      for (const { sign } of starts[end] ?? []) {
        if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
        if (sign.type === "instruction-sign" && sign.synsem.valence.instructionActions?.length === 1) {
          if (markedAction || sign.synsem.valence.instructionCondition || sign.synsem.valence.prn ||
              sign.synsem.head.dose || sign.synsem.head.schedule || sign.synsem.cont.guard) return;
          markedAction = selectedActionOrigin(sign.synsem.valence.instructionActions[0]);
          continue;
        }
        if (timed && sign.type === "event-coordinator-sign") {
          if (sign.span.end !== end + 1) return;
          continue;
        }
        const link = utteranceLink(sign);
        if (marker || !link || link.condition || !timed &&
            (!sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.coordinationMarker &&
              !implicitCoordinationDelimiter(sign))) return;
        marker = sign;
      }
      if (!marker) return;
      for (let i = end + 1; i < marker.span.end; i++) for (const { sign } of starts[i] ?? [])
        if (!sign || sign.span.end !== marker.span.end || utteranceLink(sign)?.kind !== utteranceLink(marker)?.kind) return;
      if (markedAction && markedAction.span.start !== tokens[marker.span.end]?.sourceStart) return;
      if (marker.span.end === limit) trailing = marker;
    }
    steps.push({ start, end, origin, cadence, link: trailing ? undefined : marker });
    start = marker?.span.end ?? end;
  }
  if (steps.length < 2 || timed && trailing && !terminalDelimiter(trailing)) return;

  const domain = new Int32Array(limit), ends = new Uint8Array(limit + 1);
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    domain.fill(step.end, step.start, step.end);
    ends[step.end] = 1;
    if (step.link) ends[step.link.span.end] = 1;
  }
  ends[limit] = 1;
  const reduce: typeof joinIndependentOperands = (members, attach) =>
    joinLinkedOperands(members, i => {
      const marker = steps[i].link, link = marker && utteranceLink(marker);
      return link?.kind === "independent" ? undefined : link?.kind;
    }, attach);
  const independentBoundaries = !!utterance && steps.every(step =>
    !step.link || step.link.synsem.cont.instructionRelationMarkers?.[0]?.implicit === true);
  let separated = true;
  // Once a projected Time has been chosen, validate that exact source
  // and owner again on the mother before accepting the product.
  const projected = steps.some(step => localTime(step.origin));
  const daughters = projected ? new WeakMap<HpsgSign, { left: HpsgSign; right: HpsgSign }>() : undefined;
  let selectedSteps: HpsgSign[] | undefined;
  let certifiedCourse: HpsgSign | undefined;
  return {
    retainDaughters: daughters ? (sign: HpsgSign, left: HpsgSign, right: HpsgSign) => {
      if (separated && (sign.synsem.head.schedule || sign.synsem.cont.eventSelections?.length))
        daughters.set(sign, { left, right });
    } : undefined,
    admitsStaged: timed ? (start: number, end: number) => !separated || end <= domain[start] : undefined,
    completeProduct(inventory: Inventory, unique: (signs: HpsgSign[]) => HpsgSign | undefined) {
      separated = false;
      if (timed && utterance) {
        certifiedCourse = completeClosedNativeProduct(steps, inventory, (sign, step) =>
          independentlyTimedAction(sign) && selectedActionOrigin(sign.synsem.valence.instructionActions![0]) === step.origin &&
          equalStructuredValues(sign.synsem.head.schedule, step.cadence!.synsem.head.schedule),
          unique, (a, b) => utterance.combine(context, a, b), reduce);
        if (certifiedCourse && trailing) certifiedCourse = utterance.combine(context, certifiedCourse, trailing);
        return certifiedCourse;
      }
      const terminals: HpsgSign[] = [], administered: HpsgSign[] = [];
      let needsNativeCarrier = false;
      let carrier: HpsgSign | undefined, position = -1, loss = Infinity, extra = Infinity, routed = false;
      const localView = (sem: HpsgSynsem): HpsgSynsem => ({
        ...sem, valence: { ...sem.valence, site: undefined },
        nonlocal: emptyNonlocal(sem) ? undefined : sem.nonlocal
      });
      let closedTail = false;
      for (const step of steps) {
        const alternatives: HpsgSign[] = [], carrierViews: HpsgSign[] = [];
        for (const { sign } of inventory[step.start] ?? []) {
          if (!sign || sign.span.end !== step.end || !independent(sign, step.origin) ||
              sign.consumedTokenIndices.length !== step.end - step.start || !selectedDirectiveClosure(sign).closed ||
              sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.instructionRelations?.length) continue;
          const frames = sign.synsem.valence.instructionActions;
          if (frames?.length !== 1 || selectedActionOrigin(frames[0]) !== step.origin) continue;
          (sign.synsem.head.method ? carrierViews : alternatives).push(sign);
        }
        const time = localTime(step.origin);
        // The terminal delimiter can be selected on the last marked
        // constituent even when a combined schedule cannot take it.
        if (time && trailing && step.end === trailing.span.start) {
          const link = steps[terminals.length - 1].link!;
          let winner: HpsgSign | undefined;
          for (const local of [...carrierViews, ...alternatives]) {
            const marked = adjacent.combine(context, link, local);
            const complete = marked && adjacent.combine(context, marked, trailing);
            if (!complete) continue;
            if (winner) return;
            winner = complete;
          }
          if (!winner) return;
          terminals.push(winner);
          closedTail = true;
          continue;
        }
        if (time) {
          const selected = unique(carrierViews);
          const sem = selected?.synsem, clock = sem?.valence.temporal?.clocks?.[0];
          const events = sem?.cont.eventSelections;
          if (!selected || !sem || sem.head.method?.headClass !== "procedure" ||
              !equalStructuredValues(sem.head.method.sourceRange, intrinsicActionDirective(step.origin)?.head)) return;
          // Clock and Event sources outrank a verbatim instruction
          // with the same Action. A second reading can still own the
          // same clock while leaving the Method slot to another head.
          if (events?.length) {
            const event = events[0];
            if (events.length !== 1 || !event.owner || selectedActionOrigin(event.owner) !== step.origin ||
                event.source.start < step.origin.args[0].span!.end || event.source.end !== step.origin.span.end ||
                event.representation !== "instruction" || sem.head.schedule || clock) return;
            terminals.push(selected);
            continue;
          }
          if (clock) {
            if (!clock.owner || selectedActionOrigin(clock.owner) !== step.origin ||
                clock.selectedScope !== "procedure" || clock.arguments?.length !== 1 ||
                !equalStructuredValues(clock.arguments[0], time) ||
                !equalStructuredValues(sem.head.schedule?.sourceRanges?.[0], clock.sourceRange) ||
                !equalStructuredValues(sem.head.schedule?.timeOfDay, clock.values) ||
                sem.head.schedule?.attachmentClass !== "procedure") return;
            for (const other of alternatives) {
              if (!equalStructuredValues(other.synsem.valence.instructionActions, sem.valence.instructionActions) ||
                  other.synsem.head.schedule && !equalStructuredValues(other.synsem.head.schedule, sem.head.schedule)) return;
            }
            const scoped = alternatives.filter(t => !!t.synsem.head.schedule);
            if (!scoped.length) {
              terminals.push(selected);
              continue;
            }
            alternatives.length = 0;
            alternatives.push(...scoped);
          } else {
            const anchor = sem.valence.temporal?.eventAnchors;
            if (sem.head.schedule || anchor?.length !== 1 || !anchor[0].owner ||
                selectedActionOrigin(anchor[0].owner) !== step.origin) return;
          }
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
          const carried = frame.args.some(a => ownsProcedureSite(a, local!));
          if (!carried) return;
          const projected = localView(sem);
          for (const option of alternatives) {
            if (option === typed) continue;
            if (option.synsem.valence.site || option.warnings?.length) return;
            if (equalSynsemMeaning(localView(option.synsem), projected)) continue;
            if (!independentBoundaries ||
                !equalSynsemMeaning(procedureEventView(option.synsem), procedureEventView(sem))) return;
            needsNativeCarrier = true;
          }
          if (!frame.args.some(a => equalStructuredValues(a.span, local?.range) && ownsProcedureSite(a, local!))) {
            if (!independentBoundaries) return;
            needsNativeCarrier = true;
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
              !equalStructuredValues(frame.args, selected.args)) return;
          if (view.synsem.cont.eventSelections?.length) {
            if (!independentBoundaries ||
                !equalStructuredValues(view.synsem.cont.eventSelections, witness.synsem.cont.eventSelections)) return;
            needsNativeCarrier = true;
          }
        }
        const view = independentBoundaries ? unique(carrierViews) : undefined;
        const carrierSite = view?.synsem.valence.site;
        if (view?.synsem.head.method?.headClass === "administration" &&
            view.synsem.head.method.procedureHead && carrierSite?.range &&
            !carrierSite.administrationOwner && !carrierSite.treatmentLocus && !carrierSite.coordination &&
            !carrierSite.destination && !carrierSite.restrictions?.length &&
            (!carrierSite.actionOwner || selectedActionOrigin(carrierSite.actionOwner) === step.origin) &&
            selected.args.some(arg => ownsProcedureSite(arg, carrierSite))) administered.push(view);
        // Every optional Method spends one instruction to fill shared
        // Method and possibly Route slots. Keep the best single delta
        // for slots that are still free after all required carriers.
        if (mixedMethods && carrierViews.length) {
          if (carrierViews.length !== 1 || !time && selected.args.length !== 1 ||
              selected.args[0].role !== AdviceArgumentRole.Object || selected.args[0].relation) return;
          const option = carrierViews[0], method = option.synsem.head.method!;
          if (method.headClass !== "procedure" || witness.synsem.valence.instructions?.length !== 1 ||
              option.synsem.valence.instructions || option.synsem.valence.site || witness.synsem.valence.site ||
              !method.sourceRange || !equalStructuredValues(method.sourceRange, intrinsicActionDirective(selected)?.head)) return;
          const penalty = witness.score - option.score, delta = option.evidence.length - witness.evidence.length;
          const route = !!option.synsem.head.route;
          // The agenda visits a ready left daughter before a marked
          // right one. A pending prefix (or a left marker deduction)
          // is later than the right daughter. Preserve that tie order.
          const readyLeft = terminals.length === 1 && localTime(steps[0].origin);
          const preferRight = !readyLeft;
          const cheaper = penalty < loss || penalty === loss && (delta < extra || delta === extra && preferRight);
          if ((route || penalty < 0) && (route && !routed || route === routed && cheaper)) {
            carrier = option;
            position = terminals.length;
            loss = penalty;
            extra = delta;
            routed = route;
          }
        }
        const site = witness.synsem.valence.site;
        if (!site) { terminals.push(witness); continue; }
        const frame = witness.synsem.valence.instructionActions![0];
        if (!site.range || site.administrationOwner || site.treatmentLocus || site.coordination || site.restrictions?.length ||
            site.actionOwner && selectedActionOrigin(site.actionOwner) !== step.origin ||
            !frame.args.some(arg => ownsProcedureSite(arg, site) &&
              (independentBoundaries || equalStructuredValues(arg.span, site.range)))) return;
        terminals.push(witness);
      }
      if (utterance && independentBoundaries && needsNativeCarrier && administered.length === steps.length) {
        const compound = joinIndependentOperands(administered, (left, i, right) => {
          const marked = utterance.combine(context, steps[i - 1].link!, right);
          return marked && utterance.combine(context, left, marked);
        });
        if (!compound) return;
        certifiedCourse = trailing ? utterance.combine(context, compound, trailing) : compound;
        return certifiedCourse;
      }
      // Shadow equality only licenses the proved independent carrier
      // interface. It is not a new merge rule for dependent procedures.
      if (needsNativeCarrier) return;
      if (carrier && !terminals.some(t => routed ? t.synsem.head.route : t.synsem.head.method)) terminals[position] = carrier;
      if (projected) selectedSteps = terminals.slice();
      // A selected clock can prevent its left neighbor taking a marker.
      // Apply that marker to the winning head before its own temporal
      // daughter. No alternative pairing or lexical search is needed.
      let ownsTime = false;
      for (let i = 1; i < terminals.length; i++) {
        const previous = terminals[i - 1].synsem;
        if (previous.head.schedule || previous.cont.eventSelections?.length) ownsTime = true;
        const link = steps[i - 1].link!;
        if (!ownsTime || closedTail && i + 1 === terminals.length) continue;
        if (!link.synsem.cont.instructionRelationMarkers?.[0]?.implicit && !(inventory[link.span.start] ?? []).some(d => d.sign?.type === "instruction-sign")) continue;
        const local = terminals[i], sem = local.synsem;
        const pair = (sem.head.schedule || sem.cont.eventSelections?.length) && daughters?.get(local);
        let marked: HpsgSign | undefined;
        if (pair) {
          const onset = adjacent.combine(context, link, pair.left);
          marked = onset && adjacent.combine(context, onset, pair.right);
        } else marked = adjacent.combine(context, link, local);
        if (!marked || !equalStructuredValues(marked.synsem.head.schedule, sem.head.schedule) ||
            !equalStructuredValues(marked.synsem.cont.eventSelections, sem.cont.eventSelections) ||
            !equalStructuredValues(marked.synsem.valence.instructionActions, sem.valence.instructionActions)) return;
        terminals[i] = marked;
      }
      const root = joinIndependentOperands(terminals, (left, i, right) => {
        if (right.span.start === steps[i - 1].end) return adjacent.combine(context, left, right);
        const marked = adjacent.combine(context, left, steps[i - 1].link!);
        return marked && adjacent.combine(context, marked, right);
      });
      if (!root) return;
      return trailing && !closedTail ? adjacent.combine(context, root, trailing) : root;
    },
    admits(start: number, end: number): boolean {
      return end <= domain[start] || !separated && (timed || !start && !!ends[end] || domain[start] === 0);
    },
    unrestricted(start: number, end: number): boolean { return end <= domain[start]; },
    owns(sign: HpsgSign): boolean {
      const course = sign.synsem.cont.utterance;
      if (timed && (!course || sign !== certifiedCourse)) return false;
      if (course && sign === certifiedCourse) {
        if (course.pending || course.members.length !== steps.length || course.links.length !== steps.length - 1) return false;
        for (let i = 0; i < steps.length; i++) {
          const step = steps[i], member = course.members[i], actions = member.synsem.valence.instructionActions;
          if (timed) {
            if (member.authored === false || member.allowance || actions?.length !== 1 ||
                selectedActionOrigin(actions[0]) !== step.origin ||
                !equalStructuredValues(member.synsem.head.schedule, step.cadence!.synsem.head.schedule)) return false;
            if (i) {
              const link = course.links[i - 1], marker = utteranceLink(steps[i - 1].link!)!;
              if (link.kind !== marker.kind || link.from !== i - 1 || link.to !== i || link.condition ||
                  !equalStructuredValues(link.sourceRange, marker.sourceRange)) return false;
            }
            continue;
          }
          if (member.authored === false || member.choice || member.allowance || actions?.length !== 1 ||
              selectedActionOrigin(actions[0]) !== step.origin || actions[0].span.end !== tokens[step.end - 1].sourceEnd ||
              !member.synsem.head.method?.procedureHead || !member.synsem.valence.site) return false;
          if (!i) continue;
          const relation = course.links[i - 1], marker = steps[i - 1].link!.synsem.cont.instructionRelationMarkers![0];
          if (relation.kind !== (marker.implicit ? "independent" : "sequence") || !relation.phaseBoundary ||
              relation.from !== i - 1 || relation.to !== i || relation.implicit !== marker.implicit ||
              relation.condition || relation.recipientDomain || !equalStructuredValues(relation.sourceRange, marker.sourceRange)) return false;
        }
        return true;
      }
      const a = sign.synsem.valence.instructionActions, edges = sign.synsem.cont.instructionRelations;
      if (a?.length !== steps.length || edges?.length !== steps.length - 1 ||
          sign.synsem.head.dose || sign.synsem.valence.prn) return false;
      const schedule = sign.synsem.head.schedule, clocks = sign.synsem.valence.temporal?.clocks;
      const events = sign.synsem.cont.eventSelections;
      let at = 0, eventIndex = 0;
      for (let i = 0; i < steps.length; i++) {
        if (selectedActionOrigin(a[i]) !== steps[i].origin || a[i].span.end !== tokens[steps[i].end - 1].sourceEnd) return false;
        const source = selectedSteps?.[i].synsem;
        if (source?.head.schedule) {
          const clock = clocks?.[at], expected = source.valence.temporal?.clocks?.[0];
          if (!clock?.owner || !expected || selectedActionOrigin(clock.owner) !== steps[i].origin ||
              clock.selectedScope !== "procedure" || !equalStructuredValues(clock.arguments, expected.arguments) ||
              !equalStructuredValues(clock.values, expected.values) ||
              !equalStructuredValues(schedule?.sourceRanges?.[at], expected.sourceRange)) return false;
          at++;
        }
        for (const expected of source?.cont.eventSelections ?? []) {
          const event = events?.[eventIndex++];
          if (!event?.owner || selectedActionOrigin(event.owner) !== steps[i].origin ||
              event.representation !== expected.representation || !equalStructuredValues(event.source, expected.source)) return false;
        }
        if (!i) continue;
        const edge = edges[i - 1], anchor = steps[i - 1].link!.synsem.cont.instructionRelationMarkers![0];
        if (edge.implicit !== anchor.implicit || edge.kind !== AdviceRelation.Then || edge.sourceRange !== anchor.sourceRange ||
            edge.from.action !== a[i - 1] || edge.to.action !== a[i]) return false;
      }
      if (selectedSteps && (at !== (clocks?.length ?? 0) || eventIndex !== (events?.length ?? 0))) return false;
      return at ? at === schedule?.sourceRanges?.length &&
        schedule.attachmentClass === "procedure" : !schedule;
    }
  };
}

type PreparationBinding = NonNullable<NonNullable<HpsgSynsem["head"]["dose"]>["actionBinding"]>;
interface PreparedProcedureReceipt {
  start: number;
  end: number;
  preparer: AdviceFrame;
  consumer: AdviceFrame;
  binding: PreparationBinding;
  measured?: HpsgSign;
  edge: HpsgSign;
  route: HpsgSynsem["head"]["route"];
  times: HpsgSign[];
  need?: HpsgSign;
}

function ownsPreparedProcedure(sem: HpsgSynsem, receipt: PreparedProcedureReceipt): boolean {
  const {preparer, consumer, binding, route} = receipt;
  const actions = sem.valence.instructionActions, assigned = sem.head.dose?.actionBinding, actualRoute = sem.head.route;
  const retainsRoute = route ? !!actualRoute && actualRoute.code === route.code &&
    (equalStructuredValues(actualRoute.sourceRange, route.sourceRange) ||
      actualRoute.sourceRanges?.some(span => equalStructuredValues(span, route.sourceRange))) : !actualRoute;
  if (!assigned || actions?.length !== 2 || !retainsRoute ||
      selectedActionOrigin(actions[0]) !== preparer || selectedActionOrigin(actions[1]) !== consumer) return false;
  const measured = receipt.measured?.synsem.head.dose;
  if (measured) {
    const links = sem.cont.instructionRelations, relation = links?.[0];
    if (links?.length !== 1 || !relation || relation.kind !== AdviceRelation.Then ||
        !equalStructuredValues(relation.sourceRange, receipt.edge.synsem.cont.instructionRelationMarkers![0].sourceRange) ||
        !relation.from.action || !relation.to.action || selectedActionOrigin(relation.from.action) !== preparer ||
        selectedActionOrigin(relation.to.action) !== consumer || actions[0].args.indexOf(binding.argument) < 0 ||
        assigned.preparation || assigned.administration || selectedActionOrigin(assigned.frame) !== consumer ||
        assigned.argument !== measured.actionBinding!.argument || actions[1].args.indexOf(assigned.argument) < 0 ||
        sem.head.dose?.unit !== measured.unit || sem.head.dose?.value !== measured.value) return false;
  } else if (!assigned.administration || selectedActionOrigin(assigned.frame) !== preparer ||
      assigned.argument !== binding.argument || selectedActionOrigin(assigned.administration) !== consumer) return false;
  return !!(
    receipt.times.every(time => ownsPreparedTiming(time, sem)) &&
    ownsSealedIndication(receipt.need, sem));
}

function ownsPreparedTiming(time: HpsgSign, reading: HpsgSynsem): boolean {
  const expected = time.synsem.head.schedule, actual = reading.head.schedule;
  return !!(expected?.sourceRanges?.length && actual && Object.keys(expected).every(key => {
    if (key === "sourceRanges") return expected.sourceRanges!.every(range =>
      actual.sourceRanges?.some(selected => equalStructuredValues(selected, range)));
    const field = key as keyof typeof expected;
    return expected[field] === undefined || equalStructuredValues(expected[field], actual[field]);
  }));
}

function appendPreparedQualifiers(context: HpsgClauseContext, starts: Inventory, adjacent: HpsgPhraseRule<HpsgClauseContext>,
  local: HpsgSign, end: number, times: HpsgSign[], need: HpsgSign | undefined): HpsgSign | undefined {
  while (local.span.end < end) {
    let best: HpsgSign | undefined, selected: HpsgSign | undefined;
    for (const {sign} of starts[local.span.end] ?? []) {
      const schedule = sign?.synsem.head.schedule;
      if (!sign || sign.span.end > end || sign !== need && (sign.type !== "schedule-sign" ||
          !schedule?.sourceRanges?.length || schedule.timingReference || schedule.eventAlternatives?.length)) continue;
      const next = adjacent.combine(context, local, sign);
      if (!next || !(sign === need ? ownsSealedIndication(need, next.synsem) : ownsPreparedTiming(sign, next.synsem))) continue;
      if (best && (best.span.end !== next.span.end || !equalSynsemMeaning(best.synsem, next.synsem))) return;
      if (!best || next.score > best.score) { best = next; selected = sign; }
    }
    if (!best || !selected) return;
    if (selected !== need) times.push(selected);
    local = best;
  }
  return local;
}

/** A proved preparer and consumer close their local transfer before
 * the next lexical program boundary. No earlier preparation can supply
 * the next consumer's Amount across that boundary. */
export function preparedProcedureProduct(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  if (!starts[0]?.some(({sign}) => sign?.synsem.head.dose?.actionBinding?.preparation)) return;
  const operands: HpsgSign[] = [], links: HpsgSign[] = [];
  const receipts: PreparedProcedureReceipt[] = [];
  let leading = 0, trailing: HpsgSign | undefined;
  for (let at = 1; at <= context.limit; at++) {
    const row = at < context.limit ? starts[at] : undefined;
    const connector = row?.length === 1 ? row[0].sign : undefined;
    const delimiter = implicitCoordinationDelimiter(connector) ? connector : programLink(row);
    if (at < context.limit && !delimiter) continue;
    // A selected sequence edge may be inside the operand. Check its
    // actual owners below before using an outer program boundary.
    if (delimiter && !delimiter.synsem.cont.instructionRelationMarkers![0].implicit) continue;
    if (!links.length && (!delimiter || delimiter.span.end === context.limit)) return;
    const picked = starts[leading]?.filter(({sign}) => sign?.synsem.head.dose?.actionBinding?.preparation &&
      sign.synsem.valence.instructionActions?.length === 1);
    const preparation = picked?.length === 1 ? picked[0].sign : undefined;
    const dose = preparation?.synsem.head.dose, binding = dose?.actionBinding;
    if (!preparation || !dose?.unit || !binding || preparation.span.end >= at) return;
    const preparer = selectedActionOrigin(binding.frame);
    const edgeAt = preparation.span.end;
    const edgeEntries = starts[edgeAt]?.filter(({sign}) => sign?.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
      !sign.synsem.cont.coordinationMarker.implicit && !sign.synsem.cont.instructionRelationMarkers?.length);
    const sequence = programLink(starts[edgeAt]);
    const edge = sequence ?? (edgeEntries?.length === 1 ? edgeEntries[0].sign : undefined);
    if (!edge) return;
    const entries = starts[edge.span.end]?.filter(({sign}) => sign?.type === "method-sign" &&
      sign.synsem.head.method?.headClass === "administration" && sign.synsem.valence.instructionActions?.length === 1);
    const head = entries?.length === 1 ? entries[0].sign : undefined;
    if (!head || head.span.end > at) return;
    const consumer = selectedActionOrigin(head.synsem.valence.instructionActions![0]);
    if (preparer.force !== AdviceForce.Sequence || preparer.polarity || preparer.modality ||
        consumer.force !== AdviceForce.Sequence || consumer.polarity || consumer.modality ||
        consumer.span.start !== context.tokens[head.span.start].sourceStart || head.synsem.head.method?.supportVerb) return;
    // A distinct measured recipient selects its own overt Amount. The
    // preparer's Amount remains an argument of the preparer alone.
    const amount = consumer.args.find(a => a.role === AdviceArgumentRole.Amount);
    let measured: HpsgSign | undefined;
    if (amount) {
      if (!sequence || consumer.args.length !== 1 || !amount.span || !amount.quantity) return;
      const sign = starts[head.span.end]?.find(entry => entry.sign?.span.end === at)?.sign;
      const actual = sign?.synsem.head.dose, source = actual?.actionBinding;
      if (!sign || sign.type !== "dose-sign" || sign.span.end !== at || !source || source.preparation ||
          source.administration || selectedActionOrigin(source.frame) !== consumer || source.argument !== amount ||
          !actual?.unit || amount.quantity.unit !== actual.unit || amount.quantity.value !== actual.value ||
          amount.span.start !== sign.tokens[0].sourceStart || amount.span.end !== sign.tokens[sign.tokens.length - 1].sourceEnd)
        return;
      measured = sign;
    } else if (sequence) return;
    const paths = head.span.end < at ? starts[head.span.end]?.filter(({sign}) => sign?.type === "route-sign" &&
      sign.span.end <= at && sign.synsem.head.route?.sourceRange) : undefined;
    const route = paths?.length === 1 ? paths[0].sign : undefined;
    if (paths && paths.length > 1) return;
    const selectedRoute = route?.synsem.head.route ?? head.synsem.head.route;
    const suffixStart = route?.span.end ?? head.span.end;
    let need: HpsgSign | undefined;
    for (let pos = leading; pos < at; pos++) for (const {sign} of starts[pos] ?? []) {
      if (!sign || sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
      if (sign.span.end > at) {
        // An unbound lexical variant can include the delimiter in its
        // unit. The signed Amount on this Action ends before that edge.
        if (!delimiter || !measured || sign.type !== "dose-sign" || pos !== measured.span.start ||
            sign.span.end !== delimiter.span.end || sign.synsem.head.dose?.actionBinding ||
            !selectedUnitPeriod(sign, measured.synsem.head.dose?.unit, context.tokens[at - 1].sourceEnd,
              context.tokens[sign.span.end - 1].sourceEnd) ||
            !equalStructuredValues(sign.synsem.head.dose,
              { ...measured.synsem.head.dose, actionBinding: undefined })) return;
        continue;
      }
      const {head: local, valence, cont} = sign.synsem;
      if (need && pos > need.span.start && sign.span.end <= need.span.end) continue;
      if (pos >= suffixStart && (valence.prn || valence.instructionCondition)) {
        const indication = need?.span.start === pos ? need : postposedNeed(starts, pos);
        if (!indication || indication.span.end > at || sign.span.end > indication.span.end ||
            need && need !== indication) return;
        need = indication;
        continue;
      }
      const localAmount = local.dose?.actionBinding;
      // A known local Material can also be a numeric-unit homograph.
      // Its exact selected preparer argument owns that entire source.
      const localInstrument = !localAmount && !!local.dose?.unit && sign.span.end <= preparation.span.end &&
        preparer.args.some(arg => arg.role === AdviceArgumentRole.Material && arg.relation === AdviceRelation.With &&
          arg.span?.start === sign.tokens[0].sourceStart && arg.span.end === sign.tokens[sign.tokens.length - 1].sourceEnd);
      const vehicle = measured && !localAmount && !!local.dose?.unit && sign.span.end <= preparation.span.end &&
        preparer.args.some(arg => arg.role === AdviceArgumentRole.Substance && arg.relation === AdviceRelation.In &&
          arg.span?.start === sign.tokens[0].sourceStart && arg.span.end >= sign.tokens[sign.tokens.length - 1].sourceEnd &&
          arg.quantity?.unit === local.dose!.unit && arg.quantity?.value === local.dose!.value);
      if (local.schedule && (pos < suffixStart || sign.type !== "schedule-sign") ||
          local.dose?.unit && !localInstrument && !vehicle && sign !== measured && (!localAmount || localAmount.argument !== binding.argument ||
          selectedActionOrigin(localAmount.frame) !== preparer) ||
          valence.prn || valence.instructionCondition || valence.instructionReferences?.length ||
          valence.instructionWithholding?.some(w => !w.requiresNegation || w.frame.polarity || w.frame.modality) ||
          valence.relativeInterval || valence.instructionSiteEllipsis || cont.guard || cont.condition ||
          cont.scopedAdministrations?.length || sign !== edge && (cont.coordinationMarker || cont.instructionRelationMarkers?.length)) return;
      for (const f of valence.instructionActions ?? []) {
        const origin = selectedActionOrigin(f);
        if (origin !== preparer && origin !== consumer || f.span.start < context.tokens[leading].sourceStart ||
            f.span.end > context.tokens[at - 1].sourceEnd) return;
        for (const arg of f.args) if (arg.span && (arg.span.start < f.span.start || arg.span.end > f.span.end)) return;
      }
    }
    const recipient = measured ? adjacent.combine(context, head, measured) : head;
    if (!recipient) return;
    const pending = adjacent.combine(context, preparation, edge);
    const boundHead = pending && adjacent.combine(context, pending, recipient);
    const pendingHead = adjacent.combine(context, edge, recipient);
    const linkedHead = pendingHead && adjacent.combine(context, preparation, pendingHead);
    const options = route
      ? [boundHead && adjacent.combine(context, boundHead, route), linkedHead && adjacent.combine(context, linkedHead, route)]
      : [boundHead, linkedHead];
    let witness: PreparedProcedureReceipt | undefined;
    let selected: HpsgSign | undefined;
    for (const base of options) {
      if (!base) continue;
      const times: HpsgSign[] = [];
      const option = appendPreparedQualifiers(context, starts, adjacent, base, at, times, need);
      const receipt = { start: leading, end: at, preparer, consumer, binding, edge, measured, route: selectedRoute, times, need };
      const sem = option?.synsem;
      if (!option || !sem || option.span.start !== leading || option.span.end !== at ||
          option.consumedTokenIndices.length !== at - leading || sem.cont.utterance || sem.nonlocal?.scopeRequirements?.length) continue;
      if (!ownsPreparedProcedure(sem, receipt)) continue;
      if (selected && !equalSynsemMeaning(selected.synsem, sem)) return;
      if (!selected || option.score > selected.score) { selected = option; witness = receipt; }
    }
    if (!selected || !witness) return;
    operands.push(selected);
    receipts.push(witness);
    if (!delimiter) break;
    leading = delimiter.span.end;
    if (leading === context.limit) { trailing = delimiter; break; }
    links.push(delimiter);
  }
  if (operands.length < 2 || links.length + 1 !== operands.length) return;
  const course = joinIndependentOperands(operands, (left, firstRight, right) => {
    const marked = utterance.combine(context, links[firstRight - 1], right);
    return marked && utterance.combine(context, left, marked);
  });
  const result = course && trailing ? utterance.combine(context, course, trailing) : course;
  const projection = result?.synsem.cont.utterance;
  if (!result || !projection || projection.pending || projection.members.length !== receipts.length ||
      projection.links.length !== links.length) return;
  for (let i = 0; i < receipts.length; i++) {
    const receipt = receipts[i], {start, end} = receipt, member = projection.members[i];
    if (member.authored === false || member.choice || member.allowance || !ownsPreparedProcedure(member.synsem, receipt) ||
        member.sourceRange.start !== context.tokens[start].sourceStart ||
        member.sourceRange.end !== context.tokens[end - 1].sourceEnd && !(i === receipts.length - 1 &&
          trailing && member.sourceRange.end === context.tokens[trailing.span.end - 1].sourceEnd)) return;
    if (!i) continue;
    const edge = projection.links[i - 1], marker = links[i - 1].synsem.cont.instructionRelationMarkers![0];
    if ((implicitCoordinationDelimiter(links[i - 1])
          ? !receipt.measured || !receipts[i - 1].measured || edge.kind !== "coordination"
          : edge.kind !== "independent" || !edge.phaseBoundary) ||
        !edge.implicit || edge.condition || edge.recipientDomain ||
        edge.from !== i - 1 || edge.to !== i || !equalStructuredValues(edge.sourceRange, marker.sourceRange)) return;
  }
  return result;
}

/** A declared attributive head can share an imperative spelling. Its
 * determined WITH argument and native full nominal license only this
 * local use; no actual boundary may license the interior directive. */
function coveredAttributiveAction(context: HpsgClauseContext, starts: Inventory, sign: HpsgSign,
  owner: AdviceFrame, start: number, end: number): boolean {
  const actions = sign.synsem.valence.instructionActions;
  if (actions?.length !== 1 || sign.synsem.head.method) return false;
  const action = selectedActionOrigin(actions[0]);
  const declared = intrinsicActionDirective(action);
  if (!declared || declared.explicit || action.polarity || action.modality) return false;
  const surface = context.state.input.slice(declared.head.start, declared.head.end);
  if (!resolveMedicationInstructionAction(surface, context.options)?.materialModifier) return false;
  const { tokens } = context;
  const article = sign.span.start - 1;
  if (article <= start || action.span.start !== tokens[sign.span.start].sourceStart ||
      !starts[article]?.some(({sign: part}) => part?.span.end === sign.span.start &&
        part.synsem.cont.eventSyntax?.kind === "modifier" && part.synsem.cont.eventSyntax.article) ||
      !starts[article]?.some(({sign: part}) => part?.span.end === end && part.type === "event-nominal-sign")) return false;
  return owner.args.some(arg => arg.relation === AdviceRelation.With &&
    (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Material ||
      arg.role === AdviceArgumentRole.Substance) &&
    arg.span?.start === tokens[article].sourceStart && arg.span.end === tokens[end - 1].sourceEnd &&
    action.span.end === arg.span.end);
}

function closedCoordinatedProcedures(context: HpsgClauseContext, starts: Inventory,
  adjacent: HpsgPhraseRule<HpsgClauseContext>, utterance: HpsgPhraseRule<HpsgClauseContext>): HpsgSign | undefined {
  const { tokens, limit } = context;
  const terms: HpsgSign[] = [], markers: HpsgSign[] = [], frames: AdviceFrame[] = [];
  let trailing: HpsgSign | undefined, explicit = false, implicit = false;
  for (let start = 0; start < limit;) {
    let origin: AdviceFrame | undefined, end = start, local: HpsgSign | undefined;
    for (const {sign} of starts[start] ?? []) {
      const actions = sign?.synsem.valence.instructionActions;
      if (!sign || !independent(sign)) return;
      if (!actions?.length) continue;
      if (actions.length !== 1) return;
      const frame = selectedActionOrigin(actions[0]);
      if (frame.force !== AdviceForce.Sequence || frame.polarity || frame.modality ||
          !frame.args.length || frame.span.start !== tokens[start].sourceStart ||
          origin && origin !== frame) return;
      origin = frame;
    }
    if (!origin) return;
    while (end < limit && tokens[end].sourceEnd <= origin.span.end) end++;
    if (end === start || tokens[end - 1].sourceEnd !== origin.span.end) return;
    for (const {sign} of starts[start] ?? []) {
      const actions = sign?.synsem.valence.instructionActions;
      if (sign?.span.end !== end || actions?.length !== 1 ||
          !equalStructuredValues(actions[0].args, origin.args) ||
          sign.consumedTokenIndices.length !== end - start || !selectedDirectiveClosure(sign).closed) continue;
      if (local && !equalSynsemMeaning(local.synsem, sign.synsem)) return;
      if (!local || sign.score > local.score) local = sign;
    }
    const method = starts[start]?.find(({sign}) => sign?.type === "method-sign" &&
      sign.synsem.head.method?.procedureHead && sign.synsem.valence.instructionActions?.length === 1)?.sign;
    let assembled = method ?? starts[start]?.find(({sign}) => sign?.type === "instruction-sign" &&
      sign.span.end < end && sign.synsem.valence.instructionActions?.length === 1)?.sign;
    while (assembled && assembled.span.end < end) {
      const left: HpsgSign = assembled;
      let next: HpsgSign | undefined;
      for (const {sign} of starts[left.span.end] ?? []) {
        if (!sign || sign.span.end > end || sign.synsem.valence.instructionActions?.length ||
            sign.type !== "site-sign" && sign.type !== "event-complement-phrase") continue;
        if (sign.type === "event-complement-phrase" && sign.span.end !== end) continue;
        const candidate = adjacent.combine(context, left, sign);
        if (!candidate) continue;
        if (next && !equalSynsemMeaning(next.synsem, candidate.synsem)) return;
        next = candidate;
      }
      assembled = next;
    }
    const selected = assembled?.synsem.valence.instructionActions;
    if (assembled?.span.end === end && selected?.length === 1 && selectedActionOrigin(selected[0]) === origin &&
        equalStructuredValues(selected[0].args, origin.args) && selectedDirectiveClosure(assembled).closed) local = assembled;
    if (!local || method && !local.synsem.head.method) return;
    for (let i = start; i < end; i++) for (const {sign} of starts[i] ?? []) {
      if (!sign || !independent(sign) || sign.warnings?.length || sign.span.end > end ||
          sign.synsem.cont.instructionRelationMarkers?.length || sign.synsem.cont.coordinationMarker ||
          i > start && sign.synsem.valence.instructionActions?.length &&
            !coveredAttributiveAction(context, starts, sign, origin, start, end)) return;
    }
    terms.push(local); frames.push(origin);
    if (end === limit) break;
    let marker: HpsgSign | undefined;
    for (const {sign} of starts[end] ?? []) {
      if (!sign || sign.span.end !== end + 1) return;
      if (sign.type === "event-coordinator-sign" && sign.synsem.cont.eventSyntax?.kind === "connector" &&
          sign.synsem.cont.eventSyntax.coordination === "conjunction") continue;
      if (marker || sign.type !== "connector-sign") return;
      const coord = sign.synsem.cont.coordinationMarker;
      if (coord?.coordination === "conjunction" && !coord.implicit &&
          !sign.synsem.cont.instructionRelationMarkers?.length) explicit = true;
      else if (sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
          sign.synsem.cont.instructionRelationMarkers[0].implicit &&
          sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then && !coord) implicit = true;
      else return;
      marker = sign;
    }
    if (!marker) return;
    if (marker.span.end === limit) {
      if (!marker.synsem.cont.instructionRelationMarkers?.[0]?.implicit) return;
      trailing = marker;
    } else markers.push(marker);
    start = marker.span.end;
  }
  if (!explicit || !implicit || frames.length < 2 || markers.length !== frames.length - 1) return;
  const joined = joinLinkedOperands(terms, i => markers[i].synsem.cont.coordinationMarker?.coordination,
    (a, j, b) => {
      const marker = markers[j - 1];
      if (marker.synsem.cont.coordinationMarker) {
        const marked = adjacent.combine(context, a, marker);
        return marked && adjacent.combine(context, marked, b);
      }
      const marked = utterance.combine(context, marker, b);
      return marked && utterance.combine(context, a, marked);
    });
  const root = joined && trailing ? utterance.combine(context, joined, trailing) : joined;
  const course = root?.synsem.cont.utterance;
  if (!root || !course || course.pending || course.members.length !== course.links.length + 1 || root.span.end !== limit) return;
  const actions: AdviceFrame[] = [], localEdges: NonNullable<HpsgSynsem["valence"]["instructionCoordinations"]>[number][] = [];
  for (const member of course.members) {
    const a = actions.length, selected = member.synsem.valence.instructionActions, head = member.synsem.head;
    const actual = terms[a]?.synsem.head, last = a + (selected?.length ?? 0) - 1;
    if (member.authored === false || member.choice || member.allowance ||
        !selected?.length || !head.method?.procedureHead || !head.route || head.dose || head.schedule ||
        !equalStructuredValues(head.method, actual?.method) || !equalStructuredValues(head.route, actual?.route) ||
        member.sourceRange.start !== frames[a]?.span.start ||
        member.sourceRange.end !== frames[last]?.span.end &&
          !(last === frames.length - 1 && trailing && member.sourceRange.end === tokens[limit - 1].sourceEnd)) return;
    for (const action of selected) actions.push(action);
    for (const edge of member.synsem.valence.instructionCoordinations ?? []) localEdges.push(edge);
  }
  if (actions.length !== frames.length) return;
  const outerEdges = course.links;
  let internal = 0, external = 0;
  for (let i = 0; i < frames.length; i++) {
    if (selectedActionOrigin(actions[i]) !== frames[i] || !equalStructuredValues(actions[i].args, frames[i].args)) return;
    if (!i) continue;
    const marker = markers[i - 1], conjunction = marker.synsem.cont.coordinationMarker;
    if (conjunction) {
      const edge = localEdges[internal++];
      if (!edge || edge.implicit || edge.coordination !== conjunction.coordination ||
          !equalStructuredValues(edge.sourceRange, conjunction.sourceRange) ||
          selectedActionOrigin(edge.left) !== frames[i - 1] ||
          selectedActionOrigin(edge.right) !== frames[i]) return;
    } else {
      const edge = outerEdges[external++], declared = marker.synsem.cont.instructionRelationMarkers![0];
      if (!edge || edge.implicit !== declared.implicit || edge.kind !== "independent" || !edge.phaseBoundary ||
          edge.condition || edge.recipientDomain || edge.from !== external - 1 || edge.to !== external ||
          !equalStructuredValues(edge.sourceRange, declared.sourceRange)) return;
    }
  }
  return internal === localEdges.length && external === outerEdges.length ? root : undefined;
}

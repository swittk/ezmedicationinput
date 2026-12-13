import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import { selectedDirectiveDomains } from "./directive-domains";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgInstructionWithholdingDaughter, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Port { start: number; end: number; origin: AdviceFrame; quantity?: { value: number; unit: string } }
interface Guard { start: number; end: number; low: number; high: number; delimiterEnd?: number }

function matchesGuardExtent(g: { sourceStart: number; sourceEnd: number }, port: Guard): boolean {
  return g.sourceStart === port.low && (g.sourceEnd === port.high || g.sourceEnd === port.delimiterEnd);
}

function sourceGroundedGuard(context: HpsgClauseContext, starts: Daughters, start: number,
  ports: readonly (Port | undefined)[]): Guard | undefined {
  let result: Guard | undefined, fallback: Guard | undefined, fallbackAmbiguous = false;
  for (const { sign } of starts[start] ?? []) {
    const g = sign?.synsem.valence.instructionCondition;
    if (!sign || !g?.predicate || g.alternative || g.restrictive || g.calendarDayCondition ||
        !(("coding" in g.predicate && g.predicate.coding) ||
          g.clinicalCondition?.kind === "state" && g.clinicalCondition.expected === true &&
          g.predicate.span?.end === g.sourceEnd) ||
        g.sourceStart !== context.tokens[start].sourceStart ||
        g.sourceEnd !== context.tokens[sign.span.end - 1].sourceEnd) continue;
    let next = sign.span.end;
    if (!ports[next]) {
      // A typed implicit sequence delimiter may be part of the guard's
      // interface. It must select the same adjacent finite Action port;
      // the guard itself still owns only its authored predicate span.
      for (const { sign: delimiter } of starts[next] ?? []) {
        const links = delimiter?.synsem.cont.instructionRelationMarkers;
        if (delimiter?.type !== "connector-sign" || !ports[delimiter.span.end] ||
            links?.length !== 1 || links[0].kind !== AdviceRelation.Then || !links[0].implicit ||
            delimiter.synsem.cont.coordinationMarker && !delimiter.synsem.cont.coordinationMarker.implicit) continue;
        if (next !== sign.span.end && next !== delimiter.span.end) return;
        next = delimiter.span.end;
      }
    }
    if (!ports[next]) continue;
    const selected: Guard = { start, end: next, low: g.sourceStart, high: g.sourceEnd,
      delimiterEnd: next > sign.span.end ? context.tokens[next - 1].sourceEnd : undefined };
    if ("coding" in g.predicate && g.predicate.coding) {
      if (result && result.end !== next) return;
      result = selected;
    } else {
      if (fallback && fallback.end !== next) fallbackAmbiguous = true;
      fallback = selected;
    }
  }
  if (result && fallback && fallback.end < result.end) return;
  return result ?? (fallbackAmbiguous ? undefined : fallback);
}

function temporalSyntax(sign: HpsgSign): boolean {
  const event = sign.synsem.cont.eventSyntax;
  if (!event) return false;
  if (event.kind === "modifier" || event.kind === "connector") return true;
  if (event.kind === "nominal") return event.nominal.kind === "activity" || event.nominal.kind === "opaque";
  const heads = event.kind === "head" ? event.heads : event.kind === "phrase" ? event.selection.daughters : undefined;
  if (heads?.length !== 1) return false;
  const head = heads[0];
  return (head.relation === "before" || head.relation === "after") &&
    !head.unresolved && !head.quantity && !head.cadence && !head.recurring && !head.nominalRelation && !head.argumentRelation &&
    (event.kind !== "phrase" || event.selection.daughters[0].nominal.kind !== "qualified-meal");
}

// A native directive domain may begin with a typed guard; its selected
// Action and local Event are the ports. Both shared and separate conditions
// remain live. When the selected root cannot prove both authored directive
// occurrences and their local Events, chart.ts rewinds to its unrestricted agenda.
export function guardedDirectiveDomains(context: HpsgClauseContext, starts: Daughters, registered = false) {
  const { tokens, limit } = context;
  if (!tokens[0]) return;
  const ports: (Port | undefined)[] = new Array(limit);
  const temporal = new Uint8Array(limit + 1);
  const measured: { start: number; end: number; value: number; unit: string }[] = [];
  const schedules: { start: number; end: number; period: number; unit: string }[] = [];
  for (let i = 0; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence: v, cont: c, nonlocal } = sign.synsem;
      if (head.method?.doseReference || v.instructionReferences?.length ||
          nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length) return;
      const dose = head.dose;
      if (dose) {
        if (!dose.unit || dose.value === undefined || dose.range || dose.comparator || dose.defaulted ||
            dose.attachmentClass === "procedure") return;
        if (!measured.some(x => x.start === i && x.end === sign.span.end && x.value === dose.value && x.unit === dose.unit))
          measured.push({ start: i, end: sign.span.end, value: dose.value, unit: dose.unit });
      }
      const schedule = head.schedule;
      if (schedule && schedule.attachmentClass !== "procedure") {
        if (schedule.period === undefined || !schedule.periodUnit || schedule.frequency && schedule.frequency !== 1 ||
            schedule.when?.length || schedule.timeOfDay?.length) return;
        if (!schedules.some(x => x.start === i && x.end === sign.span.end && x.period === schedule.period && x.unit === schedule.periodUnit))
          schedules.push({ start: i, end: sign.span.end, period: schedule.period, unit: schedule.periodUnit });
      }
      const event = c.eventSyntax;
      // All lexical requests have already run. A registered Action adapter
      // can still be consulted while composing a Material, meal, measured
      // offset, modal or warning. Leave those productions on their agenda.
      if (registered && (v.instructionManners || v.instructionCondition?.clinicalGuard ||
          event && !temporalSyntax(sign) || v.instructionActions?.some(frame =>
            frame.force !== AdviceForce.Sequence || frame.modality || frame.polarity ||
            frame.args.some(arg => arg.role === AdviceArgumentRole.Activity
              ? arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After
              : arg.relation || arg.role !== AdviceArgumentRole.Site &&
                arg.role !== AdviceArgumentRole.Object && arg.role !== AdviceArgumentRole.Container)))) return;
      if (event?.kind === "head" && event.heads.length === 1 && !event.heads[0].unresolved &&
          (event.heads[0].relation === "before" || event.heads[0].relation === "after")) temporal[i] = 1;
      const a = v.instructionActions, d = v.instructionDirectives;
      if (a?.length !== 1 || d?.length !== 1 || a[0].modality || a[0].polarity || !a[0].args.length ||
          d[0].dependent || d[0].complementRelation || a[0].span.start !== tokens[i].sourceStart ||
          d[0].head.start !== tokens[i].sourceStart ||
          !a[0].args.some(arg => !arg.relation && arg.span?.end === a[0].span.end)) continue;
      const origin = selectedActionOrigin(a[0]);
      let end = sign.span.end;
      while (end < limit && tokens[end].sourceEnd <= a[0].span.end) end++;
      if (tokens[end - 1].sourceEnd !== a[0].span.end) continue;
      const previous = ports[i];
      if (previous && previous.origin !== origin) return;
      const amounts = a[0].args.filter(arg => arg.role === "amount" && arg.span?.end === a[0].span.end);
      const quantity = amounts.length === 1 ? amounts[0].quantity : undefined;
      ports[i] = { start: i, end, origin,
        quantity: quantity?.value !== undefined && quantity.unit ? { value: quantity.value, unit: quantity.unit } : undefined };
    }
  }
  for (let i = 0; i < limit; i++) if (ports[i] && !temporal[ports[i]!.end] && !ports[i]!.quantity) ports[i] = undefined;
  const firstGuard = sourceGroundedGuard(context, starts, 0, ports);
  const left = ports[firstGuard?.end ?? 0];
  if (!left) return;
  let right: Port | undefined, rightGuard: Guard | undefined, seam = 0, seamEnd = 0;
  let requireLocal = registered;
  let coordination: "conjunction" | "disjunction" | undefined;
  for (let i = left.end + 1; i < limit; i++) {
    const guard = firstGuard && sourceGroundedGuard(context, starts, i, ports);
    if (guard) {
      if (right && right.start !== guard.end) return;
      right = ports[guard.end];
      rightGuard = guard;
      if (!seam) seam = seamEnd = i;
    }
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "connector-sign" || sign.span.end >= limit) continue;
      const marker = sign.synsem.cont.coordinationMarker;
      const links = sign.synsem.cont.instructionRelationMarkers;
      // A sequence can also join two separately timed Actions.
      // Retain the lexical marker and its own scope at the join.
      if ((!marker || marker.implicit) && links?.length === 1 && links[0].kind === AdviceRelation.Then &&
          links[0].sourceRange.start === tokens[i].sourceStart &&
          links[0].sourceRange.end === tokens[sign.span.end - 1].sourceEnd && ports[sign.span.end]) {
        if (right && right.start !== sign.span.end) return;
        // A guard may itself include a delimiter immediately before
        // its Action. It cannot replace the link between the directives.
        if (rightGuard?.end === sign.span.end) continue;
        if (firstGuard || marker || !links[0].implicit) requireLocal = true;
        right = ports[sign.span.end];
        seam = i;
        seamEnd = sign.span.end;
        continue;
      }
      if (!marker || (marker.coordination !== "conjunction" && marker.coordination !== "disjunction") ||
          marker.implicit || !marker.sourceRange) continue;
      const g = sourceGroundedGuard(context, starts, sign.span.end, ports);
      const p = ports[g?.end ?? sign.span.end];
      if (!p) continue;
      if (marker.coordination === "disjunction" && !g) requireLocal = true;
      if (right && right.start !== p.start) return;
      right = p;
      coordination = marker.coordination;
      rightGuard = g;
      seam = i;
      seamEnd = sign.span.end;
    }
  }
  // Adjacent Actions need no invented marker. The completed Event
  // must end at the next independent head, never inside its argument.
  if (!right) for (let i = left.end; i < limit; i++) {
    if (!temporal[i]) continue;
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "event-complement-phrase" || !ports[sign.span.end] ||
          !sign.synsem.cont.eventSelections?.[0]?.timing) continue;
      if (right && right.start !== sign.span.end) return;
      right = ports[sign.span.end];
      seam = seamEnd = sign.span.end;
      requireLocal = true;
    }
  }
  if (!right || !seam || seam <= left.end) return;
  const successor = right, rightLow = tokens[successor.start].sourceStart;
  const measuredPort = successor.quantity, cadence = schedules[0];
  if (left.quantity || measured.length !== Number(!!measuredPort) || measuredPort && (!firstGuard || !rightGuard) ||
      measuredPort && (schedules.length !== 1 || cadence.start !== successor.end ||
        measured[0].start <= successor.start || measured[0].end !== successor.end ||
        measuredPort.value !== measured[0].value || measuredPort.unit !== measured[0].unit) ||
      !measuredPort && schedules.length) return;
  const leftHigh = tokens[seam].sourceStart;
  const localBoundary = new Uint8Array(limit + 1);
  localBoundary[limit] = 1;
  type Terminal = { cut: number; range: { start: number; end: number }; origin: AdviceFrame };
  let terminal: Terminal | undefined;
  let conflictingTerminal = false;
  if (!firstGuard) for (let i = successor.end + 1; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      const links = sign?.synsem.cont.instructionRelationMarkers;
      if (sign?.type === "connector-sign" && links?.length === 1 &&
          links[0].kind === AdviceRelation.Then && !links[0].implicit && sign.span.end < limit &&
          starts[sign.span.end]?.some(e => e.sign?.synsem.valence.instructionDirectives?.length)) {
        localBoundary[i] = localBoundary[sign.span.end] = 1;
        const range = links[0].sourceRange;
        if (coordination === "disjunction" || rightGuard || range.start !== tokens[i].sourceStart ||
            range.end !== tokens[sign.span.end - 1].sourceEnd) continue;
        for (const { sign: tail } of starts[sign.span.end] ?? []) {
          if (!tail || tail.span.end !== limit || tail.synsem.head.dose || tail.synsem.head.schedule) continue;
          const directives = tail.synsem.valence.instructionDirectives;
          const frames = tail.synsem.valence.instructionActions;
          if (directives?.length !== 1 || frames?.length !== 1 || directives[0].frame !== frames[0] ||
              directives[0].dependent || directives[0].complementRelation ||
              directives[0].head.start !== tokens[sign.span.end].sourceStart ||
              frames[0].span.end !== tokens[limit - 1].sourceEnd) continue;
          const origin = selectedActionOrigin(frames[0]);
          if (terminal && (terminal.cut !== i || terminal.range.end !== range.end || terminal.origin !== origin))
            conflictingTerminal = true;
          else terminal = { cut: i, range, origin };
        }
      }
    }
  }
  const closedTerminal = conflictingTerminal ? undefined : terminal;
  function localDaughterClosed(sign: HpsgSign, port: Port): boolean {
    const { valence, cont, head } = sign.synsem;
    const frames = valence.instructionActions;
    if (!frames?.length || head.dose || frames.some(f => f.polarity || f.modality)) return true;
    if (frames.length === 1) return true;
    const actual = frames.find(f => selectedActionOrigin(f) === port.origin);
    if (!actual || sign.span.end <= port.end || !temporal[port.end]) return true;
    // An independent recipient cannot be donated as part of this closed
    // controlled domain. A truly selected extra Action stays live unless
    // it begins exactly at the selected lexical Event's open nominal port.
    const headEnd = starts[port.end]?.find(e => {
      const s = e.sign?.synsem.cont.eventSyntax;
      return s?.kind === "head" && s.heads.length === 1 &&
        (s.heads[0].relation === "before" || s.heads[0].relation === "after");
    })?.sign?.span.end;
    if (headEnd === undefined) return true;
    const argumentSource = tokens[headEnd]?.sourceStart;
    if (argumentSource === undefined) return true;
    return !frames.some(f => f !== actual && f.span.start === argumentSource);
  }
  // The Event's Activity may be a lexical nominal or an Action
  // with its own filled complement. Demand each actual source range
  // from its owner before multiplying opposite directive readings.
  function argumentsOf(port: Port, end: number) {
    if (measuredPort || closedTerminal || !temporal[port.end]) return;
    const events: { start: number; end: number; low: number; high: number }[] = [];
    for (let i = port.end; i < end;) {
      const head = starts[i]?.find(x => x.sign?.type === "event-head-sign")?.sign;
      if (!head || !temporalSyntax(head)) return;
      let stop = head.span.end;
      while (stop < end && !temporal[stop]) stop++;
      // A complete Action can already own a local temporal qualifier.
      // Keep that dependency together when it is the only lexical extent.
      const selected = starts[head.span.end];
      if (stop < end && !selected?.some(x => x.sign?.span.end === stop) &&
          selected?.some(({ sign }) => sign?.span.end === end && sign.synsem.valence.instructionActions?.some(a =>
            a.args.some(arg => arg.role === AdviceArgumentRole.Activity && arg.span &&
              arg.span.start >= tokens[stop].sourceStart && arg.span.end === tokens[end - 1].sourceEnd)))) stop = end;
      if (stop > end || !starts[i]?.some(({ sign }) => sign?.type === "event-complement-phrase" &&
          sign.span.end === stop && sign.synsem.cont.eventSelections?.[0]?.daughters[0]?.nominal.kind === "activity") &&
          !starts[head.span.end]?.some(({ sign }) => sign?.span.end === stop &&
            sign.synsem.valence.instructionActions?.some(a => !a.modality && !a.polarity && a.args.length &&
              a.span.start === tokens[head.span.end].sourceStart && a.span.end === tokens[stop - 1].sourceEnd))) return;
      events.push({ start: i, end: stop, low: tokens[i].sourceStart, high: tokens[stop - 1].sourceEnd });
      i = stop;
    }
    if (!events.length) return;
    return {
      admits(start: number, end: number) {
        if (start > port.start && start < port.end && end > port.end) return false;
        for (const e of events) if (start > e.start && start < e.end && end > e.end ||
            end > e.start && end < e.end && start < e.start) return false;
        return true;
      },
      owns(sign: HpsgSign) {
        const selected = sign.synsem.cont.eventSelections;
        return events.every(x => selected?.some(e => e.owner && selectedActionOrigin(e.owner) === port.origin &&
          e.source.start === x.low && e.source.end === x.high));
      }
    };
  }
  const first = argumentsOf(left, seam), second = first && argumentsOf(successor, limit);
  if (requireLocal && !second) return;
  const domain = {
    admitsDaughters(l: HpsgSign, r: HpsgSign): boolean {
      // Independent selected directive domains stay independent until
      // the typed guard/connector join. This filters duplicate outer
      // readings before they form a Cartesian product, not local valence.
      const middle = l.span.end;
      if (second && l.span.start < seam && r.span.end > seamEnd) {
        if (middle === seam || middle === seamEnd) {
          if (!first!.owns(l) || !second.owns(r)) return false;
        } else if (!firstGuard || middle !== left.start || l.span.start !== 0) return false;
      }
      if (closedTerminal && l.span.start < closedTerminal.cut && r.span.end > closedTerminal.cut) {
        // Commit neither operand. Independently finish the earlier local
        // arguments before applying the same selected terminal relation.
        if (l.span.start !== left.start || r.span.end !== limit || middle !== closedTerminal.cut) return false;
      }
      // For two independently owned, closed temporally localized Actions,
      // this selected terminal Then is one relation, not two interpretations
      // depending on which side transports its lexical sign. A right-head
      // observer with outstanding valence keeps the ordinary local order.
      if (!firstGuard && !coordination && middle === seam && seamEnd > seam && l.span.start === left.start &&
          localBoundary[r.span.end] && r.synsem.cont.instructionRelationMarkers?.length === 1 &&
          r.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
          r.synsem.cont.instructionRelationMarkers[0].implicit &&
          r.synsem.cont.instructionRelationMarkers[0].sourceRange.start === tokens[seam].sourceStart &&
          r.synsem.cont.instructionRelationMarkers[0].sourceRange.end === tokens[seamEnd - 1].sourceEnd &&
          l.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === left.origin) &&
          r.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) === successor.origin) &&
          !l.synsem.nonlocal?.scopeRequirements?.length && !r.synsem.nonlocal?.scopeRequirements?.length)
        return false;
      if (l.span.start < seam && localBoundary[r.span.end] && (middle === seam || middle === seamEnd))
        return localDaughterClosed(l, left) && localDaughterClosed(r, successor);
      if (firstGuard && l.span.start === 0 && middle === left.start && r.span.end === limit &&
          l.synsem.valence.instructionCondition?.sourceEnd === firstGuard.high) {
        const frames = r.synsem.valence.instructionActions;
        return !frames || frames.length < 3 || localDaughterClosed(r, left) && localDaughterClosed(r, successor);
      }
      return true;
    },
    admits(start: number, end: number): boolean {
      if (second) {
        if (!first!.admits(start, end) || !second.admits(start, end)) return false;
        // Guard attachment sees the complete argument list. A marked
        // right head can still select its own Site after the connector.
        if (start < left.start && end > left.start && end < seam ||
            start > left.start && start < seam && end > seam ||
            coordination && start < seam && end === seamEnd && seamEnd !== seam) return false;
      }
      if (closedTerminal && start < closedTerminal.cut && end > closedTerminal.cut &&
          (start !== left.start || end !== limit)) return false;
      if (end <= seamEnd || start >= seam) return true;
      return (start === 0 || start === left.start) && !!localBoundary[end];
    },
    owns(root: HpsgSign): boolean {
      const { valence: v, cont: c } = root.synsem;
      if (second && (!first!.owns(root) || !second.owns(root))) return false;
      const members = v.instructionActions, guards = v.instructionConditionAntecedents;
      if (!members || members.length < 2 || firstGuard &&
          !guards?.some(g => matchesGuardExtent(g, firstGuard))) return false;
      const a = members.find(f => selectedActionOrigin(f) === left.origin);
      const b = members.find(f => selectedActionOrigin(f) === successor.origin);
      if (!a || !b || a.span.end > leftHigh || b.span.start < rightLow ||
          !c.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === left.origin && e.source.end <= leftHigh) ||
          !measuredPort && !c.eventSelections.some(e => e.owner && selectedActionOrigin(e.owner) === successor.origin && e.source.start >= rightLow))
        return false;
      if (closedTerminal && !c.instructionRelations?.some(edge => !edge.implicit && edge.kind === AdviceRelation.Then &&
          edge.sourceRange.start === closedTerminal.range.start && edge.sourceRange.end === closedTerminal.range.end &&
          edge.from.action === b && edge.to.action && selectedActionOrigin(edge.to.action) === closedTerminal.origin))
        return false;
      if (measuredPort) {
        const { dose, schedule } = root.synsem.head, guard = rightGuard!, prn = v.prn;
        const source = prn?.lookupRequest?.range ?? prn?.sourceRange;
        if (dose?.value !== measuredPort.value || dose.unit !== measuredPort.unit ||
            schedule?.period !== cadence.period || schedule.periodUnit !== cadence.unit ||
            !source || guard.low > source.start || source.end > (guard.delimiterEnd ?? guard.high) ||
            c.scopedAdministrations?.some(scope => scope.head.dose && scope.condition.frames.some(f =>
              selectedActionOrigin(f) === left.origin))) return false;
      }
      if (firstGuard && rightGuard && (!guards?.some(g => matchesGuardExtent(g, firstGuard) &&
          g.frames.some(f => selectedActionOrigin(f) === left.origin) &&
          !g.frames.some(f => selectedActionOrigin(f) === successor.origin)) ||
          !measuredPort && !guards?.some(g => matchesGuardExtent(g, rightGuard!) &&
          g.frames.some(f => selectedActionOrigin(f) === successor.origin) &&
          !g.frames.some(f => selectedActionOrigin(f) === left.origin)))) return false;
      if (!firstGuard && seam !== seamEnd && !coordination && !c.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
          edge.from.action && edge.to.action && selectedActionOrigin(edge.from.action) === left.origin &&
          selectedActionOrigin(edge.to.action) === successor.origin)) return false;
      if (coordination && !v.instructionCoordinations?.some(edge => !edge.implicit &&
          edge.coordination === coordination && edge.sourceRange.start === tokens[seam].sourceStart &&
          selectedActionOrigin(edge.left) === left.origin && selectedActionOrigin(edge.right) === successor.origin)) return false;
      return true;
    },
    compareRoots(candidate: HpsgSign, incumbent: HpsgSign): number {
      // Two complete roots with identical selected Action and guard
      // owners can differ in whether the local Event relation is typed,
      // or held inside an opaque Activity span. Compare the existing
      // same-owner grammar witnesses during the normal semantic fold.
      if (!firstGuard || candidate.synsem.head.dose || incumbent.synsem.head.dose) return 0;
      const candidateOwns = domain.owns(candidate), incumbentOwns = domain.owns(incumbent);
      if (candidateOwns !== incumbentOwns) return Number(candidateOwns) - Number(incumbentOwns);
      if (!candidateOwns) return 0;
      const a = candidate.synsem.valence, b = incumbent.synsem.valence;
      const actions = a.instructionActions, prior = b.instructionActions;
      const guards = a.instructionConditionAntecedents, old = b.instructionConditionAntecedents;
      if (actions?.length !== 2 || prior?.length !== 2 || !guards || guards.length !== old?.length) return 0;
      for (let i = 0; i < actions.length; i++) if (actions[i].span.start !== prior[i].span.start ||
          actions[i].span.end !== prior[i].span.end ||
          selectedActionOrigin(actions[i]) !== selectedActionOrigin(prior[i])) return 0;
      for (let i = 0; i < guards.length; i++) {
        const u = guards[i], v = old[i];
        if (u.sourceStart !== v.sourceStart || u.sourceEnd !== v.sourceEnd || u.frames.length !== v.frames.length)
          return 0;
        for (let j = 0; j < u.frames.length; j++)
          if (selectedActionOrigin(u.frames[j]) !== selectedActionOrigin(v.frames[j])) return 0;
      }
      const structured = (sign: HpsgSign, frames: readonly AdviceFrame[]) => {
        let n = 0;
        const events = sign.synsem.cont.eventSelections!;
        for (const frame of frames) {
          const origin = selectedActionOrigin(frame);
          let before = false, after = false;
          for (const arg of frame.args) {
            if (!arg.span || arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After) continue;
            for (const event of events) if (event.owner && selectedActionOrigin(event.owner) === origin &&
                event.source.start <= arg.span.start && arg.span.end <= event.source.end) {
              if (arg.relation === AdviceRelation.Before) before = true;
              else after = true;
              break;
            }
          }
          n += Number(before) + Number(after);
        }
        return n;
      };
      return structured(candidate, actions) - structured(incumbent, prior);
    }
  };
  return domain;
}

/** A separate conditional action takes its own selector and guard.
 * Keep all readings on either side of the delimiter. Only the
 * complete governed action can attach across the delimiter, and
 * the final chart has to prove the selected predicate and owner. */
export function postposedConditionDomains(context: HpsgClauseContext, starts: Daughters,
  measured: (starts: Daughters, marker: HpsgSign) => AdviceFrame | undefined) {
  const { limit, tokens } = context;
  const marker = (i: number) => {
    const cell = starts[i], sign = cell?.[0]?.sign;
    const links = sign?.synsem.cont.instructionRelationMarkers;
    return cell?.length === 1 && sign?.type === "connector-sign" && sign.span.end === i + 1 &&
      !sign.synsem.cont.coordinationMarker && links?.length === 1 && links[0].kind === AdviceRelation.Then &&
      links[0].implicit;
  };
  const boundary = (index: number) => starts[index]?.find(({ sign }) =>
    sign?.type === "connector-sign" && sign.span.end === index + 1 &&
    sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
    sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
    sign.synsem.cont.instructionRelationMarkers[0].implicit &&
    (!sign.synsem.cont.coordinationMarker ||
      sign.synsem.cont.coordinationMarker.coordination === "conjunction" && sign.synsem.cont.coordinationMarker.implicit)
  )?.sign;
  let end = marker(limit - 1) ? limit - 1 : limit;
  let successor: AdviceFrame | undefined;
  let condition: HpsgSign | undefined, action: AdviceFrame | undefined, pivot = -1, actionStart = -1;
  let delimited = false;
  const guards = new Set<NonNullable<HpsgSynsem["valence"]["instructionCondition"]>>();
  let position: HpsgInstructionWithholdingDaughter["target"] | undefined;
  for (let i = end - 1; i > 0; i--) {
    const entries = starts[i];
    if (!entries) continue;
    for (const { sign } of entries) {
      if (!sign) continue;
      const guard = sign.synsem.valence.instructionCondition;
      if (guard) {
        if (condition && condition.span.start !== i || sign.type !== "medication-guard-phrase" ||
            !guard.clinicalCondition || !guard.predicate || guard.alternative || guard.restrictive ||
            sign.span.end !== end || guard.sourceStart !== tokens[i].sourceStart ||
            guard.sourceEnd !== tokens[end - 1].sourceEnd) return;
        // A finding can also license a PRN. Retain both lexical
        // readings until the selected predicate proves its own scope.
        guards.add(guard);
        condition ??= sign;
      }
      if (!sign.synsem.valence.instructionActions?.length) continue;
      // A following Action with its own measured argument cannot
      // donate the Time of the preceding Hold. Keep its full agenda.
      if (!condition && !successor && sign.synsem.head.method) {
        const link = boundary(i - 1);
        if (!link || !(successor = measured(starts, link))) return;
        end = i - 1;
        i--;
        break;
      }
      const selected = sign.synsem.valence.instructionWithholding;
      if (!condition || selected?.length !== 1 || selected[0].requiresNegation ||
          selected[0].adviceOnly || selected[0].calendarAdviceOnly) return;
      const frame = selected[0].frame;
      if (frame.span.start !== tokens[i].sourceStart || frame.span.end !== tokens[condition.span.start - 1].sourceEnd ||
          action && selectedActionOrigin(action) !== selectedActionOrigin(frame)) return;
      action = frame;
      if (selected[0].target.timeOfDay?.length || selected[0].target.when?.length)
        position = selected[0].target;
    }
    if (action) {
      if (i < 2) return;
      actionStart = i;
      delimited = !!marker(i - 1);
      pivot = boundary(i - 1) ? i - 1 : i;
      break;
    }
  }
  if (!action || !condition || pivot < 1) return;
  const owner = selectedActionOrigin(action), guard = condition.synsem.valence.instructionCondition!;
  // Prove the link with both the argument's source and the selected
  // weekday. A target absent from the regimen cannot discharge it.
  const time = action.args[action.args.length - 1], range = time?.span;
  if (time?.role !== AdviceArgumentRole.Time || !range) return;
  if (position) {
    const first = action.args[0];
    if (action.args.length !== 2 || first.role !== AdviceArgumentRole.Object &&
        !(first.role === AdviceArgumentRole.Time && first.span && first.span.end <= range.start &&
          position.timeOfDay?.length === 1 && first.normalized === position.timeOfDay[0]) ||
        position.dose || position.site || position.members || position.quantifier || position.hasUnconsumedSource) return;
  } else if (successor || action.args.length !== 1 || guards.size !== 1 || !guard.clinicalGuard) return;
  let point: HpsgSign | undefined;
  for (let i = actionStart + 1; i < condition.span.start; ++i) {
    if (tokens[i].sourceStart !== range.start) continue;
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "schedule-sign" || tokens[sign.span.end - 1].sourceEnd !== range.end ||
          sign.synsem.head.schedule?.dayOfWeek?.length !== 1 || sign.synsem.valence.temporal?.constraints?.length !== 1) continue;
      if (point) return;
      point = sign;
    }
  }
  if (!point) return;
  const day = point.synsem.head.schedule!.dayOfWeek![0];
  let support = false, choice = false;
  for (let i = 0; i < pivot; ++i) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    if (sign.span.end > pivot || sign.synsem.valence.instructionCondition ||
        sign.synsem.valence.instructionWithholding?.some(h => !position || !h.requiresNegation) || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign.synsem.cont.coordinationMarker?.coordination === "disjunction") choice = true;
    const days = sign.synsem.head.schedule?.dayOfWeek;
    if (days?.length === 1 && days[0] === day) support = true;
  }
  // A calendar can satisfy the weekday complement before a following
  // condition has taken scope. Prove its own valence independently,
  // then check the actual bound action in the final constituents.
  const calendar = selectedDirectiveDomains(context, starts, pivot, false, true);
  if (!calendar && (!delimited && !position || !support || choice)) return;
  function admits(start: number, through: number) {
    if (successor && through > end) return start >= end || !start;
    if (through <= pivot) return !calendar || calendar.admits(start, through);
    return start >= pivot || start === 0 && through >= end;
  }
  function owns(s: HpsgSynsem): boolean {
    const clinical = s.cont.clinicalAdjunct, target = clinical?.conditionTarget;
    if (!s.cont.scopeClosed || !s.head.dose || !clinical || clinical.unresolved) return false;
    if (position) {
      const schedule = s.head.schedule;
      if (!support || (schedule?.dayOfWeek?.indexOf(day) ?? -1) < 0 || !target?.condition ||
          target.excludedWeekdays?.length !== 1 || target.excludedWeekdays[0] !== day ||
          target.sourceActionRanges?.length !== 1 || target.sourceActionRanges[0].start !== owner.span.start ||
          target.sourceActionRanges[0].end !== owner.span.end) return false;
      const clocks = position.timeOfDay?.length;
      const selected: readonly string[] | undefined = clocks ? target.timeOfDay : target.when;
      const times = clocks ? schedule?.timeOfDay : schedule?.when;
      if (times?.length !== 1 || (selected?.indexOf(times[0]) ?? -1) < 0) return false;
    } else if (support) {
      if (!clinical.condition || target) return false;
    } else {
      // The selected day has no recipient. The complete restriction
      // must survive with exactly its own unallocated calendar selector.
      if (clinical.condition || !target?.condition || !target.allocationUnresolved || target.hasUnconsumedSource ||
          target.sourceActionRanges?.length !== 1 || target.sourceActionRanges[0].start !== owner.span.start ||
          target.sourceActionRanges[0].end !== owner.span.end ||
          target.excludedWeekdays?.length !== 1 || target.excludedWeekdays[0] !== day) return false;
    }
    const scopes = s.cont.scopedAdministrations;
    if (scopes?.length !== 1) return false;
    const scope = scopes[0].condition, bound = scope.boundWithholdingActions;
    const days = s.head.schedule?.dayOfWeek;
    return (!!position || days?.length === 1 && (days[0] === day) === support) &&
      scope.targetStart === owner.span.start && scope.targetEnd === owner.span.end &&
      !!scope.predicateDaughter && guards.has(scope.predicateDaughter) && bound?.length === 1 &&
      selectedActionOrigin(bound[0]) === owner && (s.valence.instructionActions?.indexOf(bound[0]) ?? -1) >= 0;
  }
  return {
    admits,
    admitsStaged: admits,
    unrestricted: (start: number, through: number) =>
      start >= pivot || through <= pivot && (!calendar || calendar.unrestricted(start, through)),
    owns(root: HpsgSign) {
      const members = root.synsem.cont.utterance?.members;
      if (!members) return !successor && !calendar && owns(root.synsem);
      if (successor) {
        const head = members[members.length - 1].synsem;
        const binding = head.head.dose?.actionBinding;
        if (!binding || selectedActionOrigin(binding.frame) !== successor ||
            !head.valence.instructionActions?.some(a => selectedActionOrigin(a) === successor) ||
            head.cont.scopedAdministrations?.length) return false;
      }
      const member = members.find(m => owns(m.synsem));
      return !!member && (!calendar || calendar.owns(root, undefined,
        member.synsem.cont.scopedAdministrations![0].condition.boundWithholdingActions![0]));
    }
  };
}

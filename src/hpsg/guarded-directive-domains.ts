import { AdviceArgumentRole, AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import { selectedDirectiveDomains } from "./directive-domains";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgSign, HpsgSynsem } from "./signature";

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

// A native directive domain may begin with a typed guard; its selected
// Action and local Event are the ports. Both shared and separate conditions
// remain live. When the selected root cannot prove both authored directive
// occurrences and their local Events, chart.ts rewinds to its unrestricted agenda.
export function guardedDirectiveDomains(context: HpsgClauseContext, starts: Daughters) {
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
      // A typed terminal sequence can expose an unguarded port. It is
      // not an arbitrary string split: validate the selected relation
      // and both registered head/temporal ports in the native result.
      if (!firstGuard && !marker && links?.length === 1 && links[0].kind === AdviceRelation.Then && links[0].implicit &&
          links[0].sourceRange.start === tokens[i].sourceStart &&
          links[0].sourceRange.end === tokens[sign.span.end - 1].sourceEnd && ports[sign.span.end]) {
        if (right && right.start !== sign.span.end) return;
        right = ports[sign.span.end];
        seam = i;
        seamEnd = sign.span.end;
        continue;
      }
      if (!marker || (marker.coordination !== "conjunction" && marker.coordination !== "disjunction") ||
          marker.implicit || !marker.sourceRange) continue;
      const g = sourceGroundedGuard(context, starts, sign.span.end, ports);
      const p = ports[g?.end ?? sign.span.end];
      if (!p || marker.coordination === "disjunction" && !g) continue;
      if (right && right.start !== p.start) return;
      right = p;
      coordination = marker.coordination;
      rightGuard = g;
      seam = i;
      seamEnd = sign.span.end;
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
  const domain = {
    admitsDaughters(l: HpsgSign, r: HpsgSign): boolean {
      // Independent selected directive domains stay independent until
      // the typed guard/connector join. This filters duplicate outer
      // readings before they form a Cartesian product, not local valence.
      const middle = l.span.end;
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
      if (closedTerminal && start < closedTerminal.cut && end > closedTerminal.cut &&
          (start !== left.start || end !== limit)) return false;
      if (end <= seamEnd || start >= seam) return true;
      return (start === 0 || start === left.start) && !!localBoundary[end];
    },
    owns(root: HpsgSign): boolean {
      const { valence: v, cont: c } = root.synsem;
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
      if (!firstGuard && !coordination && !c.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then &&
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
export function postposedConditionDomains(context: HpsgClauseContext, starts: Daughters) {
  const { limit, tokens } = context;
  const marker = (i: number) => {
    const cell = starts[i], sign = cell?.[0]?.sign;
    const links = sign?.synsem.cont.instructionRelationMarkers;
    return cell?.length === 1 && sign?.type === "connector-sign" && sign.span.end === i + 1 &&
      !sign.synsem.cont.coordinationMarker && links?.length === 1 && links[0].kind === AdviceRelation.Then &&
      links[0].implicit;
  };
  const end = marker(limit - 1) ? limit - 1 : limit;
  let condition: HpsgSign | undefined, action: AdviceFrame | undefined, pivot = -1, actionStart = -1;
  let delimited = false;
  for (let i = end - 1; i > 0; i--) {
    const entries = starts[i];
    if (!entries) continue;
    for (const { sign } of entries) {
      if (!sign) continue;
      const guard = sign.synsem.valence.instructionCondition;
      if (guard) {
        if (condition || sign.type !== "medication-guard-phrase" || !guard.clinicalGuard ||
            !guard.clinicalCondition || !guard.predicate || guard.alternative || guard.restrictive ||
            sign.span.end !== end || guard.sourceStart !== tokens[i].sourceStart ||
            guard.sourceEnd !== tokens[end - 1].sourceEnd) return;
        condition = sign;
      }
      if (!sign.synsem.valence.instructionActions?.length) continue;
      const selected = sign.synsem.valence.instructionWithholding;
      if (!condition || selected?.length !== 1 || selected[0].requiresNegation ||
          selected[0].adviceOnly || selected[0].calendarAdviceOnly) return;
      const frame = selected[0].frame;
      if (frame.span.start !== tokens[i].sourceStart || frame.span.end !== tokens[condition.span.start - 1].sourceEnd ||
          action && selectedActionOrigin(action) !== selectedActionOrigin(frame)) return;
      action = frame;
    }
    if (action) {
      if (i < 2) return;
      actionStart = i;
      delimited = !!marker(i - 1);
      const conjunct = starts[i - 1]?.some(({ sign }) =>
        sign?.type === "connector-sign" && sign.span.end === i &&
        sign.synsem.cont.coordinationMarker?.coordination === "conjunction" &&
        sign.synsem.cont.coordinationMarker.implicit &&
        sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
        sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then &&
        sign.synsem.cont.instructionRelationMarkers[0].implicit);
      pivot = delimited || conjunct ? i - 1 : i;
      break;
    }
  }
  if (!action || !condition || pivot < 1) return;
  const owner = selectedActionOrigin(action), guard = condition.synsem.valence.instructionCondition!;
  // Prove the link with both the argument's source and the selected
  // weekday. A target absent from the regimen cannot discharge it.
  const time = action.args[0], range = time?.span;
  if (action.args.length !== 1 || time.role !== AdviceArgumentRole.Time || !range) return;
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
        sign.synsem.valence.instructionWithholding?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    if (sign.synsem.cont.coordinationMarker?.coordination === "disjunction") choice = true;
    const days = sign.synsem.head.schedule?.dayOfWeek;
    if (days?.length === 1 && days[0] === day) support = true;
  }
  // A calendar can satisfy the weekday complement before a following
  // condition has taken scope. Prove its own valence independently,
  // then check the actual bound action in the final constituents.
  const calendar = selectedDirectiveDomains(context, starts, pivot, false, true);
  if (!calendar && (!delimited || !support || choice)) return;
  function admits(start: number, through: number) {
    if (through <= pivot) return !calendar || calendar.admits(start, through);
    return start >= pivot || start === 0 && through >= end;
  }
  function owns(s: HpsgSynsem): boolean {
    const clinical = s.cont.clinicalAdjunct, target = clinical?.conditionTarget;
    if (!s.cont.scopeClosed || !s.head.dose || !clinical || clinical.unresolved) return false;
    if (support) {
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
    return days?.length === 1 && (days[0] === day) === support &&
      scope.targetStart === owner.span.start && scope.targetEnd === owner.span.end &&
      scope.predicateDaughter === guard && bound?.length === 1 &&
      selectedActionOrigin(bound[0]) === owner && (s.valence.instructionActions?.indexOf(bound[0]) ?? -1) >= 0;
  }
  return {
    admits,
    admitsStaged: admits,
    unrestricted: (start: number, through: number) =>
      start >= pivot || through <= pivot && (!calendar || calendar.unrestricted(start, through)),
    owns(root: HpsgSign) {
      const members = root.synsem.cont.utterance?.members;
      if (!members) return !calendar && owns(root.synsem);
      const member = members.find(m => owns(m.synsem));
      return !!member && (!calendar || calendar.owns(root, undefined,
        member.synsem.cont.scopedAdministrations![0].condition.boundWithholdingActions![0]));
    }
  };
}

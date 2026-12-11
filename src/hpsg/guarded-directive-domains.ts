import { AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgSign } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];
interface Port { start: number; end: number; origin: AdviceFrame }
interface Guard { start: number; end: number; low: number; high: number }

function sourceGroundedGuard(context: HpsgClauseContext, starts: Daughters, start: number,
  ports: readonly (Port | undefined)[]): Guard | undefined {
  let result: Guard | undefined, fallback: Guard | undefined, fallbackAmbiguous = false;
  for (const { sign } of starts[start] ?? []) {
    const g = sign?.synsem.valence.instructionCondition;
    if (!sign || !g?.predicate || g.alternative || g.restrictive || g.calendarDayCondition ||
        !(("coding" in g.predicate && g.predicate.coding) ||
          g.clinicalCondition?.kind === "state" && g.clinicalCondition.expected === true &&
          g.predicate.span?.end === g.sourceEnd) ||
        g.sourceStart !== context.tokens[start].sourceStart || !ports[sign.span.end] ||
        g.sourceEnd !== context.tokens[sign.span.end - 1].sourceEnd) continue;
    const selected = { start, end: sign.span.end, low: g.sourceStart, high: g.sourceEnd };
    if ("coding" in g.predicate && g.predicate.coding) {
      if (result && result.end !== sign.span.end) return;
      result = selected;
    } else {
      if (fallback && fallback.end !== sign.span.end) fallbackAmbiguous = true;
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
  for (let i = 0; i < limit; i++) {
    for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { head, valence: v, cont: c, nonlocal } = sign.synsem;
      if (head.dose || head.method?.doseReference || v.instructionReferences?.length ||
          nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length) return;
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
      ports[i] = { start: i, end, origin };
    }
  }
  for (let i = 0; i < limit; i++) if (ports[i] && !temporal[ports[i]!.end]) ports[i] = undefined;
  const firstGuard = sourceGroundedGuard(context, starts, 0, ports);
  if (!firstGuard) return;
  const left = ports[firstGuard.end]!;
  let right: Port | undefined, rightGuard: Guard | undefined, seam = 0, seamEnd = 0;
  let coordination: "conjunction" | "disjunction" | undefined;
  for (let i = left.end + 1; i < limit; i++) {
    const guard = sourceGroundedGuard(context, starts, i, ports);
    if (guard) {
      if (right && right.start !== guard.end) return;
      right = ports[guard.end];
      rightGuard = guard;
      if (!seam) seam = seamEnd = i;
    }
    for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "connector-sign" || sign.span.end >= limit) continue;
      const marker = sign.synsem.cont.coordinationMarker;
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
  const leftHigh = tokens[seam].sourceStart;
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
      if (l.span.start < seam && r.span.end === limit && (middle === seam || middle === seamEnd))
        return localDaughterClosed(l, left) && localDaughterClosed(r, successor);
      if (l.span.start === 0 && middle === left.start && r.span.end === limit &&
          l.synsem.valence.instructionCondition?.sourceEnd === firstGuard.high) {
        const frames = r.synsem.valence.instructionActions;
        return !frames || frames.length < 3 || localDaughterClosed(r, left) && localDaughterClosed(r, successor);
      }
      return true;
    },
    admits(start: number, end: number): boolean {
      if (end <= seamEnd || start >= seam) return true;
      return (start === 0 || start === left.start) && end === limit;
    },
    owns(root: HpsgSign): boolean {
      const { valence: v, cont: c } = root.synsem;
      const members = v.instructionActions, guards = v.instructionConditionAntecedents;
      if (!members || members.length < 2 || !guards?.length ||
          !guards.some(g => g.sourceStart === firstGuard.low && g.sourceEnd === firstGuard.high)) return false;
      const a = members.find(f => selectedActionOrigin(f) === left.origin);
      const b = members.find(f => selectedActionOrigin(f) === successor.origin);
      if (!a || !b || a.span.end > leftHigh || b.span.start < rightLow ||
          !c.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === left.origin && e.source.end <= leftHigh) ||
          !c.eventSelections.some(e => e.owner && selectedActionOrigin(e.owner) === successor.origin && e.source.start >= rightLow))
        return false;
      if (rightGuard && (!guards.some(g => g.sourceStart === firstGuard.low && g.sourceEnd === firstGuard.high &&
          g.frames.some(f => selectedActionOrigin(f) === left.origin) &&
          !g.frames.some(f => selectedActionOrigin(f) === successor.origin)) ||
          !guards.some(g => g.sourceStart === rightGuard!.low && g.sourceEnd === rightGuard!.high &&
          g.frames.some(f => selectedActionOrigin(f) === successor.origin) &&
          !g.frames.some(f => selectedActionOrigin(f) === left.origin)))) return false;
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

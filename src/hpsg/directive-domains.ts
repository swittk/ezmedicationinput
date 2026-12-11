import { AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgSign } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** Every reading at this position projects the same overt, affirmative
 * directive. Keep different objects, amounts and other local attachments. */
function directiveOrigin(entries: Daughters[number], start: number): AdviceFrame | undefined {
  let origin: AdviceFrame | undefined;
  for (const { sign } of entries ?? []) {
    if (!sign) continue;
    const { instructionActions: actions, instructionDirectives: heads } = sign.synsem.valence;
    if (actions?.length !== 1 || heads?.length !== 1) return;
    const head = heads[0], action = actions[0];
    if (head.frame !== action || head.head.start !== start || action.span.start !== start ||
        head.dependent || head.complementRelation || head.unresolvedCoordinationTail ||
        sign.synsem.head.method?.doseReference || action.modality || action.polarity) return;
    const current = selectedActionOrigin(action);
    if (origin && origin !== current) return;
    origin = current;
  }
  return origin;
}

interface Member {
  start: number;
  delimiter?: number;
  origin: AdviceFrame;
}

/** A lexical edge or selected argument across a head prevents an independent
 * boundary. Each actual linking token can still attach to either member.
 * A chain may have its own local directive tail after the last agreed head. */
export function directiveDomains(context: HpsgClauseContext, starts: Daughters) {
  const { tokens, limit } = context;
  const first = limit && directiveOrigin(starts[0], tokens[0].sourceStart);
  if (!first) return;
  let previous = first, through = 0, sourceEnd = 0;
  let members: Member[] | undefined, unmarked = false, markedOnly = true, negative = false;
  let linkEnds: Uint8Array | undefined;
  let linkStart = -1, linkEnd = -1, temporalEnd = 0;
  for (let i = 0; i < limit; i++) {
    const entries = starts[i];
    if (!entries) continue;
    const marked = linkEnd === i;
    if (i && through <= i && sourceEnd <= tokens[i].sourceStart && !negative &&
        (!linkEnds?.[i] || marked)) {
      const origin = directiveOrigin(entries, tokens[i].sourceStart);
      if (origin && origin !== previous) {
        // A left-adjacent Time can still be a fronted argument of the
        // new directive. A shared Action origin cannot certify its scope.
        if (!marked && temporalEnd === i) return;
        (members ??= [{ start: 0, origin: first }]).push({
          start: i, delimiter: marked ? linkStart : undefined, origin
        });
        if (!marked) unmarked = true;
        previous = origin;
      } else if (marked) markedOnly = false;
    } else if (marked) markedOnly = false;
    let sequence = false, other = false;
    const crossed = through > i;
    for (const { sign } of entries) {
      if (!sign) continue;
      const { head, cont, valence, nonlocal } = sign.synsem;
      if (sign.span.end > through) through = sign.span.end;
      if ((head.schedule || valence.temporal) && sign.span.end > temporalEnd) temporalEnd = sign.span.end;
      // An interval before a second measured head may introduce its
      // phase. Retaining both Action origins does not establish which
      // member owns the interval. Keep that attachment in competition.
      if (valence.relativeInterval || valence.instructionCondition || cont.condition || cont.clinicalAdjunct?.condition ||
          nonlocal?.scopeRequirements?.length || valence.prn || valence.instructionReferences ||
          valence.instructionSiteEllipsis || head.method?.doseReference || sign.type === "guard-marker-sign" ||
          sign.selectedScheduleDaughters?.length) return;
      for (const frame of valence.instructionActions ?? []) {
        if (frame.modality || frame.polarity) {
          negative = true;
          markedOnly = false;
        }
        if (sourceEnd < frame.span.end) sourceEnd = frame.span.end;
      }
      if (sign.type === "connector-sign" || sign.type === "event-coordinator-sign" || sign.type === "event-head-sign") {
        (linkEnds ??= new Uint8Array(limit + 1))[sign.span.end] = 1;
      }
      const marker = cont.coordinationMarker;
      const links = cont.instructionRelationMarkers;
      const then = links?.length === 1 && links[0].kind === AdviceRelation.Then ? links[0] : undefined;
      if (marker && !marker.implicit || then && !then.implicit) markedOnly = false;
      if (sign.type === "connector-sign" && sign.span.end === i + 1 && (then || marker?.implicit))
        sequence = true;
      else if (sign.type !== "event-coordinator-sign" || sign.span.end !== i + 1) other = true;
    }
    if (sequence) {
      if (crossed || other || sourceEnd > tokens[i].sourceStart || i + 1 === limit) markedOnly = false;
      else {
        linkStart = i;
        linkEnd = i + 1;
      }
    }
  }
  if (!members || !unmarked && !markedOnly) return;
  const domains = new Int32Array(limit), boundary = new Uint8Array(limit + 1);
  boundary[limit] = 1;
  for (let n = 0; n < members.length; n++) {
    const member = members[n];
    boundary[member.start] = 1;
    domains.fill(n, member.start, members[n + 1]?.start ?? limit);
    if (member.delimiter !== undefined) {
      boundary[member.delimiter] = 1;
      domains[member.delimiter] = -1;
    }
  }
  const selected = members;
  return {
    admits(start: number, end: number): boolean {
      // A complete unmarked series projects from its first head. Keep both
      // orders for any member still exposing an incident connective.
      if (boundary[start] && boundary[end] && (start === 0 || domains[start] < 0 || domains[end - 1] < 0)) return true;
      const first = domains[start] < 0 ? start + 1 : start;
      const last = domains[end - 1] < 0 ? end - 2 : end - 1;
      return first > last || domains[first] === domains[last];
    },
    owns(root: HpsgSign): boolean {
      const actions = root.synsem.valence.instructionActions;
      if (!actions || actions.length < selected.length || !unmarked && actions.length !== selected.length) return false;
      // Each agreed head opens its own member. Other locally selected
      // actions can occur inside a bare member or its unrestricted tail.
      let cursor = 0;
      for (let i = 0; i < selected.length; i++) {
        const member = selected[i], next = selected[i + 1], action = actions[cursor++];
        const start = tokens[member.start].sourceStart;
        if (!action || selectedActionOrigin(action) !== member.origin || action.span.start !== start) return false;
        if (!next) break;
        const end = tokens[next.delimiter ?? next.start].sourceStart;
        if (action.span.end > end) return false;
        while (cursor < actions.length && actions[cursor].span.start < end) {
          const local = actions[cursor++];
          if (!unmarked || local.span.start < start || local.span.end > end) return false;
        }
      }
      return true;
    }
  };
}

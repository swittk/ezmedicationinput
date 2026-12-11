import { equalStructuredValues } from "../stable-structure";
import { AdviceRelation, type AdviceFrame } from "../types";
import { selectedActionOrigin } from "./action-binding";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgSign } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

interface Member {
  start: number;
  end: number;
  predicateEnd: number;
  action: AdviceFrame;
  marker?: HpsgSign;
}

/** Parallel fronted predicates, each followed by its own overt directive.
 * A lexical target and all of its nominal arguments must occupy the full
 * rest of that member. Keep every internal parse and every combination
 * of the closed members in the native chart. */
export function conditionalDirectives(context: HpsgClauseContext, starts: Daughters) {
  const { limit, tokens } = context;
  if (context.clinicalCache.procedureSpans?.pending?.length) return;
  const members: Member[] = [];
  let start = 0, marker: HpsgSign | undefined;
  while (start < limit) {
    let body = limit;
    for (const { sign } of starts[start] ?? []) {
      const g = sign?.synsem.valence.instructionCondition;
      if (!sign || sign.type !== "medication-guard-phrase" || !g?.predicate || g.alternative ||
          g.antecedent || g.restrictive || g.calendarDayCondition || sign.warnings?.length ||
          g.relation !== AdviceRelation.If && g.relation !== AdviceRelation.Unless ||
          g.sourceStart !== tokens[start].sourceStart) return;
      if (sign.span.end < body) body = sign.span.end;
    }
    if (body === limit) return;
    if (starts[body]?.some(entry => entry.sign?.type === "connector-sign")) {
      for (const { sign } of starts[body]!) {
        if (!sign || sign.span.end !== body + 1 || sign.type !== "event-coordinator-sign" &&
            (sign.type !== "connector-sign" || !sign.synsem.cont.coordinationMarker?.implicit)) return;
      }
      body++;
    }
    let action: AdviceFrame | undefined;
    for (const { sign } of starts[body] ?? []) {
      const frames = sign?.synsem.valence.instructionActions;
      if (!frames?.length) continue;
      const candidate = selectedActionOrigin(frames[0]);
      if (frames.length !== 1 || candidate.modality || candidate.polarity ||
          candidate.span.start !== tokens[body].sourceStart || action && action !== candidate) return;
      action = candidate;
    }
    if (!action || !action.args.length) return;
    let end = body + 1;
    while (end < limit && tokens[end].sourceEnd <= action.span.end) end++;
    const last = tokens[end - 1].sourceEnd;
    if (last !== action.span.end) return;
    for (const argument of action.args) {
      if (!argument.span || argument.span.start < action.span.start || argument.span.end > last ||
          argument.relation) return;
    }
    for (let i = start; i < end; i++) {
      for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const { head, valence, cont, nonlocal } = sign.synsem;
        if (head.dose || head.schedule || head.method?.doseReference || valence.instructionReferences ||
            valence.instructionSiteEllipsis || valence.relativeInterval || valence.prn ||
            nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length ||
            cont.condition || cont.eventSelections?.length || valence.instructionWithholding?.length) return;
        if (i === start) continue;
        if (valence.instructionCondition) return;
        if (sign.span.end > end) {
          // A raw whole-workflow paraphrase has no selected argument.
          // Its lexical sign stays live, as do structured competitors.
          const prose = valence.patientInstruction;
          if (sign.type !== "instruction-sign" || !prose || sign.warnings?.length ||
              !equalStructuredValues(sign.synsem, { head: {}, valence: { patientInstruction: prose },
                cont: { clauseKind: "administration" } })) return;
        }
        for (const f of valence.instructionActions ?? []) if (selectedActionOrigin(f) !== action) return;
      }
    }
    members.push({ start, end, predicateEnd: tokens[body - 1].sourceEnd, action, marker });
    if (end === limit) break;
    start = end;
    marker = undefined;
    if (starts[end]?.some(entry => entry.sign?.type === "connector-sign")) {
      for (const { sign } of starts[end]!) {
        if (!sign || sign.span.end !== end + 1) return;
        if (sign.type === "event-coordinator-sign") continue;
        const link = sign.synsem.cont.coordinationMarker;
        if (marker || sign.type !== "connector-sign" || !link || link.implicit ||
            link.coordination !== "conjunction" && link.coordination !== "disjunction") return;
        marker = sign;
      }
      if (++start === limit) return;
    }
  }
  if (members.length < 2) return;
  const localEnd = new Int32Array(limit), complete = new Uint8Array(limit + 1);
  for (const member of members) {
    localEnd.fill(member.end, member.marker ? member.start - 1 : member.start, member.end);
    complete[member.end] = 1;
  }
  return {
    admits(start: number, end: number) {
      return end <= localEnd[start] || start === 0 && Boolean(complete[end]);
    },
    owns(root: HpsgSign) {
      const { cont, valence } = root.synsem;
      const guards = cont.scopedAdministrations, actions = valence.instructionActions;
      if (context.clinicalCache.procedureSpans?.pending?.length ||
          guards?.length !== members.length || actions?.length !== members.length) return false;
      let edge = 0;
      for (let i = 0; i < members.length; i++) {
        const scope = guards[i].condition, action = actions[i], member = members[i];
        if (scope.sourceStart !== tokens[member.start].sourceStart || scope.sourceEnd !== member.predicateEnd ||
            scope.targetStart !== member.action.span.start || scope.targetEnd !== member.action.span.end ||
            selectedActionOrigin(action) !== member.action || scope.frames.length !== 1 ||
            selectedActionOrigin(scope.frames[0]) !== member.action) return false;
        const mark = member.marker?.synsem.cont.coordinationMarker;
        if (mark) {
          const actual = valence.instructionCoordinations?.[edge++];
          if (!actual || actual.implicit || actual.coordination !== mark.coordination ||
              actual.sourceRange.start !== tokens[member.start - 1].sourceStart ||
              selectedActionOrigin(actual.left) !== members[i - 1].action ||
              selectedActionOrigin(actual.right) !== member.action) return false;
        }
      }
      return (valence.instructionCoordinations?.length ?? 0) === edge;
    }
  };
}

import { selectedActionOrigin } from "../action-origin";
import { hasAdviceArgumentFacts } from "../advice";
import { orderedRightOperands } from "./selected-operands";
import { resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { selectedConditionPredicateSign, type NativeUnificationSource } from "./unification";
import { nativeSourceMeaning } from "./source-history";

import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type AdviceFrame, type MedicationCondition } from "../types";
import { ownsProcedureIndication, sourceEventMatches } from "./action-binding";
import type { EventRelation, HpsgEventSelection } from "./event-constituents";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgClosedInstructionCondition, HpsgConditionFeature, HpsgDoseFeature, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

interface Member {
  start: number;
  end: number;
  predicateEnd: number;
  predicateBodyEnd: number;
  body: number;
  predicates: readonly object[];
  action: AdviceFrame;
  marker?: HpsgSign;
  measured?: HpsgDoseFeature;
  threshold?: Extract<MedicationCondition, { kind: "measurement" }>;
  activity?: { relation: EventRelation; start: number; end: number; owner: AdviceFrame; onset: number; indication?: AdviceArgument; registeredMaterial?: AdviceArgument };
}

/** Parallel fronted predicates, each followed by its own overt directive.
 * A lexical target and all of its nominal arguments must occupy the full
 * rest of that member. Keep every internal parse and every combination
 * of the closed members in the native chart. */
export function conditionalDirectives(context: HpsgClauseContext, starts: Daughters,
  adjacency?: HpsgPhraseRule<HpsgClauseContext>, program?: HpsgPhraseRule<HpsgClauseContext>,
  scope?: Readonly<{ start: number; end: number }>) {
  const { tokens } = context, origin = scope?.start ?? 0, limit = scope?.end ?? context.limit;
  if (context.clinicalCache.procedureSpans?.pending?.length) return;
  function directive(start: number) {
    let body = limit;
    let crossing: number[] | undefined;
    // A raw state reading may extend through one or more subsequent
    // directives. Keep the proposed boundary only if a complete typed
    // Action starts there and the entire chain witnesses each crossing.
    for (const { sign } of starts[start] ?? []) {
      if (sign?.type === "medication-guard-phrase" && sign.span.end < body) body = sign.span.end;
    }
    const predicates: object[] = [];
    let measuredGuard: Extract<MedicationCondition, { kind: "measurement" }> | undefined;
    for (const { sign } of starts[start] ?? []) {
      const g = sign?.synsem.valence.instructionCondition;
      if (!sign || sign.type !== "medication-guard-phrase" || !g?.predicate || g.alternative ||
          g.antecedent || g.restrictive || g.calendarDayCondition || sign.warnings?.length ||
          g.relation !== AdviceRelation.If && g.relation !== AdviceRelation.Unless ||
          g.sourceStart !== tokens[start].sourceStart) return;
      if (sign.span.end !== body) {
        const p = g.predicate;
        if (g.clinicalCondition?.kind !== "state" || "operator" in p || p.measurement ||
            hasAdviceArgumentFacts(p) || p.normalized || !p.span || p.span.end !== g.sourceEnd ||
            tokens[sign.span.end - 1].sourceEnd !== g.sourceEnd) return;
        (crossing ??= []).push(tokens[sign.span.end - 1].sourceEnd);
        continue;
      }
      predicates.push(g.predicate);
      if (g.clinicalCondition?.kind === "measurement") {
        if (measuredGuard && !equalStructuredValues(measuredGuard, g.clinicalCondition)) return;
        measuredGuard = g.clinicalCondition;
      }
    }
    if (body === limit) return;
    const predicateBodyEnd = body;
    // A consequent marker may also begin a complete signed Action.
    // Only the measured binding proof below can certify that reading.
    const connector = starts[body]?.some(entry => entry.sign?.type === "connector-sign");
    const embedded = connector && starts[body]?.some(entry => entry.sign?.synsem.valence.instructionActions?.length);
    if (connector && !embedded) {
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
    return { start, body, end, action, predicates, predicateBodyEnd, measuredGuard, crossing, embedded };
  }
  const first = directive(origin);
  if (!first) return;
  if (!scope && starts.some(row => row?.some(x => x.sign?.synsem.cont.clinicalAdjunct?.treatmentPause))) {
    const bounded = boundedGuardDomains(context, starts, first, directive);
    if (bounded) return bounded;
  }
  const members: Member[] = [];
  let crossing: number[] | undefined;
  let start = origin, marker: HpsgSign | undefined, closing: HpsgSign | undefined;
  while (start < limit) {
    const head: ReturnType<typeof directive> = start === origin ? first : directive(start);
    if (!head || head.embedded) return;
    const { body, action, predicates, predicateBodyEnd, measuredGuard } = head;
    if (head.crossing) for (const edge of head.crossing) (crossing ??= []).push(edge);
    let end: number = head.end, last = action.span.end;
    for (const argument of action.args) {
      if (!argument.span || argument.span.start < action.span.start || argument.span.end > last ||
          argument.relation) return;
    }
    let measured: HpsgDoseFeature | undefined;
    if (measuredGuard) for (const argument of action.args) {
      if (argument.role !== AdviceArgumentRole.Amount || !argument.quantity?.unit || !argument.span) continue;
      let offset = body + 1;
      while (offset < end && tokens[offset].sourceStart < argument.span.start) offset++;
      if (tokens[offset]?.sourceStart !== argument.span.start) return;
      for (const { sign } of starts[offset] ?? []) {
        const dose = sign?.synsem.head.dose;
        if (!sign || sign.type !== "dose-sign" || dose?.defaulted || !dose?.unit ||
            tokens[sign.span.end - 1].sourceEnd !== argument.span.end ||
            dose.actionBinding && selectedActionOrigin(dose.actionBinding.frame) !== action) continue;
        if (measured && measured !== dose) return;
        measured = dose;
      }
    }
    let activity: Member["activity"];
    // A local Action may be extended by an actual typed Event selector
    // without turning its complete sibling into another argument.
    let selector: HpsgSign | undefined;
    let relation: EventRelation | undefined;
    for (const { sign } of starts[end] ?? []) {
      const syntax = sign?.synsem.cont.eventSyntax;
      const head = syntax?.kind === "head" && syntax.heads.length === 1 ? syntax.heads[0] : undefined;
      if (!head || head.quantity || head.recurring || head.unresolved) continue;
      if (head.relation !== AdviceRelation.Before && head.relation !== AdviceRelation.After) continue;
      if (selector) return;
      selector = sign;
      relation = head.relation;
    }
    if (selector && relation && !measured) {
      const onset = selector.span.end, sourceStart = tokens[onset]?.sourceStart;
      let owner: AdviceFrame | undefined;
      for (const { sign } of starts[onset] ?? []) {
        const frames = sign?.synsem.valence.instructionActions;
        if (!frames?.length) continue;
        if (frames.length !== 1) return;
        const origin = selectedActionOrigin(frames[0]);
        if (origin.span.start !== sourceStart || origin.modality || origin.polarity ||
            owner && owner !== origin) return;
        owner = origin;
      }
      if (!owner || sourceStart === undefined) return;
      end = onset;
      while (end < limit && tokens[end].sourceEnd <= owner.span.end) end++;
      if (end === onset || tokens[end - 1].sourceEnd !== owner.span.end) return;
      // Only a complete, native Manner daughter can extend this nested
      // Action. The same selected argument must later be present on the
      // nested Action, not on the outer condition or an unrelated regimen.
      const qualifierStart = end;
      let indication: AdviceArgument | undefined;
      for (const { sign } of starts[qualifierStart] ?? []) {
        const need = sign?.synsem.valence.prn, manner = need?.instructionArguments?.[0];
        if (sign?.type !== "prn-sign" || !need?.enabled || need.conditional || !need.sourceRange ||
            need.instructionArguments?.length !== 1 || manner?.role !== AdviceArgumentRole.Manner ||
            manner.span?.start !== tokens[qualifierStart]?.sourceStart || manner.span.end !== need.sourceRange.end ||
            manner.span.end !== tokens[sign.span.end - 1].sourceEnd || sign.warnings?.length) continue;
        if (indication) return;
        indication = manner;
        end = sign.span.end;
      }
      last = tokens[end - 1].sourceEnd;
      let registeredMaterial: AdviceArgument | undefined;
      if (!indication && context.options?.instructionConceptMap) for (const arg of owner.args) {
        if (arg.span?.end !== last ||
            arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Substance) continue;
        const declared = resolveMedicationInstructionConcept(arg.text, context.options);
        if (declared?.role === arg.role && declared.code === arg.conceptId) {
          if (registeredMaterial) return;
          registeredMaterial = arg;
        }
      }
      activity = { relation, start: sourceStart, end: last, owner, onset, indication, registeredMaterial };
      const boundary = starts[end];
      const terminal = boundary?.length === 1 ? boundary[0].sign : undefined;
      if (terminal?.type === "connector-sign" && terminal.span.end === limit &&
          terminal.synsem.cont.instructionRelationMarkers?.[0]?.implicit)
        closing = terminal;
    }
    for (let i = start; i < end; i++) {
      for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const { head, valence, cont, nonlocal } = sign.synsem;
        const prnExtent = activity?.indication?.span ?? activity?.registeredMaterial?.span;
        const comparisonScalar = measuredGuard && i < predicateBodyEnd && sign.span.end <= predicateBodyEnd &&
          head.dose && !head.dose.unit && !head.dose.actionBinding &&
          head.dose.value === measuredGuard.value && valence.temporal?.doseRanges?.length === 1;
        if (head.dose && head.dose !== measured && !comparisonScalar || head.schedule && !measured ||
            head.method?.doseReference || valence.instructionReferences ||
            valence.instructionSiteEllipsis || valence.relativeInterval ||
            valence.prn && (!prnExtent ||
              sign.type !== "prn-sign" || valence.prn.conditional || !valence.prn.sourceRange ||
              valence.prn.sourceRange.start < prnExtent.start ||
              valence.prn.sourceRange.end !== last) ||
            nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length ||
            cont.condition || cont.eventSelections?.some(event => event.source.end > last || event.condition ||
              (measured ? event.owner && selectedActionOrigin(event.owner) !== action :
               !activity || event.timing || event.owner && selectedActionOrigin(event.owner) !== activity.owner || event.administration)) || valence.instructionWithholding?.some(hold =>
                 !measured || !hold.requiresNegation || selectedActionOrigin(hold.frame) !== action)) return;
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
        for (const f of valence.instructionActions ?? []) {
          const origin = selectedActionOrigin(f);
          if (origin !== action && origin !== activity?.owner) return;
        }
      }
    }
    if (!activity && measured) {
      const boundary = starts[end];
      const terminal = boundary?.length === 1 ? boundary[0].sign : undefined;
      if (terminal?.type === "connector-sign" && terminal.span.end === limit &&
          terminal.synsem.cont.instructionRelationMarkers?.[0]?.implicit) closing = terminal;
    }
    members.push({ start, end, body, measured, threshold: measuredGuard, predicateEnd: tokens[body - 1].sourceEnd,
      predicateBodyEnd, predicates, action, marker, activity });
    if (closing || end === limit) break;
    start = end;
    marker = undefined;
    if (starts[end]?.some(entry => entry.sign?.type === "connector-sign")) {
      for (const { sign } of starts[end]!) {
        if (!sign || sign.span.end !== end + 1) return;
        if (sign.type === "event-coordinator-sign") continue;
        const link = sign.synsem.cont.coordinationMarker, relations = sign.synsem.cont.instructionRelationMarkers;
        const independent = !link && relations?.length === 1 &&
          relations[0].kind === AdviceRelation.Then && relations[0].implicit;
        if (marker || sign.type !== "connector-sign" || !independent &&
            (!link || link.implicit || link.coordination !== "conjunction" && link.coordination !== "disjunction")) return;
        marker = sign;
      }
      if (++start === limit) return;
    }
  }
  if (members.length < 2) return;
  const width = limit - origin, localEnd = new Int32Array(width), complete = new Uint8Array(width + 1);
  for (const member of members) {
    localEnd.fill(member.end, member.start - origin - Number(!!member.marker), member.end - origin);
    complete[member.end - origin] = 1;
  }
  if (crossing) {
    const edges = new Set<number>();
    for (const member of members) {
      // The guard and its consequent marker each supply an actual boundary.
      edges.add(tokens[member.predicateBodyEnd - 1].sourceEnd);
      edges.add(member.predicateEnd);
      edges.add(tokens[member.end - 1].sourceEnd);
    }
    for (const edge of crossing) if (!edges.has(edge)) return;
  }
  if (closing) complete[width] = 1;
  function ownsTarget(m: Member, condition: HpsgConditionFeature | HpsgClosedInstructionCondition, action: AdviceFrame): boolean {
    if (condition.sourceStart !== tokens[m.start].sourceStart || condition.sourceEnd !== m.predicateEnd ||
        condition.targetStart !== m.action.span.start || condition.targetEnd !== (m.activity?.end ?? m.action.span.end) ||
        selectedActionOrigin(action) !== m.action || condition.frames.length !== 1 ||
        selectedActionOrigin(condition.frames[0]) !== m.action) return false;
    if (m.measured) return !!condition.predicate && "measurement" in condition.predicate &&
      m.predicates.indexOf(condition.predicate) >= 0 &&
      equalStructuredValues(condition.predicate.measurement, m.threshold);
    const local = m.activity;
    if (!local) return true;
    const selectedPredicate = "predicateDaughter" in condition
      ? condition.predicateDaughter?.predicate
      : selectedConditionPredicateSign(condition as HpsgClosedInstructionCondition)?.synsem.valence.instructionCondition?.predicate;
    return selectedPredicate === condition.predicate && !!condition.predicate &&
      m.predicates.indexOf(condition.predicate) >= 0 && action.args.some(arg =>
        arg.role === AdviceArgumentRole.Activity && arg.relation === local.relation &&
        arg.span?.start === local.start && arg.span.end === local.end);
  }

  function retainsActivity(m: Member, events: readonly HpsgEventSelection[] | undefined): boolean {
    const local = m.activity;
    if (!local) return true;
    for (const event of events ?? []) {
      const selected = event.daughters[0];
      if (!event.owner || selectedActionOrigin(event.owner) !== m.action || event.daughters.length !== 1 ||
          event.timing || event.condition || event.alternativeDaughters || event.source.end !== local.end ||
          selected.relation !== local.relation || selected.nominal.kind !== "activity" ||
          selected.nominal.argument?.span?.start !== local.start ||
          selected.nominal.argument.span.end !== local.end) continue;
      const nested = selected.nominal.actionSynsem?.valence.instructionActions;
      for (const action of nested ?? []) {
        if (selectedActionOrigin(action) !== local.owner) continue;
        if (!local.indication) {
          const material = local.registeredMaterial;
          if (!material || action.args.some(arg => arg.role === material.role && arg.conceptId === material.conceptId &&
              equalStructuredValues(arg.span, material.span))) return true;
          continue;
        }
        for (const manner of action.args) {
          if (manner.role === AdviceArgumentRole.Manner && ownsProcedureIndication(action, manner) &&
              manner.span?.start === local.indication.span?.start && manner.span?.end === local.indication.span?.end &&
              manner.text === local.indication.text && equalStructuredValues(manner.components, local.indication.components))
            return true;
        }
      }
    }
    return false;
  }

  function ownsMixed(root: HpsgSign): boolean {
    const program = root.synsem.cont.utterance;
    if (!program || program.pending || program.links.length !== program.members.length - 1) return false;
    let index = 0;
    for (let group = 0; group < program.members.length; group++) {
      const row = program.members[group], synsem = row.synsem, first = index;
      const actions = synsem.valence.instructionActions;
      const guards = synsem.valence.instructionConditionAntecedents;
      if (!actions?.length || guards?.length !== actions.length ||
          !members[first] || row.sourceRange.start !== tokens[members[first].start].sourceStart) return false;
      let localLinks = 0, measuredOwner: Member | undefined;
      for (let i = 0; i < actions.length; i++, index++) {
        const member = members[index], action = actions[i];
        if (!member || !ownsTarget(member, guards[i], action) ||
            !retainsActivity(member, synsem.cont.eventSelections)) return false;
        if (member.measured) {
          if (measuredOwner || !synsem.head.dose?.actionBinding ||
              selectedActionOrigin(synsem.head.dose.actionBinding.frame) !== member.action ||
              synsem.head.dose.value !== member.measured.value || synsem.head.dose.unit !== member.measured.unit ||
              !equalStructuredValues(synsem.cont.clinicalAdjunct?.condition, member.threshold)) return false;
          measuredOwner = member;
        }
        if (!member.marker) continue;
        const expected = member.marker.synsem.cont.coordinationMarker;
        if (i) {
          if (!expected) return false;
          const actual = synsem.valence.instructionCoordinations?.[localLinks++];
          if (!actual || actual.implicit || actual.coordination !== expected.coordination ||
              !equalStructuredValues(actual.sourceRange, expected.sourceRange) ||
              selectedActionOrigin(actual.left) !== members[index - 1].action ||
              selectedActionOrigin(actual.right) !== member.action) return false;
        } else {
          const actual = program.links[group - 1];
          if (!actual || actual.from !== group - 1 || actual.to !== group) return false;
          if (expected) {
            const kind = expected.coordination === "disjunction" ? "alternative" : "coordination";
            if (actual.kind !== kind || actual.implicit || !equalStructuredValues(actual.sourceRange, expected.sourceRange))
              return false;
          } else {
            const relation = member.marker.synsem.cont.instructionRelationMarkers?.[0];
            if (!relation?.implicit || relation.kind !== AdviceRelation.Then || actual.kind !== "independent" ||
                !actual.implicit || !actual.phaseBoundary || !equalStructuredValues(actual.sourceRange, relation.sourceRange))
              return false;
          }
        }
      }
      const body = tokens[members[index - 1].end - 1].sourceEnd;
      const terminal = closing && group === program.members.length - 1 && closing.span.start === members[index - 1].end
        ? tokens[closing.span.end - 1].sourceEnd : body;
      if (!measuredOwner || synsem.valence.prn ||
          row.sourceRange.end !== body && row.sourceRange.end !== terminal ||
          (synsem.valence.instructionCoordinations?.length ?? 0) !== localLinks) return false;
    }
    return index === members.length;
  }

  const mixed = members.some(member => member.measured);
  if (!mixed && members.some(member => member.marker && !member.marker.synsem.cont.coordinationMarker)) return;
  if (mixed && (!program || !members.some(member => member.activity) ||
      members.some(member => !member.activity && !member.measured))) return;
  const production = mixed ? program : adjacency;
  // Consecutive unmarked predicates have no shared connective to
  // resolve across boundaries. Require each unique native maximum
  // to close its own signed target before appending the next.
  let localProduct = !!production && (members.every(member => member.activity || member.measured) ||
    members.every(member => !member.marker));
  const byStart: Array<Member | undefined> = [];
  const scopedByEnd = (scope || mixed) && localProduct ? new Map<number, Member>() : undefined;
  const nested = localProduct ? new Int32Array(width) : undefined;
  for (const member of members) {
    scopedByEnd?.set(member.end, member);
    byStart[member.start - origin] = member;
    if (member.marker) byStart[member.start - origin - 1] = member;
    if (member.activity) nested?.fill(member.activity.onset, member.body - origin, member.activity.onset - origin);
  }
  // The same incidence that bounds chart visits also establishes where a
  // fronted predicate begins. A suffix indication before a different Action
  // has no such witness. Do not infer direction from neighboring words.
  if (!scope) context.clinicalCache.frontedDirectiveAt = byStart;
  function admits(start: number, end: number): boolean {
    // A fronted predicate selects this body through its complete
    // witnessed arguments. A partial scope stays deferred until a
    // failed witness reopens the native agenda.
    const index = start - origin;
    if (localProduct && end < localEnd[index]) {
      // A selector crossing into the nested Action must first see its
      // complete typed owner, including its local Manner if declared.
      const onset = nested?.[index] || byStart[index]?.body;
      if (onset && end > onset) return false;
    }
    return end <= localEnd[index] || !localProduct && start === origin && Boolean(complete[end - origin]);
  }
  const stagedMixed = mixed && localProduct;
  const admitsStaged = (start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
    observe?.(() => localProduct, product, "localProduct");
    return admits(start, end);
  };
  const product = {
    admits,
    // The native reader sees the same selected member boundaries. Every
    // requested daughter still has to be enclosed by an original member.
    admitsStaged: stagedMixed ? admitsStaged : undefined,
    acceptsLocalSelectedRequests: stagedMixed ? true as const : undefined,
    // An exterior selector may cross this chart only if *all* its possible
    // internal joins have been offered. Whole-member admission alone is not
    // sufficient: a partial join straddling a declared head stays deferred.
    unrestricted: scopedByEnd ? (start: number, end: number) => {
      const member = scopedByEnd.get(localEnd[start - origin]);
      if (!member || end > member.end) return false;
      const onset = member.activity?.onset ?? member.body;
      return end <= member.body || start >= onset || start >= member.body && end <= onset;
    } : undefined,
    memberEnds: localProduct && !scope ? localEnd : undefined,
    localOperandSpans: scope || stagedMixed ? members : undefined,
    completeProduct: localProduct ? (inventory: Daughters,
      uniqueMaximum: (readings: HpsgSign[]) => HpsgSign | undefined): HpsgSign | undefined => {
      const prior = localProduct;
      localProduct = false;
      if (stagedMixed) context.writeLiveProperty?.(product, "localProduct", prior, localProduct);
      const combine = orderedRightOperands(production!, context, "ordinal").combine;
      const selected: HpsgSign[] = [];
      for (const m of members) {
        const readings: HpsgSign[] = [];
        for (const { sign } of inventory[m.start] ?? []) {
          if (!sign || sign.span.start !== m.start || sign.span.end !== m.end ||
              sign.consumedTokenIndices.length !== m.end - m.start || sign.warnings?.length ||
              sign.synsem.valence.instructionActions?.length !== 1 ||
              sign.synsem.cont.utterance || sign.synsem.nonlocal?.scopeRequirements?.length) continue;
          const action = sign.synsem.valence.instructionActions[0];
          const conditions = m.measured ? sign.synsem.valence.instructionConditionAntecedents :
            sign.synsem.cont.scopedAdministrations?.map(row => row.condition);
          if (conditions?.length !== 1 || !ownsTarget(m, conditions[0], action) ||
              !retainsActivity(m, sign.synsem.cont.eventSelections) ||
              m.measured && (!sign.synsem.head.dose?.actionBinding ||
                selectedActionOrigin(sign.synsem.head.dose.actionBinding.frame) !== m.action ||
                sign.synsem.head.dose.unit !== m.measured.unit ||
                sign.synsem.head.dose.value !== m.measured.value ||
                sign.synsem.valence.prn)) continue;
          readings.push(sign);
        }
        const witness = uniqueMaximum(readings);
        if (!witness) return;
        selected.push(witness);
      }
      function join(left: HpsgSign, right: HpsgSign, index: number) {
        const mark = members[index].marker;
        const tail = mark ? combine(mark, right) : right;
        return tail && combine(left, tail);
      }
      let root = selected[0];
      if (mixed) {
        const groups: { sign: HpsgSign; index: number }[] = [];
        let index = 0;
        for (let i = 1; i < selected.length; i++) {
          if (members[i - 1].measured) {
            groups.push({ sign: root, index });
            root = selected[i];
            index = i;
          } else {
            const composed = join(root, selected[i], i);
            if (!composed) return;
            root = composed;
          }
        }
        groups.push({ sign: root, index });
        root = groups[0].sign;
        for (let i = 1; i < groups.length; i++) {
          const composed = join(root, groups[i].sign, groups[i].index);
          if (!composed) return;
          root = composed;
        }
      } else for (let i = 1; i < selected.length; i++) {
        const next = join(root, selected[i], i);
        if (!next) return;
        root = next;
      }
      return closing ? combine(root, closing) : root;
    } : undefined,
    owns(root: HpsgSign) {
      if (mixed) return ownsMixed(root);
      const { cont, valence } = root.synsem;
      const guards = mixed ? valence.instructionConditionAntecedents :
        cont.scopedAdministrations?.map(row => row.condition);
      const actions = valence.instructionActions;
      if (context.clinicalCache.procedureSpans?.pending?.length ||
          guards?.length !== members.length || actions?.length !== members.length) return false;
      const eventsByOwner = new Map<AdviceFrame, HpsgEventSelection[]>();
      for (const event of cont.eventSelections ?? []) {
        if (!event.owner) continue;
        const owner = selectedActionOrigin(event.owner), bucket = eventsByOwner.get(owner);
        if (bucket) bucket.push(event);
        else eventsByOwner.set(owner, [event]);
      }
      let edge = 0;
      for (let i = 0; i < members.length; i++) {
        const scope = guards[i], action = actions[i], member = members[i];
        if (!ownsTarget(member, scope, action) || !retainsActivity(member, eventsByOwner.get(member.action))) return false;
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
  return product;
}

type GuardedHead = Pick<Member, "start" | "body" | "end" | "action" | "predicates"> &
  { crossing?: number[] };

/** Finite holds have their own selected Duration and guard. A measured
 * recipient can take each complete hold without opening the interval as
 * another dose. Keep all ordinary readings available if any proof fails. */
function boundedGuardDomains(context: HpsgClauseContext, starts: Daughters, first: GuardedHead,
  directive: (start: number) => GuardedHead | undefined) {
  const { limit, tokens } = context;
  const parts: GuardedHead[] = [];
  let recipient: GuardedHead | undefined;
  let amount: AdviceArgument | undefined, duration: AdviceArgument | undefined, event: AdviceArgument | undefined;
  let part: GuardedHead | undefined = first;
  while (part) {
    const { body, end, action } = part;
    if (part.crossing?.some(edge => edge !== action.span.end)) return;
    const pause = starts[body]?.some(x => x.sign?.span.end === end &&
      x.sign.synsem.cont.clinicalAdjunct?.treatmentPause);
    if (pause) {
      if (action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Duration) return;
    } else {
      if (recipient) return;
      for (const arg of action.args) {
        if (!arg.span || arg.span.start < action.span.start || arg.span.end > action.span.end) return;
        if (arg.role === AdviceArgumentRole.Amount && !amount && arg.quantity?.unit) amount = arg;
        else if (arg.role === AdviceArgumentRole.Duration && !duration && arg.quantity?.unit) duration = arg;
        else if (arg.role === AdviceArgumentRole.Time && !event) event = arg;
        else return;
      }
      if (!amount) return;
      recipient = part;
    }
    parts.push(part);
    if (end === limit) break;
    const edges = starts[end], mark = edges?.length === 1 ? edges[0].sign : undefined;
    const links = mark?.synsem.cont.instructionRelationMarkers;
    if (mark?.type !== "connector-sign" || mark.synsem.cont.coordinationMarker || links?.length !== 1 ||
        links[0].kind !== AdviceRelation.Then || !links[0].implicit || mark.span.end !== end + 1) return;
    part = directive(mark.span.end);
  }
  if (!part || !recipient || !amount?.quantity || !amount.span || parts.length < 2) return;
  const dose = recipient, quantity = amount.quantity, nominal = amount.span;
  // Only a closed guard may take its complete consequent. The finite
  // pause is already a daughter. Inside the measured consequent, grow
  // the method with its own signed arguments in source order.
  const complete = new Int32Array(limit), bodyAt = new Int32Array(limit), ends = new Uint8Array(limit + 1);
  for (const p of parts) {
    bodyAt[p.start] = p.body;
    complete[p.start] = p.end;
    // A fronted pause selects the measured clause to its right.
    // Its delimiter must therefore span that whole consequent.
    if (p.start) complete[p.start - 1] = p.start < dose.start ? dose.end : p.end;
    ends[p.end] = 1;
  }
  function admits(a: number, b: number) {
    if (a === dose.body) return b <= dose.end;
    if (bodyAt[a] === b || complete[a] === b) return true;
    if (a < dose.start && bodyAt[a] && b === dose.end) return true;
    return a === 0 && b > dose.end && !!ends[b];
  }
  function admitsDaughters(left: HpsgSign | NativeUnificationSource,
    right: HpsgSign | NativeUnificationSource): boolean {
    const meaning = nativeSourceMeaning(right);
    const start = right.span.start;
    if (bodyAt[left.span.start] === start && start !== dose.body) {
      // Actual scoped and prepared operations retain their own adjuncts.
      // Independent and closed procedure publishers have no clinical adjunct.
      return "valence" in meaning && !!meaning.cont.clinicalAdjunct?.treatmentPause;
    }
    if (left.span.start !== dose.body) return true;
    const onset = tokens[start].sourceStart;
    if (duration?.span?.start === onset && duration.quantity) {
      // Neither retained independent Actions nor the declared closed
      // Procedure columns publish a Schedule; semantic sources retain it.
      const schedule = "valence" in meaning ? meaning.head.schedule : undefined;
      return schedule?.duration === duration.quantity.value && schedule?.durationUnit === duration.quantity.unit;
    }
    if (event?.span?.start === onset) {
      const end = event.span.end;
      return "valence" in meaning
        ? !!meaning.cont.eventSelections?.some(e => e.start === start &&
          e.end === right.span.end && e.source.end === end)
        : sourceEventMatches(meaning, start, right.span.end, e => e.source.end === end);
    }
    return true;
  }
  return {
    admits, admitsStaged: admits,
    admitsDaughters: Object.assign(admitsDaughters, { native: admitsDaughters }),
    owns(root: HpsgSign) {
      const { valence, cont, head } = root.synsem;
      const actions = valence.instructionActions, guards = valence.instructionConditionAntecedents;
      const target = cont.clinicalAdjunct?.conditionTarget;
      if (!target || actions?.length !== parts.length || guards?.length !== parts.length ||
          cont.utterance?.members.length !== 1 || cont.utterance.pending || valence.prn) return false;
      const pending = [target];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], action = actions[i], guard = guards[i];
        if (!guard?.predicate || p.predicates.indexOf(guard.predicate) < 0 ||
            guard.sourceStart !== tokens[p.start].sourceStart || guard.sourceEnd !== tokens[p.body - 1].sourceEnd ||
            guard.targetStart !== tokens[p.body].sourceStart || guard.targetEnd !== p.action.span.end ||
            action.span.end !== p.action.span.end || guard.frames.length !== 1 ||
            selectedActionOrigin(guard.frames[0]) !== selectedActionOrigin(action)) return false;
        if (p === dose) {
          const binding = head.dose?.actionBinding;
          if (!binding || selectedActionOrigin(binding.frame) !== selectedActionOrigin(action) ||
              binding.argument.span?.start !== nominal.start || binding.argument.span.end !== nominal.end ||
              !head.dose || head.dose.value !== quantity.value || head.dose.unit !== quantity.unit ||
              !equalStructuredValues(cont.clinicalAdjunct?.condition, guard.clinicalCondition)) return false;
          continue;
        }
        let local = pending.pop();
        while (local?.members) {
          for (let j = local.members.length - 1; j >= 0; j--) pending.push(local.members[j]);
          local = pending.pop();
        }
        if (!local?.durationBounded || local.sourceActionRanges?.length !== 1 ||
            selectedActionOrigin(action) !== p.action) return false;
        const range = local.sourceActionRanges[0];
        if (range.start !== action.span.start || range.end !== action.span.end) return false;
      }
      return !pending.length;
    }
  };
}

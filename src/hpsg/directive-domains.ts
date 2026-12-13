import { medicationInstructionConceptCodings, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { completeClosedNativeProduct } from "./closed-native-product";
import { equalStructuredValues } from "../stable-structure";
import { relationHasGrammarFeature } from "../relation-terminology";
import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../types";
import { intrinsicActionDirective, ownsDeclaredAccompaniment, selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import { completeIndication, dailyEventDomain } from "./utterance";
import { calendarPositions } from "./calendar-position-domains";
import { isCalendarGovernor } from "./event-constituents";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgInstructionFeature, HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

/** A measured procedure can select a following administration
 * with its own Amount. Keep that rightward composition available. */
export function measuredProcedurePair(prior: AdviceFrame, next: AdviceFrame): boolean {
  return prior.predicate.semanticClass !== "administration" && prior.span.end <= next.span.start &&
    prior.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity) &&
    next.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity);
}

/** Every reading at this position projects the same overt, affirmative
 * directive. Keep different objects, amounts and other local attachments. */
function directiveOrigin(entries: Daughters[number], start: number, ungovernedActivity: boolean,
  enclosingFallback?: HpsgSign, afterSequence = false, allowTerminalManner = false): AdviceFrame | undefined {
  let origin: AdviceFrame | undefined;
  for (const { sign } of entries ?? []) {
    if (!sign) continue;
    // Nested free text is not another finite head. It stays available
    // locally, and the enclosing Activity must prove every Action below.
    if (enclosingFallback && sign.span.end <= enclosingFallback.span.end && sign.type === "instruction-sign" &&
        sign.synsem.valence.patientInstruction && !sign.synsem.valence.instructionActions &&
        !sign.synsem.nonlocal && !sign.warnings?.length) continue;
    const syntax = sign.synsem.cont.eventSyntax;
    // A registered bare Activity still needs a selecting governor. Its
    // homographic finite directive remains in local lexical competition.
    if (ungovernedActivity && sign.type === "event-nominal-sign" && syntax?.kind === "nominal" &&
        syntax.nominal.kind === "activity" && syntax.nominal.temporalActivity && !syntax.nominal.action &&
        !syntax.nominal.actionSynsem && !syntax.nominal.event && !syntax.nominal.adjuncts && !syntax.nominal.locations &&
        !syntax.nominal.argument?.relation && sign.tokens.length === 1 &&
        syntax.nominal.argument?.role === AdviceArgumentRole.Activity) continue;
    // A bare substance requires a governor. An explicit sequencer
    // between two complete directives cannot govern that nominal.
    if (afterSequence && sign.type === "event-nominal-sign" && syntax?.kind === "nominal" &&
        syntax.nominal.kind === "substance" && syntax.nominal.specificity === 1 &&
        syntax.nominal.argument?.role === AdviceArgumentRole.Substance && !syntax.nominal.argument.relation &&
        sign.tokens.length === 1 && !syntax.nominal.adjuncts && !syntax.nominal.locations &&
        !syntax.nominal.action && !syntax.nominal.actionSynsem && !syntax.nominal.event) continue;
    const { instructionActions: actions, instructionDirectives: heads } = sign.synsem.valence;
    if (actions?.length !== 1 || heads?.length !== 1) return;
    const head = heads[0], action = actions[0];
    if (head.frame !== action || head.head.start !== start || action.span.start !== start ||
        head.dependent || head.complementRelation || head.unresolvedCoordinationTail ||
        sign.synsem.head.method?.doseReference || action.modality || action.polarity) return;
    const current = selectedActionOrigin(action);
    if (origin && origin !== current) {
      // The same head can be exposed before and after discharging
      // its declared Manner. Only that identical daughter can license
      // the longer owner, which must survive at the selected root.
      if (!allowTerminalManner) return;
      const manner = intrinsicActionDirective(origin)?.terminalMethodManner;
      if (!manner || manner !== intrinsicActionDirective(current)?.terminalMethodManner) return;
      if (origin.args.indexOf(manner) >= 0) continue;
      if (current.args.indexOf(manner) < 0) return;
    }
    origin = current;
  }
  return origin;
}

interface Member {
  start: number;
  delimiter?: number;
  origin: AdviceFrame;
}

/** The same overt administration can recur as the nominal of a temporal
 * head. An explicit following directive may select that Activity. Only a
 * completed native binding at the root licenses the cut before the Event. */
function frontedDirective(starts: Daughters, head: HpsgSign, first: AdviceFrame, marked: boolean) {
  const syntax = head.synsem.cont.eventSyntax;
  if (syntax?.kind !== "head" || syntax.heads.length !== 1) return;
  const { relation, quantity, recurring } = syntax.heads[0];
  if (quantity || recurring || relation !== "before" && relation !== "after") return;
  let nominal: HpsgSign | undefined;
  for (const { sign } of starts[head.span.end] ?? []) {
    if (!sign || sign.type === "event-nominal-sign" || sign.type === "event-modifier-sign") continue;
    if (nominal || sign.type !== "method-sign") return;
    nominal = sign;
  }
  const directives = nominal?.synsem.valence.instructionDirectives;
  if (!nominal?.synsem.head.method || directives?.length !== 1 || !directives[0].activityForm) return;
  const activity = directives[0].frame, site = nominal.synsem.head.method.sourceRange;
  if (activity.predicate.lemma !== first.predicate.lemma || activity.args.length || activity.modality ||
      activity.polarity || activity.span.start !== site?.start || activity.span.end !== site.end) return;
  let origin: AdviceFrame | undefined;
  let after = nominal.span.end;
  if (starts[after]?.every(({ sign }) => !sign || sign.span.end === after + 1 &&
      (sign.type === "event-coordinator-sign" || sign.type === "connector-sign" &&
        sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit))) after++;
  for (const { sign } of starts[after] ?? []) {
    if (!sign || sign.type === "connector-sign" || sign.type === "event-nominal-sign" ||
        sign.type === "event-modifier-sign") continue;
    const ds = sign.synsem.valence.instructionDirectives;
    if (ds?.length !== 1 || !marked && !ds[0].explicit || ds[0].dependent || ds[0].frame.modality || ds[0].frame.polarity ||
        ds[0].frame.span.start !== sign.tokens[0].sourceStart ||
        sign.synsem.head.dose || sign.synsem.head.schedule) return;
    const agreed = selectedActionOrigin(ds[0].frame);
    if (origin && origin !== agreed) return;
    origin = agreed;
  }
  if (origin?.predicate.semanticClass !== "cleanse") return;
  const target = origin, start = head.span.start, sourceStart = head.tokens[0].sourceStart;
  return { start, nominal, target, marked, owns(root: HpsgSign) {
    const { head: selected, valence, cont } = root.synsem, actions = valence.instructionActions;
    if (!actions || actions.length < 2 || selectedActionOrigin(actions[0]) !== first ||
        actions[0].span.end > sourceStart || selectedActionOrigin(actions[1]) !== target ||
        actions[1].span.start !== sourceStart || actions[1].span.end < target.span.end || !selected.method ||
        selected.schedule?.sourceRanges?.some(range => range.end > sourceStart)) return false;
    return cont.eventSelections?.some(event => event.start === start && event.end === nominal.span.end &&
      event.owner === actions[1] && event.representation === "instruction" && event.daughters.length === 1 &&
      event.daughters[0].nominal.actionSynsem === nominal.synsem && event.daughters[0].relation === relation &&
      actions[1].args.some(arg => arg.role === AdviceArgumentRole.Activity && arg.relation === relation &&
        arg.span?.start === activity.span.start && arg.span.end === activity.span.end)) ?? false;
  } };
}

/** A closed sequence of independent members carries its arguments on
 * those daughters. Only read actual source-ordered Action identities.
 * A competing scope, borrowed member or open dependency keeps the original
 * unrestricted chart. The same lexical witnesses must still match below. */
function directiveActions(root: HpsgSign): readonly AdviceFrame[] | undefined {
  const { valence, cont } = root.synsem, course = cont.utterance;
  if (valence.instructionActions?.length || !course) return valence.instructionActions;
  const { members, links } = course;
  if (course.pending || course.adjuncts?.length || course.mealPattern || links.length !== members.length - 1) return;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (link.kind !== "independent" || !link.implicit || link.condition || !link.phaseBoundary ||
        link.from !== i || link.to !== i + 1 || link.recipientDomain || link.cadenceDonor !== undefined ||
        link.prnAmountEllipsis) return;
  }
  const actions: AdviceFrame[] = [];
  for (let i = 0; i < members.length; i++) {
    const member = members[i], s = member.synsem, local = s.valence.instructionActions;
    if (member.choice || member.allowance || member.authored === false || member.daughters ||
        member.administrationGroup || !local?.length || s.head.schedule?.relativeAdministrationInterval ||
        i && members[i - 1].sourceRange.end > member.sourceRange.start) return;
    for (const action of local) {
      if (action.span.start < member.sourceRange.start || action.span.end > member.sourceRange.end) return;
      actions.push(action);
    }
  }
  return actions;
}

/** Free patient text can cover a whole series beginning at the same
 * governor as a native Activity. Defer that one fallback only if every
 * remaining token belongs to an agreed finite head or its sequence link.
 * The selected Activity and every following occurrence must survive. */
function activityContinuation(context: HpsgClauseContext, starts: Daughters,
  fallback: HpsgSign, governor: AdviceFrame) {
  const { tokens } = context, { start, end } = fallback.span;
  if (!start || governor.span.end !== tokens[start - 1].sourceEnd || governor.polarity || governor.modality ||
      fallback.warnings?.length || fallback.synsem.valence.instructionActions || fallback.synsem.nonlocal) return;
  const phrase = starts[start]?.find(({ sign }) => sign?.type === "event-complement-phrase")?.sign;
  const selections = phrase?.synsem.cont.eventSelections, event = selections?.[0];
  if (!event || selections?.length !== 1 || event.kind !== "complement" || event.representation !== "instruction" ||
      event.start !== start || event.end >= end || event.daughters.length !== 1 || event.owner) return;
  const daughter = event.daughters[0], { nominal, relation } = daughter;
  if (nominal.kind !== "activity" || nominal.argument?.role !== AdviceArgumentRole.Activity ||
      nominal.start >= nominal.end || daughter.quantity || !relation || nominal.end !== event.end) return;
  const following: AdviceFrame[] = [];
  let cursor = event.end;
  while (cursor < end) {
    const row = starts[cursor];
    // The fallback may stop inside an argument. Demand the entire
    // native constituent and require its full span on the selected root.
    const action = directiveOrigin(row, tokens[cursor].sourceStart, true, fallback);
    if (!action || action.span.end < tokens[cursor].sourceEnd || !row?.some(({ sign }) => {
      if (!sign || sign.synsem.valence.instructionActions?.length !== 1 ||
          selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== action) return false;
      const next = sign.span.end;
      if (tokens[next - 1].sourceEnd === action.span.end) return true;
      // The lexical head may already select the adjacent anatomical
      // daughter even before the chart has built their complete phrase.
      if (next >= tokens.length || action.args.length !== 1) return false;
      const { role, span, coding, conceptId, normalized, text } = action.args[0];
      if (role !== AdviceArgumentRole.Site || !span ||
          span.start !== tokens[next].sourceStart || span.end !== action.span.end) return false;
      return starts[next]?.some(({ sign: daughter }) => {
        if (daughter?.type !== "site-sign" || tokens[daughter.span.end - 1].sourceEnd !== action.span.end) return false;
        const site = daughter.synsem.valence.site;
        if (site?.range?.start !== span.start || site.range.end !== action.span.end) return false;
        if (coding?.code) return !!site.coding && site.coding.code === coding.code && site.coding.system === coding.system;
        // A declared treatment locus can have a lexical concept but no
        // external code. Require its actual nominal and selected source.
        return !coding && !site.coding && !!conceptId && site.treatmentLocus && site.source === "text" &&
          !site.coordination && !site.spatialRelation && !site.restrictions?.length &&
          site.text === normalized && !!site.lookupRequest && site.lookupRequest.sourceText === text && !site.lookupRequest.isProbe;
      });
    })) return;
    following.push(action);
    while (cursor < end && tokens[cursor].sourceEnd <= action.span.end) cursor++;
    if (cursor < end && starts[cursor]?.some(({ sign }) => sign?.type === "connector-sign" &&
        sign.span.end === cursor + 1 && sign.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then)) {
      if (++cursor === end) return;
    }
  }
  // The same selected owner must survive the completed Activity
  // before a later independent directive can consume the prefix.
  const eventEnd = event.end;
  function binding(sign: HpsgSign) {
    const owner = sign.synsem.cont.eventSelections?.find(e => e.start === start &&
      e.end === eventEnd && e.representation === "instruction" && e.daughters.length === 1 &&
      e.daughters[0] === daughter)?.owner;
    return owner && selectedActionOrigin(owner) === governor ? owner : undefined;
  }
  return { fallback, end: event.end, binding, owns(root: HpsgSign, actions: readonly AdviceFrame[]) {
    const owner = binding(root);
    if (!owner || owner.span.end !== tokens[event.end - 1].sourceEnd ||
        !owner.args.some(arg => arg.role === AdviceArgumentRole.Activity && arg.relation === relation &&
          arg.span?.start === tokens[nominal.start].sourceStart && arg.span.end === tokens[nominal.end - 1].sourceEnd)) return false;
    let position = actions.indexOf(owner);
    if (position < 0) return false;
    for (const origin of following) {
      const action = actions[++position];
      if (!action || selectedActionOrigin(action) !== origin || action.span.start !== origin.span.start ||
          action.span.end < origin.span.end || !origin.args.every(arg => action.args.indexOf(arg) >= 0)) return false;
    }
    return true;
  } };
}

/** A measured Action can have a complete lexical instruction reading
 * and an explicit Method + Dose reading of the same words. Keep all
 * temporal attachments inside the first member. Later independent heads
 * need the complete member, including its selected Amount, only once. */
function measuredDirectivePrefix(starts: Daughters, first: AdviceFrame,
  locals: readonly AdviceFrame[] | undefined, end: number) {
  let dose: HpsgSign | undefined;
  for (let i = 0; i < end; i++) {
    const row = starts[i];
    if (!row) continue;
    for (const { sign } of row) {
      // A second local method selecting its own Site can take the
      // measurement. Leave both uses available to the full prefix.
      if (i && sign?.type === "method-sign" && sign.synsem.valence.instructionActions?.some(action =>
          action.args.some(arg => arg.role === AdviceArgumentRole.Site))) return;
      if (sign?.type !== "dose-sign") continue;
      if (dose || sign.span.end > end || sign.warnings?.length || sign.synsem.head.dose?.defaulted) return;
      dose = sign;
    }
  }
  const binding = dose?.synsem.head.dose?.actionBinding;
  if (!dose || !binding || binding.administration || binding.nominal) return;
  const { frame, argument, preparation } = binding;
  if (argument.role !== AdviceArgumentRole.Amount || !argument.quantity ||
      argument.span?.start !== dose.tokens[0].sourceStart ||
      argument.span.end !== dose.tokens[dose.tokens.length - 1].sourceEnd ||
      frame.args.indexOf(argument) < 0) return;
  if (preparation) {
    if (preparation !== "amount" || !locals || locals.indexOf(frame) < 0) return;
  } else if (frame !== first || !starts[0]?.some(({ sign }) =>
    sign?.type === "method-sign" && sign.span.end === dose.span.start && sign.synsem.head.method &&
    sign.synsem.valence.instructionActions?.[0] === frame)) return;
  const through = dose.span.end;
  return {
    admits(left: HpsgSign) {
      // A preparation can select a later administration. Never require
      // the final receiver or its binding on that intermediate daughter.
      if (preparation || left.span.start || left.span.end < through || left.synsem.head.dose) return true;
      const initial = left.synsem.valence.instructionActions?.[0];
      return !initial || selectedActionOrigin(initial) !== frame || initial.args.indexOf(argument) < 0;
    },
    owns(root: HpsgSign, actions: readonly AdviceFrame[]) {
      const { dose: selected, method } = root.synsem.head, current = selected?.actionBinding;
      if (!current || current.argument !== argument || current.preparation !== preparation ||
          selectedActionOrigin(current.frame) !== frame || !method) return false;
      const owner = actions.find(a => selectedActionOrigin(a) === frame);
      if (!owner || owner.args.indexOf(argument) < 0) return false;
      const receiver = preparation ? current.administration : owner;
      return !!receiver && actions.indexOf(receiver) >= 0 && selectedActionOwnsMethod(receiver, method);
    }
  };
}

/** A complete located application carries its own finite directive, Site,
 * accompaniment and cadence. Two adjacent independent separators close
 * every argument domain. A competing origin, wider edge or open Time
 * keeps the ordinary whole-utterance competition. */
function applicationCover(context: HpsgClauseContext, starts: Daughters,
  rule: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens, limit } = context;
  if (!starts[0]?.some(d => d.sign?.synsem.head.method?.applicationVerb)) return;
  const allowed = ["method-sign", "site-sign", "connector-sign", "event-nominal-sign",
    "event-head-sign", "event-complement-phrase", "event-modifier-sign", "schedule-sign"];
  const groups: { start: number; end: number; origin: AdviceFrame; link?: HpsgSign }[] = [];
  const inner = new Map<HpsgSign, HpsgSign>();
  const local = new Int32Array(limit);
  let terminal: HpsgSign | undefined;
  function separator(i: number) {
    const row = starts[i], sign = row?.length === 1 && row[0].sign;
    if (!sign || sign.type !== "connector-sign" || sign.span.end !== i + 1 ||
        sign.synsem.cont.coordinationMarker) return;
    const links = sign.synsem.cont.instructionRelationMarkers;
    return links?.length === 1 && links[0].kind === AdviceRelation.Then && links[0].implicit ? sign : undefined;
  }
  for (let start = 0; start < limit;) {
    const head = starts[start]?.find(d => d.sign?.type === "method-sign")?.sign;
    const action = head?.synsem.valence.instructionActions?.[0];
    if (!head?.synsem.head.method?.applicationVerb || !action || action.modality || action.polarity ||
        action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Site ||
        !selectedActionOwnsMethod(action, head.synsem.head.method)) return;
    const origin = selectedActionOrigin(action);
    let end = start, through = start;
    while (end < limit && !separator(end)) {
      for (const { sign } of starts[end] ?? []) {
        if (!sign) continue;
        const { head: h, valence: v, cont, nonlocal } = sign.synsem;
        if (h.dose || h.method && sign !== head || v.instructionCondition || v.prn ||
            v.instructionReferences?.length || cont.guard || cont.clinicalAdjunct ||
            nonlocal?.scopeRequirements?.length || cont.coordinationMarker || cont.instructionRelationMarkers?.length ||
            v.instructionActions?.some(a => selectedActionOrigin(a) !== origin) ||
            allowed.indexOf(sign.type) < 0) return;
        // A duration, a condition, a choice or a position with possible
        // shared scope still needs the whole-utterance competition.
        if (h.schedule) {
          const time = h.schedule;
          if (sign.type !== "schedule-sign" || !time.frequency || !time.period || !time.periodUnit) return;
          for (const key in time) if (key !== "frequency" && key !== "period" && key !== "periodUnit" &&
              key !== "sourceRanges" && key !== "timingCode" && time[key as keyof typeof time] !== undefined) return;
        }
        through = Math.max(through, sign.span.end);
      }
      end++;
    }
    if (through !== end) return;
    const first = separator(end);
    local.fill(end, start, end);
    if (end === limit || first?.span.end === limit) {
      terminal = first;
      groups.push({ start, end, origin });
      break;
    }
    if (!first) return;
    const second = separator(first.span.end);
    if (!second || second.span.end === limit || tokens[end].sourceEnd !== tokens[first.span.end].sourceStart) return;
    inner.set(first, second);
    groups.push({ start, end, origin, link: first });
    start = second.span.end;
  }
  if (groups.length < 2) return;
  const covered = (s: HpsgSynsem, origin: AdviceFrame) => {
    const frame = s.valence.instructionActions?.[0], events = s.cont.eventSelections, time = s.head.schedule;
    if (s.head.dose || !time?.frequency || !time.period || !time.periodUnit || !s.valence.temporal?.independentCadence ||
        !frame || s.valence.instructionActions?.length !== 1 || selectedActionOrigin(frame) !== origin ||
        !s.valence.site?.actionOwner || selectedActionOrigin(s.valence.site.actionOwner) !== origin ||
        events?.length !== 1 || events[0].daughters.length !== 1 ||
        events[0].representation !== "instruction" || !events[0].owner || selectedActionOrigin(events[0].owner) !== origin) return false;
    const arg = events[0].arguments?.[0];
    return frame.args.length === 2 && frame.args[0].role === AdviceArgumentRole.Site &&
      events[0].arguments?.length === 1 && !!arg && (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Material ||
      arg.role === AdviceArgumentRole.Substance) && frame.args.indexOf(arg) >= 0;
  };
  let isolated = true;
  return {
    acceptsLocalSelectedRequests: true as const,
    unrestricted(start: number, end: number) { return end <= local[start]; },
    admits(start: number, end: number) { return !isolated || end <= local[start]; },
    admitsDaughters(left: HpsgSign, right: HpsgSign) {
      // Complete a free Site with its own determiner, selected
      // accompaniment and independent cadence before binding the
      // Method. Retain both governed and nominal Site readings, and
      // every lexical complement whose own recurrence can close.
      // On any failed local proof all ordinary contacts are released.
      if (!isolated) return true;
      const a = left.synsem, b = right.synsem;
      if (a.head.method) return right.type === "connector-sign" ||
        !!(b.valence.site && b.head.schedule);
      if (a.valence.site) return right.type === "event-complement-phrase" ||
        right.type === "schedule-sign";
      const noun = a.cont.eventSyntax;
      return !!(noun?.kind === "modifier" && noun.article && b.valence.site);
    },
    completeProduct(rows: Daughters, unique: (choices: HpsgSign[]) => HpsgSign | undefined) {
      isolated = false;
      const root = completeClosedNativeProduct(groups, rows,
        (sign, group) => !sign.synsem.cont.utterance && covered(sign.synsem, group.origin),
        choices => {
          if (choices.length < 2) return unique(choices);
          const first = choices[0].synsem, cadence = first.head.schedule!;
          const target = first.valence.instructionActions![0].args[0];
          const event = first.cont.eventSelections![0];
          for (const { synsem: s } of choices) {
            const time = s.head.schedule!, part = s.cont.eventSelections![0];
            if (!equalStructuredValues(target, s.valence.instructionActions![0].args[0]) ||
                !equalStructuredValues(s.valence.site?.coding, first.valence.site?.coding) ||
                time.frequency !== cadence.frequency || time.period !== cadence.period || time.periodUnit !== cadence.periodUnit ||
                part.start !== event.start || part.daughters[0].relation !== event.daughters[0].relation) return;
          }
          let best = choices[0];
          for (const sign of choices)
            if (ownsDeclaredAccompaniment(sign.synsem, best.synsem)) best = sign;
          const full = choices.filter(c => !ownsDeclaredAccompaniment(best.synsem, c.synsem));
          // The article can project on the Site or its governing relation.
          // Prefer complete nominal coverage of the actual Site argument.
          const exact = full.filter(c => {
            const range = c.synsem.valence.site?.nominalRange;
            return range && range.start === target.span?.start && range.end === target.span.end;
          });
          return unique(exact.length ? exact : full);
        }, (left, right) => {
          const next = inner.get(left);
          const body = next ? rule.combine(context, next, right) : right;
          return body && rule.combine(context, left, body);
        });
      return root && terminal ? rule.combine(context, root, terminal) : root;
    },
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      return !!u && u.members.length === groups.length && u.links.length === groups.length - 1 &&
        u.links.every(edge => edge.kind === "independent" && edge.implicit && !edge.condition) &&
        u.members.every((member, i) => covered(member.synsem, groups[i].origin));
    }
  };
}

/** A free patientInstruction may blanket several signed directives
 * and their local Events. Validate every reused native source port;
 * never expand the same free-text carrier across their products. */
export function completeSelectedActivityCover(context: HpsgClauseContext, starts: Daughters,
  linkRule: HpsgPhraseRule<HpsgClauseContext>) {
  const applications = applicationCover(context, starts, linkRule);
  if (applications) return applications;
  const { tokens, limit } = context;
  const steps: { frame: AdviceFrame; start: number; end: number; event?: HpsgSign }[] = [];
  const deferred = new Set<HpsgSign>();
  const boundaries = new Uint8Array(limit + 1);
  let start = 0;
  while (start < limit) {
    const frame = directiveOrigin(starts[start], tokens[start].sourceStart, true);
    if (!frame || frame.polarity || frame.modality || !frame.args.length) return;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < frame.span.end) end++;
    if (tokens[end - 1].sourceEnd !== frame.span.end) return;
    let full = false;
    for (const { sign } of starts[start] ?? []) if (sign?.span.end === end && sign.synsem.valence.instructionActions?.some(a =>
        selectedActionOrigin(a) === frame && a.span.end === frame.span.end)) full = true;
    if (!full) {
      // A registered Site may complete an otherwise unsaturated lexical
      // Method. Consult the actual valence relation, code and endpoint.
      const site = frame.args.length === 1 ? frame.args[0] : undefined;
      if (site?.role !== AdviceArgumentRole.Site || !site.coding?.code || !site.span) return;
      for (let i = start + 1; i < end && !full; i++) for (const { sign } of starts[i] ?? []) {
        const local = sign?.synsem.valence.site;
        if (sign?.span.end !== end || !local?.range || local.range.end !== site.span.end || !local.coding?.code) continue;
        if (local.coding.code !== site.coding.code || local.coding.system !== site.coding.system) {
          // Lexical Site and the argument's configured vocabulary can
          // carry distinct codings over the same source. These are local
          // competitors, not a demand to move either to another Action.
          const registered = context.options?.instructionConceptMap && local.text
            ? resolveMedicationInstructionConcept(local.text, context.options) : undefined;
          if (registered?.role !== AdviceArgumentRole.Site ||
              !medicationInstructionConceptCodings(registered).some(coding =>
                coding.code === site.coding!.code && coding.system === site.coding!.system)) continue;
        }
        // The existing article sign can account for a wider authored
        // Site without treating the determiner itself as its referent.
        if (local.range.start === site.span.start) { full = true; continue; }
        let prefix = i - 1;
        while (prefix > start && tokens[prefix].sourceStart >= site.span.start) {
          const row = starts[prefix];
          const article = row?.length === 1 ? row[0].sign : undefined;
          const syntax = article?.synsem.cont.eventSyntax;
          if (article?.span.end !== prefix + 1 || syntax?.kind !== "modifier" || !syntax.article) break;
          if (tokens[prefix--].sourceStart === site.span.start) { full = true; break; }
        }
      }
      if (!full) return;
    }
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign.span.end > end || sign.synsem.cont.coordinationMarker ||
          sign.synsem.nonlocal?.scopeRequirements?.length || sign.synsem.valence.instructionReferences?.length ||
          sign.synsem.valence.instructionCondition || sign.synsem.head.dose || sign.synsem.head.schedule) return;
      if (sign.synsem.valence.instructionActions?.some(a => selectedActionOrigin(a) !== frame)) return;
    }
    const eventStart = end;
    let activity: HpsgSign | undefined;
    const fallbacks: HpsgSign[] = [];
    for (const { sign } of starts[eventStart] ?? []) {
      if (!sign || sign.type === "connector-sign") continue;
      const { valence, cont, nonlocal } = sign.synsem;
      if (nonlocal?.scopeRequirements?.length || sign.warnings?.length) return;
      if (valence.patientInstruction && !valence.instructionActions?.length) { fallbacks.push(sign); continue; }
      if (sign.type === "event-head-sign") continue;
      const selected = cont.eventSelections?.[0];
      const daughter = selected?.daughters[0], noun = daughter?.nominal;
      if (activity || selected?.kind !== "complement" || selected.representation !== "instruction" ||
          cont.eventSelections?.length !== 1 || selected.daughters.length !== 1 || selected.owner ||
          daughter?.quantity || noun?.kind !== "activity" || !noun.argument?.codings?.length ||
          (daughter?.relation !== AdviceRelation.Before && daughter?.relation !== AdviceRelation.After) ||
          selected.start !== eventStart || selected.end !== sign.span.end) return;
      activity = sign;
    }
    if (activity) {
      end = activity.span.end;
      if (end <= eventStart) return;
      // Existing full lexical Action and this native Event already
      // represent the same local cover before the next signed boundary.
      for (const row of fallbacks) deferred.add(row);
    } else if (fallbacks.length) return;
    steps.push({ frame, start, end, event: activity });
    boundaries[end] = 1;
    if (end === limit) { start = end; break; }
    const links = starts[end];
    const link = links?.length === 1 ? links[0].sign : undefined;
    const marker = link?.synsem.cont.instructionRelationMarkers?.[0];
    if (link?.type !== "connector-sign" || !marker || marker.kind !== AdviceRelation.Then ||
        link.synsem.cont.coordinationMarker || link.synsem.cont.instructionRelationMarkers?.length !== 1 ||
        link.span.end <= end) return;
    start = link.span.end;
  }
  if (start !== limit || !deferred.size || steps.length < 2) return;
  for (const row of deferred) if (!boundaries[row.span.end]) return;
  // A selected Event is local to its owning constituent. Its lexical
  // pieces cannot head later independent members. Rank the whole local
  // chart, and verify that every Event attaches to its proven owner.
  const localEnd = new Int32Array(limit);
  for (const step of steps) if (step.event) {
    const { start, end } = step.event.span;
    for (let i = start; i < end; i++) localEnd[i] = end;
  }
  const groupEnd = new Int32Array(limit);
  const ports = new Uint8Array(limit + 1);
  const groups: { start: number; end: number; first: number; last: number; link?: HpsgSign }[] = [];
  let groupStart = 0, scopeStart = 0, first = 0;
  for (let i = 1; i < steps.length; i++) {
    const step = steps[i];
    if (!step.event) continue;
    const separator = steps[i - 1].end;
    groupEnd.fill(separator, groupStart, separator);
    ports[separator] = 1;
    ports[step.start] = 1;
    groups.push({ start: scopeStart, end: separator, first, last: i, link: starts[separator]![0].sign });
    groupStart = separator;
    scopeStart = step.start;
    first = i;
  }
  groupEnd.fill(limit, groupStart);
  ports[limit] = 1;
  groups.push({ start: scopeStart, end: limit, first, last: steps.length });
  let localOnly = true;
  function matches(s: HpsgSynsem, first: number, last: number): boolean {
    const actions = s.valence.instructionActions;
    if (actions?.length !== last - first) return false;
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i], step = steps[first + i];
      if (selectedActionOrigin(action) !== step.frame ||
          !step.frame.args.every(arg => action.args.indexOf(arg) >= 0 ||
            action.args.some(actual => equalStructuredValues(actual, arg)))) return false;
      const event = step.event?.synsem.cont.eventSelections?.[0];
      if (event && !s.cont.eventSelections?.some(actual => actual.start === event.start &&
          actual.end === event.end && actual.owner === action && actual.daughters[0] === event.daughters[0])) return false;
    }
    return true;
  }
  return {
    acceptsLocalSelectedRequests: true as const,
    unrestricted(start: number, stop: number): boolean {
      return stop <= groupEnd[start] && (!localEnd[start] || stop <= localEnd[start]);
    },
    completeProduct(inventory: Daughters, unique: (readings: HpsgSign[]) => HpsgSign | undefined) {
      localOnly = false;
      return completeClosedNativeProduct(groups, inventory, (sign, scope, terminal) => {
        if (sign.synsem.nonlocal?.scopeRequirements?.length) return false;
        const u = sign.synsem.cont.utterance;
        if (u && (!terminal || u.pending || u.members.length !== 1 || u.links.length || u.adjuncts?.length))
          return false;
        const s = u?.members[0].synsem ?? sign.synsem, schedule = s.head.schedule;
        if (schedule) for (const key in schedule) {
          if (key !== "activityTiming" && key !== "sourceRanges" && key !== "attachmentClass" &&
              schedule[key as keyof typeof schedule] !== undefined) return false;
        }
        return !s.head.dose && (!schedule || schedule.attachmentClass === "procedure" && !!schedule.activityTiming?.length) &&
          !s.valence.instructionCondition && matches(s, scope.first, scope.last);
      }, unique, (left, right) => linkRule.combine(context, left, right));
    },
    admits(start: number, stop: number): boolean {
      if (localEnd[start] && stop > localEnd[start]) return false;
      if (groups.length < 2 || stop <= groupEnd[start]) return true;
      if (localOnly) return false;
      // A crossing needs a completed local governor on both sides.
      // Preserve both native association directions at certified ports.
      return (start === 0 && !!ports[stop]) || (ports[start] !== 0 && stop === limit);
    },
    deferred,
    admitsDaughters(left: HpsgSign, right: HpsgSign): boolean { return !deferred.has(left) && !deferred.has(right); },
    owns(root: HpsgSign): boolean {
      const members = root.synsem.cont.utterance?.members;
      let first = 0;
      for (let i = 0; i < (members?.length ?? 1); i++) {
        const s = members?.[i].synsem ?? root.synsem;
        const last = first + (s.valence.instructionActions?.length ?? 0);
        if (first === last || last > steps.length || !matches(s, first, last)) return false;
        first = last;
      }
      return first === steps.length;
    }
  };
}

/** A lexical edge or selected argument across a head prevents an independent
 * boundary. Each actual linking token can still attach to either member.
 * A chain may have its own local directive tail after the last agreed head. */
export function directiveDomains(context: HpsgClauseContext, starts: Daughters, requireDelimited = false) {
  const { tokens, limit } = context;
  const first = limit && directiveOrigin(starts[0], tokens[0].sourceStart, true);
  if (!first) return;
  let previous = first, through = 0, sourceEnd = 0, activityGovernor = false;
  let localHeads: Map<AdviceFrame, AdviceFrame[]> | undefined, localCount = 0;
  let sharedTime = false;
  let continuation: ReturnType<typeof activityContinuation>;
  let activitySelectors: Uint8Array | undefined;
  let timeSelectors: Uint8Array | undefined;
  let terminalDelimiter = -1, requiredThrough = 0;
  let localDurations: Map<AdviceFrame, AdviceArgument> | undefined;
  let members: Member[] | undefined, unmarked = false, markedOnly = true, negative = false;
  let openCoordination = false;
  let linkEnds: Uint8Array | undefined;
  let linkStart = -1, linkEnd = -1, temporalEnd = 0;
  let front: ReturnType<typeof frontedDirective>, frontOpen = first.predicate.semanticClass === "administration";
  let initialDelimiterEnd = -1;
  for (let i = 0; i < limit; i++) {
    const entries = starts[i];
    if (!entries) continue;
    const marked = linkEnd === i;
    if (i && through <= i && sourceEnd <= tokens[i].sourceStart && !negative &&
        (!linkEnds?.[i] || marked)) {
      const origin = directiveOrigin(entries, tokens[i].sourceStart, marked && !activityGovernor);
      if (origin && origin !== previous) {
        // A Time between two overt heads can select either one. Keep
        // the entire interval in one domain with both attachments live.
        // A later independently governed directive can still close it.
        if (!marked) unmarked = true;
        if (marked || (temporalEnd !== i || continuation?.end === i) && !(requireDelimited && sharedTime)) {
          (members ??= [{ start: 0, origin: first }]).push({
            start: i, delimiter: marked ? linkStart : undefined, origin
          });
          previous = origin;
        } else {
          if (members) return;
          // Keep a staged temporal attachment and every undelimited
          // successor in the same member. Only a later overt boundary
          // can separate them, after the actual Time source is covered.
          if (requireDelimited && !sharedTime && !first.args.some(arg =>
              arg.role === AdviceArgumentRole.Time && arg.span?.end === tokens[i - 1].sourceEnd)) return;
          // The second head can also project its own complete sequence
          // before attaching to the first, including either incident link.
          if (requireDelimited && temporalEnd === i)
            (timeSelectors ??= new Uint8Array(limit))[i] = 1;
          sharedTime = true;
          frontOpen = false;
          const locals = localHeads?.get(previous);
          if (locals) locals.push(origin);
          else (localHeads ??= new Map()).set(previous, [origin]);
          localCount++;
        }
      } else if (marked) markedOnly = false;
    } else if (marked) markedOnly = false;
    let sequence = false, other = false, conjunction = false, otherLink = false;
    const crossed = through > i, requiredCrossing = requiredThrough > i;
    for (let j = 0; j < entries.length; j++) {
      const sign = entries[j].sign;
      if (!sign) continue;
      const { head, cont, valence, nonlocal } = sign.synsem;
      if (!requireDelimited && !continuation && sign.type === "instruction-sign" && valence.patientInstruction) {
        const locals = localHeads?.get(previous);
        continuation = activityContinuation(context, starts, sign, locals?.[locals.length - 1] ?? previous);
        if (continuation) continue;
      }
      const syntax = cont.eventSyntax;
      if (syntax?.kind === "head" && syntax.heads.some(h => h.relation === "without"))
        (activitySelectors ??= new Uint8Array(limit))[i] = 1;
      if (!activityGovernor && syntax?.kind === "head" && syntax.heads.some(h => h.relation || h.quantity ||
          relationHasGrammarFeature(h.argumentRelation, "activityFallback"))) activityGovernor = true;
      if (frontOpen && !crossed && sourceEnd <= tokens[i].sourceStart &&
          sign.type === "connector-sign" && sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit &&
          sign.span.end === i + 1) initialDelimiterEnd = i + 1;
      if (frontOpen && sign.type === "event-head-sign" && i > 0 && (!crossed || initialDelimiterEnd === i) &&
          sourceEnd <= tokens[i].sourceStart) {
        const candidate = frontedDirective(starts, sign, first, initialDelimiterEnd === i);
        if (candidate) {
          if (front) frontOpen = false;
          else front = candidate;
        }
      }
      if (frontOpen && front && i >= front.start && (head.dose || head.schedule || head.method && sign !== front.nominal &&
          valence.instructionActions?.[0]?.predicate.lemma !== front.target.predicate.lemma)) frontOpen = false;
      if (sign.span.end > through) through = sign.span.end;
      // The route lexer emits longer aliases first. A duplicate Route may
      // include the incident separator in its span. Both daughters remain
      // available to the preceding member; neither crosses the next head.
      let required = sign.span.end;
      if (sign.type === "route-sign" && head.route && required > i + 1) {
        const shorter = entries[j + 1]?.sign, route = shorter?.synsem.head.route;
        if (shorter?.type === "route-sign" && shorter.span.end === required - 1 &&
            route && route.code === head.route.code && route.text === head.route.text) required--;
      }
      if (required > requiredThrough) requiredThrough = required;

      if ((head.schedule || valence.temporal) && sign.span.end > temporalEnd) temporalEnd = sign.span.end;
      // An interval before a second measured head may introduce its
      // phase. Retaining both Action origins does not establish which
      // member owns the interval. Keep that attachment in competition.
      if (valence.relativeInterval) {
        const range = valence.relativeInterval.sourceRange, measure = head.schedule?.relativeAdministrationInterval;
        if (!members || valence.relativeInterval.relation !== AdviceRelation.In || !measure ||
            previous.predicate.semanticClass === "administration" || previous.span.start >= range.start ||
            previous.span.end < range.end) return;
        const local = previous.args.find(arg => arg.role === AdviceArgumentRole.Duration && !arg.relation &&
          arg.quantity?.value === measure.value && arg.quantity.unit === measure.unit &&
          arg.span?.end === range.end && arg.span.start >= range.start);
        if (!local || localDurations?.has(previous) && localDurations.get(previous) !== local) return;
        (localDurations ??= new Map()).set(previous, local);
      }
      if (valence.instructionCondition || cont.condition || cont.clinicalAdjunct?.condition ||
          nonlocal?.scopeRequirements?.length || valence.prn || valence.instructionReferences ||
          valence.instructionSiteEllipsis || head.method?.doseReference || sign.type === "guard-marker-sign" ||
          sign.selectedScheduleDaughters?.length) return;
      for (const frame of valence.instructionActions ?? []) {
        if (!front && selectedActionOrigin(frame) !== first) frontOpen = false;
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
      if (marker?.coordination === "conjunction" && !marker.implicit && sign.type === "connector-sign" &&
          sign.span.end === i + 1) conjunction = true;
      else if (sign.type !== "event-coordinator-sign" || sign.span.end !== i + 1) otherLink = true;
      if (marker && !marker.implicit && marker.coordination !== "conjunction" || then && !then.implicit) markedOnly = false;
      if (sign.type === "connector-sign" && sign.span.end === i + 1 && (then || marker?.implicit))
        sequence = true;
      else if (sign.type !== "event-coordinator-sign" || sign.span.end !== i + 1) other = true;
    }
    // Keep both conjuncts in one native chart domain. Only complete
    // procedural heads of the same lexical class can certify this member.
    if (conjunction) {
      const locals = localHeads?.get(previous);
      const left = locals?.[locals.length - 1] ?? previous;
      const right = !otherLink && !crossed && !negative && i > 0 && i + 1 < limit &&
        left.span.end === tokens[i - 1].sourceEnd && sourceEnd <= tokens[i].sourceStart
          ? directiveOrigin(starts[i + 1], tokens[i + 1].sourceStart, false) : undefined;
      if (!right || right === left || left.predicate.semanticClass === "administration" ||
          !left.predicate.semanticClass || left.predicate.semanticClass !== right.predicate.semanticClass) {
        markedOnly = false;
        openCoordination = true;
      } else {
        if (locals) locals.push(right);
        else (localHeads ??= new Map()).set(previous, [right]);
        localCount++;
      }
    }
    if (sequence && i + 1 === limit && !other && !crossed && markedOnly) {
      terminalDelimiter = i;
      continue;
    }
    if (sequence) {
      if (requiredCrossing || other || sourceEnd > tokens[i].sourceStart || i + 1 === limit) markedOnly = false;
      else {
        linkStart = i;
        linkEnd = i + 1;
      }
    }
  }
  // In the staged forest only independently delimited affirmative clauses
  // have this certificate. Other root-level coordinations remain in the forest.
  if (requireDelimited && (!members || (unmarked || !markedOnly) && !sharedTime)) return;
  if (!members || !unmarked && !markedOnly) {
    if (!frontOpen || !front) return;
    const cut = front.start, right = front.marked ? cut - 1 : cut;
    // An implicit terminal delimiter may close an already complete utterance.
    const trailing = starts[limit - 1]?.every(({ sign }) => !sign || sign.type === "connector-sign" &&
      sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit);
    const complete = trailing ? limit - 1 : limit;
    return {
      admits(start: number, end: number) { return end <= cut || start >= right || start === 0 && end >= complete; },
      owns: front.owns
    };
  }
  // A list of directive origins does not establish who receives a
  // measured preparation across an unresolved coordination. Leave
  // these links to the recipient competition, including its rank.
  if (unmarked && openCoordination && measuredPreparation(starts[0], first)) return;
  const domains = new Int32Array(limit), boundary = new Uint8Array(limit + 1);
  boundary[limit] = 1;
  for (let n = 0; n < members.length; n++) {
    const member = members[n];
    // A measured procedure can project rightward to its consumer.
    boundary[member.start] = n > 0 && n + 1 < members.length &&
      measuredProcedurePair(member.origin, members[n + 1].origin) ? 2 : 1;
    domains.fill(n, member.start, members[n + 1]?.start ?? limit);
    if (member.delimiter !== undefined) {
      boundary[member.delimiter] = 1;
      domains[member.delimiter] = -1;
    }
  }
  if (terminalDelimiter >= 0) {
    boundary[terminalDelimiter] = 1;
    domains[terminalDelimiter] = -1;
  }
  const selected = members, activity = continuation;
  const measured = !requireDelimited && (sharedTime || activity)
    ? measuredDirectivePrefix(starts, first, localHeads?.get(first), selected[1].delimiter ?? selected[1].start) : undefined;
  return {
    // An unmarked directive series can certify independent links
    // only. Let an overt recipient rank compete separately if this
    // narrower ownership fails.
    deferRank: unmarked && !requireDelimited && context.clinicalCache.explicitConjunction,
    admitsDaughters: activity || measured ? (left: HpsgSign, right: HpsgSign) =>
      left !== activity?.fallback && right !== activity?.fallback && (!measured || measured.admits(left)) &&
      (!activity || left.span.start !== 0 || left.span.end < activity.end || !!activity.binding(left)) : undefined,
    admits(start: number, end: number): boolean {
      // Keep both Time selectors together. For an unbound prefix also
      // retain partial attachments through the later independent heads.
      // A measured member must still prove the actual binding in owns().
      if (sharedTime && !measured && (start === 0 || timeSelectors?.[start])) return true;
      // A governed nominal can coordinate with the next bare
      // Activity list. Keep the local interval for that lexical governor.
      if (activitySelectors?.[start] && domains[end - 1] === domains[start] + 1) return true;
      // A complete unmarked series projects from its first head. Keep both
      // orders for any member still exposing an incident connective.
      if (boundary[start] && boundary[end] &&
          (start === 0 || boundary[start] === 2 || domains[start] < 0 || domains[end - 1] < 0)) return true;
      const first = domains[start] < 0 ? start + 1 : start;
      const last = domains[end - 1] < 0 ? end - 2 : end - 1;
      return first > last || domains[first] === domains[last];
    },
    owns(root: HpsgSign): boolean {
      const actions = directiveActions(root);
      if (!actions || !activitySelectors && actions.length < selected.length) return false;
      if (activity && !activity.owns(root, actions) || measured && !measured.owns(root, actions)) return false;
      // Index the actual selected origins once. A coordinated Activity
      // under WITHOUT is a complement of its owner, never a new command.
      let governed: Map<AdviceFrame, AdviceFrame> | undefined;
      if (activitySelectors) for (const event of root.synsem.cont.eventSelections ?? []) {
        if (!event.owner || event.kind !== "coordination" || !activitySelectors[event.start] ||
            event.source.end > event.owner.span.end) continue;
        for (const daughter of event.daughters) {
          const nominal = daughter.nominal.action;
          if (nominal && daughter.bare && daughter.relation === "without")
            (governed ??= new Map()).set(selectedActionOrigin(nominal), event.owner);
        }
      }
      // Each agreed head opens its own member. Other locally selected
      // actions can occur inside a bare member or its unrestricted tail.
      let cursor = 0, enclosed = 0;
      for (let i = 0; i < selected.length; i++) {
        const member = selected[i], action = actions[cursor++];
        const start = tokens[member.start].sourceStart;
        if (!action || selectedActionOrigin(action) !== member.origin || action.span.start !== start) return false;
        if (requireDelimited && sharedTime && !i &&
            !first.args.every(arg => arg.role !== AdviceArgumentRole.Time || action.args.indexOf(arg) >= 0)) return false;
        let next = selected[i + 1];
        while (next && governed?.get(next.origin) === action && !localDurations?.has(next.origin)) {
          enclosed++;
          for (const local of localHeads?.get(next.origin) ?? []) {
            if (governed.get(local) !== action) return false;
            enclosed++;
          }
          i++;
          next = selected[i + 1];
        }
        const end = next ? tokens[next.delimiter ?? next.start].sourceStart : tokens[limit - 1].sourceEnd;
        const locals = localHeads?.get(member.origin);
        const duration = localDurations?.get(member.origin);
        if (duration && (root.synsem.head.schedule?.relativeAdministrationInterval ||
            action.args.indexOf(duration) < 0)) return false;
        let previousEnd = action.span.end;
        if (locals) for (const local of locals) {
          const selectedLocal = actions[cursor++];
          if (!selectedLocal || selectedActionOrigin(selectedLocal) !== local || selectedLocal.span.start !== local.span.start ||
              selectedLocal.span.start < previousEnd || selectedLocal.span.end > end) return false;
          previousEnd = selectedLocal.span.end;
        }
        if (!next) break;
        if (action.span.end > end) return false;
        while (cursor < actions.length && actions[cursor].span.start < end) {
          const local = actions[cursor++];
          if (!unmarked || local.span.start < start || local.span.end > end) return false;
        }
      }
      return unmarked || actions.length + enclosed === selected.length + localCount;
    }
  };
}

/** A complete lexical sign and its explicit argument construction can
 * share one actual occurrence. A locative must be a selected destination,
 * never an independently chosen treatment Site. A Manner must be the very
 * same argument of that occurrence. Keep every explicit carrier. */
function reexpressedDirective(bare: HpsgSign, starts: Daughters): boolean {
  const { start, end } = bare.span;
  const s = bare.synsem, action = s.valence.instructionActions![0];
  for (const { sign } of starts[start] ?? []) {
    if (!sign || sign.type !== "clause-sign" || sign.span.end !== end ||
        sign.score <= bare.score || sign.consumedTokenIndices.length !== end - start ||
        sign.warnings?.length || sign.selectedScheduleDaughters?.length) continue;
    const { head, valence: v, cont, nonlocal } = sign.synsem;
    if (v.instructionActions?.length !== 1 || v.instructionActions[0] !== action ||
        v.instructionDirectives?.length !== 1 || v.instructionDirectives[0].frame !== action ||
        head.method || head.schedule || head.route || head.dose?.actionBinding !== s.head.dose?.actionBinding ||
        v.prn || cont.utterance || cont.guard || cont.clinicalAdjunct || cont.coordinationMarker ||
        cont.instructionRelationMarkers?.length || nonlocal?.scopeRequirements?.length) continue;
    let covered = true;
    for (const arg of action.args) {
      if (arg.role === AdviceArgumentRole.Manner) {
        const manner = v.instructionManners?.[0];
        if (manner?.frame !== action || manner.argument !== arg || manner.instruction !== v.instructions?.[0])
          covered = false;
      } else if (arg.role === AdviceArgumentRole.Amount) {
        if (head.dose?.actionBinding?.argument !== arg) covered = false;
      } else {
        const site = v.site;
        if (site?.actionOwner !== action || site.administrationOwner || site.treatmentLocus || site.coordination ||
            !site.range || !arg.span || arg.span.start > site.range.start || arg.span.end !== site.range.end ||
            !arg.coding?.code || arg.coding.code !== site.coding?.code || arg.coding.system !== site.coding.system ||
            arg.relation !== site.locativeGovernor) covered = false;
      }
    }
    if (covered) return true;
  }
  return false;
}

/** A governor and its selected Time nominal form one local argument.
 * Leave coordination, competing outer scopes and all attachments between
 * complete arguments to the productions. A separate calendar governor can
 * license the weekday after the final selected Time. */
function selectedTimeIntervals(context: HpsgClauseContext, starts: Daughters,
  member: { start: number; end: number; origin: AdviceFrame }, lo: Int32Array, hi: Int32Array,
  markers: Map<HpsgSign, HpsgSign>): HpsgSign[] | undefined {
  const { tokens } = context, { start, end, origin } = member;
  let lastTime = 0;
  for (const arg of origin.args) {
    if (!arg.span || arg.role !== AdviceArgumentRole.Time && arg.role !== AdviceArgumentRole.Site) return;
    if (arg.role === AdviceArgumentRole.Time) lastTime = Math.max(lastTime, arg.span.end);
  }
  if (!lastTime) return;
  let bound: HpsgSign[] | undefined, through = start;
  for (let i = start; i < end; i++) {
    const row = starts[i];
    if (!row) continue;
    const previous = through;
    let governor = false, point: HpsgSign | undefined, competing = false;
    for (const { sign } of row) {
      if (!sign) continue;
      through = Math.max(through, sign.span.end);
      if (i === start || previous > i) continue;
      const { head, valence, cont } = sign.synsem;
      if (cont.eventSyntax?.kind === "head" && sign.span.end === i + 1) governor = true;
      const t = valence.temporal;
      if (sign.span.end > i + 1 && head.schedule && (t?.eventAnchors?.length === 1 || t?.clocks?.length === 1) &&
          origin.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
            arg.span.start >= tokens[i + 1].sourceStart && arg.span.end === tokens[sign.span.end - 1].sourceEnd)) {
        if (point) competing = true;
        point = sign;
      }
    }
    if (!governor || competing || i + 1 >= end) continue;
    if (!point && tokens[i].sourceStart >= lastTime) {
      const day = starts[i + 1];
      const nominal = day?.length === 1 ? day[0].sign : undefined;
      if (nominal?.type === "schedule-sign" && nominal.synsem.head.schedule?.dayOfWeek?.length === 1 &&
          nominal.synsem.valence.temporal?.constraints?.length === 1) point = nominal;
    }
    if (!point || through > point.span.end) continue;
    const complete = point.span.end;
    let local = true;
    for (let j = i; j < complete; j++) for (const { sign } of starts[j] ?? []) {
      if (!sign) continue;
      const { head, valence: v } = sign.synsem;
      if (sign.span.end > complete || head.dose || head.route || head.method || v.site || v.prn ||
          v.instructionActions?.length || v.instructionWithholding?.length) local = false;
    }
    if (!local) continue;
    // An empty connector before a weekday drops the governor from
    // its selected constraint. Keep all other readings, including a
    // genuine coordination, and require both source extents at root.
    if (point.type === "schedule-sign" && point.span.start === i + 1 &&
        row.some(({ sign }) => sign?.type === "event-head-sign" && sign.span.end === i + 1 &&
          isCalendarGovernor(sign.synsem.cont.eventSyntax))) {
      const marker = row.find(({ sign }) => sign?.type === "connector-sign" && sign.span.end === i + 1 &&
        !sign.warnings?.length && !Object.keys(sign.synsem.head).length && !Object.keys(sign.synsem.valence).length &&
        !Object.keys(sign.synsem.cont).length && !Object.keys(sign.synsem.nonlocal ?? {}).length)?.sign;
      if (marker) markers.set(point, marker);
    }
    lo.fill(i, i + 1, complete);
    hi.fill(complete, i + 1, complete);
    through = complete;
    (bound ??= []).push(point);
  }
  return bound;
}

/** A calendar restriction may distribute over multiple administrations.
 * The selected daughter still carries its original value and source in
 * every member in which that Action occurs. */
function retainsSelectedTime(s: HpsgSynsem, point: HpsgSign, marker?: HpsgSign): boolean {
  const source = point.synsem.valence.temporal!, selected = s.valence.temporal;
  if (!selected) return false;
  const event = source.eventAnchors?.[0], clock = source.clocks?.[0], day = source.constraints?.[0];
  if (event) return !!selected.eventAnchors?.some(a => a.event === event.event &&
    a.sourceRange.start === event.sourceRange.start && a.sourceRange.end === event.sourceRange.end);
  if (clock) return !!selected.clocks?.some(c => c.sourceRange.start === clock.sourceRange.start &&
    c.sourceRange.end === clock.sourceRange.end && c.values.length === clock.values.length &&
    c.values.every((value, i) => value === clock.values[i]));
  return !!day && !!selected.constraints?.some(c => c.sourceRange.end === day.sourceRange.end &&
    (!marker || c.sourceRange.start === marker.tokens[0].sourceStart) &&
    c.value.dayOfWeek?.[0] === day.value.dayOfWeek?.[0] &&
    c.value.sourceRanges?.some(r => r.start === day.sourceRange.start && r.end === day.sourceRange.end));
}

/** A selected coordination can appear as one spanning Time or as two
 * local Time arguments. The ordinary Event production must select the
 * same daughters, marker semantics and owner in the final reading. */
function selectedEventCoordination(context: HpsgClauseContext, starts: Daughters,
  origin: AdviceFrame, start: number, marker: HpsgSign, end: number) {
  const { tokens } = context, at = marker.span.start, after = marker.span.end;
  const kind = marker.synsem.cont.coordinationMarker?.coordination;
  if (after >= end || kind !== "conjunction" && kind !== "disjunction" || !starts[at]?.some(({ sign }) => {
    const syntax = sign?.synsem.cont.eventSyntax;
    return sign?.span.end === after && syntax?.kind === "connector" && syntax.coordination === kind;
  })) return;
  const left = origin.args.find(arg => arg.role === AdviceArgumentRole.Time && arg.span && !arg.quantity &&
    arg.span.start < tokens[at].sourceStart && (kind === "disjunction"
      ? arg.span.end > tokens[after - 1].sourceEnd : arg.span.end === tokens[at - 1].sourceEnd));
  const right = kind === "disjunction" ? left : origin.args.find(arg => arg.role === AdviceArgumentRole.Time &&
    arg.span && !arg.quantity && arg.span.start >= tokens[after].sourceStart);
  if (!left?.span || !right?.span) return;
  const first = left.span, last = right.span;
  function point(from: number, to: number, left: boolean) {
    for (let i = from; i < to; i++) for (const { sign } of starts[i] ?? []) {
      if (sign?.type !== "event-complement-phrase" || sign.span.end > to) continue;
      const fields = sign.synsem.cont.eventSelections, event = fields?.[0];
      if (!event || fields?.length !== 1 || event.kind !== "complement" ||
          event.representation !== "schedule" || event.owner || event.daughters.length !== 1) continue;
      const value = event.daughters[0];
      if (!value.nominal.event || value.quantity || value.cadence || value.recurring) continue;
      if (left ? value.end === at && tokens[value.nominal.start].sourceStart === first.start
        : value.start === after && tokens[value.end - 1].sourceEnd === last.end &&
          (kind === "disjunction" || tokens[value.nominal.start].sourceStart === last.start)) return value;
    }
  }
  const a = point(start + 1, at, true), b = point(after, end, false);
  if (!a || !b) return;
  // A competing lexical daughter crossing either boundary still needs
  // its own projection. Do not separate it from the original directive.
  for (let i = start; i < b.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    if (i < a.start && sign.span.end > a.start) {
      // An incomplete prefix of this same directive can overlap the
      // selected temporal governor. Its only argument still requires
      // the coordinated Event, whose full source must survive at root.
      const { head, valence } = sign.synsem;
      if (i !== start || sign.type !== "instruction-sign" || sign.span.end >= at ||
          valence.instructionActions?.length !== 1 || valence.instructionActions[0] !== origin ||
          valence.instructionDirectives?.length !== 1 || valence.instructionDirectives[0].frame !== origin ||
          head.dose || head.method || head.schedule || head.route || valence.site || valence.prn ||
          origin.args.some(arg => arg.role !== AdviceArgumentRole.Time) || sign.warnings?.length) return;
    } else if (sign.span.end > b.end) return;
    if (i >= a.start && (sign.synsem.head.dose || sign.synsem.head.method || sign.synsem.head.route ||
        sign.synsem.valence.site || sign.synsem.valence.prn || sign.synsem.valence.instructionActions?.length)) return;
  }
  return {
    start: a.start, end: b.end,
    owns: (s: HpsgSynsem, action: AdviceFrame) => s.cont.eventSelections?.some(event =>
      event.owner === action && event.kind === "coordination" && event.coordination === kind &&
      event.representation === "schedule" && event.start === a.start && event.end === b.end &&
      event.daughters.length === 2 && event.daughters[0].nominal === a.nominal &&
      event.daughters[1].nominal === b.nominal && event.daughters[1].start === after)
  };
}

/** Use the actual selected preparation, including a quantified Theme.
 * A separate measured action does not supply the receiving Method. */
function measuredPreparation(entries: Daughters[number], origin: AdviceFrame): boolean {
  return !!entries?.some(({ sign }) => {
    const binding = sign?.synsem.head.dose?.actionBinding;
    return binding?.preparation && binding.argument.quantity && selectedActionOrigin(binding.frame) === origin;
  });
}

/** A selected Time can introduce several incompatible weekday positions.
 * Only the first position belongs inside the projecting directive. The
 * others need that whole head, including its measured preparation. */
function directivePositions(context: HpsgClauseContext, starts: Daughters,
  start: number, end: number, origin: AdviceFrame, prepared: boolean, limit: number) {
  if (end < limit - 1 || !origin.args.some(a => a.role === AdviceArgumentRole.Time)) return;
  let first: number | undefined, calendar: number | undefined, days = 0;
  for (let i = start + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign?.synsem.head.schedule) continue;
    const temporal = sign.synsem.valence.temporal;
    if (first === undefined && (temporal?.eventAnchors?.length || temporal?.clocks?.length)) first = i;
    if (temporal?.constraints?.[0]?.value.dayOfWeek?.length) {
      if (days === 0 && first === undefined && i > start + 1 && starts[i - 1]?.some(({ sign }) =>
          sign?.span.end === i && isCalendarGovernor(sign.synsem.cont.eventSyntax))) calendar = i - 1;
      days++;
    }
  }
  if (first === undefined || days < 2) return;
  // The selected directive domain also proves a measured administration
  // in every branch. Equal clock values do not merge disjoint weekday
  // choices. Conjunction still admits a shared schedule.
  const positions = calendarPositions(context, starts, calendar ?? first, {
    requireDisjoint: true, allowExtension: true, administration: true, sharedGovernor: calendar !== undefined,
    preparedTimes: prepared ? origin.args.filter(arg => arg.role === AdviceArgumentRole.Time && arg.span)
      .map(arg => arg.span!) : undefined
  }, limit);
  // Shared conjunctions require the unrestricted directive chart.
  if (positions && !positions.shared && (positions.indication?.span.end ?? positions.duration?.span.end ?? positions.members[positions.members.length - 1].end) === end) return positions;
}

/** Keep a following clinical modifier outside the recurrence domain.
 * It can attach to the local administration or the complete directive
 * sequence. The native chart still chooses its scope and reading. */
function cadenceExtension(context: HpsgClauseContext, starts: Daughters, from: number, limit: number) {
  const terminal = (end: number) => end === limit || starts[end]?.some(({ sign }) =>
    sign?.span.end === limit && sign.synsem.cont.instructionRelationMarkers?.[0]?.implicit);
  if (terminal(from)) return from;
  // An explicit inter-directive boundary keeps the recurrence
  // inside its preceding head. The following head may discharge
  // a prepared Amount or introduce another administration.
  if (starts[from]?.some(({ sign }) => sign?.type === "connector-sign" &&
      sign.span.end < limit && sign.synsem.cont.instructionRelationMarkers?.length === 1 &&
      !sign.synsem.cont.instructionRelationMarkers[0].implicit &&
      sign.synsem.cont.instructionRelationMarkers[0].kind === AdviceRelation.Then)) return from;
  let end: number | undefined;
  for (const { sign } of starts[from] ?? []) {
    if (!sign || sign.span.end > limit || !terminal(sign.span.end) &&
        !(limit < context.limit && completeIndication(sign) && starts[sign.span.end]?.some(d =>
          d.sign?.synsem.cont.instructionRelationMarkers?.[0]?.kind === AdviceRelation.Then)) ||
        end && end !== sign.span.end ||
        sign.warnings?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
    const v = sign.synsem.valence;
    if (!(sign.type === "schedule-sign" && v.temporal?.durations?.length === 1 &&
          v.temporal.durations[0].kind === "duration" && sign.synsem.head.schedule?.duration ||
          sign.type === "prn-sign" && completeIndication(sign) ||
          sign.type === "medication-guard-phrase" && v.instructionCondition)) return;
    end = sign.span.end;
  }
  if (!end) return;
  for (let i = from; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign || sign.span.end > end || sign.synsem.valence.instructionActions?.length ||
        sign.synsem.head.method || sign.synsem.cont.coordinationMarker) return;
  }
  return end;
}

/** An independent recurrence is a daughter of the complete
 * administration. Admit all internal readings, including shorter
 * cadence signs, and require the same full recurrence at its owner. */
function independentCadence(context: HpsgClauseContext, starts: Daughters, from: number, limit: number) {
  const { tokens } = context;
  let point: HpsgSign | undefined, through: number | undefined;
  for (const { sign } of starts[from] ?? []) {
    if (sign?.type !== "schedule-sign" || !sign.synsem.valence.temporal?.independentCadence) continue;
    const end = sign.span.end, extension = cadenceExtension(context, starts, end, limit);
    if (!extension) continue;
    through = extension;
    const schedule = sign.synsem.head.schedule, ranges = schedule?.sourceRanges;
    if (point || !schedule?.period || !schedule.periodUnit || ranges?.length !== 1 ||
        ranges[0].start !== tokens[from].sourceStart || ranges[0].end !== tokens[end - 1].sourceEnd ||
        sign.consumedTokenIndices.length !== end - from) return;
    point = sign;
  }
  if (!point || !through) return;
  for (let i = from; i < point.span.end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    const { head, valence, cont, nonlocal } = sign.synsem;
    if (sign.span.end > point.span.end || head.method || head.route || head.dose || sign.warnings?.length ||
        nonlocal?.scopeRequirements?.length || sign.selectedScheduleDaughters?.length) return;
    if (i === from && sign.type === "event-head-sign" && sign.span.end < point.span.end &&
        cont.eventSyntax?.kind === "head" && cont.eventSyntax.heads.length === 1 &&
        cont.eventSyntax.heads[0].recurring && !cont.eventSyntax.heads[0].relation &&
        !cont.eventSyntax.heads[0].quantity) continue;
    // Interior lexical readings remain available inside the recurrence.
    // A dependent Measure must supply this exact period. A provisional
    // nominal or instruction has no independent head or selected frame.
    if (i > from && sign.span.end === point.span.end && sign.type === "event-measure-sign" &&
        cont.eventSyntax?.kind === "measure" &&
        cont.eventSyntax.quantity.value === point.synsem.head.schedule!.period &&
        cont.eventSyntax.quantity.unit === point.synsem.head.schedule!.periodUnit) continue;
    if (i > from && sign.type === "event-nominal-sign" && cont.eventSyntax?.kind === "nominal" &&
        cont.eventSyntax.nominal.kind === "opaque" && !cont.eventSyntax.nominal.specificity &&
        !cont.eventSyntax.nominal.argument && !cont.eventSyntax.nominal.action &&
        !cont.eventSyntax.nominal.actionSynsem) continue;
    if (i > from && sign.span.end < point.span.end && sign.type === "instruction-sign" &&
        valence.instructions?.length === 1 && !valence.instructions[0].frames?.length &&
        Object.keys(valence).length === 1 && Object.keys(head).length === 0 &&
        Object.keys(cont).every(key => key === "clauseKind")) continue;
    if (sign.type === "event-modifier-sign" && cont.eventSyntax?.kind === "modifier") continue;
    if (sign.type === "connector-sign" && !Object.keys(cont).length && !Object.keys(valence).length) continue;
    if (sign.type !== "schedule-sign" || !valence.temporal?.independentCadence ||
        Object.keys(valence).some(k => k !== "temporal") || Object.keys(cont).some(k => k !== "clauseKind") ||
        !head.schedule || Object.keys(head.schedule).some(k => k !== "frequency" && k !== "frequencyMax" && k !== "period" &&
          k !== "periodUnit" && k !== "timingCode" && k !== "sourceRanges")) return;
  }
  return { point, through };
}

function retainsCadence(s: HpsgSynsem, point: HpsgSign, root: HpsgSign): boolean {
  const expected = point.synsem.head.schedule!, actual = s.head.schedule;
  if (actual === expected) return true;
  const range = expected.sourceRanges![0];
  if (!actual || actual.attachmentClass === "procedure" || actual.frequencyMax !== expected.frequencyMax ||
      actual.period !== expected.period || actual.periodUnit !== expected.periodUnit ||
      !s.valence.temporal?.recurrenceRanges?.some(r => r.start === range.start && r.end === range.end)) return false;
  if (actual.frequency === expected.frequency && actual.timingCode === expected.timingCode) return true;
  // A selective exclusion can partition the original recurrence among
  // Event positions. Require the complete selected conjunction and each
  // share of that same prepared dose, with its own recurrence source.
  const course = root.synsem.cont.utterance, binding = s.head.dose?.actionBinding;
  if (!course || !binding?.preparation || !binding.administration || actual.timingCode || !dailyEventDomain(s)) return false;
  const event = s.cont.eventSelections?.find(e => e.kind === "coordination" && e.coordination === "conjunction" &&
    e.representation === "schedule" && e.owner === binding.administration);
  const all = event?.timing?.schedule.when;
  if (!event || !all || all.length !== course.members.length ||
      !point.synsem.valence.temporal?.dailyFrequencyDefault && expected.frequency !== all.length) return false;
  for (let i = 0; i < all.length; i++) {
    const member = course.members[i], local = member.synsem;
    const selected = local.head.dose?.actionBinding, anchor = local.head.schedule?.when;
    if (member.choice || selected?.argument !== binding.argument || selected.administration !== binding.administration ||
        anchor?.length !== 1 || anchor[0] !== all[i] || !dailyEventDomain(local) ||
        !local.valence.temporal?.recurrenceRanges?.some(r => r.start === range.start && r.end === range.end)) return false;
  }
  return true;
}

/** A finite directive can already select the complete source of its
 * arguments while its lexical daughters still expose shorter derivations.
 * Keep every internal analysis and every ordering of complete projections.
 * In particular the recipient of a preparation and the scope of an adjunct
 * are still resolved by the native cross-head productions. */
export function selectedDirectiveDomains(context: HpsgClauseContext, starts: Daughters, limit = context.limit,
  localProcedure = false, calendarComplement = false, linkRule?: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens } = context, prefix = limit < context.limit;
  const selected: { start: number; end: number; origin: AdviceFrame; timed?: HpsgSign[];
    link?: HpsgSign; choice?: ReturnType<typeof selectedEventCoordination>; conjunction?: HpsgSign;
    cadence?: HpsgSign; indication?: HpsgSign;
    following?: HpsgInstructionFeature[]; through?: number }[] = [];
  let conjunction: HpsgSign | undefined;
  let terminal = false, explicit = false;
  let calendar: ReturnType<typeof directivePositions>;
  for (let start = 0; start < limit;) {
    const origin = directiveOrigin(starts[start], tokens[start].sourceStart, true, undefined, explicit, localProcedure);
    if (!origin) return;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < origin.span.end) end++;
    if (tokens[end - 1].sourceEnd !== origin.span.end) return;
    let choice: ReturnType<typeof selectedEventCoordination>;
    if (selected.length) calendar = directivePositions(context, starts, start, end, origin, !!conjunction && (!prefix || calendarComplement), calendarComplement ? limit : context.limit);
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { cont, valence, nonlocal } = sign.synsem;
      if (cont.guard || valence.instructionCondition || valence.instructionReferences?.length ||
          nonlocal?.scopeRequirements?.length) return;
      // A generic preposed modifier cannot reuse the preceding
      // head's terminal argument. Preserve a second actual license.
      if (localProcedure && sign.type === "instruction-sign" && !sign.warnings?.length &&
          valence.instructionActions?.length === 1) {
        const current = selectedActionOrigin(valence.instructionActions[0]), d = intrinsicActionDirective(current);
        const manner = intrinsicActionDirective(origin)?.terminalMethodManner;
        if (manner?.span && origin.args.indexOf(manner) >= 0 && current !== origin &&
            (d?.terminalMethodManner === manner || current.span.start === manner.span.start &&
              d && !d.explicit && !d.dependent && !d.prefixMethodManner && d.head.start === tokens[end]?.sourceStart &&
              current.args.some(a => equalStructuredValues(a, manner)))) continue;
      }
      if (sign.span.end > end) return;
      const marker = cont.coordinationMarker;
      if (marker && !calendar?.members.some(m => m.link === sign)) {
        const event = selectedEventCoordination(context, starts, origin, start, sign, end);
        if ((marker.coordination === "disjunction" && !event) || (choice && event)) return;
        if (event) choice = event;
      }
      for (const action of valence.instructionActions ?? []) if (selectedActionOrigin(action) !== origin) return;
    }
    let cadence: HpsgSign | undefined, indication: HpsgSign | undefined;
    if (!calendar && end < limit) {
      const recurrence = independentCadence(context, starts, end, limit);
      if (recurrence) {
        cadence = recurrence.point;
        end = recurrence.through;
        if (prefix && end !== cadence.span.end) {
          indication = starts[cadence.span.end]?.find(d => d.sign?.span.end === end && completeIndication(d.sign))?.sign;
          if (!indication) return;
        }
      }
    }
    // A selected administration Method can discharge a preparation
    // without a temporal modifier. The complete mother must still
    // bind that exact amount and the two ends of the signed link.
    if (conjunction && !origin.args.some(arg => arg.role === AdviceArgumentRole.Time ||
        prefix && arg.role === AdviceArgumentRole.Site && arg.relation && arg.span) &&
        (prefix || origin.args.length || !starts[start]?.some(({ sign }) => sign?.synsem.head.method &&
          selectedActionOwnsMethod(origin, sign.synsem.head.method)))) return;
    selected.push({ start, end: calendar?.members[0].end ?? indication?.span.end ?? cadence?.span.end ?? end,
      origin, choice, conjunction, cadence, indication });
    conjunction = undefined;
    if (end === limit) break;
    // A source-complete instruction is a dependent of its own
    // administration. Keep both its free and marked lexical readings.
    // The full root must realize each actual row on that same head.
    const member = selected[selected.length - 1];
    while (end < limit) {
      const row = starts[end]?.find(({ sign }) => sign?.type === "instruction-sign" &&
        sign.synsem.valence.instructions?.length === 1 && !sign.synsem.valence.instructionActions?.length)?.sign;
      if (!row) break;
      const part = row.synsem.valence.instructions![0];
      if (part.attachment !== "administration" || part.frames?.length || !part.evidence?.length) break;
      for (let i = end; i < row.span.end; i++) for (const { sign } of starts[i] ?? []) {
        if (!sign) continue;
        const { cont, valence } = sign.synsem;
        if (sign.type === "connector-sign" && i === end && !cont.coordinationMarker &&
            cont.instructionRelationMarkers?.length === 1 && cont.instructionRelationMarkers[0].implicit &&
            sign.span.end < row.span.end) continue;
        if (sign.type !== "instruction-sign" || sign.span.end !== row.span.end ||
            valence.instructions?.length !== 1 || !equalStructuredValues(part, valence.instructions[0]) ||
            valence.instructionActions?.length || sign.synsem.nonlocal?.scopeRequirements?.length) return;
      }
      (member.following ??= []).push(part);
      member.through = end = row.span.end;
    }
    if (end === limit) break;
    // Adjacent overt heads need no punctuation. The normal chart
    // still has to discharge their Amount and Site dependencies.
    if (localProcedure && directiveOrigin(starts[end], tokens[end].sourceStart, false)) {
      start = end;
      explicit = false;
      continue;
    }
    let next = 0;
    let linked: AdviceFrame | undefined;
    explicit = true;
    for (const { sign } of starts[end] ?? []) {
      if (!sign || sign.type === "event-coordinator-sign") continue;
      const links = sign.synsem.cont.instructionRelationMarkers;
      const marker = sign.synsem.cont.coordinationMarker;
      if (sign.type === "instruction-sign" && sign.synsem.valence.instructionActions?.length === 1) {
        const owner = selectedActionOrigin(sign.synsem.valence.instructionActions[0]);
        if (linked && linked !== owner) return;
        linked = owner;
        continue;
      }
      // A measured preparation can also be explicitly coordinated with
      // its consumer. The nominal reading inside the preparation is not
      // enough. Require the selected Amount and both Action endpoints.
      if (!links?.length && sign.type === "connector-sign" && marker?.coordination === "conjunction" &&
          !marker.implicit && marker.sourceRange && sign.span.end < limit && !next &&
          measuredPreparation(starts[start], origin)) {
        conjunction = sign;
        next = sign.span.end;
        continue;
      }
      if (conjunction || sign.type !== "connector-sign" || links?.length !== 1 || links[0].kind !== AdviceRelation.Then ||
          next && next !== sign.span.end) return;
      if (links[0].implicit) explicit = false;
      if (!sign.synsem.cont.coordinationMarker && starts[end]?.length === 1)
        selected[selected.length - 1].link = sign;
      next = sign.span.end;
      if (next === limit) {
        if (!links[0].implicit || sign.synsem.cont.coordinationMarker || starts[end]?.length !== 1) return;
        terminal = true;
      }
    }
    if (!next) return;
    // A coextensive lexical view beginning at the explicit marker
    // is still a candidate only for the very same next Action.
    if (linked && (!explicit || conjunction || next >= limit ||
        linked !== directiveOrigin(starts[next], tokens[next].sourceStart, true, undefined, true))) return;
    for (let i = end; i < next; i++) for (const { sign } of starts[i] ?? []) {
      if (linked && i === end && sign?.type === "instruction-sign" && tokens[sign.span.end - 1].sourceEnd === linked.span.end) continue;
      if (sign && (sign.span.end > next ||
          sign.type !== "connector-sign" && sign.type !== "event-coordinator-sign")) return;
    }
    start = next;
  }
  // Within an independent member, only the full cadence and its
  // indication close together. Keep ordinary whole-course calendar
  // positions and other freely attaching modifiers in competition.
  if (selected.length < 2) return;
  if (calendarComplement) {
    if (!calendar || !selected[selected.length - 1].conjunction) return;
  } else if (prefix && (calendar || !localProcedure && !selected.some(m => m.indication))) return;
  const lo = new Int32Array(limit + 1), hi = new Int32Array(limit + 1);
  hi.fill(limit);
  const markers = new Map<HpsgSign, HpsgSign>();
  let terminalReceiver: number | undefined;
  for (const member of selected) {
    const { start, end } = member;
    // Once the selected Method has taken its local Site, either the
    // recipient or the complete measured head may take each following
    // adjunct. Both derivations retain the same explicit action edge.
    let required = end;
    if (member.conjunction && calendar && (!prefix || calendarComplement) && member === selected[selected.length - 1]) {
      terminalReceiver = start;
      const site = member.origin.args.find(arg => arg.role === AdviceArgumentRole.Site)?.span;
      if (site) for (let i = start + 1; i < end; i++) {
        if (tokens[i - 1].sourceEnd === site.end) {
          required = i;
          break;
        }
      }
    }
    lo.fill(start, start + 1, required);
    hi.fill(end, start + 1, end);
    if (member.through) hi.fill(member.through, end, member.through);
    member.timed = selectedTimeIntervals(context, starts, member, lo, hi, markers);
    const event = member.choice;
    if (event) {
      // The actual Method and its arguments project up to the Time,
      // and both Event daughters project up to their coordination.
      hi.fill(event.start, start + 1, event.start);
      lo.fill(event.start, event.start + 1, event.end);
      hi.fill(event.end, event.start + 1, event.end);
    }
  }
  // The amount of an earlier preparation can reach a position only
  // through the complete prefix. A measured final directive can instead
  // distribute its own argument before it joins preceding procedures.
  const prepared = calendar && selected.some((m, i) => i < selected.length - 1 &&
    measuredPreparation(starts[m.start], m.origin));
  if (calendar) for (let i = 1; i < calendar.members.length; i++) {
    const from = calendar.members[i - 1].end;
    const to = i === calendar.members.length - 1 && calendar.indication
      ? calendar.indication.span.end : calendar.members[i].end;
    // Keep a complete coordination available before the indication.
    // Its final member can also take the indication locally.
    lo.fill(from, from + 1, calendar.members[i].end);
    // A prepared head can project the last position with its own
    // trailing course bound or terminator. Its earlier positions still
    // expose only whole local schedules to the projecting head.
    hi.fill(terminalReceiver !== undefined && i === calendar.members.length - 1 ? limit : to, from, to);
  }
  // Defer unprojected occurrences only at the exterior boundary. Their
  // lexical signs remain live for all internal deductions. Require the
  // explicit higher-ranked witness in the settled chart before accepting.
  let deferred: Set<HpsgSign> | undefined;
  if (!prefix) for (const { start, end, origin } of selected) {
    if (origin.args.length === 0 || !origin.args.some(a =>
        a.role === AdviceArgumentRole.Manner || a.role === AdviceArgumentRole.Destination) ||
        origin.args.some(a => !a.span || a.role !== AdviceArgumentRole.Manner && a.role !== AdviceArgumentRole.Site &&
          a.role !== AdviceArgumentRole.Destination && a.role !== AdviceArgumentRole.Amount)) continue;
    // A lexical Site may cover only the inside of the selected
    // Destination. The complete transfer still owns the rest of that
    // nominal and must remain available to a following recipient.
    if (origin.args.some(arg => {
      if (arg.role !== AdviceArgumentRole.Destination || !arg.span) return false;
      for (let i = start + 1; i < end; i++) for (const { sign } of starts[i] ?? []) {
        const range = sign?.synsem.valence.site?.range;
        if (range && range.end === arg.span.end && range.start >= arg.span.start) return false;
      }
      return true;
    })) continue;
    for (const { sign } of starts[start] ?? []) {
      if (!sign || sign.span.end !== end || sign.type !== "instruction-sign" || sign.warnings?.length ||
          sign.selectedScheduleDaughters?.length || sign.consumedTokenIndices.length !== end - start) continue;
      const { head, valence: v, cont } = sign.synsem;
      if (v.instructionActions?.length !== 1 || v.instructionActions[0] !== origin ||
          head.method || head.schedule || head.route || v.site || v.temporal || v.instructionManners || v.instructions ||
          v.prn || cont.utterance || cont.clinicalAdjunct || cont.coordinationMarker || cont.instructionRelationMarkers ||
          head.dose && (head.dose.actionBinding?.frame !== origin || head.dose.actionBinding.preparation !== "amount" ||
            head.dose.actionBinding.administration || head.dose.actionBinding.nominal)) continue;
      // Reexpression requires the argument's own concept to agree
      // with a selected Site. If even that premise is absent no later
      // combination can witness this deferred lexical occurrence.
      if (origin.args.some(arg => (arg.role === AdviceArgumentRole.Destination ||
          arg.role === AdviceArgumentRole.Site) && !arg.coding?.code)) {
        // With a proved calendar, keep the whole bare preparation
        // available to the recipient at the exterior boundary.
        if (terminalReceiver !== undefined && selected[selected.length - 2].origin === origin) continue;
        return;
      }
      (deferred ??= new Set()).add(sign);
    }
  }
  for (const marker of markers.values()) (deferred ??= new Set()).add(marker);
  // Each selected origin has its own strictly increasing right extent.
  // A distributed member can repeat an origin in a new scope only.
  const indices = new Map<AdviceFrame, number>();
  const unrestrictedEnd = new Int32Array(limit + 1);
  let boundary = 0;
  for (let i = 0; i < selected.length; i++) {
    const member = selected[i];
    if (indices.has(member.origin)) return;
    indices.set(member.origin, i);
    unrestrictedEnd.fill(member.start, boundary, member.start);
    unrestrictedEnd.fill(member.timed ? member.start : member.end, member.start, member.end);
    boundary = member.end;
  }
  unrestrictedEnd.fill(limit, boundary);

  function bound(s: HpsgSynsem, index: number, action: AdviceFrame): boolean {
    const binding = s.head.dose?.actionBinding, marker = selected[index].conjunction!.synsem.cont.coordinationMarker!.sourceRange!;
    return !!binding?.preparation && binding.administration === action && !!s.head.method &&
      selectedActionOwnsMethod(action, s.head.method) &&
      selectedActionOrigin(binding.frame) === selected[index - 1].origin &&
      !!s.valence.instructionCoordinations?.some(edge => !edge.implicit && edge.coordination === "conjunction" &&
        edge.left === binding.frame && edge.right === action && edge.sourceRange.start === marker.start &&
        edge.sourceRange.end === marker.end);
  }
  // Compute components of the signed Action dependencies. An outside
  // sequence can only see the completed pair, never a partial argument.
  const groups: { start: number; end: number; index: number; link?: HpsgSign }[] = [];
  let inactive: Set<HpsgSign> | undefined;
  if (linkRule && !prefix && !terminal && !deferred && !calendar) {
    for (let i = 1; i < selected.length; i++) {
      const first = selected[i - 1], last = selected[i];
      if (!last.conjunction || first.conjunction || last.origin.args.length ||
          first.cadence || last.cadence || first.choice || last.choice || first.timed || last.timed) continue;
      // The completed Method is a named endpoint in bound(). A
      // coextensive homograph with no such Method cannot discharge
      // it. Keep partial lexical daughters and genuine Method choices.
      for (const { sign } of starts[last.start] ?? []) {
        if (!sign || sign.span.end !== last.end) continue;
        const method = sign.synsem.head.method;
        if (!method || !selectedActionOwnsMethod(last.origin, method))
          (inactive ??= new Set()).add(sign);
      }
      lo.fill(first.start, first.end, last.end);
      hi.fill(last.end, first.end, last.end);
      const next = groups.length ? groups[groups.length - 1].link?.span.end : 0;
      if (next === first.start)
        groups.push({ start: first.start, end: last.end, index: i, link: last.link });
    }
  }
  const pending = deferred ?? inactive;
  let local: Int32Array | undefined;
  if (groups.length > 1 && groups[groups.length - 1].end === limit) {
    local = new Int32Array(limit + 1);
    for (const g of groups) local.fill(g.end, g.start, g.end);
  }
  function admits(start: number, end: number): boolean {
    if (local && end > local[start]) return false;
    if (prepared && start && calendar && start < calendar.members[0].end && end > calendar.members[0].end)
      return false;
    return start >= lo[end] && end <= hi[start];
  }
  return {
    final: selected[selected.length - 1], prior: selected[selected.length - 2],
    before: selected[selected.length - 3]?.end,
    completeProduct: local && linkRule ? (inventory: Daughters, unique: (choices: HpsgSign[]) => HpsgSign | undefined) => {
      local = undefined;
      return completeClosedNativeProduct(groups, inventory, (sign, group) => {
        const s = sign.synsem, actions = s.valence.instructionActions;
        return !s.nonlocal?.scopeRequirements?.length && !s.cont.utterance && actions?.length === 2 &&
          selectedActionOrigin(actions[0]) === selected[group.index - 1].origin &&
          selectedActionOrigin(actions[1]) === selected[group.index].origin && bound(s, group.index, actions[1]);
      }, unique, (a, b) => linkRule.combine(context, a, b));
    } : undefined,
    admits,
    admitsDaughters: pending ? (left: HpsgSign, right: HpsgSign) =>
      !pending.has(left) && !pending.has(right) : undefined,
    deferred: pending,
    // The final calendar position may take the terminal delimiter
    // either before or after the recipient shares its arguments.
    admitsStaged(start: number, end: number): boolean {
      return admits(start, end) && (!terminal || end < limit || start === 0 ||
        terminalReceiver !== undefined && !!calendar && start >= calendar.members[calendar.members.length - 2].end);
    },
    unrestricted(start: number, end: number): boolean {
      return end <= unrestrictedEnd[start];
    },
    owns(root: HpsgSign, count?: number, postposed?: AdviceFrame): boolean {
      if (deferred) for (const bare of deferred)
        if (bare.type === "instruction-sign" && !reexpressedDirective(bare, starts)) return false;
      // A distributed calendar can repeat a predicate across members.
      // Each occurrence must retain its own selected origin and source.
      let cursor = 0;
      const members = root.synsem.cont.utterance?.members;
      if (calendar) {
        if (!members?.length) return false;
        const dose = members[0].synsem.head.dose;
        if (!dose?.actionBinding || dose.attachmentClass === "procedure" || !calendar.owns(root, dose, true)) return false;
        // A trailing bound remains open to both local and shared scope.
        // Require the last position to discharge its actual course source.
        if (calendar.duration) {
          const last = members[members.length - 1].synsem;
          const bound = calendar.duration.synsem.valence.temporal!.durations![0];
          if (bound.kind !== "duration" || !calendar.duration.synsem.head.schedule?.duration ||
              last.head.schedule?.duration !== calendar.duration.synsem.head.schedule.duration ||
              last.head.schedule.durationUnit !== calendar.duration.synsem.head.schedule.durationUnit ||
              !last.valence.temporal?.durations?.some(d => d.kind === "duration" &&
                d.sourceRange.start === bound.sourceRange.start && d.sourceRange.end === bound.sourceRange.end))
            return false;
        }
      }
      for (let i = 0; i < (count ?? members?.length ?? 1); i++) {
        const s = members ? members[i].synsem : root.synsem;
        const actions = s.valence.instructionActions;
        if (!actions?.length) return false;
        let prior = -1;
        for (const action of actions) {
          if (action === postposed && cursor === selected.length) continue;
          const origin = selectedActionOrigin(action);
          const j = indices.get(origin);
          if (j === undefined || j <= prior || j > cursor || action.span.start !== origin.span.start) return false;
          const { cadence, indication, following } = selected[j];
          if (following) {
            const rows = s.valence.instructions;
            if (!rows) return false;
            let at = 0;
            for (const row of following) {
              while (at < rows.length && rows[at] !== row && !equalStructuredValues(rows[at], row)) at++;
              if (at === rows.length) return false;
              at++;
            }
          }
          // Either a complete procedure projects its own recurrence,
          // or an embedded action retains both exact source arguments.
          if (indication && cadence) {
            const prn = indication.synsem.valence.prn!.sourceRange!, range = cadence.synsem.head.schedule!.sourceRanges![0];
            if (action.span.end === origin.span.end) {
              if (!retainsCadence(s, cadence, root) || s.valence.prn?.sourceRange?.start !== prn.start ||
                  s.valence.prn.sourceRange.end !== prn.end) return false;
            } else if (action.span.end !== prn.end || !action.args.some(a => a.role === AdviceArgumentRole.Time &&
                a.span?.start === range.start && a.span.end === range.end) ||
                !action.args.some(a => a.role === AdviceArgumentRole.Manner && a.span?.start === prn.start && a.span.end === prn.end)) return false;
          } else if (action.span.end !== origin.span.end || cadence && !retainsCadence(s, cadence, root)) return false;
          const local = calendar && j === selected.length - 1 ? calendar.members[i] : undefined;
          for (const arg of origin.args) {
            const span = arg.span;
            if (!span) continue;
            // The local schedule, rather than every copy of this Action,
            // realizes a Time selected by its own calendar position.
            if (local && arg.role === AdviceArgumentRole.Time && calendar?.members.some(m =>
                span.start >= m.timeRange.start && span.end <= m.timeRange.end ||
                span.start >= m.dayRange.start && span.end <= m.dayRange.end ||
                span.start === m.dayRange.start && span.end === m.timeRange.end)) continue;
            if (!action.args.some(a => a === arg ||
                a.role === arg.role && a.span?.start === span.start && a.span.end === span.end)) return false;
          }
          const { choice, timed: points, conjunction } = selected[j];
          if (conjunction && !bound(s, j, action)) return false;
          if (choice && !choice.owns(s, action)) return false;
          if (local && (s.head.dose?.actionBinding?.argument !== members?.[0].synsem.head.dose?.actionBinding?.argument ||
              !s.head.schedule?.sourceRanges?.some(r =>
                r.start === local.timeRange.start && r.end === local.timeRange.end) ||
              !s.head.schedule.sourceRanges.some(r => r.start === local.dayRange.start && r.end === local.dayRange.end)))
            return false;
          if (points && !(local && i)) for (const point of points) if (!retainsSelectedTime(s, point, markers.get(point))) return false;
          prior = j;
          if (j === cursor) cursor++;
        }
        if (calendar && prior !== selected.length - 1) return false;
      }
      return cursor === selected.length;
    }
  };
}

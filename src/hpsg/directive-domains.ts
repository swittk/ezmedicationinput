import { selectedActionOrigin } from "../action-origin";
import { nativeSourceMeaning, foldPhaseRow, nativeSourceIdentity } from "./source-history";
import { selectsHoldCalendar, type NativeUnificationSource } from "./unification";
import { medicationInstructionConceptCodings, resolveMedicationInstructionConcept } from "../instruction-concept-terminology";
import { completeClosedNativeProduct } from "./closed-native-product";
import { orderedRightOperands } from "./selected-operands";
import { equalStructuredValues } from "../stable-structure";
import { relationHasGrammarFeature } from "../relation-terminology";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, type AdviceArgument, type AdviceFrame } from "../types";
import { intrinsicActionDirective, ownsDeclaredAccompaniment, dischargedActionArgument, selectedActionOwnsMethod } from "./action-binding";
import { completeIndication, dailyEventDomain, selectedRecipientFollower, terminalDelimiter } from "./utterance";
import { calendarPositions, governedWeekdays } from "./calendar-position-domains";
import { isCalendarGovernor } from "./event-constituents";
import { utteranceAdjunctSigns, type HpsgUtterance } from "./utterance-model";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgInstructionFeature, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem } from "./signature";

type Daughters = readonly (readonly { sign?: HpsgSign }[] | undefined)[];

function calendarBoundaryWitness(sign: HpsgSign): boolean {
  return sign.type === "schedule-sign" ||
    sign.synsem.cont.coordinationMarker?.coordination === "conjunction";
}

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

/** The interval Repeat already inherited the measured head at composition.
 * Certify that exact pair only. A preceding Site is the Repeat's argument,
 * a following Site is the local complement of the interval. */
export function selectedSiteRepeat(
  course: HpsgUtterance, measuredHead = false, retained?: HpsgSign
): AdviceFrame | undefined {
  if (course.members.length !== 2 || course.links.length !== 1 || course.pending || course.mealPattern) return;
  // A separately selected prohibition can be shared without changing
  // either medication head. It must be the very same closed occurrence
  // on both members, after the full interval and its recipient.
  const warning = measuredHead && course.adjuncts?.length === 1 ? course.adjuncts[0] : undefined;
  if (course.adjuncts?.length && !warning) return;
  const frame = warning?.synsem.valence.instructionActions?.[0];
  if (warning) {
    const sign = utteranceAdjunctSigns.get(warning), scope = warning.synsem;
    if (!frame || warning.from !== 0 || warning.to !== 1 || warning.boundaryPending ||
        warning.alternativeGroup !== undefined || sign?.synsem !== scope || sign.type !== "utterance-adjunct-phrase" ||
        scope.head.dose || scope.head.schedule || scope.valence.instructionActions?.length !== 1 ||
        frame.polarity !== AdvicePolarity.Negate || frame.args.some(a => a.role === AdviceArgumentRole.Amount) ||
        frame.span.start < warning.sourceRange.start || frame.span.end !== warning.sourceRange.end ||
        scope.cont.clinicalAdjunct?.programBoundary?.sourceRange.start !== warning.sourceRange.start) return;
  }
  const link = course.links[0], [first, next] = course.members;
  if (link.kind !== "sequence" || !link.phaseBoundary || link.from !== 0 || link.to !== 1 ||
      link.condition || link.recipientDomain || link.replacedPosition || link.cadenceDonor !== undefined ||
      link.prnAmountEllipsis || link.sourceRange.start < first.sourceRange.end ||
      link.sourceRange.end > next.sourceRange.start || first.phase + 1 !== next.phase ||
      first.administrationGroup !== next.administrationGroup ||
      !!first.administrationGroup !== !!link.implicit) return;
  const head = first.synsem.head, target = next.synsem, { site, temporal } = target.valence;
  const follower = target.valence.instructionActions?.length === 2;
  for (const member of course.members) {
    const s = member.synsem;
    if (member.choice || member.allowance || member.authored === false || member.daughters ||
        (warning ? s.valence.instructionActions?.length !== 2 || s.valence.instructionActions[1] !== frame ||
          s.cont.scopedAdministrations?.length || !equalStructuredValues(warning.synsem.cont.clinicalAdjunct, s.cont.clinicalAdjunct)
          : (member !== next || !follower) && (s.valence.instructionActions?.length !== 1 || s.cont.scopedAdministrations?.length)) ||
        s.valence.prn || s.valence.instructionCondition || s.cont.condition || s.cont.guard ||
        s.head.schedule?.relativeAdministrationInterval) return;
  }
  const action = target.valence.instructionActions![0];
  if (!head.dose?.actionBinding || target.head.dose !== head.dose ||
      !head.method || target.head.method !== head.method ||
      first.synsem.valence.instructionActions![0] !== head.dose.actionBinding.frame ||
      action.predicate.semanticClass !== "repeat" || action.polarity || action.modality ||
      !site?.range || !site.coding?.code || !temporal?.independentCadence ||
      temporal.recurrenceRanges?.length !== 1 || !target.head.schedule?.period ||
      action.span.start !== next.sourceRange.start) return;
  const range = temporal.recurrenceRanges[0];
  if (site.actionOwner) {
    if (site.actionOwner !== action || action.span.end > range.start) return;
  } else if (action.args.length || action.span.end > range.start || range.end > site.range.start ||
      site.attachmentClass === "procedure") return;
  const end = site.actionOwner ? range.end : site.range.end;
  if (retained) {
    // A source-only instruction cannot supply the Site or the cadence.
    // Prove it stayed on this member, after the complete lexical pair.
    const item = retained.synsem.valence.instructions?.[0];
    if (!item || follower || warning || target.valence.opaqueInstruction ||
        retained.tokens[0].sourceStart !== end ||
        retained.tokens[retained.tokens.length - 1].sourceEnd > next.sourceRange.end ||
        !target.valence.instructions?.some(row => row === item || equalStructuredValues(row, item))) return;
    return action;
  }
  if (warning ? end !== warning.sourceRange.start ||
      warning.sourceRange.end > next.sourceRange.end : follower ? !selectedRecipientFollower(next, end) : end !== next.sourceRange.end) return;
  return action;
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
  let repeatedSite = false;
  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link.implicit || link.condition || !link.phaseBoundary ||
        link.from !== i || link.to !== i + 1 || link.recipientDomain || link.cadenceDonor !== undefined ||
        link.prnAmountEllipsis) return;
    if (link.kind === "independent") continue;
    if (!selectedSiteRepeat(course)) return;
    repeatedSite = true;
  }
  const actions: AdviceFrame[] = [];
  for (let i = 0; i < members.length; i++) {
    const member = members[i], s = member.synsem, local = s.valence.instructionActions;
    if (member.choice || member.allowance || member.authored === false || member.daughters ||
        member.administrationGroup && !repeatedSite || !local?.length || s.head.schedule?.relativeAdministrationInterval ||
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
  const sourceBindings = new WeakMap<object, { matched: boolean; owner?: AdviceFrame }>();
  const noBinding = { matched: false };
  function binding(sign: HpsgSign | NativeUnificationSource): AdviceFrame | undefined {
    const meaning = nativeSourceMeaning(sign);
    if ("producing" in meaning) {
      const events = "procedure" in meaning ? meaning.procedure.events : meaning.events;
      if (!events?.length) return;
      const row = foldPhaseRow(events, sourceBindings, (prior, event) => {
        if (prior?.matched) return prior;
        return event.start === start && event.end === eventEnd && event.representation === "instruction" &&
          event.daughters.length === 1 && event.daughters[0] === daughter
          ? { matched: true, owner: event.owner } : prior ?? noBinding;
      }, (left, right) => left.matched ? left : right);
      const owner = row?.owner;
      return owner && selectedActionOrigin(owner) === governor ? owner : undefined;
    }
    const owner = meaning.cont.eventSelections?.find(e => e.start === start &&
      e.end === eventEnd && e.representation === "instruction" && e.daughters.length === 1 &&
      e.daughters[0] === daughter)?.owner;
    return owner && selectedActionOrigin(owner) === governor ? owner : undefined;
  }
  return { fallback, governor, phrase, end: event.end, binding, owns(root: HpsgSign, actions: readonly AdviceFrame[]) {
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
    admits(left: HpsgSign | NativeUnificationSource) {
      // A preparation can select a later administration. Never require
      // the final receiver or its binding on that intermediate daughter.
      const meaning = nativeSourceMeaning(left);
      const head = "procedure" in meaning ? meaning.procedure.head : meaning.head;
      if (preparation || left.span.start || left.span.end < through || head?.dose) return true;
      const initial = "valence" in meaning ? meaning.valence.instructionActions?.[0] :
        "procedure" in meaning ? meaning.procedure.firstAction : meaning.firstAction;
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
  const admitsApplicationDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
    _inventory?: Daughters, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      // Complete a free Site with its own determiner, selected
      // accompaniment and independent cadence before binding the
      // Method. Retain both governed and nominal Site readings, and
      // every lexical complement whose own recurrence can close.
      // On any failed local proof all ordinary contacts are released.
      observe?.(() => isolated, domain, "isolated");
      if (!isolated) return true;
      const a = nativeSourceMeaning(left), b = nativeSourceMeaning(right);
      const leftMethod = "procedure" in a ? a.procedure.method?.fields : a.head.method;
      const rightSchedule = ("procedure" in b ? b.procedure.head : b.head)?.schedule;
      const leftSite = "valence" in a ? a.valence.site : "procedure" in a ? undefined : a.site;
      const rightSite = "valence" in b ? b.valence.site : "procedure" in b ? undefined : b.site;
      if (leftMethod) return right.type === "connector-sign" ||
        !!(rightSite && rightSchedule);
      if (leftSite) return right.type === "event-complement-phrase" ||
        right.type === "schedule-sign";
      const noun = "producing" in a ? undefined : a.cont.eventSyntax;
      return !!(noun?.kind === "modifier" && noun.article && rightSite);

  };
  const domain = {
    acceptsLocalSelectedRequests: true as const,
    unrestricted(start: number, end: number) { return end <= local[start]; },
    admits(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]) {
      observe?.(() => isolated, domain, "isolated");
      return !isolated || end <= local[start];
    },
    admitsDaughters: Object.assign(admitsApplicationDaughters, { native: admitsApplicationDaughters }),
    completeProduct(rows: Daughters, unique: (choices: HpsgSign[]) => HpsgSign | undefined) {
      const prior = isolated;
      isolated = false;
      context.writeLiveProperty?.(domain, "isolated", prior, isolated);
      const combineRule = orderedRightOperands(rule, context, "ordinal").combine;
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
          const body = next ? combineRule(next, right) : right;
          return body && combineRule(left, body);
        });
      return root && terminal ? combineRule(root, terminal) : root;
    },
    owns(root: HpsgSign) {
      const u = root.synsem.cont.utterance;
      return !!u && u.members.length === groups.length && u.links.length === groups.length - 1 &&
        u.links.every(edge => edge.kind === "independent" && edge.implicit && !edge.condition) &&
        u.members.every((member, i) => covered(member.synsem, groups[i].origin));
    }
  };
  return domain;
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
  let start = 0, terminal: HpsgSign | undefined;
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
    if (link.span.end === limit && terminalDelimiter(link)) terminal = link;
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
  // A terminal delimiter belongs to the whole resolved span, not to
  // the last local procedure competition. Its alternative bracketings
  // do not constitute alternative meanings of that procedure.
  groups.push({ start: scopeStart, end: terminal?.span.start ?? limit, first, last: steps.length });
  let localOnly = true;
  function matches(s: HpsgSynsem, first: number, last: number): boolean {
    const actions = s.valence.instructionActions;
    if (actions?.length !== last - first) return false;
    // Cover each published Event once. A selected Action can own a
    // different Event at the same offset only when the source and its
    // signed daughter also match; keep those aliases in that local row.
    const eventsByStart = new Map<number, NonNullable<HpsgSynsem["cont"]["eventSelections"]>[number][]>();
    for (const event of s.cont.eventSelections ?? []) {
      const local = eventsByStart.get(event.start);
      if (local) local.push(event);
      else eventsByStart.set(event.start, [event]);
    }
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i], step = steps[first + i];
      if (selectedActionOrigin(action) !== step.frame ||
          !step.frame.args.every(arg => action.args.indexOf(arg) >= 0 ||
            action.args.some(actual => equalStructuredValues(actual, arg)))) return false;
      const event = step.event?.synsem.cont.eventSelections?.[0];
      if (event && !eventsByStart.get(event.start)?.some(actual =>
          actual.end === event.end && actual.owner === action && actual.daughters[0] === event.daughters[0])) return false;
    }
    return true;
  }
  const admitsCoveredDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean => {
    const leftSign = "synsem" in left ? left : left.nativeSign ?? left.sign;
    const rightSign = "synsem" in right ? right : right.nativeSign ?? right.sign;
    return !(leftSign && deferred.has(leftSign)) && !(rightSign && deferred.has(rightSign));
  };
  return {
    acceptsLocalSelectedRequests: true as const,
    unrestricted(start: number, stop: number): boolean {
      return stop <= groupEnd[start] && (!localEnd[start] || stop <= localEnd[start]);
    },
    completeProduct(inventory: Daughters, unique: (readings: HpsgSign[]) => HpsgSign | undefined) {
      localOnly = false;
      const combineLink = orderedRightOperands(linkRule, context, "ordinal").combine;
      const root = completeClosedNativeProduct(groups, inventory, (sign, scope, last) => {
        if (sign.synsem.nonlocal?.scopeRequirements?.length) return false;
        const u = sign.synsem.cont.utterance;
        if (u && (!last || u.pending || u.members.length !== 1 || u.links.length || u.adjuncts?.length))
          return false;
        const s = u?.members[0].synsem ?? sign.synsem, schedule = s.head.schedule;
        if (schedule) for (const key in schedule) {
          if (key !== "activityTiming" && key !== "sourceRanges" && key !== "attachmentClass" &&
              schedule[key as keyof typeof schedule] !== undefined) return false;
        }
        return !s.head.dose && (!schedule || schedule.attachmentClass === "procedure" && !!schedule.activityTiming?.length) &&
          !s.valence.instructionCondition && matches(s, scope.first, scope.last);
      }, unique, (left, right) => combineLink(left, right));
      return root && terminal ? combineLink(root, terminal) : root;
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
    admitsDaughters: Object.assign(admitsCoveredDaughters, { native: admitsCoveredDaughters }),
    owns(root: HpsgSign): boolean {
      const members = root.synsem.cont.utterance?.members;
      if ((members?.length ?? 1) !== groups.length) return false;
      for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        if (!matches(members?.[i].synsem ?? root.synsem, group.first, group.last)) return false;
      }
      return true;
    }
  };
}

/** A scheduled administration and a procedure with an overt Activity
 * are two distinct recipients. The intervening Time is not a uniform
 * separator: resolve the entire measured member first, with its real
 * cadence and event alternatives. Every following head must have its
 * own local arguments and no incident dose or scheduling dependency.
 * A failed local or attached reading returns to the ordinary domains. */
function scheduledActivityProduct(context: HpsgClauseContext, starts: Daughters, members: readonly Member[],
  activity: NonNullable<ReturnType<typeof activityContinuation>>, locals: readonly AdviceFrame[],
  adjacent: HpsgPhraseRule<HpsgClauseContext>) {
  const { tokens, limit } = context;
  const initial = members[0].origin, governor = locals[0];
  if (locals.length !== 1 || governor !== activity.governor ||
      initial.predicate.semanticClass !== "administration") return;
  const cut = starts.findIndex((row, i) => i > 0 && !!row && tokens[i].sourceStart === governor.span.start);
  if (cut < 1 || activity.end !== (members[1].delimiter ?? members[1].start)) return;
  const memberEnds = new Int32Array(limit);
  const scopes = [{ start: 0, end: cut, origin: initial }, { start: cut, end: activity.end, origin: governor }];
  for (let i = 1; i < members.length; i++) {
    const member = members[i], next = members[i + 1];
    scopes.push({ start: member.delimiter ?? member.start,
      end: next ? next.delimiter ?? next.start : limit, origin: member.origin });
  }
  const amount = initial.args.find(a => a.role === AdviceArgumentRole.Amount);
  if (!amount?.span || !amount.quantity || initial.args.some(a => a !== amount && a.role !== AdviceArgumentRole.Time)) return;
  const eventHeads = new Uint8Array(cut), occupied = new Int32Array(limit);
  const signed = new Set<AdviceFrame>();
  let onset = -1, dose: HpsgSign | undefined, cadence: HpsgSign | undefined;
  const events: string[] = [];
  for (const scope of scopes) {
    const { start, end } = scope;
    memberEnds.fill(end, start, end);
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign || sign === activity.fallback || sign === activity.phrase) continue;
      const { head, valence, cont } = sign.synsem;
      if (sign.span.end > end || sign.warnings?.length || cont.guard || head.method?.doseReference ||
          valence.instructionCondition || valence.prn || valence.opaqueInstruction ||
          sign.synsem.nonlocal?.scopeRequirements?.length) return;
      if (!start && (valence.site || head.route)) return;
      for (const frame of valence.instructionActions ?? []) {
        if (frame.polarity || frame.modality) signed.add(selectedActionOrigin(frame));
      }
      if (!start && sign.type === "event-coordinator-sign") eventHeads[i] = 1;
      if (head.dose) {
        if (start || sign.type !== "dose-sign" || head.dose.defaulted || head.dose.unresolvedAmount ||
            onset !== -1 && onset !== i) return;
        onset = i;
        const binding = head.dose.actionBinding;
        if (binding) {
          if (dose || binding.frame !== initial || binding.argument !== amount ||
              binding.nominal || binding.preparation || binding.administration ||
              tokens[sign.span.end - 1].sourceEnd !== amount.span.end) return;
          dose = sign;
        } else if (!dose || sign.span.end + 1 !== dose.span.end ||
            !starts[sign.span.end]?.every(({ sign: sep }) => sep?.type === "connector-sign" &&
              sep.span.end === dose!.span.end && sep.synsem.cont.instructionRelationMarkers?.[0]?.implicit)) return;
      }
      if (head.schedule) {
        const schedule = head.schedule;
        if (start || sign.type !== "schedule-sign" || !dose || i < dose.span.end) return;
        // Only daypart positions and their optional frequency. An
        // offset, course, weekday, interval or other scope stays free.
        for (const key in schedule) if (key !== "sourceRanges" && key !== "timingCode" &&
            !(schedule.when ? key === "when" : key === "frequency" || key === "period" || key === "periodUnit") &&
            schedule[key as keyof typeof schedule] !== undefined) return;
        if (schedule.when?.length === 1) {
          eventHeads[i] = 1;
          events.push(schedule.when[0]);
        } else {
          if (cadence || events.length || !schedule.frequency || !schedule.period || !schedule.periodUnit) return;
          cadence = sign;
        }
      }
    }
  }
  if (!dose || !events.length) return;
  const bound = dose, frequency = cadence?.synsem.head.schedule;
  function ownsTime(sign: HpsgSign, frame: AdviceFrame) {
    const { dose: selected, method, schedule } = sign.synsem.head;
    return selected?.actionBinding?.argument === amount && !!method && selectedActionOwnsMethod(frame, method) &&
      (!frequency || schedule?.frequency === frequency.frequency && schedule?.period === frequency.period &&
        schedule?.periodUnit === frequency.periodUnit) && equalStructuredValues(schedule?.when, events);
  }
  // An already attached, signed complement has no further right
  // argument. Leave each full lexical alternative in its actual slot.
  for (const member of members) {
    if (!member.start) continue;
    const start = member.start;
    for (const { sign } of starts[start] ?? []) {
      if (sign?.type !== "head-adjunct-phrase" || sign.synsem.valence.instructionActions?.length !== 1) continue;
      const owner = sign.synsem.valence.instructionActions[0];
      const selection = sign.synsem.cont.eventSelections?.[0];
      if (selection?.owner !== owner || selectedActionOrigin(owner) !== member.origin ||
          owner.span.end !== tokens[sign.span.end - 1].sourceEnd || selection.end !== sign.span.end) continue;
      occupied.fill(sign.span.end, start, sign.span.end);
    }
  }
  let local = true;
  return {
    memberEnds,
    local(start: number, end: number) {
      if (!local) return false;
      if (end > memberEnds[start]) return true;
      if (start < cut) {
        // The Amount and its Method belong to a single head. A separate
        // nominal event group may complete before attaching to that head.
        if (start) return !eventHeads[start] && !(start === onset && end === cadence?.span.end);
        if (end > bound.span.start && end < bound.span.end) return true;
      }
      if (occupied[start] && end <= occupied[start]) return true;
      return end < limit && !!occupied[end - 1] && end < occupied[end - 1];
    },
    completeProduct(inventory: Daughters, _unique: (readings: HpsgSign[]) => HpsgSign | undefined,
      rank: (readings: HpsgSign[], end: number) => HpsgSign | undefined) {
      local = false;
      const combineAdjacent = orderedRightOperands(adjacent, context, "ordinal").combine;
      // A locative inside a completed warning may have a bare Site
      // daughter, yet the completed warning exposes no Site to share.
      let lastLocation = 0;
      const operands: HpsgSign[][] = [];
      for (const { start, end, origin } of scopes) {
        const choices: HpsgSign[] = [];
        for (const { sign } of inventory[start] ?? []) {
          if (!sign || sign.span.end !== end || sign.consumedTokenIndices.length !== end - start ||
              sign.warnings?.length || sign.synsem.cont.utterance) continue;
          const frame = sign.synsem.valence.instructionActions?.[0];
          if (!frame || selectedActionOrigin(frame) !== origin) continue;
          if (start === cut && !activity.binding(sign)) continue;
          if (!start && !ownsTime(sign, frame)) continue;
          if (sign.synsem.valence.site || sign.synsem.head.route) lastLocation = end;
          choices.push(sign);
        }
        if (!choices.length) return;
        operands.push(choices);
      }
      let prefixes: HpsgSign[] = [];
      for (let i = 0; i < operands.length; i++) {
        const { end } = scopes[i];
        const readings: HpsgSign[] = i ? [] : operands[i];
        if (i) for (const sign of operands[i]) for (const prefix of prefixes) {
          const whole = combineAdjacent(prefix, sign);
          if (whole) readings.push(whole);
        }
        // A Destination may project a procedural Site or remain on
        // the local Action only. Keep distinct live locations until
        // the last potential recipient has participated in the join.
        if (end >= lastLocation || readings.length <= 1) {
          const winner = rank(readings, end);
          if (!winner) return;
          prefixes = [winner];
          continue;
        }
        const groups = new Map<object | undefined, HpsgSign[]>();
        for (const reading of readings) {
          const location = reading.synsem.valence.site ?? reading.synsem.head.route;
          const group = groups.get(location);
          if (group) group.push(reading);
          else groups.set(location, [reading]);
        }
        prefixes = [];
        for (const group of groups.values()) {
          const winner = rank(group, end);
          if (winner) prefixes.push(winner);
        }
        if (!prefixes.length) return;
      }
      const root = prefixes[0], actions = root.synsem.valence.instructionActions;
      if (!actions?.length || !ownsTime(root, actions[0])) return;
      for (const origin of signed) if (!actions.some(a => selectedActionOrigin(a) === origin &&
          a.polarity === origin.polarity && a.modality === origin.modality &&
          origin.args.every(arg => a.args.indexOf(arg) >= 0))) return;
      return root;
    }
  };
}

/** A lexical edge or selected argument across a head prevents an independent
 * boundary. Each actual linking token can still attach to either member.
 * A chain may have its own local directive tail after the last agreed head. */
export function directiveDomains(context: HpsgClauseContext, starts: Daughters, requireDelimited = false,
  adjacent?: HpsgPhraseRule<HpsgClauseContext>) {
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
  // Independent heads may also have a complete argument projection.
  // Use its signed Time and calendar boundaries before constructing
  // the weaker delimiter-only partition for a measured recipient.
  if (!unmarked && !sharedTime && !continuation && !activitySelectors && !localHeads &&
      previous.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity) &&
      previous.args.some(a => a.role === AdviceArgumentRole.Time)) {
    const witness = selectedDirectiveDomains(context, starts);
    if (witness?.final.origin === previous && witness.final.timed) return witness;
  }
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
  // A completed destination and a separately located recipient
  // must exchange their measured preparation before a new Method
  // can introduce its own Amount across an independent delimiter.
  let transfer: { source: Member; recipient: Member; tail: Member; cut: number } | undefined;
  if (markedOnly && !unmarked && !sharedTime && !continuation && !localHeads && !negative &&
      !activitySelectors && !localDurations && members.length >= 3) {
    const tail = members[members.length - 1], recipient = members[members.length - 2], source = members[members.length - 3];
    if (tail.delimiter !== undefined && recipient.delimiter !== undefined &&
        tail.origin.predicate.semanticClass === "administration" &&
        tail.origin.args.length === 1 && tail.origin.args[0].role === AdviceArgumentRole.Amount &&
        tail.origin.args[0].quantity && recipient.origin.args.length === 1 &&
        recipient.origin.args[0].role === AdviceArgumentRole.Site &&
        source.origin.args.some(a => a.role === AdviceArgumentRole.Destination) &&
        measuredPreparation(starts[source.start], source.origin))
      transfer = { source, recipient, tail, cut: tail.delimiter };
  }
  const selected = members, activity = continuation;
  const measured = !requireDelimited && (sharedTime || activity)
    ? measuredDirectivePrefix(starts, first, localHeads?.get(first), selected[1].delimiter ?? selected[1].start) : undefined;
  const product = adjacent && sharedTime && activity && localHeads && unmarked && !activitySelectors && !localDurations
    ? scheduledActivityProduct(context, starts, selected, activity, localHeads.get(first) ?? [], adjacent) : undefined;
  const fallback = activity?.fallback && nativeSourceIdentity(activity.fallback);
  const admitsDirectiveDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean =>
    nativeSourceIdentity(left) !== fallback && nativeSourceIdentity(right) !== fallback &&
    (!measured || measured.admits(left)) &&
    (!activity || left.span.start !== 0 || left.span.end < activity.end || !!activity.binding(left));
  return {
    memberEnds: product?.memberEnds,
    completeProduct: product?.completeProduct,
    // An unmarked directive series can certify independent links
    // only. Let an overt recipient rank compete separately if this
    // narrower ownership fails.
    deferRank: unmarked && !requireDelimited && context.clinicalCache.explicitConjunction,
    admitsDaughters: activity || measured ? Object.assign(admitsDirectiveDaughters, { native: admitsDirectiveDaughters }) : undefined,

    admits(start: number, end: number): boolean {
      if (transfer) {
        const { cut, recipient } = transfer;
        if (start < cut && end > cut) return !start && end === limit;
        if (start < recipient.start && end > recipient.start) return !start && end === cut;
        if (start === cut) return end === limit;
      }
      if (product?.local(start, end)) return false;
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
      if (transfer) {
        const u = root.synsem.cont.utterance;
        if (!u || u.members.length < 2) return false;
        const local = u.members[u.members.length - 2].synsem, last = u.members[u.members.length - 1].synsem;
        const dose = local.head.dose?.actionBinding, own = last.head.dose?.actionBinding;
        const receiver = local.valence.site?.actionOwner;
        if (!dose?.preparation || !dose.administration || !receiver || !own ||
            selectedActionOrigin(dose.frame) !== transfer.source.origin ||
            selectedActionOrigin(dose.administration) !== transfer.recipient.origin ||
            selectedActionOrigin(receiver) !== transfer.recipient.origin ||
            selectedActionOrigin(own.frame) !== transfer.tail.origin ||
            own.argument !== transfer.tail.origin.args[0] || last.valence.site) return false;
      }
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
function reexpressedDirective(bare: HpsgSign, starts: Daughters,
  observe?: HpsgMotherAcceptance["observeLive"]): boolean {
  const { start, end } = bare.span;
  const s = bare.synsem, action = s.valence.instructionActions![0];
  observe?.(() => starts[start], starts, String(start));
  const row = starts[start];
  for (const entry of row ?? []) {
    observe?.(() => entry.sign, entry, "sign");
    const sign = entry.sign;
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
  if (row) observe?.(() => row.length, row, "length");
  return false;
}

function emptyCalendarMarker(row: NonNullable<Daughters[number]>, end: number) {
  return row.find(({ sign }) => sign?.type === "connector-sign" && sign.span.end === end &&
    !sign.warnings?.length && !Object.keys(sign.synsem.head).length && !Object.keys(sign.synsem.valence).length &&
    !Object.keys(sign.synsem.cont).length && !Object.keys(sign.synsem.nonlocal ?? {}).length)?.sign;
}

/** A governor and its selected Time nominal form one local argument.
 * Leave coordination, competing outer scopes and all attachments between
 * complete arguments to the productions. A separate calendar governor can
 * license the weekday after the final selected Time. */
function selectedTimeIntervals(context: HpsgClauseContext, starts: Daughters,
  member: { start: number; end: number; origin: AdviceFrame }, lo: Int32Array, hi: Int32Array,
  markers: Map<HpsgSign, HpsgSign>, calendarEnds: Map<HpsgSign, number>): HpsgSign[] | undefined {
  const { tokens } = context, { start, end, origin } = member;
  let lastTime = 0, firstTime = Infinity, amountEnd = 0;
  let selected: Map<number, number> | undefined;
  for (const arg of origin.args) {
    if (!arg.span) return;
    if (arg.role === AdviceArgumentRole.Time) {
      selected ??= new Map();
      selected.set(arg.span.end, Math.max(selected.get(arg.span.end) ?? -1, arg.span.start));
      firstTime = Math.min(firstTime, arg.span.start);
      lastTime = Math.max(lastTime, arg.span.end);
    } else if (arg.role === AdviceArgumentRole.Amount && arg.quantity && !amountEnd) {
      amountEnd = arg.span.end;
    } else if (arg.role === AdviceArgumentRole.Object) {
      const span = arg.span;
      if (!starts[start + 1]?.some(({ sign }) => sign?.type === "route-sign" &&
          sign.synsem.head.route?.sourceRange?.start === span.start &&
          sign.synsem.head.route.sourceRange.end === span.end)) return;
    } else if (arg.role !== AdviceArgumentRole.Site) return;
  }
  // Interleaved Amounts may open independent positions at the
  // same Method. Keep both attachments until each has a receiver.
  if (!selected || amountEnd > firstTime) return;
  let bound: HpsgSign[] | undefined, through = start;
  for (let i = start; i < end; i++) {
    const row = starts[i];
    if (!row) continue;
    const previous = through;
    let governor = false, point: HpsgSign | undefined, competing = false;
    for (const { sign } of row) {
      if (!sign) continue;
      if (i === start && sign.type === "instruction-sign" && sign.span.end === end &&
          sign.synsem.valence.instructionActions?.length === 1 &&
          sign.synsem.valence.instructionActions[0] === origin && !sign.synsem.head.schedule &&
          !sign.synsem.valence.temporal && !sign.warnings?.length) continue;
      through = Math.max(through, sign.span.end);
      if (i === start || previous > i) continue;
      const { head, valence, cont } = sign.synsem;
      if (cont.eventSyntax?.kind === "head" && sign.span.end === i + 1) governor = true;
      const t = valence.temporal;
      if (sign.span.end > i + 1 && head.schedule && (t?.eventAnchors?.length === 1 || t?.clocks?.length === 1) &&
          (selected.get(tokens[sign.span.end - 1].sourceEnd) ?? -1) >= tokens[i + 1].sourceStart) {
        if (point) competing = true;
        point = sign;
      }
    }
    if (!governor || competing || i + 1 >= end) continue;
    const calendar = row.some(({ sign }) => sign?.type === "event-head-sign" && sign.span.end === i + 1 &&
      isCalendarGovernor(sign.synsem.cont.eventSyntax));
    if (!point) {
      // Some actions select the day separately, others select a
      // single Event with a governed calendar complement. Neither
      // licenses a partial attachment inside that final weekday.
      const day = starts[i + 1];
      const nominal = day?.length === 1 ? day[0].sign : undefined;
      // A single Time can cover the entire list and its Event.
      // A sequence of Time arguments instead selects each Day.
      // In both cases only the complete list can take a governor.
      if (calendar && nominal && nominal.span.end < end && through <= i + 1 &&
          lastTime === tokens[end - 1].sourceEnd) {
        const days = governedWeekdays(starts, i, end);
        const event = days && days.last + 1 === end && selected.get(lastTime) === tokens[i + 1].sourceStart;
        if (days?.firstDay === i + 1 && (event || days.last === end)) {
          const points: HpsgSign[] = [];
          let local = true;
          for (let k = days.firstDay; k < end; k++) for (const { sign } of starts[k] ?? []) {
            if (!sign || sign.span.end !== k + 1 || sign.warnings?.length) local = false;
            else if (k === days.last) {
              if (sign.type === "schedule-sign" && sign.synsem.valence.temporal?.eventAnchors?.length === 1)
                points.push(sign);
              else if (sign.type !== "event-nominal-sign") local = false;
            } else if (sign.type === "schedule-sign" &&
                (event || selected.get(tokens[k].sourceEnd) === tokens[k].sourceStart)) points.push(sign);
            else if (sign.type !== "event-coordinator-sign" &&
                !(sign.type === "connector-sign" && sign.synsem.cont.coordinationMarker?.coordination === "conjunction"))
              local = false;
          }
          if (local && points[points.length - 1]?.span.end === end) {
            const single = days.last === nominal.span.end;
            lo.fill(single ? i : days.firstDay, i + 1, end);
            hi.fill(end, i + 1, end);
            for (let k = days.firstDay + 1; k < end; k++) hi[k] = k + 1;
            // The governor extends the first constraint across the
            // list, but its lexical Day retains the original range.
            if (!single) calendarEnds.set(points[0], tokens[days.last - 1].sourceEnd);
            // A selected Site cannot receive this Time on its own.
            // Only the whole Action selects the governed argument.
            hi.fill(i, start + 1, i);
            const empty = emptyCalendarMarker(row, i + 1);
            if (empty) markers.set(points[0], empty);
            for (const point of points) (bound ??= []).push(point);
            break;
          }
        }
      }
      if (nominal?.type === "schedule-sign" && nominal.synsem.head.schedule?.dayOfWeek?.length === 1 &&
          nominal.synsem.valence.temporal?.constraints?.length === 1 &&
          (tokens[i].sourceStart >= lastTime || nominal.span.end === end &&
            lastTime === tokens[end - 1].sourceEnd && (calendar || selected.get(lastTime)! >= tokens[i].sourceStart)))
        point = nominal;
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
    if (calendar && point.type === "schedule-sign" && point.span.start === i + 1) {
      const marker = emptyCalendarMarker(row, i + 1);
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
function retainsSelectedTime(s: HpsgSynsem, point: HpsgSign, marker?: HpsgSign, calendarEnd?: number): boolean {
  const source = point.synsem.valence.temporal!, selected = s.valence.temporal;
  if (!selected) return false;
  const event = source.eventAnchors?.[0], clock = source.clocks?.[0], day = source.constraints?.[0];
  if (event) return !!selected.eventAnchors?.some(a => a.event === event.event &&
    a.sourceRange.start === event.sourceRange.start && a.sourceRange.end === event.sourceRange.end);
  if (clock) return !!selected.clocks?.some(c => c.sourceRange.start === clock.sourceRange.start &&
    c.sourceRange.end === clock.sourceRange.end && c.values.length === clock.values.length &&
    c.values.every((value, i) => value === clock.values[i]));
  return !!day && !!selected.constraints?.some(c => c.sourceRange.end === (calendarEnd ?? day.sourceRange.end) &&
    (!marker || c.sourceRange.start === marker.tokens[0].sourceStart) &&
    c.value.dayOfWeek?.[0] === day.value.dayOfWeek?.[0] &&
    c.value.sourceRanges?.some(r => r.start === day.sourceRange.start && r.end === day.sourceRange.end));
}

export function selectedEventInterval(starts: Daughters, origin: AdviceFrame, start: number,
  first: number, at: number, end: number): boolean {
  // A competing lexical daughter crossing either boundary still needs
  // its own projection. Do not separate it from the original directive.
  for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
    if (!sign) continue;
    if (i < first && sign.span.end > first) {
      // An incomplete prefix of this same directive can overlap the
      // selected temporal governor. Its only argument still requires
      // the coordinated Event, whose full source must survive at root.
      const { head, valence } = sign.synsem;
      if (i !== start || sign.type !== "instruction-sign" || sign.span.end >= at ||
          valence.instructionActions?.length !== 1 || valence.instructionActions[0] !== origin ||
          valence.instructionDirectives?.length !== 1 || valence.instructionDirectives[0].frame !== origin ||
          head.dose || head.method || head.schedule || head.route || valence.site || valence.prn ||
          origin.args.some(arg => arg.role !== AdviceArgumentRole.Time) || sign.warnings?.length) return false;
    } else if (sign.span.end > end) return false;
    if (i >= first && (sign.synsem.head.dose || sign.synsem.head.method || sign.synsem.head.route ||
        sign.synsem.valence.site || sign.synsem.valence.prn || sign.synsem.valence.instructionActions?.length)) return false;
  }
  return true;
}

/** A selected coordination can appear as one spanning Time or as two
 * local Time arguments. The ordinary Event production must select the
 * same daughters, marker semantics and owner in the final reading. */
export function selectedEventCoordination(context: HpsgClauseContext, starts: Daughters,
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
  if (!selectedEventInterval(starts, origin, start, a.start, at, b.end)) return;
  return {
    start: a.start, end: b.end, junction: at,
    owns: (s: HpsgSynsem, action?: AdviceFrame) => s.cont.eventSelections?.some(event =>
      (!action || event.owner === action) && event.kind === "coordination" && event.coordination === kind &&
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
  start: number, end: number, origin: AdviceFrame, prepared: boolean, limit: number, trailingDay = false) {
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
    trailingDay, preparedTimes: prepared ? origin.args.filter(arg => arg.role === AdviceArgumentRole.Time && arg.span)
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
function inertNominal(sign: HpsgSign) {
  const syntax = sign.synsem.cont.eventSyntax;
  return sign.type === "event-nominal-sign" && syntax?.kind === "nominal" &&
    syntax.nominal.kind === "opaque" && !syntax.nominal.specificity &&
    !syntax.nominal.argument && !syntax.nominal.action && !syntax.nominal.actionSynsem;
}

function independentCadence(context: HpsgClauseContext, starts: Daughters, from: number, limit: number,
  terminalSite = false) {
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
    if ((i > from || terminalSite && sign.span.end < point.span.end) && inertNominal(sign)) continue;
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

/** A measured conjunction can discharge several Amounts under one
 * directive. Each headless position must have its own signed Amount,
 * the same selected Method and the actual intervening conjunction.
 * No action, site or time can cross the origin's right boundary. */
function measuredConjunct(course: NonNullable<HpsgSynsem["cont"]["utterance"]>, i: number, origin: AdviceFrame): boolean {
  const prior = course.members[i - 1], item = course.members[i], link = course.links[i - 1];
  if (!prior || !item || link?.kind !== "coordination" || link.from !== i - 1 || link.to !== i ||
      link.phaseBoundary || link.condition || link.implicit || link.recipientDomain || prior.choice || item.choice ||
      prior.phase !== item.phase || item.authored === false || prior.authored === false || prior.sourceRange.end > link.sourceRange.start ||
      item.sourceRange.start < link.sourceRange.end || item.sourceRange.end > origin.span.end) return false;
  const { head, valence } = item.synsem;
  return !!head.method && head.method === prior.synsem.head.method && selectedActionOwnsMethod(origin, head.method) &&
    !!prior.synsem.head.dose && !!head.dose?.unit && !head.dose.defaulted && !head.dose.actionBinding && !head.dose.unresolvedAmount &&
    !valence.instructionActions?.length && !valence.instructionCondition && !valence.prn &&
    !!valence.temporal?.doseRanges?.some(range => item.sourceRange.start <= range.start && range.end <= item.sourceRange.end);
}

/** A finite directive can already select the complete source of its
 * arguments while its lexical daughters still expose shorter derivations.
 * Keep every internal analysis and every ordering of complete projections.
 * In particular the recipient of a preparation and the scope of an adjunct
 * are still resolved by the native cross-head productions. */
export function selectedDirectiveDomains(context: HpsgClauseContext, starts: Daughters, limit = context.limit,
  localProcedure: boolean | "guarded-preparation" = false, calendarComplement = false,
  linkRule?: HpsgPhraseRule<HpsgClauseContext>) {
  const guardedPreparation = localProcedure === "guarded-preparation";
  const { tokens } = context, prefix = limit < context.limit;
  const selected: { start: number; end: number; origin: AdviceFrame; timed?: HpsgSign[];
    link?: HpsgSign; choice?: ReturnType<typeof selectedEventCoordination>; conjunction?: HpsgSign;
    cadence?: HpsgSign; indication?: HpsgSign;
    following?: HpsgInstructionFeature[]; through?: number }[] = [];
  let conjunction: HpsgSign | undefined;
  let terminal = false, explicit = false;
  let leading = 0;
  let calendar: ReturnType<typeof directivePositions>;
  for (let start = 0; start < limit;) {
    const origin = directiveOrigin(starts[start], tokens[start].sourceStart, true, undefined, explicit, !!localProcedure);
    if (!origin) return;
    let end = start + 1;
    while (end < limit && tokens[end - 1].sourceEnd < origin.span.end) end++;
    if (tokens[end - 1].sourceEnd !== origin.span.end) return;
    let choice: ReturnType<typeof selectedEventCoordination>;
    if (selected.length) {
      const previous = selected[selected.length - 1];
      // A preceding unmeasured procedure can close independently.
      // Its implicit link cannot distribute it with the preparation
      // that supplies the next Method's Amount.
      const first = selected[0];
      const separate = !prefix && first.link?.span.end === previous.start &&
        first.link.synsem.cont.instructionRelationMarkers?.[0].implicit &&
        first.origin.args.length === 1 && first.origin.args[0].role === AdviceArgumentRole.Site &&
        (conjunction || previous.link?.span.end === start) && measuredPreparation(starts[previous.start], previous.origin);
      calendar = directivePositions(context, starts, start, end, origin,
        !!separate || !!conjunction && (!prefix || calendarComplement), calendarComplement ? limit : context.limit, !!separate);
      if (separate && calendar && !calendar.alternative && !calendar.extension) leading = previous.start;
    }
    const recipient = guardedPreparation && origin.args.length === 1 &&
      origin.args[0].role === AdviceArgumentRole.Site && origin.args[0].span?.end === origin.span.end;
    let opaqueEnd = 0;
    for (let i = start; i < end; i++) for (const { sign } of starts[i] ?? []) {
      if (!sign) continue;
      const { cont, valence, nonlocal } = sign.synsem;
      if (cont.guard || valence.instructionCondition || valence.instructionReferences?.length ||
          nonlocal?.scopeRequirements?.length) return;
      // A measured target is an outstanding dependency on another
      // administration, even when its Action already spans a local Time.
      // It does not certify an independently closed directive.
      if (valence.instructionWithholding?.some(w => w.target.dose && !w.adviceOnly &&
          !w.requiresNegation && !w.calendarAdviceOnly && selectedActionOrigin(w.frame) === origin)) return;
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
      if (sign.span.end > end) {
        // A bare, ungoverned event nominal can straddle the boundary of
        // a selected Site and its frequency lead. Neither is a free
        // argument if the actual Method and the complete cadence survive.
        if (!recipient || i <= start || !inertNominal(sign)) return;
        opaqueEnd = Math.max(opaqueEnd, sign.span.end);
        continue;
      }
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
      const recurrence = independentCadence(context, starts, end, limit, recipient);
      if (recurrence) {
        cadence = recurrence.point;
        end = recurrence.through;
        if (prefix && end !== cadence.span.end) {
          indication = starts[cadence.span.end]?.find(d => d.sign?.span.end === end && completeIndication(d.sign))?.sign;
          if (!indication) return;
        }
      }
    }
    if (opaqueEnd && (!cadence || opaqueEnd >= cadence.span.end)) return;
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
  const calendarEnds = new Map<HpsgSign, number>();
  let terminalReceiver: number | undefined;
  let events: Map<number, NonNullable<typeof selected[number]["choice"]>> | undefined;
  for (const member of selected) {
    const { start, end } = member;
    // Once the selected Method has taken its local Site, either the
    // recipient or the complete measured head may take each following
    // adjunct. Both derivations retain the same explicit action edge.
    let required = end;
    if ((member.conjunction || leading) && calendar && (!prefix || calendarComplement) &&
        member === selected[selected.length - 1]) {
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
    member.timed = selectedTimeIntervals(context, starts, member, lo, hi, markers, calendarEnds);
    const event = member.choice;
    if (event) {
      // The actual Method and its arguments project up to the Time,
      // and both Event daughters project up to their coordination.
      hi.fill(event.start, start + 1, event.start);
      lo.fill(event.start, event.start + 1, event.end);
      hi.fill(event.end, event.start + 1, event.end);
      (events ??= new Map()).set(event.start, event);
    }
  }
  // The amount of an earlier preparation can reach a position only
  // through the complete prefix. A measured final directive can instead
  // distribute its own argument before it joins preceding procedures.
  // A selected conjunct can keep unresolved local valence on the actual
  // recipient after the preparation has supplied its measured Amount.
  let prepared = false;
  let measuredLinks: Map<number, { donor: AdviceFrame; recipient: typeof selected[number] }> | undefined;
  for (let i = 1; i < selected.length; i++) {
    const donor = selected[i - 1], recipient = selected[i];
    if ((recipient.conjunction || calendar && !prepared) && measuredPreparation(starts[donor.start], donor.origin)) {
      if (calendar) prepared = true;
      if (recipient.conjunction) (measuredLinks ??= new Map()).set(donor.start, { donor: donor.origin, recipient });
    }
  }
  function pendingTransfer(start: number, end: number) {
    if (!measuredLinks || start >= lo[end] || end > hi[start]) return;
    const link = measuredLinks.get(start);
    return link && end > link.recipient.start && end <= link.recipient.end ? link : undefined;
  }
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
          v.prn || cont.utterance || cont.clinicalAdjunct || cont.coordinationMarker || cont.instructionRelationMarkers) continue;
      // A lexical preparation with a measured Amount is a donor to its
      // selected recipient. Reexpression of its anatomical Destination
      // proves only the Site alias, not an equivalent producing Amount.
      // Keep this source in its original preparation-use operation.
      if (head.dose && (measuredLinks?.has(start) || head.dose.actionBinding?.frame !== origin ||
          head.dose.actionBinding.preparation !== "amount" ||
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
  let pending = deferred ?? inactive;
  const admission: { local: Int32Array | undefined } = { local: undefined };
  if (groups.length > 1 && groups[groups.length - 1].end === limit) {
    admission.local = new Int32Array(limit + 1);
    for (const g of groups) admission.local.fill(g.end, g.start, g.end);
  }
  // A withholding directive selects the coordinated events of the
  // receiving Method. With one measured preparation and no other timed
  // head, complete its local arguments and the transfer before exposing
  // those events to the directive. Both event positions remain live.
  const last = selected[selected.length - 1], receiver = selected[selected.length - 2];
  // The selected withholding nominal can take its own leading delimiter
  // before the governed weekday closes the same Action. Keep every
  // interior span and every other incoming edge fenced.
  const incoming = receiver.link?.span;
  if (last.origin.predicate.semanticClass === "withhold-administration" &&
      incoming?.end === last.start && incoming.start === receiver.end) {
    for (const { sign } of starts[last.start] ?? []) {
      if (!sign || sign.span.end >= last.end || !selectsHoldCalendar(sign) ||
          selectedActionOrigin(sign.synsem.valence.instructionActions![0]) !== last.origin) continue;
      if (lo[sign.span.end] === last.start) lo[sign.span.end] = incoming.start;
    }
  }
  function heldTransfer() {
    if (prefix || calendar || last.origin.predicate.semanticClass !== "withhold-administration" ||
        !receiver.choice || !receiver.origin.args.some(a => a.role === AdviceArgumentRole.Site) ||
        receiver.origin.args.some(a => a.role === AdviceArgumentRole.Amount)) return;
    let transfer: typeof receiver | undefined;
    for (const member of selected) {
      if (member === receiver) break;
      if (member.choice || member.cadence || member.timed || member.indication) return;
      if (measuredPreparation(starts[member.start], member.origin)) {
        if (transfer) return;
        transfer = member;
      } else if (member.origin.args.some(a => a.role === AdviceArgumentRole.Amount)) return;
    }
    return transfer;
  }
  const transfer = heldTransfer();
  const paired = transfer && receiver.choice;
  const days = paired && governedWeekdays(starts, paired.end, receiver.end);
  const calendarTail = days?.last === receiver.end && days.firstDay === paired!.end + 1 &&
    starts[days.firstDay]?.[0].sign?.span.end;

  const first = selected[0];
  // The preparation transfers only as a whole. Finish each Time
  // and its own Day before projecting the resulting position across
  // the coordination. Preserve the original order of link daughters.
  // An explicit course bound on the receiving Action ranges over
  // its complete weekday choice. A partial alternative cannot claim
  // that duration or draw the preparation away from the first Time.
  const duration = calendar?.duration;
  const bounded = !!(prepared && !leading && !prefix && calendar && duration && !calendar.shared &&
    calendar.alternative && !calendar.mixed && measuredPreparation(starts[receiver.start], receiver.origin) &&
    last.origin.args.every(a => a.role === AdviceArgumentRole.Time || a.role === AdviceArgumentRole.Duration) &&
    last.origin.args.some(a => a.role === AdviceArgumentRole.Duration &&
      a.span?.start === tokens[duration.span.start].sourceStart && a.span.end === tokens[duration.span.end - 1].sourceEnd));
  const projected = leading || bounded ? new Uint8Array(limit + 1) : undefined;
  if (projected && calendar) {
    hi.fill(receiver.end, receiver.start + 1, receiver.end);
    hi.fill(last.start, receiver.end, last.start);
    for (let i = 0; i < calendar.members.length; i++) {
      const m = calendar.members[i];
      projected[m.end] = 1;
      if (m.time.span.end < m.daySign.span.start) {
        const governor = m.time.span.end;
        hi.fill(governor, m.time.span.start + 1, governor);
        for (const { sign } of starts[governor] ?? []) {
          if (sign?.type !== "connector-sign" || sign.span.end !== m.daySign.span.start || sign.warnings?.length) continue;
          const { head, valence, cont, nonlocal } = sign.synsem;
          if (!Object.keys(head).length && !Object.keys(valence).length && !Object.keys(cont).length &&
              !Object.keys(nonlocal ?? {}).length) (pending ??= new Set()).add(sign);
        }
      }
      if (m.link) lo.fill(m.link.span.end, m.link.span.end + 1, calendar.members[i + 1].end);
    }
  }
  // A distributed Action may occur in every row. Resolve its Time
  // arguments against the ordered calendar once, before examining
  // individual administrations. Only independent arguments
  // still require a witness on each copy of that Action.
  const independentArgs = calendar && last.origin.args.filter(arg => {
    const span = arg.span;
    if (arg.role !== AdviceArgumentRole.Time || !span) return true;
    let lo = 0, hi = calendar.members.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1, slot = calendar.members[mid];
      if (Math.max(slot.timeRange.end, slot.dayRange.end) < span.end) lo = mid + 1;
      else hi = mid;
    }
    const m = calendar.members[lo];
    if (!m) return true;
    const { timeRange: time, dayRange: day } = m;
    return !(span.start >= time.start && span.end <= time.end ||
      span.start >= day.start && span.end <= day.end ||
      span.start === day.start && span.end === time.end ||
      leading && span.start >= time.start && span.start < time.end && time.end === day.start && span.end === day.end);
  });
  function admits(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    if (transfer) {
      // Each selected Event already has a lexical complement. Its
      // coordinator takes the second full complement, then the first.
      if (paired && start >= paired.start && start < paired.end && end <= paired.end)
        return end === paired.end && (start === paired.start || start === paired.junction);
      if (calendarTail && paired && start >= paired.start && end > paired.end && end <= receiver.end) {
        // Grow the ordered Days at the governed boundary. The next
        // marker belongs to its own Day, never to a partial prefix.
        if (start === paired.start) {
          // A second signed Day can also follow the first directly.
          if (end < calendarTail) return false;
          if (end < receiver.end) {
            if (!context.hasLiveSign) throw new TypeError("Missing original live span inventory query");
            if (!context.hasLiveSign(starts, end, calendarBoundaryWitness, observe)) return false;
          }
        } else if (start === paired.end && end > calendarTail) return false;
      }
      // Only the completed recipient projects its coordinated Time
      // and calendar onto the measured preparation. The withholding
      // directive selects those positions with its own Day attached.
      if (start && (start <= transfer.start && end > transfer.end ||
          start < receiver.end && end > receiver.end || end > last.end)) return false;
      // A transferred amount meets a single complete recipient.
      // Intervening untimed procedures retain their own links on
      // the recipient side of that boundary.
      if (start < transfer.end && end > transfer.end && end < receiver.end ||
          start > transfer.end && start < receiver.start && end > receiver.start ||
          start < receiver.start && end > receiver.start && end < receiver.end ||
          start < receiver.choice!.start && end > receiver.choice!.start && end < receiver.end ||
          start <= receiver.end && end > last.start && end < last.end) return false;
    }
    observe?.(() => admission.local, admission, "local");
    if (admission.local && end > admission.local[start]) return false;
    if (projected && calendar) {
      const initial = calendar.members[0];
      if (start < leading && end > leading)
        return (!start || start === first.end) && (end === limit || terminal && end === limit - 1);
      if (start === leading) return end <= receiver.end || end === last.start ||
        end === initial.time.span.start || !!projected[end] || end === limit ||
        bounded && (end === initial.time.span.end || end === duration?.span.end);
      if (start === last.start) return end <= initial.time.span.start || bounded && end === initial.end;
      if (start === receiver.end) return end === last.start || bounded && end === initial.time.span.start;
      if (bounded && start >= calendar.extension) return end <= duration!.span.end;
      if (bounded && start >= initial.end && end > calendar.extension) return false;
      if (start >= initial.end && end === limit && terminal) return false;
    }
    if (prepared && start > leading && calendar && start < calendar.members[0].end && end > calendar.members[0].end)
      return false;
    return start >= lo[end] && end <= hi[start] || !!pendingTransfer(start, end);
  }
  const admitsSelectedDaughters = (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean => {
    const leftLiteral = "synsem" in left ? left : left.nativeSign ?? left.sign;
    const rightLiteral = "synsem" in right ? right : right.nativeSign ?? right.sign;
    const meaning = nativeSourceMeaning(right);
    const semantic = "producing" in meaning ? undefined : meaning;
    const transferAt = pendingTransfer(left.span.start, right.span.end);
    if (transferAt) {
      const prior = nativeSourceMeaning(left);
      if (!("valence" in prior) || !prior.head.dose?.actionBinding?.preparation) return false;
      const binding = prior.head.dose.actionBinding;
      if (selectedActionOrigin(binding.frame) !== transferAt.donor) return false;
      const recipient = transferAt.recipient.origin;
      if (binding.administration) {
        if (selectedActionOrigin(binding.administration) !== recipient) return false;
      } else if (right.span.start !== transferAt.recipient.start || !semantic?.head.method ||
          !selectedActionOwnsMethod(recipient, semantic.head.method)) return false;
    }
    const rightEvents = "valence" in meaning ? meaning.cont.eventSelections?.length :
      ("procedure" in meaning ? meaning.procedure.events : meaning.events)?.length;
    // selectedEventCoordination.owns requires a two-daughter Schedule
    // Event. A constructed source retains only one-daughter instruction
    // Events, so it cannot supply that predicate's positive witness.
    if (leading && calendar && left.span.start < leading && right.span.start === leading) {
      const u = semantic?.cont.utterance;
      if (!u || u.pending || u.members.length !== calendar.members.length) return false;
    }
    if (pending && (leftLiteral && pending.has(leftLiteral) || rightLiteral && pending.has(rightLiteral))) return false;
    // A complete Event must project the same signed coordination
    // before its governor selects it. Two independent schedule
    // complements cannot acquire an internal connector from outside.
    const event = events?.get(right.span.start);
    return !event || right.span.end < event.end || !transfer && !rightEvents ||
      !!semantic && !!event.owns(semantic);
  };
  return {
    preparedCalendar: prepared && calendar && deferred && !leading && !prefix &&
      (!calendar.extension || !!calendar.indication && !calendar.duration) &&
      !calendar.shared && !selected.some(m => m.conjunction || m.choice || m.cadence || m.indication || m.following)
      ? { calendar, selected } : undefined,
    guardedPreparation: guardedPreparation && prefix && !terminal && !calendar &&
      last.cadence?.span.end === limit && last.origin.args.length === 1 &&
      last.origin.args[0].role === AdviceArgumentRole.Site && measuredPreparation(starts[0], first.origin) &&
      receiver.link?.span.end === last.start && starts[last.start]?.some(({ sign }) =>
        sign?.synsem.head.method?.applicationVerb && selectedActionOwnsMethod(last.origin, sign.synsem.head.method)) &&
      selected.every(m => !m.choice && !m.conjunction && !m.following && !m.indication && !m.timed &&
        !m.origin.modality && !m.origin.polarity && (m === last || !m.cadence && m.link &&
        !m.link.synsem.cont.coordinationMarker && (m === first ||
          m.origin.args.length && m.origin.args.every(a => a.role === AdviceArgumentRole.Substance ||
            a.role === AdviceArgumentRole.Material))))
      ? { origin: first.origin, selected } : undefined,
    selected, final: selected[selected.length - 1], prior: selected[selected.length - 2],
    before: selected[selected.length - 3]?.end,
    completeProduct: admission.local && linkRule ? (inventory: Daughters, unique: (choices: HpsgSign[]) => HpsgSign | undefined) => {
      const previous = admission.local;
      admission.local = undefined;
      // Publish the original scope field before any nested selection.
      context.writeLiveProperty?.(admission, "local", previous, undefined);
      const combineLink = orderedRightOperands(linkRule, context, "ordinal").combine;
      return completeClosedNativeProduct(groups, inventory, (sign, group) => {
        const s = sign.synsem, actions = s.valence.instructionActions;
        return !s.nonlocal?.scopeRequirements?.length && !s.cont.utterance && actions?.length === 2 &&
          selectedActionOrigin(actions[0]) === selected[group.index - 1].origin &&
          selectedActionOrigin(actions[1]) === selected[group.index].origin && bound(s, group.index, actions[1]);
      }, unique, (a, b) => combineLink(a, b));
    } : undefined,
    admits,
    admitsDaughters: leading || pending || events || measuredLinks ? Object.assign(admitsSelectedDaughters, { native: admitsSelectedDaughters }) : undefined,

    deferred: pending,
    // The final calendar position may take the terminal delimiter
    // either before or after the recipient shares its arguments.
    admitsStaged(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
      // The actual final directive can close its own registered delimiter
      // before an exterior Action joins it. Interior prefixes remain fenced.
      const localTerminal = (start === last.start ||
        incoming?.start === start && incoming.end === last.start) &&
        last.link?.span.start === last.end && last.link.span.end === end && end === limit;
      return admits(start, end, observe) && (!terminal || end < limit || start === 0 || localTerminal ||
        terminalReceiver !== undefined && !!calendar && start >= calendar.members[calendar.members.length - 2].end);
    },
    unrestricted(start: number, end: number): boolean {
      return (!leading || admits(start, end)) && end <= unrestrictedEnd[start];
    },
    owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"],
      count?: number, postposed?: AdviceFrame, witnesses = starts): boolean {
      if (deferred) for (const bare of deferred)
        if (bare.type === "instruction-sign" && !reexpressedDirective(bare, witnesses, observe)) return false;
      // A distributed calendar can repeat a predicate across members.
      // Each occurrence must retain its own selected origin and source.
      let cursor = 0;
      const members = root.synsem.cont.utterance?.members;
      const from = leading ? 1 : 0;
      if (leading) {
        const join = root.synsem.cont.utterance?.links[0], left = members?.[0];
        const action = left?.synsem.valence.instructionActions?.[0];
        if (join?.kind !== "independent" || !join.implicit || !join.phaseBoundary || join.condition ||
            join.from !== 0 || join.to !== 1 || join.sourceRange.start !== tokens[first.end].sourceStart ||
            join.sourceRange.end !== tokens[leading - 1].sourceEnd || !action || selectedActionOrigin(action) !== first.origin ||
            left?.synsem.head.dose || left?.synsem.head.schedule || left?.choice || left?.allowance) return false;
      }
      if (calendar) {
        if (!members?.length) return false;
        const dose = members[from]?.synsem.head.dose;
        if (!dose?.actionBinding || dose.attachmentClass === "procedure" || !calendar.owns(root, dose, true, from)) return false;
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
        if (!actions?.length) {
          if (calendar || prefix || !members || !cursor || !measuredConjunct(root.synsem.cont.utterance!, i, selected[cursor - 1].origin))
            return false;
          continue;
        }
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
          const local = calendar && j === selected.length - 1 ? calendar.members[i - from] : undefined;
          for (const arg of local && independentArgs || origin.args) {
            const span = arg.span;
            if (!span) continue;
            if (action.args.some(a => a === arg ||
                a.role === arg.role && a.span?.start === span.start && a.span.end === span.end)) continue;
            // A Route can realize a provisional Object of this
            // very Method. Its primary source may be the Method;
            // keep the additional overt Route at its own range.
            const route = s.head.route;
            if (arg.role === AdviceArgumentRole.Object && route && dischargedActionArgument(action, arg) &&
                s.head.method && selectedActionOwnsMethod(origin, s.head.method) &&
                (route.sourceRange?.start === span.start && route.sourceRange.end === span.end ||
                  route.sourceRanges?.some(r => r.start === span.start && r.end === span.end))) continue;
            // A provisional nominal spanning the coordination can
            // instead be realized by its measured daughters.
            if (arg.role !== AdviceArgumentRole.Object || calendar || prefix || !members ||
                !dischargedActionArgument(action, arg) || !measuredConjunct(root.synsem.cont.utterance!, i + 1, origin) ||
                span.start < members[i].sourceRange.start || span.end > members[i + 1].sourceRange.end ||
                span.start >= members[i].sourceRange.end || span.end <= members[i + 1].sourceRange.start) return false;
          }
          const { choice, timed: points, conjunction } = selected[j];
          if (leading && local && !conjunction) {
            const binding = s.head.dose?.actionBinding;
            const link = receiver.link?.synsem.cont.instructionRelationMarkers?.[0];
            if (!binding?.preparation || binding.administration !== action ||
                link && !s.cont.instructionRelations?.some(e => e.kind === link.kind && !!e.implicit === !!link.implicit &&
                  e.from.action === binding.frame && e.to.action === action &&
                  e.sourceRange.start === link.sourceRange.start && e.sourceRange.end === link.sourceRange.end) ||
                selectedActionOrigin(binding.frame) !== receiver.origin || !s.head.method ||
                !selectedActionOwnsMethod(action, s.head.method)) return false;
          }
          if (conjunction && !bound(s, j, action)) return false;
          if (choice && !choice.owns(s, action)) return false;
          if (local && (s.head.dose?.actionBinding?.argument !== members?.[from].synsem.head.dose?.actionBinding?.argument ||
              !s.head.schedule?.sourceRanges?.some(r =>
                r.start === local.timeRange.start && r.end === local.timeRange.end) ||
              !s.head.schedule.sourceRanges.some(r => r.start === local.dayRange.start && r.end === local.dayRange.end)))
            return false;
          if (points && !(local && i > from)) for (const point of points)
            if (!retainsSelectedTime(s, point, markers.get(point), calendarEnds.get(point))) return false;
          prior = j;
          if (j === cursor) cursor++;
        }
        if (calendar && prior !== (i < from ? 0 : selected.length - 1)) return false;
      }
      return cursor === selected.length;
    }
  };
}

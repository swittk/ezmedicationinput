import { selectedActionOrigin } from "../action-origin";
import { containingRanges } from "./source-ranges";
import { nativeSourceIdentity, nativeSourceMeaning } from "./source-history";
import type { NativeUnificationSource } from "./unification";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceFrame, type TextRange } from "../types";
import { orderedIntervals } from "./closed-native-product";
import type { EventOffsetQuantity } from "./event-lexicon";
import type { HpsgClauseContext } from "./rule-context";
import type { HpsgUtterance, HpsgUtteranceAdjunct } from "./utterance-model";
import type { HpsgScheduleFeature, HpsgSign, HpsgSynsem } from "./signature";
import { atClauseEnd, type ClinicalMemberInput, ownsAccompaniment, realizesClinicalAmount, realizesClinicalDaughter } from "./clinical-daughter-domains";

import { selectedActionOccurrences, selectedActionOwnsMethod, sourceEventMatches, sourceHasActionOrigin } from "./action-binding";
import { type HpsgEventNominal, type HpsgEventSelection, isCalendarGovernor, selectedEventNominalOrigin, eventMeasureArgument } from "./event-constituents";
import { equalEventComplement } from "./native-relation-admission";

export type ActivityPair = { right: AdviceFrame; event: TextRange; marker: TextRange };

type ActualMeaning = HpsgSynsem | NativeUnificationSource;
type ActualSource = HpsgSign | NativeUnificationSource;

/** A materialized source and its actual Sign name the same original witness. */
function sameSource(value: ActualSource, sign: HpsgSign | undefined): boolean {
  return !!sign && nativeSourceIdentity(value) === nativeSourceIdentity(sign);
}

// The Event of a coordinated administration may remain on the compound
// instead of selecting the terminal Action alone. Require its actual
// Site, overt conjunct and Event source on that same signed member.
export function conjunctEvent(s: ActualMeaning, owner: AdviceFrame, start: number, end: number,
  pair?: ActivityPair, alternative?: { right: AdviceFrame; marker: TextRange }): boolean {
  if ("producing" in s) {
    if (s.nativeSign) return conjunctEvent(s.nativeSign.synsem, owner, start, end, pair, alternative);
    if ("semantic" in s) return conjunctEvent(s.semantic, owner, start, end, pair, alternative);
    // The independent Action source and its marked transport retain the V9
    // certificate: every Event has its current Action owner.
    return false;
  }
  const site = s.valence.site?.actionOwner, binding = s.head.dose?.actionBinding;
  if (!site || selectedActionOrigin(site) !== owner) return false;
  const joined = s.valence.instructionCoordinations?.some(link => {
    if (link.implicit) return false;
    if (link.coordination === "disjunction") return alternative &&
      selectedActionOrigin(link.left) === owner && selectedActionOrigin(link.right) === alternative.right &&
      link.sourceRange.start === alternative.marker.start && link.sourceRange.end === alternative.marker.end;
    return link.coordination === "conjunction" && (selectedActionOrigin(link.right) === owner ||
      !!pair && selectedActionOrigin(link.left) === owner && selectedActionOrigin(link.right) === pair.right &&
      link.sourceRange.start === pair.marker.start && link.sourceRange.end === pair.marker.end &&
      s.cont.eventSelections?.some(e => e.owner && selectedActionOrigin(e.owner) === pair.right &&
        e.source.start === pair.event.start && e.source.end === pair.event.end));
  });
  // A scheduled Event can also be local to the administration that
  // takes the prepared Amount and the selected direct object together.
  const administered = binding?.preparation && binding.administration &&
    selectedActionOrigin(binding.administration) === owner && s.head.method &&
    selectedActionOwnsMethod(owner, s.head.method);
  return !!s.cont.eventSelections?.some(event => !event.owner &&
    event.source.start === start && event.source.end === end &&
    (joined || administered && event.representation === "schedule"));
}

/** A dependency is its own parse-local key. The token extent excludes
 * the introductory marker. The group is the first signed input, not a
 * copy of its alternatives. */
export interface SignedMemberDependency {
  readonly start: number;
  readonly end: number;
  readonly owner: AdviceFrame;
  readonly mark?: HpsgSign;
  readonly preparation?: HpsgSign;
  readonly postposed?: HpsgSign;
  readonly reference?: HpsgSign;
  readonly nominals?: readonly HpsgEventNominal[];
  readonly displacement?: HpsgSign;
  readonly event?: HpsgSign;
  readonly course?: HpsgSign;
  readonly elapsed?: { owner: AdviceFrame; duration: HpsgSign };
  readonly kind: ClinicalMemberInput["link"];
  readonly group: ClinicalMemberInput;
  readonly input: ClinicalMemberInput;
}

export interface SignedArgumentSpan {
  /** Lexical Action selecting this Event inside its own source extent. */
  readonly selectedBy?: AdviceFrame;
  readonly lexical?: HpsgSign;
  readonly incoming?: HpsgSign;
  readonly closed?: boolean;
  readonly selector?: HpsgSign;
  readonly nominal?: HpsgSign;
  readonly slots?: HpsgSign["selectedScheduleDaughters"];
  readonly start: number;
  readonly end: number;
  readonly owner?: AdviceFrame;
  readonly event?: HpsgSign;
  /** The unmodified lexical Event when its verbal daughter selects an elapsed measure. */
  readonly lexicalEvent?: HpsgSign;
  /** An authored duration after the local Event, before the next distinct alternative. */
  readonly localDuration?: HpsgSign;
}

type Obligation = SignedMemberDependency | SignedArgumentSpan;

export interface SignedMemberPosition {
  readonly left?: Obligation;
  readonly right?: Obligation;
}

export interface SignedMemberFactors {
  readonly localArguments?: boolean;
  readonly scope?: { key: SignedMemberDependency; admits(start: number, end: number): boolean };
  readonly dependencies: readonly Obligation[];
  suppliedBy(operands: readonly HpsgSign[]): boolean;
  readonly lexical?: readonly (Obligation | undefined)[];
  project(sign: HpsgSign): SignedMemberPosition | undefined;
  /** The same factor and original obligations, observed on its producing source. */
  source(payload: object): SignedMemberPosition | undefined;
  conflict(left: HpsgSign, right: HpsgSign): Obligation | undefined;
  missing(root: HpsgSign): Obligation | undefined;
  unmet(root: HpsgSign, visit: (key: Obligation) => void): void;
}

type Instruction = NonNullable<HpsgSynsem["valence"]["instructions"]>[number];

// One scan can validate many independent prohibitions. Retain each
// refinement of the same lexical head as a separate potential witness.
function prohibitionWitnesses(root: HpsgSynsem, observeInstructions: boolean) {
  let retained: Set<Instruction> | undefined;
  const negative: AdviceFrame[] = [];
  function collect(s: HpsgSynsem) {
    const actions = s.valence.instructionActions;
    if (actions) for (const action of actions)
      if (action.polarity === AdvicePolarity.Negate) negative.push(action);
    if (observeInstructions) for (const instruction of s.valence.instructions ?? []) {
      if (!instruction.frames?.length) (retained ??= new Set()).add(instruction);
    }
  }
  collect(root);
  const u = root.cont.utterance;
  if (u) for (const member of u.members) collect(member.synsem);
  if (u?.adjuncts) for (const adjunct of u.adjuncts) collect(adjunct.synsem);
  return { actions: selectedActionOccurrences(negative).origins, retained };
}

// A reference requires the selected nominal on this exact Event.
// Only the root and its members can supply it, never a free adjunct.
function referencedActions(root: HpsgSynsem) {
  const starts = new Map<number, Map<number, Set<AdviceFrame>>>();
  function collect(s: HpsgSynsem) {
    const events = s.cont.eventSelections;
    if (!events) return;
    for (const event of events) for (const daughter of event.daughters) {
      const action = daughter.nominal?.action;
      if (!action) continue;
      let ends = starts.get(event.start);
      if (!ends) starts.set(event.start, ends = new Map());
      let owners = ends.get(event.end);
      if (!owners) ends.set(event.end, owners = new Set());
      owners.add(selectedActionOrigin(action));
    }
  }
  collect(root);
  const u = root.cont.utterance;
  if (u) for (const member of u.members) collect(member.synsem);
  return starts;
}

function realizes(context: HpsgClauseContext, dep: SignedMemberDependency, actual: ActualMeaning,
  timePosition?: number, positionCadence?: HpsgScheduleFeature): boolean {
  if ("producing" in actual) {
    if (actual.nativeSign) return realizes(context, dep, actual.nativeSign.synsem, timePosition);
    if ("semantic" in actual) return realizes(context, dep, actual.semantic, timePosition);
  }
  const source = "producing" in actual ? actual : undefined;
  const synsem = "producing" in actual ? undefined : actual;
  const { input, course } = dep;
  // The original D constructor retains neither PRN nor instructionAmounts,
  // and every actual Event has instruction representation. Reject these
  // same impossible obligations before observing any source row.
  if (source && (dep.postposed || dep.preparation || input.eventList?.[input.eventList.length - 1])) return false;
  if (dep.postposed) {
    const expected = dep.postposed.synsem.valence.instructionCondition?.prnReading;
    const target = synsem?.valence.prn;
    if (!expected?.sourceRange || !target?.enabled || !target.sourceRange ||
        expected.sourceRange.start !== target.sourceRange.start || expected.sourceRange.end !== target.sourceRange.end ||
        expected.lookupRequest !== target.lookupRequest) return false;
  }
  if (dep.preparation) {
    const binding = dep.preparation.synsem.head.dose!.actionBinding!;
    if (!synsem?.valence.instructionActions?.some(a => selectedActionOrigin(a) === selectedActionOrigin(binding.frame)) ||
        !synsem?.valence.instructionAmounts?.some(a => a.dose.actionBinding?.argument === binding.argument)) return false;
  }
  if (course && course.span.end > input.end &&
      !realizesClinicalDaughter(context, course.synsem, actual, dep.owner, true, false)) return false;
  const list = input.eventList, last = list?.[list.length - 1];
  if (list && last && !synsem?.cont.eventSelections?.some(e => e.start === list[0].span.start &&
      e.end === last.span.end && e.coordination === "conjunction" && e.representation === "schedule" &&
      e.owner && selectedActionOrigin(e.owner) === dep.owner && e.daughters.length * 2 === list.length + 1 &&
      e.daughters.every((child, i) => {
        const wanted = list[2 * i].synsem.cont.eventSelections![0].daughters[0];
        return child.start === wanted.start && child.end === wanted.end && child.relation === wanted.relation &&
          child.timing === wanted.timing && selectedEventNominalOrigin(child.nominal) === selectedEventNominalOrigin(wanted.nominal);
      }))) return false;
  for (const d of input.daughters) {
    if (list && last && d.span.start >= list[0].span.start && d.span.end <= last.span.end) continue;
    if (dep.elapsed && d === input.time) {
      const { owner, duration } = dep.elapsed;
      const argument = duration.synsem.valence.nominalArgument!;
      const wanted = d.synsem.cont.eventSelections![0].daughters[0];
      const accepts = (e: HpsgEventSelection) => {
        const child = e.daughters[0], nominal = child.nominal;
        const frames = nominal.actionSynsem?.valence.instructionActions;
        return e.start === d.span.start && e.end === dep.end && e.daughters.length === 1 &&
          e.owner && selectedActionOrigin(e.owner) === dep.owner && child.relation === wanted.relation &&
          nominal.kind === "activity" && nominal.start === wanted.nominal.start && nominal.end === dep.end &&
          frames?.length === 1 && selectedActionOrigin(frames[0]) === owner && frames[0].args.indexOf(argument) >= 0;
      };
      const ok = source ? sourceEventMatches(source, d.span.start, dep.end, accepts) :
        synsem?.cont.eventSelections?.some(accepts);
      if (!ok) return false;
      continue;
    }
    const schedule = d === input.time && positionCadence && synsem?.head.schedule;
    // A native position group already selected the authored total. Test
    // the original cadence against that shared receipt, not one member's
    // necessarily smaller occurrence count. Other features remain local.
    const selected = schedule && synsem ? { ...synsem, head: { ...synsem.head, schedule: {
      ...schedule, frequency: positionCadence!.frequency, timingCode: positionCadence!.timingCode
    } } } : actual;
    if (realizesClinicalDaughter(context, d.synsem, selected, input.owner, true, false,
        input.calendarList ? "dayOfWeek" : undefined, d === input.time ? timePosition : undefined)) continue;
    if (ownsAccompaniment(context, input, d, actual)) continue;
    const event = d === input.time && d.synsem.cont.eventSelections?.[0];
    if (!event || !input.owner || event.daughters.length !== 1 ||
        !conjunctEvent(actual, input.owner, event.source.start, event.source.end) ||
        !synsem?.cont.eventSelections?.some(e => !e.owner && e.start === event.start && e.end === event.end &&
          e.daughters.length === 1 && equalEventComplement(event.daughters[0], e.daughters[0]))) return false;
  }
  return true;
}

// A selective modifier splits a Clock list into one member per position.
// Require the original Time arguments in order, the same owner, and the
// remaining signed daughters (including the Calendar) in every position.
function realizesClockList(context: HpsgClauseContext, dep: SignedMemberDependency, u: HpsgUtterance, m: number, start: number, end: number) {
  const time = dep.input.time?.synsem;
  const clocks = time?.valence.temporal?.clocks;
  if (clocks?.length !== 1 || !dep.input.calendarList || dep.group !== dep.input) return false;
  const clock = clocks[0], n = clock.values.length;
  if (n < 2 || clock.arguments?.length !== n || time?.head.schedule?.timeOfDay?.length !== n ||
      m + n > u.members.length) return false;
  for (let i = 0; i < n; i++) {
    const member = u.members[m + i], actual = member.synsem;
    if (i) {
      const link = u.links[m + i - 1];
      if (!link?.implicit || link.kind !== "coordination" || link.condition ||
          link.from !== m + i - 1 || link.to !== m + i) return false;
    }
    if (time.head.schedule.timeOfDay[i] !== clock.values[i] || member.sourceRange.start > start || member.sourceRange.end < end ||
        member.choice || member.allowance || member.phase !== u.members[m].phase ||
        !actual.valence.temporal?.clocks?.some(c => c.arguments === clock.arguments && c.values === clock.values &&
          c.selectedScope === "administration" && c.owner && selectedActionOrigin(c.owner) === dep.owner) ||
        !realizes(context, dep, actual, i)) return false;
  }
  return true;
}

// A bare Activity remains a possible noun. If the only following
// argument is a nominal Duration selected by its verbal reading,
// that Action must be completed before the Event can close.
export function selectedActivityDuration(starts: readonly (readonly { sign?: HpsgSign }[] | undefined)[], time: HpsgSign) {
  const end = time.span.end, row = starts[end];
  if (row?.length !== 1) return;
  const duration = row[0].sign, argument = duration?.synsem.valence.nominalArgument;
  if (duration?.type !== "procedure-duration-sign" || argument?.role !== AdviceArgumentRole.Duration ||
      !argument.quantity || duration.warnings?.length) return;
  const event = time.synsem.cont.eventSelections?.[0], nominal = event?.daughters[0].nominal;
  if (event?.daughters.length !== 1 || nominal?.kind !== "activity" || nominal.end !== end) return;
  let owner: AdviceFrame | undefined, method: HpsgSign | undefined, multiple = false;
  for (const { sign } of starts[nominal.start] ?? []) {
    if (sign?.type !== "method-sign" || sign.span.end !== end) continue;
    const actions = sign.synsem.valence.instructionActions;
    if (actions?.length !== 1 || actions[0].args.indexOf(argument) < 0) continue;
    const selected = selectedActionOrigin(actions[0]);
    if (owner && owner !== selected) return;
    owner = selected;
    if (method && method !== sign) multiple = true;
    method = sign;
  }
  if (owner) return { owner, duration, method: multiple ? undefined : method };
}

/** Register the signed course for the known independent alternative.
 * A consumer can test the exact original owner and source without
 * depending on which native entrance first closed that branch. */
export function recordInternalAlternativeCourse(context: HpsgClauseContext, owner: AdviceFrame, source: TextRange) {
  (context.clinicalCache.internalAlternativeCourses ??= new Map())
    .set(source.start, { owner, end: source.end });
}

/** Only consecutive, separately headed arguments enter the join. A gap,
 * an elided governor or a shared argument leaves its incident edge open.
 * A conflict names the unmet obligation, never a permanent exclusion. */
export function signedMemberFactors(context: HpsgClauseContext,
  observed: readonly ClinicalMemberInput[], starts: readonly (readonly { sign?: HpsgSign }[] | undefined)[],
  courseAt: (start: number) => HpsgSign | undefined,
  prefix?: readonly SignedArgumentSpan[],
  independentTime?: (after: number) => { first: number; owns(s: HpsgSign | HpsgSynsem): boolean } | undefined): SignedMemberFactors {
  const prepared = new Map<ClinicalMemberInput, HpsgSign>();
  let extended: ClinicalMemberInput[] | undefined;
  for (let i = 0; i < observed.length; i++) {
    const source = observed[i], next = observed[i + 1];
    const stop = next?.marker?.span.start ?? next?.start ?? context.limit;
    if (extended) extended.push(source);
    if (!source.owner || !source.time || source.antecedent || source.prohibition) continue;
    for (let at = source.end; at < stop; at++) {
      const marker = starts[at]?.length === 1 && starts[at]![0].sign;
      if (!marker || marker.type !== "connector-sign" || marker.synsem.cont.coordinationMarker ||
          marker.synsem.cont.instructionRelationMarkers?.length !== 1 ||
          !marker.synsem.cont.instructionRelationMarkers[0].implicit ||
          marker.synsem.cont.instructionRelationMarkers[0].kind !== "then") continue;
      const start = marker.span.end;
      for (const { sign } of starts[start] ?? []) {
        const binding = sign?.synsem.head.dose?.actionBinding;
        if (!sign || !binding?.preparation || binding.administration || !binding.argument.quantity ||
            binding.frame.span.start !== context.tokens[start].sourceStart ||
            binding.frame.span.end !== context.tokens[sign.span.end - 1].sourceEnd ||
            sign.synsem.valence.instructionActions?.length !== 1 ||
            selectedActionOrigin(sign.synsem.valence.instructionActions[0]) !== selectedActionOrigin(binding.frame)) continue;
        const link = starts[sign.span.end]?.length === 1 && starts[sign.span.end]![0].sign;
        if (!link || link.type !== "connector-sign" || link.synsem.cont.coordinationMarker ||
            link.synsem.cont.instructionRelationMarkers?.length !== 1 ||
            link.synsem.cont.instructionRelationMarkers[0].implicit ||
            link.synsem.cont.instructionRelationMarkers[0].kind !== "then") continue;
        const verb = starts[link.span.end]?.length === 1 && starts[link.span.end]![0].sign;
        if (!verb || !verb.synsem.head.method || verb.synsem.valence.instructionActions?.length !== 1) continue;
        const owner = selectedActionOrigin(verb.synsem.valence.instructionActions[0]);
        const amount = starts[verb.span.end]?.length === 1 && starts[verb.span.end]![0].sign;
        if (!amount || amount.span.end !== stop || !amount.synsem.head.dose?.actionBinding ||
            amount.synsem.head.dose.actionBinding.preparation ||
            selectedActionOrigin(amount.synsem.head.dose.actionBinding.frame) !== owner ||
            !selectedActionOwnsMethod(owner, verb.synsem.head.method)) continue;
        const member: ClinicalMemberInput = { start, end: stop, marker, owner, link: "independent", daughters: [verb, amount] };
        prepared.set(member, sign);
        (extended ??= observed.slice(0, i + 1)).push(member);
        at = stop;
        break;
      }
    }
  }
  const inputs = extended ?? observed;
  // A free locative marker may compete with a Site. A selected
  // nominal with the same source still witnesses its Action argument.
  function open(input: ClinicalMemberInput) {
    if (!input.openSite) return false;
    for (const d of input.daughters) {
      const site = d.synsem.valence.site?.range;
      if (site && input.owner?.args.some(arg => arg.role === AdviceArgumentRole.Site &&
          arg.span?.end === site.end && arg.span.start >= context.tokens[d.span.start].sourceStart)) return false;
    }
    return true;
  }
  const dependencies: SignedMemberDependency[] = [];
  let opaque: Map<ClinicalMemberInput, Instruction> | undefined;
  const lexical: (Obligation | undefined)[] = [];
  let staged: (Obligation | undefined)[] | undefined;
  const inside: (SignedMemberDependency | undefined)[] = [];
  const before: (SignedMemberDependency | undefined)[] = [];
  const after: (SignedMemberDependency | undefined)[] = [];
  const local: ({ dep: SignedMemberDependency; prefix: number; end: number } | undefined)[] = [];
  const argumentsAt: ({ end: number; shared?: boolean; dep: SignedMemberDependency } | undefined)[] = [];
  const governors: ({ start: number; calendar: boolean; dep: SignedMemberDependency } | undefined)[] = [];
  function record(input: ClinicalMemberInput, dep: SignedMemberDependency) {
    const list = input.eventList;
    if (list) {
      // Each marker combines with its own following Event. Only the
      // complete coordination can be selected by the measured Action.
      argumentsAt[list[0].span.start] = { end: list[list.length - 1].span.end, dep };
      for (let i = 1; i < list.length; i += 2) {
        const marker = list[i], event = list[i + 1];
        governors[event.span.start] = { start: marker.span.start, calendar: false, dep };
        argumentsAt[marker.span.start] = argumentsAt[event.span.start] = { end: event.span.end, dep };
      }
    }
    // A governed nominal first combines with its own head. In a
    // shared schedule the outer governor can also take the entire list.
    for (let i = 1; i < input.daughters.length; i++) {
      const d = input.daughters[i], prior = input.daughters[i - 1];
      const governed = prior.type === "connector-sign" && !prior.synsem.cont.coordinationMarker &&
        d.synsem.head.schedule?.dayOfWeek?.length;
      if (input.calendarList && prior.synsem.cont.coordinationMarker && input.time &&
          d.span.end === input.time.span.start) {
        // When the last weekday supplies a local Clock, keep both
        // actual daughters of the marked operand before extending left.
        argumentsAt[prior.span.start] = argumentsAt[d.span.start] = { end: input.time.span.end, dep };
      }
      // A local introducer or Route can sit inside a measured head.
      // Allow either attachment order inside the phrase. Extend only
      // the whole phrase to the next argument, subject to the same
      // live dependency and its selected source and owner checks.
      const binding = d.synsem.head.dose?.actionBinding;
      if (binding && !binding.preparation && !dep.input.sharedSchedule && !input.prohibition &&
          input.owner === dep.owner && selectedActionOrigin(binding.frame) === input.owner) {
        const introduced = prior.type === "route-sign" || prior.type === "connector-sign" &&
          !prior.synsem.cont.coordinationMarker && !prior.synsem.cont.instructionRelationMarkers?.length;
        const head = introduced ? input.daughters[i - 2] : prior;
        const next = input.daughters[i + 1];
        const last = next?.type === "route-sign" && next.span.start === d.span.end ? next : d;
        if ((introduced || last !== d) && head?.synsem.head.method &&
            (!introduced || head.span.end === prior.span.start) && prior.span.end === d.span.start &&
            selectedActionOwnsMethod(dep.owner, head.synsem.head.method)) {
          const span = { dep, prefix: head.span.start, end: last.span.end };
          for (let k = head.span.end; k <= last.span.end; k++) local[k] = span;
        }
      }
      if (governed || prior.synsem.head.method && binding) {
        governors[d.span.start] = { start: prior.span.start, calendar: !!governed, dep };
        const shared = !!governed && dep.input.sharedSchedule && !input.antecedent && d.span.end < input.end;
        if (!governed || d.span.end === input.end || input.antecedent || shared)
          argumentsAt[d.span.start] = { end: d.span.end, shared, dep };
        if (governed && (d.span.end === input.end ||
            input.calendarList && input.time && input.time.span.end <= prior.span.start &&
              input.daughters[input.daughters.length - 1].synsem.head.schedule?.dayOfWeek?.length))
          argumentsAt[prior.span.start] = { end: input.end, dep };
        if (shared) argumentsAt[prior.span.start] = { end: dep.end, shared, dep };
      }
    }
    // When the selected Time is the Calendar itself, the first Day
    // takes each signed conjunction and Day in turn. Its governor or
    // Action selects the complete argument even if an alternative
    // inherits its Amount. A local Clock or Event keeps its own sites.
    const days = input.calendarList;
    if (days && days.first === input.time && days.end === input.end && days.end === dep.end &&
        !input.sharedSchedule && (input.owner ?? input.antecedent?.owner) === dep.owner) {
      const start = days.first.span.start, governor = governors[start];
      argumentsAt[start] = { end: days.end, shared: true, dep };
      if (governor?.calendar) argumentsAt[governor.start] = { end: days.end, dep };
      const head = { start, calendar: false, dep };
      // The ordinary daughter rule still needs these cuts to grow
      // the list. The utterance rule can consume only the complete
      // Calendar until this same dependency is released.
      staged ??= [];
      for (let k = days.first.span.end; k < days.end; k++) {
        governors[k] = head;
        staged[k] = dep;
      }
    }
    for (const d of input.daughters) if (!d.prohibitedAlternative && !(dep.elapsed && (d === input.time || d.synsem.valence.site)) &&
        !d.selectedScheduleDaughters?.some(slot => slot.span.start < d.span.end)) {
      // The coordinated Time was proved by the Event rule. Its
      // constituent daughters still have to join in the chart. Demand
      // its whole extent from a consuming governor, leaving the
      // internal cuts available to the same native construction.
      if (d === input.time && d.type === "event-coordination-phrase" &&
          !starts[d.span.start]?.some(row => row.sign === d)) {
        argumentsAt[d.span.start] = { end: d.span.end, dep };
        continue;
      }
      // A measured Event still needs its Measure and the signed
      // complement to meet. Their shared boundary is a live join.
      const boundary = d === input.time && d.synsem.head.schedule?.offset !== undefined
        ? d.synsem.cont.eventSelections?.[0]?.daughters[0]?.quantity?.next : undefined;
      if (boundary !== undefined && d.span.start < boundary && boundary < d.span.end) {
        governors[boundary] = { start: d.span.start, calendar: false, dep };
        argumentsAt[boundary] = argumentsAt[d.span.start] = { end: d.span.end, dep };
      }
      for (let i = d.span.start + 1; i < d.span.end; i++) if (i !== boundary) lexical[i] = dep;
    }
  }
  function elapsedActivity(input: ClinicalMemberInput) {
    if (input.time?.span.end === input.end && input.owner && !input.antecedent && !input.groupBound)
      return selectedActivityDuration(starts, input.time);
  }
  function measuredTransfer(span: SignedArgumentSpan | undefined) {
    return span?.owner?.args.some(a => a.role === AdviceArgumentRole.Amount) &&
      span.owner.args.some(a => a.role === AdviceArgumentRole.Destination);
  }
  function add(index: number, group: ClinicalMemberInput, boundary?: HpsgSign) {
    const input = inputs[index], next = inputs[index + 1];
    const { start, owner, time, groupBound } = input;
    // A signed duration inside two overt alternative boundaries is
    // local to the selected branch. A final modifier can still range
    // over the entire choice. A gap or a borrowed Amount remains open.
    let end = input.end, course = groupBound;
    if (owner && !course && input.link === "alternative" && input.marker && !input.antecedent &&
        next?.link === "alternative" && next.marker && next.marker.span.start > end &&
        next.start === next.marker.span.end && next.owner && owner !== next.owner &&
        !next.antecedent && !open(next) && next.time) {
      const bound = courseAt(end);
      if (bound && bound.span.end === next.marker.span.start) {
        recordInternalAlternativeCourse(context, owner, bound.synsem.valence.temporal!.durations![0].sourceRange);
        course = bound;
        end = bound.span.end;
      }
    }
    const elapsed = course ? undefined : elapsedActivity(input);
    if (elapsed) end = elapsed.duration.span.end;
    const mark = input.marker && input.link !== "adjacent" ? input.marker : boundary;
    const kind = mark && input.link === "adjacent" ? "coordination" :
      mark ? input.link : group === input ? undefined : "adjacent";
    const dep: SignedMemberDependency = { start, end, owner: owner ?? input.antecedent!.owner!, mark, event: time,
      course, elapsed, kind, group, input, preparation: prepared.get(input) };
    dependencies.push(dep);
    record(input, dep);
    before[mark ? mark.span.start : start] = after[end] = dep;
    for (let i = mark ? mark.span.start + 1 : start + 1; i < end; i++) inside[i] = dep;
    return dep;
  }
  function eventNominal(input: ClinicalMemberInput): HpsgEventNominal | undefined {
    const time = input.time;
    if (!time || time.span.end !== input.end || time.synsem.head.schedule?.when?.length !== 1) return;
    const event = time.synsem.cont.eventSelections?.[0];
    if (event?.daughters.length === 1 && event.daughters[0].nominal.event) return event.daughters[0].nominal;
    let noun: HpsgEventNominal | undefined;
    for (const { sign } of starts[time.span.start] ?? []) {
      const syntax = sign?.synsem.cont.eventSyntax;
      if (!sign || syntax?.kind !== "nominal" || !syntax.nominal.event || sign.span.end !== input.end) continue;
      if (noun) return;
      noun = syntax.nominal;
    }
    return noun;
  }
  let scope: SignedMemberFactors["scope"];
  let prior: SignedMemberDependency | undefined;
  const independent: (SignedMemberDependency | undefined)[] = [];
  for (let i = 0; i < inputs.length; i++) {
    const a = inputs[i - 1], b = inputs[i];
    if (b.prohibition) {
      // An opaque directive has no structured negative Action. When
      // its only lexical head covers the entire dependency the exact
      // instruction itself witnesses it. Keep competing heads open.
      const head = b.daughters[0], v = head.synsem.valence;
      if (head.prohibitedAlternative && head.span.end === b.end && starts[b.start]?.length === 1 &&
          head.consumedTokenIndices.length === b.end - b.start && !v.opaqueInstruction &&
          v.instructions?.length === 1 && !v.instructions[0].frames?.length)
        (opaque ??= new Map()).set(b, v.instructions[0]);
      add(i, b);
      continue;
    }
    // A separate measured Action after a modifier gap cannot take the
    // first Action's coordinated Calendar. Keep the entire gap open, and
    // require the selected members to witness the actual boundary and both Actions.
    if (b.calendarList && b.start === 0 && b.owner && b.time && !b.marker && !prefix && !open(b)) {
      const next = inputs[i + 1];
      if (!next) add(i, b);
      else if ((next.link === "independent" || next.link === "adjacent") && next.owner && next.owner !== b.owner &&
          next.time && !next.antecedent && !next.prohibition && !open(next) && next.marker &&
          next.start === next.marker.span.end && next.marker.span.start > b.end) {
        const boundary = next.marker.span.start;
        add(i, b);
        prior = add(i + 1, next, next.marker);
        i++;
        scope = { key: prior, admits: (start, end) => !start || start >= boundary || end <= boundary };
      }
      continue;
    }
    if (!a || a.prohibition) continue;
    const donor = b.antecedent;
    // A disjunction with an unresolved left operand can carry its
    // polarity over the whole right predicate. Its clocks can then
    // fill a single coordinated action instead of separate doses.
    if (donor && a.link === "alternative" && prior?.input !== a) continue;
    // A temporal head can select a measured Action with one coordinated
    // Time argument. Keep the real Amount and Clocks together until the
    // Event has selected its Action. An unmet selection stays on demand.
    if (donor === a && donor.owner && donor.eventGovernor && a.time?.synsem.valence.temporal?.clocks?.length &&
        b.link === "alternative" && b.time?.synsem.valence.temporal?.clocks?.length) {
      const reference = donor.eventGovernor, start = reference.span.start;
      const firstIndex = i - 1;
      let end = b.end;
      while (inputs[i + 1]?.antecedent === donor && inputs[i + 1].link === "alternative" &&
          inputs[i + 1].time?.synsem.valence.temporal?.clocks?.length) end = inputs[++i].end;
      const dep: SignedMemberDependency = { start, end, reference, kind: undefined, owner: donor.owner, group: donor, input: inputs[i] };
      dependencies.push(dep);
      before[start] = after[end] = dep;
      for (let j = start + 1; j < end; j++) inside[j] = dep;
      for (let j = firstIndex; j <= i; j++) record(inputs[j], dep);
      prior = undefined;
      continue;
    }
    // A signed time may select the preceding measured head. Keep
    // that identity on each dependent position, even when several
    // successive positions select the same original governor.
    const shared = donor?.owner && (donor === a || donor === a.antecedent && prior?.input === a) &&
      (!b.owner || b.owner === donor.owner) && donor.daughters.some(d => d.synsem.head.dose?.unit);
    if ((!shared && (!a.owner || !b.owner || a.owner === b.owner || a.antecedent || b.antecedent)) ||
        !a.time && !prepared.has(a) || !b.time && !prepared.has(b) || open(a) || open(b)) continue;
    const boundary = b.marker?.span.start ?? b.start;
    const end = prior?.input === a ? prior.end : a.end === boundary ? a.end :
      elapsedActivity(a)?.duration.span.end;
    if (end !== boundary) {
      // An intervening adjunct may extend its own governor. An independent
      // delimiter and a new measured Action still require the actual
      // right owner, amount and timing. Leave all interior readings live.
      if (a.end < boundary && (prior?.input === a && !prior.group.start || !a.start) && b.link === "independent" &&
          b.marker && b.start === b.marker.span.end && !b.marker.synsem.cont.coordinationMarker &&
          !donor && a.daughters.some(d => d.synsem.head.dose?.unit) &&
          b.daughters.some(d => d.synsem.head.dose?.unit)) {
        if (prior?.input !== a) prior = add(i - 1, a);
        prior = add(i, prior.group);
        independent[boundary] = prior;
        if (!scope) scope = { key: prior, admits: (start, end) => !start || start >= boundary || end <= boundary };
      }
      continue;
    }
    if (b.marker) {
      if (b.start !== b.marker.span.end ||
          b.link !== "coordination" && b.link !== "alternative" && b.link !== "independent" && b.link !== "sequence")
        continue;
    } else if (b.link && b.link !== "adjacent") continue;
    // Before/After may select the measured Action as an Activity. Its
    // Amount and Time remain in competition with the outer administration.
    // The separate marked successor still requires its own signed arguments.
    if (a.eventGovernor && !shared) {
      if (b.marker) {
        prior = add(i, b);
        // The governed Action still selects the same lexical arguments
        // on either reading. Keep their internal boundaries intact.
        record(a, prior);
      }
      continue;
    }
    // An alternative bare Event can share the first Event's governor.
    // Keep its actual coordinated nominal complement on one Action.
    const firstNominal = shared && donor === a && !a.marker && b.link === "alternative" && b.marker && eventNominal(a);
    if (firstNominal && a.owner && a.time) {
      const start = a.time.span.start, nominals = [firstNominal];
      let j = i, end = a.end;
      while (j < inputs.length) {
        const m = inputs[j], noun = eventNominal(m);
        if (!noun || m.antecedent !== a || m.link !== "alternative" || m.daughters.length !== 1 ||
            m.marker?.span.start !== end || m.start !== m.marker.span.end ||
            noun.start !== m.start || noun.end !== m.end) break;
        nominals.push(noun);
        end = m.end;
        j++;
      }
      if (j === inputs.length) {
        const selection = a.time.synsem.cont.eventSelections?.[0];
        const displacement = selection && eventMeasureArgument(context, starts, end, selection);
        if (displacement) end = displacement.span.end;
        const dep: SignedMemberDependency = { start, end, owner: a.owner, group: a, input: b,
          nominals, displacement, kind: "alternative" };
        dependencies.push(dep);
        record(a, dep);
        argumentsAt[start] = { end, dep };
        for (let k = i; k < j; k++) {
          const m = inputs[k];
          argumentsAt[m.marker!.span.start] = { end: m.end, dep };
          record(m, dep);
        }
        before[start] = after[end] = dep;
        for (let k = start + 1; k < end; k++) inside[k] = dep;
        break;
      }
    }
    if (b.sharedSchedule && shared && donor?.owner) {
      // This boundary joins arguments within one signed schedule.
      // It does not introduce a second administration link.
      const dep: SignedMemberDependency = {
        start: a.start, end: b.end, owner: donor.owner, kind: undefined, group: a, input: b
      };
      dependencies.push(dep);
      after[a.end] = dep;
      for (const input of [a, b]) {
        const from = input.marker?.span.start ?? input.start;
        const span = { dep, prefix: donor.time!.span.start, end: input.time!.span.end };
        for (let j = from + 1; j <= input.end; j++) local[j] = span;
      }
      record(a, dep);
      record(b, dep);
      prior = dep;
      continue;
    }
    if (prior?.input !== a) {
      // A complete measured transfer provides its own destination.
      // Preserve the actual implicit coordinator of the next group.
      const entry = prefix?.[prefix.length - 1];
      const edge = a === inputs[0] && b.link === "alternative" && a.link === "adjacent" &&
        a.marker?.synsem.cont.coordinationMarker?.implicit && a.marker.span.end === a.start &&
        entry?.end === a.marker.span.start && measuredTransfer(entry) ? a.marker : undefined;
      prior = add(i - 1, a, edge);
    }
    prior = add(i, prior.group);
  }

  // Preserve a selected Amount even when the remaining valence is
  // open. This is a local incidence only. No link, recipient
  // or assignment of a following condition is implied.
  const bare = !prefix && !dependencies.length;
  const heads: SignedMemberDependency[] = [];
  if (bare) for (let at = 0; at < context.limit; at++) {
    const row = starts[at];
    const verb = row?.length === 1 && row[0].sign;
    if (!verb || verb.type !== "method-sign" || verb.synsem.head.method?.headClass !== "administration" ||
        verb.synsem.head.method.procedureHead || verb.synsem.valence.instructionActions?.length !== 1) continue;
    const owner = selectedActionOrigin(verb.synsem.valence.instructionActions[0]);
    const args = starts[verb.span.end];
    const amount = args?.length === 1 && args[0].sign;
    if (!amount || amount.type !== "dose-sign" || amount.span.start !== verb.span.end) continue;
    const dose = amount.synsem.head.dose;
    const binding = dose?.actionBinding;
    if (!binding || binding.preparation || !binding.argument.quantity || !dose?.unit || dose.clinicalQuantity ||
        dose.unresolvedAmount || selectedActionOrigin(binding.frame) !== owner ||
        !selectedActionOwnsMethod(owner, verb.synsem.head.method)) continue;
    const end = amount.span.end;
    const input: ClinicalMemberInput = { start: at, end, owner, daughters: [verb, amount] };
    const dep = { start: at, end, owner, input, group: input, kind: undefined };
    heads.push(dep);
  }

  const predicates: (SignedMemberDependency | undefined)[] = [];
  for (let i = 0; i < heads.length; i++) {
    const head = heads[i], target = heads[i + 1]?.start ?? context.limit;
    const guard = starts[head.end]?.find(({ sign }) => sign?.type === "medication-guard-phrase" &&
      sign.span.end === target && sign.synsem.valence.instructionCondition?.prnReading?.sourceRange)?.sign;
    if (!guard && !after[head.start]) continue;
    const dep = guard ? { ...head, postposed: guard, end: target } : head;
    dependencies.push(dep);
    record(head.input, dep);
    if (guard) {
      before[head.start] = predicates[head.end] = after[target] = dep;
    }
  }
  // When neighboring measured heads each have a complete local
  // predicate, their order is fixed. Only the two actual intervals of
  // a split need to be posted initially. Failure of any member reopens
  // all groupings, retaining the unaffected local argument obligations.
  const cuts: ({ start: number; end: number } | undefined)[] = [];
  const sequence = bare && dependencies.length > 2 && !dependencies[0].start &&
    dependencies[dependencies.length - 1].end === context.limit &&
    dependencies.every((dep, i) => dep.postposed && (!i || dependencies[i - 1].end === dep.start))
      ? { start: 0, end: context.limit } : undefined;
  if (sequence) orderedIntervals(dependencies.length, (a, b, c) => {
    cuts[dependencies[b].start] = { start: dependencies[a].start, end: dependencies[c - 1].end };
    return true;
  });

  const first = dependencies[0];
  const nested = prefix?.[0]?.lexical ? prefix : undefined;
  const argumentsBefore = nested || prefix?.[0]?.slots || !inputs.length || first?.input === inputs[0] ? prefix : undefined;
  const coordinated = !nested && !inputs.length && argumentsBefore && !argumentsBefore[0]?.slots;
  // An overt Method selects its Site and a postposed Activity.
  // A complete instruction selecting its own Site and Event is
  // also a modifier when its lexical head provides an alternative
  // Method view of the same Action. A second independent Method
  // does not supply that argument.
  function activityModifiers() {
    if (first?.kind !== "coordination" || !first.mark || !argumentsBefore?.length ||
        argumentsBefore[0].start || argumentsBefore[argumentsBefore.length - 1].end !== first.mark.span.start) return;
    let activity: SignedArgumentSpan | undefined, adjunct: SignedArgumentSpan | undefined;
    let composed: Set<SignedArgumentSpan> | undefined;
    for (let i = 0; i < argumentsBefore.length; i += 2) {
      const arg = argumentsBefore[i], time = argumentsBefore[i + 1], action = arg.owner;
      const selection = time?.event?.synsem.cont.eventSelections;
      if (!action || action.force !== AdviceForce.Sequence || action.polarity || action.modality ||
          action.args.length !== 1 || action.args[0].role !== AdviceArgumentRole.Site ||
          selection?.length !== 1 || time.start !== arg.end || selection[0].owner ||
          selection[0].daughters.length !== 1 || !selection[0].daughters[0].nominal.temporalActivity) return;
      const row = starts[arg.start];
      if (!i) {
        if (!row?.some(x => x.sign?.synsem.head.method && selectedActionOwnsMethod(action, x.sign.synsem.head.method))) return;
        activity = time;
        continue;
      }
      if (!row || !starts[argumentsBefore[i - 1].end]?.some(x => x.sign?.type === "connector-sign" &&
            x.sign.span.end === arg.start && x.sign.synsem.cont.coordinationMarker?.coordination === "conjunction")) return;
      let instruction = false, complete = false, method = false;
      for (const { sign } of row) {
        if (sign?.synsem.head.method) {
          if (!selectedActionOwnsMethod(action, sign.synsem.head.method)) return;
          method = true;
        }
        const frames = sign?.synsem.valence.instructionActions;
        if (sign?.type !== "instruction-sign" || frames?.length !== 1 || selectedActionOrigin(frames[0]) !== action) continue;
        instruction = true;
        if (sign.span.end === arg.end) complete = true;
      }
      if (!instruction || !complete && !method) return;
      // A Method may expose its Site as a daughter of the instruction.
      // Only this signed Action can then supply the composed argument.
      if (!complete) (composed ??= new Set()).add(arg);
      adjunct ??= time;
    }
    return activity && adjunct && { activity, adjunct, end: first.mark.span.start, composed };
  }
  const modifiers = activityModifiers();
  const finalEvent = coordinated && argumentsBefore ? argumentsBefore[argumentsBefore.length - 1] : undefined;
  const interior: (SignedArgumentSpan | undefined)[] = [];
  const ends: (SignedArgumentSpan | undefined)[] = [];
  const begins: (SignedArgumentSpan | undefined)[] = [];
  if (argumentsBefore) for (const arg of argumentsBefore) {
    ends[arg.end] = begins[arg.start] = arg;
    for (let i = arg.start + 1; i < arg.end; i++) interior[i] = arg;
  }
  const through: number[] = [];
  const selected: (SignedArgumentSpan | undefined)[] = [];
  const consequent = nested && inputs[0];
  let exposed: SignedArgumentSpan | undefined;
  if (nested) {
    // The inner Activity ends with the smallest enclosing procedure,
    // before its outer coordination or the final administration.
    let edge = 0;
    for (let i = nested.length - 1; i >= 0; i--) {
      const arg = nested[i];
      if (!nested[i + 1]?.selector) edge = arg.end;
      through[arg.start] = edge;
      if (arg.selector) selected[arg.selector.span.start] = arg;
      else if (!exposed && arg.nominal) exposed = arg;
    }
  }
  const head = argumentsBefore?.[0];
  const last = dependencies[dependencies.length - 1];
  // Distinct Site and Event arguments on additive recipients require
  // the same marked group as independently timed alternatives.
  const choice = first?.kind === "coordination" && (last.kind === "alternative" ||
    last.kind === "coordination" && dependencies.length > 1 &&
    dependencies.every(d => d.input.owner && d.kind === "coordination" &&
      d.input.daughters.some(s => s.synsem.valence.site) && !d.input.daughters.some(s => s.synsem.head.dose) &&
      d.input.time?.synsem.cont.eventSelections?.length)) ? first.mark : undefined;
  // A procedure and its Event can precede the measured preparation.
  // Locate the first Amount on its actual lexical owner. A different
  // Amount or a separately measured recipient keeps its own scope.
  let index = 0;
  if (choice && argumentsBefore && !nested && !head?.slots &&
      dependencies.every(d => !d.input.daughters.some(s => s.synsem.head.dose))) {
    const at = argumentsBefore.findIndex(d => d.owner?.args.some(a => a.role === AdviceArgumentRole.Amount));
    if (at > 0 && argumentsBefore[at + 1]?.owner?.args.some(a => a.role === AdviceArgumentRole.Substance))
      index = at;
  }
  const source = argumentsBefore?.[index], next = argumentsBefore?.[index + 1];
  // An independently measured transfer supplies its Destination.
  // The next overt Action starts a separate recipient group. A signed
  // connector can introduce that group before its first Site closes.
  const transfer = (next?.owner || choice && source?.end === choice.span.start) &&
    measuredTransfer(source) ? source : undefined;
  // A material selected by the preparation or a negative instruction
  // accompanies the full alternative group. A positive Site instead
  // starts its own recipient group after the measured transfer.
  const warning = next?.owner?.polarity === AdvicePolarity.Negate ? next : undefined;
  // When an intervening Action takes an Event up to the group
  // marker, its own timing cannot choose the first following branch.
  // Keep it on the independent prefix and compose the marked group.
  const event = next && begins[next.end];
  const common = transfer && (!next || warning || event?.event && event.end === choice?.span.start ||
      next?.owner?.args.some(a => a.role === AdviceArgumentRole.Substance))
    ? choice : undefined;
  // A complete lexical Action between sequence markers already
  // exposes the required signed arguments. Retain both edges (and all
  // full-width readings). Delay strictly internal lexical cuts until
  // this owner's ordinary obligation is released.
  if (common && argumentsBefore) for (const arg of argumentsBefore) {
    if (arg.closed) for (let cut = arg.start + 1; cut < arg.end; cut++) lexical[cut] ??= arg;
  }
  const time = common && independentTime?.(last.end);
  const support = time && time.first === last.end ? time : undefined;
  const origin = common ? first.start : transfer ? next!.start : 0;
  // A final shared bound joins its complete recipient group. An
  // intervening separator starts a fresh group after the transfer.
  const sharedBound = transfer && !common && courseAt(last.end)?.span.end === context.limit;
  function bears(s: ActualMeaning, arg: SignedArgumentSpan): boolean {
    if ("producing" in s) {
      if (s.nativeSign) return bears(s.nativeSign.synsem, arg);
      if ("semantic" in s) return bears(s.semantic, arg);
      // V9 retains only positive Actions. The remaining predicates use the
      // same exact Event/owner index for every dependency at this source.
      if (arg.slots) return false;
      return arg.owner ? sourceHasActionOrigin(s, arg.owner) : sourceEventMatches(s, arg.start, arg.end);
    }
    const slots = arg.slots;
    if (slots) return !!s.valence.instructionActions?.some(a => a.polarity === AdvicePolarity.Negate &&
      selectedActionOrigin(a) === arg.owner && slots.every(slot => a.args.some(x =>
        x.role === AdviceArgumentRole.Time && x.span &&
        x.span.start <= slot.sourceRange.start && x.span.end >= slot.sourceRange.end)));
    if (arg.owner) return !!s.valence.instructionActions?.some(a => selectedActionOrigin(a) === arg.owner);
    return !!s.cont.eventSelections?.some(e => e.start === arg.start && e.end === arg.end);
  }

  // The lexical Action may take its incoming marker before its Event.
  // Only that Action may still extend at this edge, either on its own
  // or at the end of the resulting prefix. scan() checks both arguments.
  function markedGovernor(s: ActualSource, arg: SignedArgumentSpan) {
    const incoming = arg.incoming?.span.start;
    if (s.span.end !== arg.end || incoming === undefined ||
        s.span.start && s.span.start !== incoming && s.span.start !== arg.start) return false;
    const meaning = nativeSourceMeaning(s);
    const frames = "producing" in meaning ? undefined : meaning.valence.instructionActions;
    const frame = "valence" in meaning ? frames && frames[frames.length - 1] :
      "procedure" in meaning ? meaning.procedure.lastAction : meaning.lastAction;
    return !!frame && selectedActionOrigin(frame) === arg.owner;
  }

  // A complete operand must retain the actual signed Action arguments.
  // Inspect only the incident member. An interior prefix was checked at
  // its own join, and is revalidated at final selection.
  function fulfilled(s: ActualSource, dep: SignedMemberDependency, first: boolean) {
    const meaning = nativeSourceMeaning(s);
    const u = "producing" in meaning ? undefined : meaning.cont.utterance;
    const actual = u ? u.members[first ? 0 : u.members.length - 1]?.synsem : meaning;
    return !!actual && realizes(context, dep, actual);
  }
  function pending(s: ActualSource, dep: SignedMemberDependency) {
    const meaning = nativeSourceMeaning(s);
    const synsem = "valence" in meaning ? meaning : undefined;
    const p = synsem?.cont.utterance?.pending;
    const span = dep.mark!.span;
    return p && p.kind === dep.kind && !p.condition &&
      p.sourceRange.start === context.tokens[span.start].sourceStart &&
      p.sourceRange.end === context.tokens[span.end - 1].sourceEnd;
  }
  // Unary partition. The same class can be posted once for any number
  // of readings and used at either end. No pair table is constructed.
  const classes = new Map<Obligation | undefined, Map<Obligation | undefined, SignedMemberPosition>>();
  const positions = new WeakMap<object, SignedMemberPosition>();
  function selectedReference(s: ActualMeaning, dep: SignedMemberDependency): boolean {
    if ("producing" in s) {
      if (s.nativeSign) return selectedReference(s.nativeSign.synsem, dep);
      if ("semantic" in s) return selectedReference(s.semantic, dep);
      return sourceEventMatches(s, dep.start, dep.end, event =>
        event.daughters.some(d => d.nominal?.action && selectedActionOrigin(d.nominal.action) === dep.owner));
    }
    return !!s.cont.eventSelections?.some(e => e.start === dep.start && e.end === dep.end &&
      e.daughters.some(d => d.nominal?.action && selectedActionOrigin(d.nominal.action) === dep.owner));
  }
  function project(s: ActualSource): SignedMemberPosition | undefined {
    // An owned native wrapper must retain the complete ordinary projection.
    // A constructed source reads this same equation over its actual rows.
    if (!("synsem" in s) && s.nativeSign) return project(s.nativeSign);
    const { start, end } = s.span;
    // A guard immediately between selected Actions may also be read
    // as a fronted condition. Retain every native alternative with the
    // local extent. Reopen the other scopes on an unmet predicate.
    if (bare) {
      const a = before[start], b = predicates[start], c = predicates[end], d = after[end];
      const right = b && (end !== b.end || s.type !== "medication-guard-phrase") ? b :
        a && end < a.end ? a : undefined;
      const left = b ?? (c && start < c.start ? c : d && start > d.start ? d : undefined);
      if (left || right) return { left, right };
      if (sequence) {
        const low = cuts[end], high = cuts[start];
        if (low && start !== low.start || high && end !== high.end)
          return { left: low && start !== low.start ? sequence : undefined,
            right: high && end !== high.end ? sequence : undefined };
      }
    }
    if (start !== consequent?.start && !local[end] && !local[start] && !argumentsAt[start] && !governors[end] && !lexical[start] && !lexical[end] &&
        !interior[start] && !interior[end] && !begins[start] && !begins[end] && !ends[start] && !ends[end] &&
        !inside[start] && !inside[end] && !after[start] && !after[end] && !before[start] && !before[end]) return;
    const identity = nativeSourceIdentity(s);
    const known = positions.get(identity);
    if (known) return known;
    const meaning = nativeSourceMeaning(s);
    const source = "valence" in meaning ? undefined : meaning;
    const synsem = "valence" in meaning ? meaning : undefined;
    const actual = source ?? synsem!;
    const actions = source ? "procedure" in source ? source.procedure.actions : source.actions : synsem!.valence.instructionActions;
    const site = source ? "procedure" in source ? undefined : source.site : synsem!.valence.site;
    let left: Obligation | undefined, right: Obligation | undefined;
    const l = inside[end], r = inside[start];
    if (l?.nominals && start < l.start) left = l;
    if (r?.nominals) {
      // Each alternative supplies one signed nominal to its own
      // coordinator. Only the growing Event can take a further tail.
      const syntax = synsem?.cont.eventSyntax;
      const list = r.displacement?.synsem.cont.eventSyntax?.kind === "measure-choice" &&
        start >= r.displacement.span.start;
      if (syntax?.kind !== "connector" && !(list && syntax?.kind === "measure")) left = r;
      if (end > r.end || syntax?.kind !== "nominal" && syntax?.kind !== "tail" && !sameSource(s, r.displacement) &&
          !(list && (syntax?.kind === "measure" || syntax?.kind === "measure-choice"))) right = r;
    }
    if (l?.reference && start < l.start) left = right = l;
    if (r?.reference && end > r.end) left = right = r;
    const close = after[end], open = before[start];
    if (close?.reference && (start > close.start || start === close.start && !selectedReference(actual, close))) left = close;
    if (open?.reference && (end < open.end || end === open.end && !selectedReference(actual, open))) right = open;
    if (after[end]?.input.sharedSchedule && start > after[end]!.group.time!.span.start) left = after[end];
    if (after[end]?.input.prohibition && start > after[end]!.start) left = after[end];
    // A signed head may enclose an open Calendar. Allow the actual
    // slot's daughters to meet on its internal cuts in both directions.
    // Its outer edges still belong to the prohibition.
    if (l?.input.prohibition) {
      const head = l.input.daughters[0];
      if (start < l.start && !sameSource(s, l.mark) ||
          start > l.start && end >= l.input.prohibition[start - l.start] ||
          !head.prohibitedAlternative && end > l.start && end < head.span.end &&
            !head.selectedScheduleDaughters?.some(slot => slot.span.start <= start && end < slot.span.end)) left = l;
    } else if (l) {
      const edge = l.mark?.span.start ?? l.start;
      if (l.mark && start < edge && (l.group !== l.input || end !== l.start || start > origin && actions?.length) ||
          l.mark && start === edge && end === l.start && !sameSource(s, l.mark) ||
          l.mark && start === edge && end > l.start && !pending(s, l)) left = l;
    } else if (after[end] && (before[end] || after[end]!.input.calendarList)) {
      // A coordinated Calendar belongs to the Action that selected
      // it. Attach the complete member before extending to the right.
      // An independent reading can still request the suffix alone.
      const prev = after[end]!;
      if (!prev.input.prohibition && (start > prev.group.start || prev.group.marker && start > origin ||
          !fulfilled(s, prev, false))) left = prev;
    }
    // Reuse the independent Method's terminal Time and Warning
    // obligations. Selection checks the resulting member again.
    if (support) {
      if (start === last.end && (end !== context.limit || !synsem || !support.owns(synsem))) right = last;
      if (end === last.end && start) left = last;
      if (start < last.end && end > last.end) left = right = last;
    }
    if (common && (start === first.start || start === common.span.start)) {
      // Compose the actual marked choice before attaching the
      // independent preparation. The earlier warning cannot select
      // only one branch or become its administration.
      if (end < last.end || !fulfilled(s, first, true) ||
          start === common.span.start && !pending(s, first)) right = first;
    } else if (common && end > last.end && (start === last.start || start === last.mark?.span.start) &&
        synsem?.cont.utterance?.links[0]?.kind === "coordination") {
      // A following coordinated Time can select the last recipient.
      if (!fulfilled(s, last, true) || start !== last.start && !pending(s, last)) right = last;
    } else if (r?.input.prohibition) {
      const head = r.input.daughters[0];
      if (start === r.start && end < r.end || start > r.start && end > r.input.prohibition[start - r.start] ||
          !head.prohibitedAlternative && start > r.start && start < head.span.end &&
            !head.selectedScheduleDaughters?.some(slot => slot.span.start < start && end <= slot.span.end)) right = r;
    } else if (r) {
      if (end > r.end || r.mark && start === r.start &&
          (r.group === r.input && end < r.end || end === r.end && !fulfilled(s, r, true))) right = r;
    } else if (before[start]?.input.prohibition) {
      const next = before[start]!;
      if (!sameSource(s, next.mark) && end < next.end) right = next;
    } else if (before[start]?.kind === "adjacent") {
      const next = before[start]!;
      if (end !== next.end || !fulfilled(s, next, true)) right = next;
    } else if (before[start]?.mark) {
      const next = before[start]!;
      if (!(next.group === next.input && sameSource(s, next.mark)) &&
          (end !== next.end || !pending(s, next) || !fulfilled(s, next, true))) right = next;
    }
    const a = interior[end], b = interior[start], c = ends[end], d = begins[start];
    if (common) {
      // Each signed Action takes its own postposed Event. Leave the
      // neighboring separators free to attach on either side.
      // Require the measured prefix for a join of separate Actions.
      // A single Action can still own either or both of its markers.
      if (start && end <= common.span.start && (actions?.length ?? 0) > 1)
        left = right = transfer;
      // Only an anchored prefix can take the next Action. Attach the
      // connective at this cut to the prefix or to the next governor.
      if (start && c?.closed && bears(actual, c)) left = c;
      const next = begins[end];
      // At the next governor the left phrase already has an Action.
      // Either side may select the intervening connective itself.
      if (start && next?.owner && actions?.length) left = next;
      if (c?.owner && next?.event && start < c.start && !markedGovernor(s, c)) left = c;
      if (d?.owner && begins[d.end]?.event && end < begins[d.end]!.end && !markedGovernor(s, d)) right = d;
    }
    // The transfer and the recipient may have separate timed Actions.
    // The Event belongs to the immediately preceding signed Action
    // before an instruction or a following marker can extend it.
    if (transfer) {
      // Two adjacent Event complements may fill the same Action's
      // arguments. Allow them to compose before assigning the owner.
      if (d?.event && !sameSource(s, d.event)) {
        const following = begins[d.end];
        if (!following?.event || end !== following.end ||
            !bears(actual, d) || !bears(actual, following)) right = d;
      }
      if (c?.event && ends[c.start]?.owner && !(sameSource(s, c.event) && begins[c.end]?.event)) {
        // The last member owns its Event on a composed prefix, just
        // as in scan(). An utterance shell has no Event of its own.
        const members = synsem?.cont.utterance?.members;
        const member = members?.[members.length - 1]?.synsem ?? actual;
        if (start > ends[c.start]!.start || !bears(member, c)) left = c;
      }
    }
    if (modifiers && end <= modifiers.end) {
      // The first Activity introduces its modifier on the overt
      // conjunction. Close that argument before extending the Method.
      // Subsequent instructions take their Events locally so they
      // cannot qualify the Method a second time.
      const { activity, adjunct } = modifiers;
      if (!start && (end === activity.start && !synsem?.head.method ||
          end > activity.start && end < adjunct.end)) left = activity;
      if (start === activity.start) {
        if (end < adjunct.end) right = activity;
        else left = activity;
      } else if (start > activity.start) {
        const signed = d?.owner && end === d.end && !synsem?.head.method &&
          s.type === (modifiers.composed?.has(d) ? "clause-sign" : "instruction-sign") && bears(actual, d);
        if (c && !(c === d && start > adjunct.end && signed)) left = c;
        if (d?.owner && (start > adjunct.end ? end < begins[d.end]!.end : !signed)) right = d;
        if (d?.event && !sameSource(s, d.event)) right = d;
        if (!d && ends[start]) {
          left = activity;
          if (s.type !== "connector-sign") right = activity;
        }
      }
    }
    // Only material within a selected slot can compose inside a
    // discontinuous predicate. Its actual Schedule combines through
    // the selected-daughter relation, independently of adjacency.
    if (a?.slots && !a.slots.some(x => x.span.start <= start && end < x.span.end)) left = a;
    if (b?.slots && !b.slots.some(x => x.span.start < start && end <= x.span.end)) right = b;
    // A partial argument can combine on its inside edge. A sign
    // already straddling an argument boundary is incomplete on both
    // sides until that particular selection is released.
    if (a && start < a.start) left = right = a;
    if (b && end > b.end) left = right = b;
    if (c && (start > c.start || start === c.start && !bears(actual, c))) left = c;
    if (d && (end < d.end || end === d.end && !bears(actual, d))) right = d;
    // The selected Method and its actual Event form one local argument.
    // A frame already naming that Event can take a marker at its own
    // boundary. Keep closed independent prefixes and a single open member.
    if (coordinated) {
      const previous = ends[start], following = begins[end];
      if (a?.selectedBy) left = a;
      if (b?.selectedBy) right = b;
      if (c?.owner) {
        const bound = begins[c.end]?.selectedBy === c.owner;
        if (!synsem?.head.method || start !== c.start && !(bound && previous?.event)) left = c;
        if (bound && start !== c.start) right = c;
      }
      if (c?.event && start > origin && (c.selectedBy ? start >= c.start : c !== finalEvent)) left = c;
      if (previous?.event && !previous.selectedBy && !d?.owner && s.type !== "connector-sign") right = previous;
      if (d?.owner) {
        const time = begins[d.end]!;
        if (time.selectedBy === d.owner) {
          // Merely covering the argument inside a flat lexical instruction
          // is insufficient. Its owner and nominal are checked again by scan.
          if (c === time && !bears(actual, time)) left = right = time;
        } else if (end !== time.end && !(time === finalEvent && end === context.limit)) right = d;
      }
      if (d?.event && !sameSource(s, d.event)) right = d;
      if (start > origin) {
        if (following?.owner && begins[following.end]?.selectedBy && s.type !== "connector-sign") left = following;
        if ((actions?.length ?? 0) > 1 && (previous?.selectedBy ||
            d?.owner && begins[d.end]?.selectedBy)) left = right = previous ?? d;
      }
    }
    if (nested) {
      // Internal splits are live only for the actual competing
      // nominal. The nearest outer governor exposes the Site while
      // each procedure retains its own lexical argument.
      if (a && (a !== exposed || end !== a.nominal?.span.start)) left = a;
      if (b && (b !== exposed || !sameSource(s, b.nominal))) right = b;
      if (c && (through[c.start] === end ? start > 0 :
          !sameSource(s, c.lexical) && !(c === exposed && site && bears(actual, c)))) left = c;
      if (d && (end !== through[start] || !bears(actual, d))) right = d;
      const child = selected[start], at = begins[end], prior = ends[start];
      if (child && (end !== through[child.start] || s.type !== "event-complement-phrase")) right = child;
      if (at && (at.selector ? !sameSource(s, at.selector) : start > 0)) left = at;
      if (prior && through[prior.start] === start && start < nested[nested.length - 1].end &&
          s.type !== "connector-sign") right = prior;
      if (consequent && (start === consequent.start || start === consequent.marker?.span.start) &&
          end !== consequent.end && end !== context.limit) right = head;
    }
    if (independent[end] && start > origin) left = independent[end];
    if (scope && before[end] === scope.key && start > origin) left = scope.key;
    if (first?.mark && end === first.mark.span.start && start > (common ? 0 : origin)) {
      // The left operand of a marked prohibition can itself be a
      // signed Action inside a larger predicate. Requiring the whole
      // clause on that side strands the predicate's own conjunction
      // until release. Keep the selected source and both owners live.
      const holds = first.input.prohibition && first.kind === "coordination" &&
        synsem?.valence.instructionWithholding;
      const prior = holds && holds.length === 1 && holds[0];
      if (!prior || prior.requiresNegation || prior.adviceOnly || prior.calendarAdviceOnly ||
          prior.frame.polarity !== AdvicePolarity.Negate ||
          prior.frame.span.start !== context.tokens[start].sourceStart ||
          prior.frame.span.end !== context.tokens[end - 1].sourceEnd) left = first;
    }
    if (transfer) {
      if (end === transfer.end) {
        const binding = synsem?.head.dose?.actionBinding;
        if (start !== transfer.start && start !== 0 || common && site ||
            !binding?.preparation || selectedActionOrigin(binding.frame) !== transfer.owner) left = transfer;
      }
      if (common) {
        if (transfer.end < common.span.start && start === transfer.end && end > common.span.start) right = transfer;
        if (end === first.end && start !== first.start) left = first;
        if (warning && begins[warning.end]?.event) {
          // The negative governor must first take its own Activity.
          if (end === warning.end && start < warning.start) left = warning;
          if (start === warning.start && end <= warning.end) right = warning;
        }
      } else {
        if (start === transfer.end && end < last.end) right = transfer;
        if (origin > transfer.end && sameSource(s, first.mark)) right = first;
        if (sharedBound && end === last.end && start !== (origin > transfer.end ? origin : transfer.start)) left = last;
      }
    }
    const active = local[end], column = local[start];
    if (active && end < active.dep.end && end >= active.end && start > active.prefix && start < active.end) left = active.dep;
    if (column && start > column.prefix && end > column.end && end <= column.dep.end && start < column.end) right = column.dep;
    const extent = argumentsAt[start];
    if (extent && end !== extent.end && !(extent.shared && end >= extent.dep.end)) right = extent.dep;
    if (extent && !extent.shared && governors[start]) left = extent.dep;
    // An outer Calendar can take a shared argument. Keep its nominal
    // open for the entire coordination before growing the governed phrase.
    if (extent?.shared && !governors[start] && end < extent.end && governors[end]?.start !== start)
      left = extent.dep;
    const governor = governors[end];
    if (bare && governor && start === governor.start) right = governor.dep;
    // The neutral Event head selects the signed Day. A homographic
    // connector has no such valence and remains available on demand.
    if (governor && (start !== governor.start || governor.calendar &&
        !isCalendarGovernor(synsem?.cont.eventSyntax))) left = governor.dep;
    // An interior endpoint remains inside the signed daughter even
    // when a fragment extends away from it. Hold both orientations.
    if (lexical[start] || lexical[end]) {
      right = lexical[start] ?? lexical[end];
      left = lexical[end] ?? lexical[start];
    }
    let row = classes.get(left);
    if (!row) classes.set(left, row = new Map());
    let value = row.get(right);
    if (!value) row.set(right, value = { left, right });
    positions.set(identity, value);
    return value;
  }
  function conflict(left: HpsgSign, right: HpsgSign) {
    if (left.span.end !== right.span.start) return;
    return project(left)?.left ?? project(right)?.right;
  }
  // Scope is local to one actual Action. A shared Clock list may
  // occupy one Time argument or several. Never combine the coverage
  // of different refinements, even when their lexical origin agrees.
  function temporalCoverage(action: AdviceFrame) {
    const time: TextRange[] = [], temporal: TextRange[] = [];
    for (const arg of action.args) {
      if (!arg.span) continue;
      if (arg.role === AdviceArgumentRole.Time) time.push(arg.span);
      else if (arg.role !== AdviceArgumentRole.Duration) continue;
      temporal.push(arg.span);
    }
    const clocks = containingRanges(time);
    return { clocks, all: time.length === temporal.length ? clocks : containingRanges(temporal) };
  }
  let coverage: WeakMap<AdviceFrame, ReturnType<typeof temporalCoverage>> | undefined;
  function scan(root: HpsgSign, visit?: (key: Obligation) => void) {
    const u = root.synsem.cont.utterance;
    // An actual delimiter can mark a recipient of a fronted scope
    // without introducing another independent utterance member.
    let scopeLinks: Map<number, Map<number, HpsgUtteranceAdjunct>> | undefined;
    function receivedScopeLink(from: number, to: number, recipient: number): HpsgUtteranceAdjunct | undefined {
      if (!scopeLinks) {
        scopeLinks = new Map();
        for (const adjunct of u?.adjuncts ?? []) {
          const boundary = adjunct.recipientBoundary;
          if (!boundary || adjunct.sourceRange.end > boundary.start) continue;
          let members = scopeLinks.get(boundary.start);
          if (!members) scopeLinks.set(boundary.start, members = new Map());
          members.set(adjunct.from, adjunct);
        }
      }
      const adjunct = scopeLinks.get(from)?.get(recipient);
      return adjunct?.recipientBoundary?.end === to ? adjunct : undefined;
    }
    let m = 0, k = 0;
    if (support && !support.owns(root)) {
      if (!visit) return last;
      visit(last);
    }
    if (nested) {
      // Walk the real nominal daughter at each selection. A longer
      // opaque string spanning the same tokens is insufficient.
      let actual = root.synsem, outer = 0, governor: AdviceFrame | undefined;
      for (const arg of nested) {
        let frame: AdviceFrame | undefined;
        const selector = arg.selector;
        if (selector) {
          const event = actual.cont.eventSelections?.find(e => e.start === selector.span.start &&
            e.end === through[arg.start] && e.daughters.length === 1);
          const syntax = selector.synsem.cont.eventSyntax;
          const child = event?.owner && selectedActionOrigin(event.owner) === governor &&
            syntax?.kind === "head" && event.daughters[0].relation === syntax.heads[0].relation &&
            event.daughters[0].nominal.start === arg.start && event.daughters[0].nominal.end === through[arg.start]
              ? event.daughters[0].nominal.actionSynsem : undefined;
          if (child) {
            actual = child;
            frame = actual.valence.instructionActions?.[0];
          }
        } else {
          actual = root.synsem;
          frame = actual.valence.instructionActions?.[outer++];
        }
        governor = arg.owner;
        if (frame && selectedActionOrigin(frame) === governor) continue;
        if (!visit) return arg;
        visit(arg);
      }
      if (consequent) {
        const subject = root.synsem.valence.instructionActions?.[outer - 1];
        const marker = consequent.marker!.synsem.cont.instructionRelationMarkers?.[0];
        const linked = subject && marker && root.synsem.cont.instructionRelations?.some(r =>
          r.kind === marker.kind && r.sourceRange.start === marker.sourceRange.start &&
          r.sourceRange.end === marker.sourceRange.end && r.from.action &&
          selectedActionOrigin(r.from.action) === selectedActionOrigin(subject) && r.to.action &&
          selectedActionOrigin(r.to.action) === consequent.owner);
        if (!linked || !consequent.daughters.every(d =>
            realizesClinicalDaughter(context, d.synsem, root.synsem, consequent.owner, true, false))) {
          if (!visit) return nested[0];
          visit(nested[0]);
        }
      }
    } else if (coordinated && argumentsBefore) {
      const actions = root.synsem.valence.instructionActions, events = root.synsem.cont.eventSelections;
      for (let i = 0; i < argumentsBefore.length; i += 2) {
        const arg = argumentsBefore[i], time = argumentsBefore[i + 1];
        const actual = actions?.[i / 2], event = events?.[i / 2];
        const selected = time.event!.synsem.cont.eventSelections![0];
        if (actual && selectedActionOrigin(actual) === arg.owner && event?.owner &&
            selectedActionOrigin(event.owner) === arg.owner && event.start === time.start && event.end === time.end &&
            event.daughters.length === 1 && equalEventComplement(event.daughters[0], selected.daughters[0])) continue;
        if (!visit) return arg;
        visit(arg);
        visit(time);
      }
    } else if (argumentsBefore) for (const arg of argumentsBefore) {
      const from = context.tokens[arg.start].sourceStart;
      while (u && m + 1 < u.members.length && u.members[m + 1].sourceRange.start <= from) m++;
      const member = u?.members[m];
      if (!bears(member?.synsem ?? root.synsem, arg) && !(arg.slots &&
          (member && bears(root.synsem, arg) || u?.adjuncts?.some(a => bears(a.synsem, arg))))) {
        if (!visit) return arg;
        visit(arg);
      }
    }
    let references: ReturnType<typeof referencedActions> | undefined;
    let prohibitions: ReturnType<typeof prohibitionWitnesses> | undefined;
    for (const dep of dependencies) {
      if (dep.nominals) {
        const nouns = dep.nominals, syntax = dep.displacement?.synsem.cont.eventSyntax;
        const mode = syntax?.kind === "measure" && syntax.quantity.minutes === undefined ? "instruction" : "schedule";
        const measures: EventOffsetQuantity[] = [];
        let part = syntax;
        while (part?.kind === "measure-choice") {
          measures.push(part.quantity);
          part = part.tail.daughter;
        }
        if (part?.kind === "measure") measures.push(part.quantity);
        const selected = (s: HpsgSynsem) => s.valence.instructionActions?.some(a => selectedActionOrigin(a) === dep.owner) &&
          s.cont.eventSelections?.some(e => e.start === dep.start && (!e.owner || selectedActionOrigin(e.owner) === dep.owner) &&
          e.end === dep.end && e.representation === mode && e.coordination === "disjunction" &&
          e.daughters.length === nouns.length * (measures.length || 1) && e.daughters.every((d, i) =>
            selectedEventNominalOrigin(d.nominal) === nouns[i % nouns.length] &&
              (!measures.length || d.quantity === measures[Math.floor(i / nouns.length)])));
        if (!selected(root.synsem) && !u?.members.some(m => selected(m.synsem))) {
          if (!visit) return dep;
          visit(dep);
        }
        continue;
      }
      if (dep.reference) {
        references ??= referencedActions(root.synsem);
        if (!references.get(dep.start)?.get(dep.end)?.has(dep.owner)) {
          if (!visit) return dep;
          visit(dep);
        }
        continue;
      }
      if (dep.input.sharedSchedule) {
        const held = (s: HpsgSynsem) => {
          for (const d of dep.group.daughters)
            if (!realizesClinicalDaughter(context, d.synsem, s, dep.owner, true, false, "timeOfDay")) return false;
          for (const d of dep.input.daughters)
            if (!realizesClinicalDaughter(context, d.synsem, s, dep.owner, true, false, "timeOfDay")) return false;
          return true;
        };
        if (!held(root.synsem) && !u?.members.some(m => held(m.synsem))) {
          if (!visit) return dep;
          visit(dep);
        }
        continue;
      }
      if (dep.input.prohibition) {
        prohibitions ??= prohibitionWitnesses(root.synsem, !!opaque);
        const instruction = opaque?.get(dep.input);
        if (instruction && prohibitions.retained?.has(instruction)) continue;
        const daughters = dep.input.daughters, earlier = daughters[0].synsem.valence.instructionActions?.[0];
        // The disjunct receives the shared negative polarity. An overt
        // frequency before its head can only belong to the first Action.
        const separate = earlier && daughters.length > 1 &&
          context.tokens[daughters[1].span.end - 1].sourceEnd <= dep.owner.span.start;
        const matches = (!separate || prohibitions.actions.get(selectedActionOrigin(earlier))?.some(a => {
          const end = context.tokens[daughters[1].span.end - 1].sourceEnd;
          return a.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span &&
            arg.span.start < end && end <= arg.span.end);
        })) && prohibitions.actions.get(selectedActionOrigin(dep.owner))?.some(a => {
          if (daughters.length === 1) return true;
          let ranges = coverage?.get(a);
          if (!ranges) {
            ranges = temporalCoverage(a);
            (coverage ??= new WeakMap()).set(a, ranges);
          }
          // A Clock list can realize several daughters with one argument.
          // A modifier such as an Event can carry its own preposition.
          for (let i = separate ? 2 : 1; i < daughters.length; i++) {
            const sign = daughters[i];
            const clocks = sign.synsem.valence.temporal?.clocks;
            if (clocks?.length && clocks.every(clock => clock.arguments?.length)) {
              // The full lexical span may include a governor or punctuation.
              // Require the selected Action to own every actual Time nominal.
              for (const clock of clocks) for (const time of clock.arguments!) {
                const range = time.span;
                if (!range || !ranges.clocks(range.start, range.end)) return false;
              }
              continue;
            }
            const end = context.tokens[sign.span.end - 1].sourceEnd;
            // Source offsets are half-open. This daughter needs the
            // last code unit, including a possible unit abbreviation.
            if (!ranges.all(end - 1, end)) return false;
          }
          return true;
        });
        if (!matches) {
          if (!visit) return dep;
          visit(dep);
        }
        continue;
      }
      // A local predicate or an apparent alternative can still be
      // governed by the preceding directive. A suffix starting at the
      // measured head has skipped that governor or the OR itself.
      if (dep.start && root.span.start === dep.start && (dep.postposed || dep.kind === "alternative")) {
        if (!visit) return dep;
        visit(dep);
        continue;
      }
      if (!u && (bare || dep.input.calendarList && dependencies.length === 1) && realizes(context, dep, root.synsem)) continue;
      const start = context.tokens[dep.start].sourceStart;
      const end = context.tokens[dep.end - 1].sourceEnd;
      // A later condition may extend the selected member's evidence past
      // several subsequent commands. Their own source onsets still delimit
      // the candidate recipient. Check the actual daughters and links below.
      while (u && m < u.members.length) {
        const current = u.members[m].sourceRange, next = u.members[m + 1]?.sourceRange;
        if (current.end > start && !(next && current.start < next.start && next.start <= start)) break;
        m++;
      }
      const member = u?.members[m];
      let ok = !!member && member.sourceRange.start <= start && member.sourceRange.end >= end &&
        (realizes(context, dep, member.synsem, undefined, member.positionCadence) ||
          !!u && realizesClockList(context, dep, u, m, start, end));
      if (ok && dep.input.antecedent && member) {
        // The two local schedules must still select the same actual
        // Amount and Action, including the original argument bindings.
        for (const head of dep.input.antecedent.daughters) {
          // Only the donor bears the overt dose range. An alternative
          // may borrow its argument without claiming another occurrence.
          const dose = head.synsem.head.dose;
          if (dose && !realizesClinicalAmount(dose, member.synsem.head.dose) ||
              head.synsem.head.method && !realizesClinicalDaughter(context, head.synsem, member.synsem, dep.owner, true, false))
            ok = false;
        }
      }
      if (ok && (dep.group !== dep.input || dep === scope?.key) && u) {
        // A bare boundary has no connector sign. Its evidence is the
        // actual implicit link across the two authored source edges.
        const a = dep.mark ? context.tokens[dep.mark.span.start].sourceStart : context.tokens[dep.start - 1].sourceEnd;
        const b = dep.mark ? context.tokens[dep.mark.span.end - 1].sourceEnd : start;
        while (k < u.links.length && u.links[k].sourceRange.start < a) k++;
        const edge = u.links[k];
        ok = !!edge && !edge.condition && edge.to === m && edge.sourceRange.start === a && edge.sourceRange.end === b &&
          (dep !== scope?.key || !!edge.implicit && edge.from === m - 1) &&
          (dep.mark ? edge.kind === dep.kind : !!edge.implicit && edge.kind === "coordination" && edge.from === m - 1);
        if (!ok && dep.kind === "independent" && dep.mark?.span.end === dep.start) {
          const attached = receivedScopeLink(a, b, m);
          // The gap also owes its independent predecessor. A scoped
          // delimiter only satisfies that obligation if the retained
          // outer link still joins the original two measured owners.
          const outer = u.links[k - 1], predecessor = u.members[m - 1]?.synsem.head.dose?.actionBinding;
          const owner = predecessor?.administration ?? predecessor?.frame;
          ok = !!attached && (dep !== scope?.key || !!outer && outer.kind === "independent" && outer.implicit === true &&
            !outer.condition && outer.from === m - 1 && outer.to === m &&
            outer.sourceRange.end <= attached.sourceRange.start && !!owner && selectedActionOrigin(owner) === dep.group.owner);
        }
      }
      if (!ok) {
        if (!visit) return dep;
        visit(dep);
        if (sequence) visit(sequence);
        if (scope && dep === first) visit(scope.key);
      }
    }
  }
  if (staged) for (let i = 0; i < lexical.length; i++) if (lexical[i]) staged[i] = lexical[i];
  return { lexical: staged ?? lexical, scope, localArguments: bare, dependencies: dependencies.length ? dependencies : argumentsBefore ?? [],
    suppliedBy(operands) {
      if (argumentsBefore?.length || !dependencies.length) return false;
      // A complete independent interval may already be one joined
      // daughter of a wider clause. Inspect its actual ordered members
      // and links once instead of offering every internal span again.
      if (operands.length === 1 && dependencies.length > 1) {
        const sign = operands[0], body = sign.synsem.cont.utterance;
        return !first.start && sign.span.start === first.start && sign.span.end === last.end &&
          sign.consumedTokenIndices.length === last.end && !!body && !body.pending &&
          body.members.length === dependencies.length && body.links.length === dependencies.length - 1 &&
          dependencies.every((d, i) => !d.reference && !d.nominals && !d.input.antecedent &&
            !d.input.sharedSchedule && !d.input.prohibition && !d.course && !d.input.prn &&
            (!i || d.mark && d.kind === "independent" && d.mark.span.start === dependencies[i - 1].end &&
              d.mark.span.end === d.start && body.links[i - 1].kind === d.kind)) && !scan(sign);
      }
      if (operands.length !== dependencies.length) return false;
      // A selected Event may still take a Calendar outside its local
      // operand. Contiguous, independently timed Sites reaching the
      // terminal delimiter leave no such Calendar to attach.
      let selfContained: boolean | undefined;
      for (let i = 0; i < operands.length; i++) {
        const dep = dependencies[i], sign = operands[i];
        if (sign.synsem.cont.eventSelections?.length) {
          selfContained ??= !first.start && dependencies.length > 1 &&
            first.input.time?.type === "event-coordination-phrase" &&
            atClauseEnd(starts, last.end, context.limit) && dependencies.every((d, j) =>
              !d.mark && !d.input.prn && !d.course && (!j || d.kind === "adjacent" &&
                d.start === dependencies[j - 1].end) && !!(operands[j].synsem.valence.site ||
              operands[j].synsem.head.dose?.unit && d.input.daughters.some(s => {
                const binding = s.synsem.head.dose?.actionBinding;
                return binding && !binding.preparation && selectedActionOrigin(binding.frame) === d.owner;
              })) &&
              !!(operands[j].synsem.head.schedule?.when?.length || operands[j].synsem.head.schedule?.timeOfDay?.length));
          if (!selfContained) return false;
        }
        if (dep.input.antecedent || dep.input.sharedSchedule || dep.input.prohibition ||
            sign.span.start !== dep.start || sign.span.end !== dep.end ||
            sign.consumedTokenIndices.length !== dep.end - dep.start || !realizes(context, dep, sign.synsem)) return false;
      }
      return true;
    },
    project,
    source(payload) { return project(payload as NativeUnificationSource); },
    conflict, missing: root => scan(root), unmet(root, visit) { scan(root, visit); } };
}

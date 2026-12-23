import { selectedActionDescendsFrom, selectedActionOrigin, selectedActionPredecessor } from "../action-origin";
import { equalStructuredValues } from "../stable-structure";
import { AdviceArgumentRole, AdvicePolarity, type AdviceArgument, type AdviceFrame, type TextRange } from "../types";
import { conditionInputCoverage, type HpsgConditionInput } from "./condition-input";
import { SourceCursor, type SourceToken, type SourceVector } from "./source-history";
import { isCadenceArgument } from "../timing-coding";
import type { HpsgClinicalAdjunctFeature, HpsgInstructionWithholdingDaughter, HpsgScheduleFeature, HpsgSelectedScheduleDaughter, HpsgSign, HpsgTemporalValence } from "./signature";

/** A registered lexical withholding sense is a detached view of one
 * selected Action, not a second Action occurrence in that reading. */
const detachedWithholdingSenses = new WeakSet<AdviceFrame>();

export function markDetachedWithholdingSense(sense: AdviceFrame): void {
  detachedWithholdingSenses.add(sense);
}

export function withholdingSenseOwner(sense: AdviceFrame): AdviceFrame | undefined {
  return detachedWithholdingSenses.has(sense) ? selectedActionPredecessor(sense) : undefined;
}

/** A Method's detached negative hypothesis belongs to the same
 * lexical Action and stays dormant until a negating join selects it. */
export function dormantMethodWithholding(pending: readonly HpsgInstructionWithholdingDaughter[], action: AdviceFrame): boolean {
  return pending.length === 1 && !!pending[0].requiresNegation && withholdingSenseOwner(pending[0].frame) === action;
}

/** The original selected withholding Time licenses closing its mixed
 * nominal as one restriction. Positive Date and Weekday programmes have
 * different consumers of the open connective at their scope boundary. */
interface SelectedMixedWithholdingCalendar {
  readonly argument: AdviceArgument;
  readonly events: NonNullable<HpsgScheduleFeature["calendarEvents"]>;
  readonly days: NonNullable<HpsgScheduleFeature["dayOfWeek"]>;
}
const mixedWithholdingCalendars = new WeakMap<object, Map<number, SelectedMixedWithholdingCalendar | null>>();
export function publishMixedWithholdingCalendar(context: object, action: HpsgInstructionWithholdingDaughter,
  argument: AdviceArgument, days: SelectedMixedWithholdingCalendar["days"],
  events: SelectedMixedWithholdingCalendar["events"]): void {
  if (action.requiresNegation || action.adviceOnly || action.calendarAdviceOnly ||
      action.target.hasUnconsumedSource || !withholdingSenseOwner(action.frame) ||
      action.frame.args.indexOf(argument) < 0 || !argument.span) return;
  let byEnd = mixedWithholdingCalendars.get(context);
  if (!byEnd) mixedWithholdingCalendars.set(context, byEnd = new Map());
  const previous = byEnd.get(argument.span.end);
  if (previous === undefined) byEnd.set(argument.span.end, { argument, events, days });
  else if (previous && (previous.argument !== argument || previous.events !== events || !equalStructuredValues(previous.days, days))) byEnd.set(argument.span.end, null);
}
export function originalMixedWithholdingCalendar(context: object, start: number, end: number,
  days: HpsgScheduleFeature["dayOfWeek"], events: HpsgScheduleFeature["calendarEvents"]): AdviceArgument | undefined {
  const requested = mixedWithholdingCalendars.get(context)?.get(end);
  if (requested && requested.events === events && requested.argument.span?.start === start &&
      equalStructuredValues(requested.days, days))
    return requested.argument;
}

/** Both constructions ask whether some eligible Time ends with a selected
 * slot and starts inside it. At each exact end only the earliest qualifying
 * start matters. Consumption and Action eligibility differ by construction. */
export function selectsWithholdingTime(
  sign: HpsgConditionInput,
  open: (slot: HpsgSelectedScheduleDaughter, consumed: ReadonlySet<number>) => boolean,
  eligible: (member: HpsgInstructionWithholdingDaughter) => boolean
): boolean {
  const slots = sign.selectedScheduleDaughters, members = sign.synsem.valence.instructionWithholding;
  if (!slots?.length || !members?.length) return false;
  const consumed = new Set<number>(), cursor = new SourceCursor(conditionInputCoverage(sign));
  for (let index = cursor.next(); index !== undefined; index = cursor.next()) consumed.add(index);
  const starts = new Map<number, number>();
  for (const slot of slots) {
    if (!open(slot, consumed)) continue;
    const { start, end } = slot.sourceRange;
    const prior = starts.get(end);
    if (prior === undefined || start < prior) starts.set(end, start);
  }
  if (!starts.size) return false;
  const seen = new Set<AdviceFrame>();
  for (const member of members) {
    const frame = member.frame;
    if (seen.has(frame) || !eligible(member)) continue;
    seen.add(frame);
    for (const argument of frame.args) {
      if (argument.role !== AdviceArgumentRole.Time || !argument.span) continue;
      const start = starts.get(argument.span.end);
      if (start !== undefined && start <= argument.span.start) return true;
    }
  }
  return false;
}

/** Lexical and completed carriers can advertise the same selected target
 * before or after its exact nominal tokens bind. A different authored
 * Action, argument, role or pending target remains a distinct candidate. */
export function sameWithholdingSource(left: HpsgInstructionWithholdingDaughter | undefined,
  right: HpsgInstructionWithholdingDaughter | undefined): boolean {
  return left === right || !!left && !!right &&
    selectedActionOrigin(left.frame) === selectedActionOrigin(right.frame) &&
    equalStructuredValues(left, right);
}

/** The original completed medication-dose Object selects its standing
 * administration without choosing an amount, clock, or anatomical site. */
export function wholeMedicationNominal(hold: HpsgInstructionWithholdingDaughter | undefined,
  action: AdviceFrame | undefined, end: number): boolean {
  const object = action?.args[0];
  return !!hold && !!action && !hold.adviceOnly && !hold.calendarAdviceOnly && !hold.requiresNegation &&
    !Object.keys(hold.target).length &&
    !action.modality && !action.polarity && action.predicate.semanticClass === "withhold-administration" &&
    selectedActionDescendsFrom(hold.frame, action) && hold.frame.args[0] === object &&
    object?.role === AdviceArgumentRole.Object && object.conceptId === "medication-dose" &&
    !object.relation && !object.quantity && object.span?.end === end;
}

/** An explicit negative Method can emit its own empty target without
 * selecting a dose, Clock, nominal, or another clause's recipient. */
export function emptyNegativeWithholding(target: HpsgInstructionWithholdingDaughter, owner: AdviceFrame): boolean {
  return !target.target.site && localNegativeWithholding(target, owner);
}

/** A selected anatomical argument may also be projected onto this same
 * negative Action's target. It supplies no independent Dose or Time. */
export function localNegativeWithholding(target: HpsgInstructionWithholdingDaughter, owner: AdviceFrame): boolean {
  if (owner.polarity !== AdvicePolarity.Negate || selectedActionOrigin(target.frame) !== selectedActionOrigin(owner))
    return false;
  for (const key in target)
    if (key !== "frame" && key !== "target" && target[key as keyof typeof target] !== undefined) return false;
  for (const key in target.target)
    if (key !== "site" && target.target[key as keyof typeof target.target] !== undefined) return false;
  if (!target.target.site) return true;
  const coding = target.target.site.coding, site = owner.args[0];
  return owner.args.length === 1 && site.role === AdviceArgumentRole.Site && site.span?.end === owner.span.end &&
    !!coding?.code && coding.code === site.coding?.code && coding.system === site.coding.system;
}

type Target = NonNullable<HpsgClinicalAdjunctFeature["conditionTarget"]>;
type WithholdingCalendarConstraint = NonNullable<HpsgTemporalValence["constraints"]>[number];

export interface WithholdingCalendarOccurrence {
  owner: AdviceFrame;
  daughter: HpsgInstructionWithholdingDaughter;
  constraints: readonly WithholdingCalendarConstraint[];
}

// Target refinements retain the original written source list. Identity
// distinguishes it from another branch with exactly the same endpoints.
const originalCalendarOccurrences = new WeakMap<readonly TextRange[], WithholdingCalendarOccurrence>();
export function publishWithholdingCalendarOccurrence(target: Target, occurrence: WithholdingCalendarOccurrence): void {
  if (target.sourceActionRanges) originalCalendarOccurrences.set(target.sourceActionRanges, occurrence);
}
export function withholdingCalendarOccurrence(target: Target | undefined): WithholdingCalendarOccurrence | undefined {
  return target?.sourceActionRanges && originalCalendarOccurrences.get(target.sourceActionRanges);
}
export function retainsWithholdingCalendarOwner(occurrence: WithholdingCalendarOccurrence, frame: AdviceFrame): boolean {
  return selectedActionDescendsFrom(frame, occurrence.owner) ||
    selectedActionDescendsFrom(frame, occurrence.daughter.frame);
}

/** The original withholding Object selected each of these complete,
 * unqualified Clock or named daypart positions in one conjunction. */
export function selectedWithholdingClockGroup(target: Target): readonly Target[] | undefined {
  const members = target.members;
  if (!members || members.length < 2 || target.dose || target.site || target.condition ||
      target.hasUnconsumedSource || target.allocationUnresolved || target.durationBounded) return;
  for (const member of members) {
    if (member.timeOfDay?.length === 1 && equalStructuredValues(member, { timeOfDay: member.timeOfDay })) continue;
    if (member.clockRanges?.length === 1 && member.when?.length &&
        equalStructuredValues(member, { clockRanges: member.clockRanges, when: member.when })) continue;
    return;
  }
  return members;
}

/** Original Clock that was proved to fill all positions of one measured
 * withholding target. A different occurrence with the same values is not
 * this receipt. The terminal lexical and joined forms share this target. */
const measuredTargetClocks = new WeakMap<Target, AdviceFrame>();
export function registerMeasuredTargetClock(target: HpsgInstructionWithholdingDaughter, owner: AdviceFrame): void {
  measuredTargetClocks.set(target.target, selectedActionOrigin(owner));
}
export function ownsMeasuredTargetClock(target: HpsgInstructionWithholdingDaughter, owner: AdviceFrame): boolean {
  return measuredTargetClocks.get(target.target) === selectedActionOrigin(owner) &&
    selectedActionOrigin(target.frame) === selectedActionOrigin(owner);
}

interface Occurrence {
  positions?: number[];
  cadence?: AdviceArgument;
  site?: boolean;
  nominal?: boolean;
  amounts?: Set<AdviceArgument>;
}

/** One binding/closure only. Equal spans share eligibility, never frame order
 * or arguments across spans. Only the first frame can own the cadence. */
export class WithholdingSources {
  private readonly spans = new Map<number, Map<number, Occurrence>>();
  private readonly amounts = new Map<number, Map<string, AdviceArgument>>();
  private readonly common = new Map<readonly TextRange[], Set<AdviceArgument> | true>();

  constructor(ranges?: readonly TextRange[]) {
    if (ranges) for (const range of ranges) this.add(range);
  }

  private add({ start, end }: TextRange): Occurrence {
    let ends = this.spans.get(start);
    if (!ends) this.spans.set(start, ends = new Map());
    const row: Occurrence = {};
    ends.set(end, row);
    return row;
  }

  at({ start, end }: TextRange): Occurrence | undefined {
    return this.spans.get(start)?.get(end);
  }

  /** The same immutable Action list serves every recipient of a calendar.
   * Post original positions, so source list order can never select a
   * different first frame. A missing source does not nominate any frame. */
  private static readonly postings = new WeakMap<readonly AdviceFrame[], WithholdingSources>();
  private readonly selections = new WeakMap<readonly TextRange[], {
    first?: AdviceFrame; origins: Set<AdviceFrame>;
  }>();

  static selected(frames: readonly AdviceFrame[] | undefined, ranges: readonly TextRange[] | undefined) {
    if (!frames?.length || !ranges?.length) return;
    let sources = this.postings.get(frames);
    if (!sources) {
      sources = new WithholdingSources();
      for (let i = 0; i < frames.length; i++) {
        const span = frames[i].span;
        const row = sources.at(span) ?? sources.add(span);
        (row.positions ??= []).push(i);
      }
      this.postings.set(frames, sources);
    }
    let selection = sources.selections.get(ranges);
    if (!selection) {
      let first = frames.length;
      const origins = new Set<AdviceFrame>(), seen = new Set<Occurrence>();
      for (const range of ranges) {
        const row = sources.at(range);
        if (!row?.positions || seen.has(row)) continue;
        seen.add(row);
        first = Math.min(first, row.positions[0]);
        for (const index of row.positions) origins.add(selectedActionOrigin(frames[index]));
      }
      selection = { first: first < frames.length ? frames[first] : undefined, origins };
      sources.selections.set(ranges, selection);
    }
    return selection;
  }

  static covers(frames: readonly AdviceFrame[], ranges: readonly TextRange[]): boolean {
    const sources = new WithholdingSources();
    for (const frame of frames) sources.add(frame.span);
    for (const range of ranges) if (!sources.at(range)) return false;
    return true;
  }

  static nominal(frames: readonly AdviceFrame[]): WithholdingSources {
    const sources = new WithholdingSources();
    for (const frame of frames) {
      let row = sources.at(frame.span);
      if (!row) {
        row = sources.add(frame.span);
        row.cadence = frame.args.find(isCadenceArgument);
      }
      for (const argument of frame.args) {
        const nominal = argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme;
        if (nominal) row.nominal = true;
        if (nominal || argument.role === AdviceArgumentRole.Site) row.site = true;
        const q = argument.quantity;
        if (!q || q.value === undefined || Number.isNaN(q.value) || !q.unit || q.range || q.comparator ||
            !(argument.role === AdviceArgumentRole.Amount ||
              nominal && (argument.conceptId === "medication-dose" || argument.conceptId === "product"))) continue;
        // Intern the exact scalar pair once so intersections use a single key.
        let units = sources.amounts.get(q.value);
        if (!units) sources.amounts.set(q.value, units = new Map());
        if (!units.has(q.unit)) units.set(q.unit, argument);
        if (!row.amounts) row.amounts = new Set();
        row.amounts.add(units.get(q.unit)!);
      }
    }
    return sources;
  }

  supports(selected: Target, target: Target): boolean {
    const ranges = selected.sourceActionRanges!;
    if (selected.site) return ranges.every(range => this.at(range)?.site);
    const dose = selected.dose!;
    const amount = this.amounts.get(dose.value!)?.get(dose.unit!);
    const shared = !!(target.members && target.clockRanges?.length && ranges === target.sourceActionRanges);
    if (ranges.length === 1) {
      const row = this.at(ranges[0]);
      return !!(shared && row?.nominal || amount && row?.amounts?.has(amount));
    }
    // All selectors referencing this list have the same parent. A shared
    // nominal licenses any dose at its own span only. Intersect the remaining
    // distinct spans once, probing no more than the smaller set per step.
    let common = this.common.get(ranges);
    if (!common) {
      common = true;
      const seen = new Set<Occurrence>();
      for (const range of ranges) {
        const row = this.at(range);
        if (row && (seen.has(row) || shared && row.nominal)) continue;
        if (!row?.amounts) { common = new Set(); break; }
        seen.add(row);
        if (common === true) common = row.amounts;
        else {
          const keep = new Set<AdviceArgument>();
          const other = row.amounts;
          const smaller = common.size < other.size ? common : other;
          for (const key of smaller) if (common.has(key) && other.has(key)) keep.add(key);
          common = keep;
          if (!common.size) break;
        }
      }
      this.common.set(ranges, common);
    }
    return common === true || !!amount && common.has(amount);
  }
}

/** Completion uses the exact intrinsic target tokens and this sign's own
 * selected tokens. A latent target becomes complete once every authored
 * target range is one of those tokens; the check contributes no clinical
 * operation or administration by itself. */
export function completeWithholdingSign<T extends Pick<HpsgSign, "synsem"> & {
  readonly tokens: SourceVector<SourceToken>;
}>(sign: T): T {
  const members = sign.synsem.valence.instructionWithholding;
  if (!members?.length) return sign;
  let needsCheck = false;
  for (let i = 0; i < members.length; i++) {
    if (members[i].requiresNegation && !members[i].targetComplete) { needsCheck = true; break; }
  }
  if (!needsCheck) return sign;
  const owned = new Map<number, Set<number>>();
  const source = new SourceCursor(sign.tokens);
  for (let token = source.next(); token !== undefined; token = source.next()) {
    let ends = owned.get(token.sourceStart);
    if (!ends) owned.set(token.sourceStart, ends = new Set());
    ends.add(token.sourceEnd);
  }
  const ownsRange = (range: TextRange) => owned.get(range.start)?.has(range.end) === true;
  let changed = false;
  const selected = members.map(member => {
    if (member.targetComplete || !member.targetSource?.length || !member.targetSource.every(ownsRange)) return member;
    changed = true;
    return Object.assign({}, member, { targetComplete: true as const });
  });
  return changed ? Object.assign({}, sign, {
    synsem: Object.assign({}, sign.synsem, {
      valence: Object.assign({}, sign.synsem.valence, { instructionWithholding: selected })
    })
  }) : sign;
}

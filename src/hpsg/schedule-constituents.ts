import type { HpsgChartContext } from "./chart";
import type { NativeUnificationSource } from "./unification";
import { nativeSourceMeaning, nativeSourceIdentity, completeCoverage } from "./source-history";
import { evidenceLength } from "./evidence-history";
import type { HpsgMotherAcceptance, HpsgSign, HpsgType } from "./signature";

/** A fully occupied source path is determined by a start, an end, and
 * the lexical alternatives it takes in place of the chart's first edge
 * at each position. Edges are actual signs, never hashes or token text.
 * No proof lists are concatenated for speculative joins. */
interface Path {
  sign: HpsgSign | NativeUnificationSource;
  deviations: Edges;
  independent: boolean;
  unheaded: boolean;
  position?: Position;
  measured: number;
}

// Store only non-default lexical choices, as a persistent radix tree.
// Each leaf is unique to its actual sign. The highest differing bit of
// the two extreme token indices fixes the split regardless of bracketing.
// Concatenation touches at most one spine (array indices have 32 bits).
interface Edges {
  first: number;
  last: number;
  height: number;
  left?: Edges;
  right?: Edges;
  joins?: Map<Edges, Edges>;
}
const basePath: Edges = { first: -1, last: -1, height: 0 };

function join(a: Edges, b: Edges, create: boolean, observe?: HpsgMotherAcceptance["observeLive"],
  write?: HpsgChartContext["writeLiveProperty"]): Edges | undefined {
  if (a === basePath) return b;
  if (b === basePath) return a;
  const height = 32 - Math.clz32(a.first ^ b.last);
  let left = a, right = b;
  if (a.height === height) {
    const tail = join(a.right!, b, create, observe, write);
    if (!tail) return;
    left = a.left!;
    right = tail;
  } else if (b.height === height) {
    const head = join(a, b.left!, create, observe, write);
    if (!head) return;
    left = head;
    right = b.right!;
  }
  const joins = left.joins;
  if (joins) observe?.(() => joins.get(right), joins, right);
  else observe?.(() => left.joins, left, "joins");
  const prior = joins?.get(right);
  if (prior || !create) return prior;
  const edges = { first: left.first, last: right.last, height, left, right };
  if (!left.joins) {
    left.joins = new Map();
    write?.(left, "joins", undefined, left.joins);
  }
  left.joins.set(right, edges);
  write?.(left.joins, right, prior, edges);
  return edges;
}

const times = new Set(["timeOfDay", "sourceRanges", "treatmentStartOffsetDays",
  "phaseStartReference", "duration", "durationUnit", "durationMax", "durationMaxUnit",
  "durationComparator", "timingCode", "period", "periodUnit", "periodMax",
  "frequency", "frequencyMax", "frequencyWithinDay", "count", "countMax", "attachmentClass"]);
const valence = new Set(["temporal", "site"]);
const content = new Set(["clauseKind", "coordinationMarker", "instructionRelationMarkers"]);
const temporal = new Set(["clocks", "durations", "doseRanges", "recurrenceRanges",
  "independentPhaseOrigin", "independentCadence", "independentFrequency", "countCadences"]);

function only<T extends object>(value: T, allowed: ReadonlySet<string>): boolean {
  for (const key in value) if (value[key] !== undefined && !allowed.has(key)) return false;
  return true;
}

/** One route/site, amount and marker at most. No Action can acquire a
 * clock, rescope a duration or discharge a sequence marker. Each successful
 * merge therefore takes the same optional scalars and stable ordered unions.
 * Relative clocks, event anchors, provisional cadence and divided doses
 * retain their ordinary dependency-sensitive construction. */
function independentFeatures(sign: HpsgSign | NativeUnificationSource): boolean {
  const meaning = nativeSourceMeaning(sign);
  // Retained Action and Procedure sources carry actual Action/directive
  // columns, which the original scalar-only allowed-field equation rejects.
  if (!("valence" in meaning)) return false;
  const { head, valence: v, cont, nonlocal } = meaning;
  const { dose, schedule, route } = head, time = v.temporal, site = v.site;
  if (head.method || nonlocal?.scopeRequirements?.length ||
      !only(v, valence) || !only(cont, content) || time && !only(time, temporal) ||
      schedule && (schedule.attachmentClass === "procedure" || !only(schedule, times)) ||
      dose && (dose.actionBinding || dose.attachmentClass === "procedure" ||
        dose.clinicalQuantity || dose.divisionCount !== undefined || dose.unresolvedAmount) ||
      route?.attachmentClass === "procedure" ||
      site && (site.actionOwner || site.administrationOwner || site.destination || site.distributive ||
        site.attachmentClass === "procedure" || site.treatmentLocus || site.restrictions?.length || site.coordination) ||
      cont.coordinationMarker?.implicit) return false;
  return true;
}

/** Independent scalar timing with at most its own unbound Amount.
 * The path's marker arity and contiguous token coverage are separate
 * obligations. Do not traverse clock or source histories here. */
function scalarSlots(sign: HpsgSign | NativeUnificationSource): boolean {
  const meaning = nativeSourceMeaning(sign);
  const head = "procedure" in meaning ? meaning.procedure.head : meaning.head;
  const site = "valence" in meaning ? meaning.valence.site : "procedure" in meaning ? undefined : meaning.site;
  const marker = "valence" in meaning ? meaning.cont.coordinationMarker : "procedure" in meaning ? undefined : meaning.incoming;
  const temporal = "valence" in meaning ? meaning.valence.temporal : undefined;
  return !head?.route && !site && !marker && !temporal?.clocks?.length && !head?.schedule?.timeOfDay?.length;
}

export function scalarScheduleOperand(sign: HpsgSign | NativeUnificationSource): boolean {
  const meaning = nativeSourceMeaning(sign);
  const head = "procedure" in meaning ? meaning.procedure.head : meaning.head;
  return !!head?.schedule && scalarSlots(sign) &&
    (sign.type === "schedule-sign" || sign.type === "clause-sign" || sign.type === "head-marker-phrase") &&
    independentFeatures(sign);
}

/** Without an Amount the measured abbreviation reading is unavailable.
 * Neither daughter can supply a selector or a provisional frequency,
 * so mergeSchedule requires scalar agreement before any path lookup. */
export function fixedScheduleFrequency(sign: HpsgSign | NativeUnificationSource): number | undefined {
  const meaning = nativeSourceMeaning(sign);
  if (!("valence" in meaning)) return;
  const { head, valence } = meaning;
  const frequency = head.schedule?.frequency, time = valence.temporal;
  if (frequency !== undefined && time?.independentCadence && time.independentFrequency &&
      !head.dose && scalarScheduleOperand(sign)) return frequency;
}

function independent(sign: HpsgSign | NativeUnificationSource): boolean {
  if (!independentFeatures(sign)) return false;
  const meaning = nativeSourceMeaning(sign);
  if (!("valence" in meaning)) return false;
  const { cont, valence: { temporal: time } } = meaning;
  const relations = cont.instructionRelationMarkers;
  if (relations && (relations.length !== 1 || relations[0].implicit ||
      relations[0].kind !== "then" || cont.coordinationMarker)) return false;
  if (time?.clocks) for (const clock of time.clocks)
    if (clock.relation || clock.owner || clock.selectedScope === "procedure") return false;
  if (sign.span.start === sign.span.end || !Number.isSafeInteger(sign.score) || !completeCoverage(sign)) return false;
  return true;
}

/** A scalar path with no Action, Method or Amount has no endpoint
 * for any explicit Then. Each lexical edge contributes at most one
 * such marker. Their stable ordered union and schedule slots are
 * independent of bracketing, even across several markers. Keep this
 * proof separate from the single-marker measured domain. */
function unheadedOperand(sign: HpsgSign | NativeUnificationSource): boolean {
  const meaning = nativeSourceMeaning(sign);
  const head = "procedure" in meaning ? meaning.procedure.head : meaning.head;
  return !head?.dose && (!("valence" in meaning) || !meaning.valence.temporal?.doseRanges?.length) && scalarSlots(sign);
}

/** Unheaded Day and Time arguments have a second associative domain.
 * A path here contains only direct, unowned temporal arguments in
 * source order. Keep each lexical identity in the existing edge proof. */
interface Position {
  start: number;
  end: number;
  day: boolean;
  clock: boolean;
  event: boolean;
  marker: boolean;
  days: boolean;
  clocks: boolean;
}
const positionHeads = new Set(["schedule"]);
const positionValues = new Set(["dayOfWeek", "timeOfDay", "when", "sourceRanges"]);
const positionSchedules = new Set([...positionValues, "attachmentClass"]);
const positionContent = new Set(["clauseKind", "coordinationMarker", "instructionRelationMarkers", "eventSyntax", "eventSelections"]);
const positionValence = new Set(["temporal"]);
const positionTemporal = new Set(["clocks", "constraints", "eventAnchors"]);
const positionNonlocal = new Set(["scopeRequirements"]);

function argument(sign: HpsgSign | NativeUnificationSource): Position | undefined {
  if (sign.type !== "schedule-sign" && sign.type !== "event-complement-phrase" &&
      sign.type !== "connector-sign" && sign.type !== "head-marker-phrase") return undefined;
  const meaning = nativeSourceMeaning(sign);
  if (!("valence" in meaning)) return;
  const { head, valence, cont, nonlocal } = meaning;
  const t = valence.temporal, s = head.schedule, m = cont.coordinationMarker;
  if (!only(head, positionHeads) || !only(valence, positionValence) ||
      !only(cont, positionContent) || nonlocal && (!only(nonlocal, positionNonlocal) ||
        nonlocal.scopeRequirements?.length) || cont.clauseKind && cont.clauseKind !== "administration" ||
      t && !only(t, positionTemporal) || s && !only(s, sign.type === "head-marker-phrase" ? positionSchedules : positionValues) ||
      m && (!m.sourceRange || m.coordination !== "conjunction")) return undefined;
  // Punctuation can carry a conjunction and a pending sequence at the
  // same occurrence. Only a temporal binder may close either of these
  // on a path with no action, cadence, amount or duration.
  const links = cont.instructionRelationMarkers;
  if (m?.implicit || links?.length) {
    const edge = links?.[0], range = m?.sourceRange;
    if (!m?.implicit || !range || !edge?.implicit || edge.kind !== "then" || links!.length !== 1 ||
        edge.sourceRange.start !== range.start || edge.sourceRange.end !== range.end) return undefined;
  }
  if (sign.span.start === sign.span.end || !Number.isSafeInteger(sign.score) || !completeCoverage(sign)) return;
  const d = t?.constraints?.[0], c = t?.clocks?.[0], e = t?.eventAnchors?.[0];
  if (sign.type === "connector-sign") {
    if (s || t || cont.eventSelections || cont.eventSyntax) return undefined;
  } else {
    const calendar = sign.type === "head-marker-phrase";
    const time = c ?? e, fields = Number(!!d) + Number(!!time);
    if (m || !s || !fields || s.sourceRanges?.length !== fields || !t || c && e ||
        (calendar ? !d || s.attachmentClass === "procedure" : fields !== 1) ||
        (s.dayOfWeek?.length ?? 0) !== Number(!!d) ||
        (s.timeOfDay?.length ?? 0) !== Number(!!c) ||
        (s.when?.length ?? 0) !== Number(!!e)) return undefined;
    if (d && (t.constraints!.length !== 1 || d.owner || d.argument || d.selectedScope ||
        d.value.dayOfWeek?.length !== 1 || d.value.dayOfWeek[0] !== s.dayOfWeek![0] ||
        !only(d.value, positionValues))) return undefined;
    if (c && (t.clocks!.length !== 1 || c.owner || c.relation || c.selectedScope && (!calendar || c.selectedScope === "procedure") ||
        c.values.length !== 1 || c.values[0] !== s.timeOfDay![0])) return undefined;
    if (e && (t.eventAnchors!.length !== 1 || e.owner || e.administration || e.selectedScope && (!calendar || e.selectedScope === "procedure") ||
        e.event !== s.when![0])) return undefined;
    if (cont.eventSelections || cont.eventSyntax) {
      const x = cont.eventSelections?.[0];
      if (!e || !x || cont.eventSelections!.length !== 1 || cont.eventSyntax?.kind !== "phrase" ||
          cont.eventSyntax.selection !== x || x.owner || x.administration || x.condition ||
          x.representation !== "schedule" || x.immediateBase || x.inheritedAdministration ||
          !x.timing || x.timing.anchors?.length !== 1 || x.timing.anchors[0].sourceRange !== e.sourceRange ||
          x.timing.anchors[0].event !== e.event || x.timing.schedule.activityTiming?.length ||
          x.daughters.some(v => v.nominal.action)) return undefined;
    }
    // A selected Calendar is an indivisible argument. Its governor
    // belongs to the Day extent while the nominal keeps its own source.
    if (d && time && d.sourceRange.start < time.sourceRange.end && time.sourceRange.start < d.sourceRange.end)
      return undefined;
    let matchedDay = false, matchedTime = false;
    for (const range of s.sourceRanges) {
      if (time && time.sourceRange.start === range.start && time.sourceRange.end === range.end) {
        matchedTime = true;
        continue;
      }
      if (!d || d.sourceRange.end !== range.end || d.sourceRange.start > range.start ||
          d.sourceRange.start < range.start && !calendar) return undefined;
      matchedDay = true;
    }
    if (!!d !== matchedDay || !!time !== matchedTime) return undefined;
  }
  const source = m?.sourceRange ?? (c ?? e)?.sourceRange ?? d?.sourceRange;
  return { start: Math.min(source?.start ?? Infinity, d?.sourceRange.start ?? Infinity),
    end: Math.max(source?.end ?? -1, d?.sourceRange.end ?? -1),
    day: !!d, clock: !!c, event: !!e, marker: !!m, days: false, clocks: false };
}

/** A single conjunction can bind Day or Clock daughters. If both could
 * claim it, preserve all bracketings. Otherwise the innermost edge with
 * a daughter on each side closes it, independently of grouping. Direct
 * schedule Events cannot close an instruction coordinator. */
function positionJoin(a: Position | undefined, b: Position | undefined): Position | undefined {
  if (!a || !b || a.end > b.start || a.marker && b.marker ||
      a.clock && b.event || a.event && b.clock) return undefined;
  const marker = a.marker || b.marker;
  const days = a.days || b.days || a.day && b.day;
  const clocks = a.clocks || b.clocks || a.clock && b.clock;
  if (marker && days && clocks) return undefined;
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end),
    day: a.day || b.day, clock: a.clock || b.clock, event: a.event || b.event,
    marker, days, clocks };
}

// Unowned Event positions can share the same lexical path with a
// fixed Amount, Course and their open link slots. Equal scalars
// coalesce while the actual ordered source occurrences are retained.
// Without a selecting head there is no Action, cadence, alternative,
// Clock or unresolved scope whose owner could depend on bracketing.
const enum Measure { Event = 1, Amount = 2, Course = 4, Route = 8, Link = 16, Conjunction = 32 }
const scalar = new Set(["value", "unit"]);
const course = new Set(["duration", "durationUnit", "sourceRanges"]);
function measuredArgument(sign: HpsgSign | NativeUnificationSource, plain: boolean, position?: Position): number {
  const meaning = nativeSourceMeaning(sign);
  if (!("valence" in meaning)) return 0;
  const { head, valence, cont } = meaning;
  const { dose, schedule, route } = head, time = valence.temporal;
  if (position?.event && !position.day && !position.marker) {
    const anchor = time!.eventAnchors![0];
    return !anchor.relation && !anchor.onset && !anchor.nominalEllipsis && !anchor.administration &&
      !anchor.owner && !anchor.selectedScope && !anchor.lexicalArgument?.quantity &&
      !cont.eventSelections?.some(e => e.daughters.some(d => d.nominal.administrationRange || d.nominal.actionSynsem))
      ? Measure.Event : 0;
  }
  if (!plain || valence.site || cont.clauseKind && cont.clauseKind !== "administration") return 0;
  if (sign.type === "connector-sign" && !dose && !schedule && !route && !time)
    return cont.coordinationMarker?.coordination === "conjunction" ? Measure.Conjunction :
      cont.instructionRelationMarkers?.length ? Measure.Link : 0;
  if (cont.coordinationMarker || cont.instructionRelationMarkers?.length) return 0;
  if (route) return !dose && !schedule && !time ? Measure.Route : 0;
  if (dose) return sign.type === "dose-sign" && !schedule && only(dose, scalar) &&
    dose.value !== undefined && time?.doseRanges?.length === 1 && !time.durations && !time.clocks &&
    !time.recurrenceRanges ? Measure.Amount : 0;
  return sign.type === "schedule-sign" && schedule?.duration !== undefined && only(schedule, course) &&
    time?.durations?.length === 1 && time.durations[0].kind === "duration" && !time.durations[0].selectedScope &&
    !time.doseRanges && !time.clocks && !time.recurrenceRanges ? Measure.Course : 0;
}

function measuredJoin(a: Path, b: Path): number {
  if (!a.measured || !b.measured) return 0;
  const shared = a.measured & b.measured & ~Measure.Event;
  if (shared) {
    if (shared & ~(Measure.Amount | Measure.Course)) return 0;
    const x = nativeSourceMeaning(a.sign), y = nativeSourceMeaning(b.sign);
    const left = "procedure" in x ? x.procedure.head : x.head;
    const right = "procedure" in y ? y.procedure.head : y.head;
    // Both occurrences must already supply the same whole value.
    // Partial units, dependent doses and inferred durations stay open.
    if (shared & Measure.Amount && (!left?.dose?.unit || left.dose.value === undefined ||
        left.dose.unit !== right?.dose?.unit || left.dose.value !== right?.dose?.value)) return 0;
    if (shared & Measure.Course && (!left?.schedule?.durationUnit || left.schedule.duration === undefined ||
        left.schedule.durationUnit !== right?.schedule?.durationUnit ||
        left.schedule.duration !== right?.schedule?.duration)) return 0;
  }
  return a.measured | b.measured;
}

/** A measured right constituent starts a second administration. */
export function amountFollowsMarker(left: HpsgSign["synsem"], right: HpsgSign["synsem"], end: number): boolean {
  for (const dose of left.valence.temporal?.doseRanges ?? []) if (end <= dose.start) return true;
  for (const dose of right.valence.temporal?.doseRanges ?? []) if (end <= dose.start) return true;
  return false;
}

function compatible(a: HpsgSign | NativeUnificationSource, b: HpsgSign | NativeUnificationSource): boolean {
  const x = nativeSourceMeaning(a), y = nativeSourceMeaning(b);
  if (!("valence" in x) || !("valence" in y)) return false;
  if (a.span.end !== b.span.start || x.head.dose && y.head.dose ||
      (x.head.route || x.valence.site) && (y.head.route || y.valence.site)) return false;
  const left = x.cont.coordinationMarker || x.cont.instructionRelationMarkers?.length;
  const right = y.cont.coordinationMarker || y.cont.instructionRelationMarkers?.length;
  if (left && right) return false;
  // A marker can discharge two clocks unless a second administration
  // keeps them separate. Use the actual condition from the binder.
  const marker = x.cont.coordinationMarker ?? y.cont.coordinationMarker;
  if (marker && x.valence.temporal?.clocks?.length && y.valence.temporal?.clocks?.length &&
      (!marker.sourceRange || !amountFollowsMarker(x, y, marker.sourceRange.end))) return false;
  return true;
}

export class ScheduleConstituents {
  readonly accept: HpsgMotherAcceptance;
  private readonly stride: number;
  private readonly first: (HpsgSign | NativeUnificationSource)[] = [];
  private readonly paths = new Map<HpsgSign | NativeUnificationSource, Path | null>();
  private readonly admitted = new Map<number, Map<Edges, Path>>();

  constructor(accept: HpsgMotherAcceptance, limit: number, private readonly write?: HpsgChartContext["writeLiveProperty"]) {
    this.accept = accept;
    this.stride = limit + 1;
  }

  private operand(sign: HpsgSign | NativeUnificationSource): Path | null {
    sign = nativeSourceIdentity(sign);
    this.accept.observeLive?.(() => this.paths.get(sign), this.paths, sign);
    let path = this.paths.get(sign);
    if (path !== undefined) return path;
    const plain = independent(sign), position = argument(sign);
    if (!plain && !position) path = null;
    else {
      const start = sign.span.start;
      const edge = this.first[start] ?? (this.first[start] = sign);
      path = { sign, independent: plain, unheaded: plain && unheadedOperand(sign),
        position, measured: measuredArgument(sign, plain, position), deviations: edge === sign ? basePath :
        { first: start, last: start, height: 0 } };
    }
    this.paths.set(sign, path);
    this.write?.(this.paths, sign, undefined, path);
    return path;
  }

  occupied(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    const key = start * this.stride + end;
    observe?.(() => this.admitted.get(key), this.admitted, key);
    return this.admitted.has(key);
  }

  dominated(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource, type: HpsgType, beforeSelection = false): boolean {
    const key = left.span.start * this.stride + right.span.end;
    const cell = this.admitted.get(key);
    if (!cell) this.accept.observeLive?.(() => this.admitted.get(key), this.admitted, key);
    if (!cell || left.span.end !== right.span.start) return false;
    const a = this.operand(left), b = a && this.operand(right);
    if (!a || !b) return false;
    const edges = join(a.deviations, b.deviations, false, this.accept.observeLive);
    if (edges) this.accept.observeLive?.(() => cell.get(edges), cell, edges);
    const prior = edges && cell.get(edges);
    if (!prior) return false;
    // An unheaded path has no preparation or selector that could
    // change its schedule. Test its rank at the first chart probe.
    if (!(prior.unheaded && a.unheaded && b.unheaded)) {
      if (beforeSelection) {
        if (!prior.measured || prior.measured !== measuredJoin(a, b)) return false;
      } else if (!(prior.independent && a.independent && b.independent && compatible(left, right)) &&
          !(prior.position && positionJoin(a.position, b.position))) return false;
    }
    // A new specific mother can displace an earlier generic derivation.
    // The chart owns the rank test. Its incumbent can only improve.
    const meaning = nativeSourceMeaning(prior.sign);
    if (!("valence" in meaning)) return false;
    return !this.accept.improvesKnown!(type, meaning, right.span.end - left.span.start,
      left.score + right.score + 1,
      ("synsem" in left ? evidenceLength(left) : left.history.proof.length) +
      ("synsem" in right ? evidenceLength(right) : right.history.proof.length) + 1, prior.sign);
  }

  record(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
    result: HpsgSign | NativeUnificationSource): void {
    if (left.span.end !== right.span.start) return;
    const a = this.operand(left), b = a && this.operand(right);
    if (!a || !b) return;
    const plain = a.independent && b.independent && compatible(left, right);
    const unheaded = a.unheaded && b.unheaded;
    const position = positionJoin(a.position, b.position);
    const measured = measuredJoin(a, b);
    if (!plain && !unheaded && !position && !measured) return;
    result = nativeSourceIdentity(result);
    const deviations = join(a.deviations, b.deviations, true, undefined, this.write)!;
    const path = { sign: result, deviations, independent: plain, unheaded, position, measured };
    const oldPath = this.paths.get(result);
    this.paths.set(result, path);
    this.write?.(this.paths, result, oldPath, path);
    const key = left.span.start * this.stride + right.span.end;
    let cell = this.admitted.get(key);
    if (!cell) {
      this.admitted.set(key, cell = new Map());
      this.write?.(this.admitted, key, undefined, cell);
    }
    const prior = cell.get(deviations);
    cell.set(deviations, path);
    this.write?.(cell, deviations, prior, path);
  }
}

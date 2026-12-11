import type { HpsgMotherAcceptance, HpsgSign, HpsgType } from "./signature";

/** A fully occupied source path is determined by a start, an end, and
 * the lexical alternatives it takes in place of the chart's first edge
 * at each position. Edges are actual signs, never hashes or token text.
 * No proof lists are concatenated for speculative joins. */
interface Path {
  sign: HpsgSign;
  deviations: readonly HpsgSign[];
}

const basePath: readonly HpsgSign[] = [];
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
function independent(sign: HpsgSign): boolean {
  const { head, valence: v, cont, nonlocal } = sign.synsem;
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
  const relations = cont.instructionRelationMarkers;
  if (relations && (relations.length !== 1 || relations[0].implicit ||
      relations[0].kind !== "then" || cont.coordinationMarker)) return false;
  if (time?.clocks) for (const clock of time.clocks)
    if (clock.relation || clock.owner || clock.selectedScope === "procedure") return false;
  const used = sign.consumedTokenIndices;
  if (used.length !== sign.span.end - sign.span.start || !used.length || !Number.isSafeInteger(sign.score)) return false;
  for (let i = 0; i < used.length; i++) if (used[i] !== sign.span.start + i) return false;
  return true;
}

function sameEdges(whole: readonly HpsgSign[], a: readonly HpsgSign[], b: readonly HpsgSign[]): boolean {
  if (whole.length !== a.length + b.length) return false;
  for (let i = 0; i < a.length; i++) if (whole[i] !== a[i]) return false;
  for (let i = 0; i < b.length; i++) if (whole[a.length + i] !== b[i]) return false;
  return true;
}

/** A measured right constituent starts a second administration. */
export function amountFollowsMarker(left: HpsgSign["synsem"], right: HpsgSign["synsem"], end: number): boolean {
  for (const dose of left.valence.temporal?.doseRanges ?? []) if (end <= dose.start) return true;
  for (const dose of right.valence.temporal?.doseRanges ?? []) if (end <= dose.start) return true;
  return false;
}

function compatible(a: HpsgSign, b: HpsgSign): boolean {
  const x = a.synsem, y = b.synsem;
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
  private readonly first: HpsgSign[] = [];
  private readonly paths = new Map<HpsgSign, Path | null>();
  private readonly admitted = new Map<number, Path[]>();

  constructor(accept: HpsgMotherAcceptance, limit: number) {
    this.accept = accept;
    this.stride = limit + 1;
  }

  private operand(sign: HpsgSign): Path | null {
    let path = this.paths.get(sign);
    if (path !== undefined) return path;
    if (!independent(sign)) path = null;
    else {
      const start = sign.span.start;
      const edge = this.first[start] ?? (this.first[start] = sign);
      path = { sign, deviations: edge === sign ? basePath : [sign] };
    }
    this.paths.set(sign, path);
    return path;
  }

  dominated(left: HpsgSign, right: HpsgSign, type: HpsgType): boolean {
    const cell = this.admitted.get(left.span.start * this.stride + right.span.end);
    if (!cell || !compatible(left, right)) return false;
    const a = this.operand(left), b = a && this.operand(right);
    if (!a || !b) return false;
    for (const prior of cell) {
      if (!sameEdges(prior.deviations, a.deviations, b.deviations)) continue;
      // A new specific mother can displace an earlier generic derivation.
      // The chart owns the rank test. Its incumbent can only improve.
      return !this.accept.improvesKnown!(type, prior.sign.synsem, right.span.end - left.span.start,
        left.score + right.score + 1, left.evidence.length + right.evidence.length + 1, prior.sign);
    }
    return false;
  }

  record(left: HpsgSign, right: HpsgSign, result: HpsgSign): void {
    if (!compatible(left, right)) return;
    const a = this.operand(left), b = a && this.operand(right);
    if (!a || !b) return;
    const x = a.deviations, y = b.deviations;
    const deviations = !x.length ? y : !y.length ? x : x.concat(y);
    const path = { sign: result, deviations };
    this.paths.set(result, path);
    const key = left.span.start * this.stride + right.span.end;
    const cell = this.admitted.get(key);
    if (!cell) this.admitted.set(key, [path]);
    else {
      for (let i = 0; i < cell.length; i++) {
        if (sameEdges(cell[i].deviations, x, y)) { cell[i] = path; return; }
      }
      cell.push(path);
    }
  }
}

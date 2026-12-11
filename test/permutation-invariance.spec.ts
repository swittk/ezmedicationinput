import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";
import { getDosageCondition, getDosageExcludedDates, getDosageExcludedWeekdays } from "../src/dosage-course";
import { createBoundaryPlan } from "../src/regimen/planner";
import type { AdviceFrame, ParseOptions } from "../src/types";

type Result = ReturnType<typeof parseSig>;

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length < 2) return [Array.from(values)];
  return values.flatMap((value, index) =>
    permutations([...values.slice(0, index), ...values.slice(index + 1)])
      .map((tail) => [value, ...tail])
  );
}

function permutationSurfaces(parts: readonly string[]): string[] {
  return permutations(parts).map((parts) => parts.join(" "));
}

function codeable(concept: any): string | undefined {
  const coding = concept?.coding?.[0];
  if (coding?.code) return `${coding.system ?? ""}|${coding.code}`;
  return concept?.text?.toLowerCase();
}

function quantity(value: any): unknown {
  return value ? { value: value.value, unit: value.unit } : undefined;
}

function canonicalFingerprint(result: Result): unknown {
  const repeat = result.fhir.timing?.repeat;
  const dose = result.fhir.doseAndRate?.[0];
  return {
    count: result.count,
    method: codeable(result.fhir.method),
    route: codeable(result.fhir.route),
    site: codeable(result.fhir.site),
    dose: dose?.doseQuantity
      ? { quantity: quantity(dose.doseQuantity) }
      : dose?.doseRange
        ? { range: { low: quantity(dose.doseRange.low), high: quantity(dose.doseRange.high) } }
        : undefined,
    timing: repeat ? {
      frequency: repeat.frequency,
      frequencyMax: repeat.frequencyMax,
      period: repeat.period,
      periodMax: repeat.periodMax,
      periodUnit: repeat.periodUnit,
      when: [...(repeat.when ?? [])].sort(),
      dayOfWeek: [...(repeat.dayOfWeek ?? [])].sort(),
      timeOfDay: [...(repeat.timeOfDay ?? [])].sort()
    } : undefined,
    prn: result.fhir.asNeeded === true,
    reasons: [...(result.fhir.asNeededFor ?? [])].map(codeable).sort(),
    leftover: result.meta.leftoverText
  };
}

function action(result: Result, predicate: string): AdviceFrame | undefined {
  return result.meta.canonical.clauses
    .flatMap((clause) => clause.instructionGraph?.actions ?? [])
    .find((frame) => frame.predicate.lemma === predicate);
}

function semanticArgument(frame: AdviceFrame | undefined, role: string): unknown {
  const arg = frame?.args.find((candidate) => candidate.role === role);
  if (!arg) return undefined;
  return {
    role: arg.role,
    coding: arg.coding?.code ? `${arg.coding.system ?? ""}|${arg.coding.code}` : arg.conceptId,
    normalized: arg.coding?.code || arg.conceptId ? undefined : arg.normalized ?? arg.text
  };
}

function warningFingerprint(result: Result, fronted: boolean): unknown {
  const graph = result.meta.canonical.clauses[0]?.instructionGraph;
  const frame = graph?.actions[0];
  expect(graph?.actions).toHaveLength(1);
  if (fronted) {
    expect(frame?.args).toEqual([]);
    expect(frame?.relation).toBeUndefined();
    expect(graph?.relations).toMatchObject([{ kind: "before", toActionIndex: 0,
      text: "ก่อนว่ายน้ำ", span: { start: 0, end: 11 } }]);
  } else {
    expect(graph?.relations ?? []).toEqual([]);
    expect(frame?.args).toHaveLength(1);
  }
  const edge = graph?.relations?.[0];
  const activity = fronted ? edge?.conditionTiming : frame?.args[0];
  expect(activity).toMatchObject({ role: "activity", text: "ว่ายน้ำ", relation: "before",
    normalized: "swimming", conceptId: "swimming",
    span: fronted ? { start: 4, end: 11 } : { start: 18, end: 25 } });
  return {
    predicate: frame?.predicate.lemma,
    polarity: frame?.polarity,
    modality: frame?.modality,
    relation: fronted ? edge?.kind : frame?.relation,
    activity: { role: activity?.role, coding: activity?.coding?.system + "|" + activity?.coding?.code },
    opaque: graph?.opaqueSpans?.length ?? 0,
    complete: graph?.coverage?.complete
  };
}

function procedureFingerprint(result: Result): unknown {
  const frame = action(result, "wash");
  return {
    globalMethod: codeable(result.fhir.method),
    globalSite: codeable(result.fhir.site),
    predicate: frame?.predicate.lemma,
    relation: frame?.relation,
    site: semanticArgument(frame, "site"),
    activity: semanticArgument(frame, "activity")
  };
}

function parseAll(surfaces: readonly string[], options?: ParseOptions): Result[] {
  return surfaces.map((value) => parseSig(value, options));
}

function expectCanonicalInvariant(results: readonly Result[]): void {
  const expected = canonicalFingerprint(results[0]);
  for (const result of results.slice(1)) expect(canonicalFingerprint(result)).toEqual(expected);
}

describe("HPSG permutation invariance", () => {
  it("keeps every site/schedule ordering invariant around an Apply head", () => {
    const variants = permutationSurfaces(["apply", "to lesion", "twice daily"]);
    expect(variants).toHaveLength(6);
    expectCanonicalInvariant(parseAll(variants));
  });

  it("keeps every event-timing/site ordering invariant around an Instill head", () => {
    const variants = permutationSurfaces(["instill", "right eye", "at bedtime"]);
    expect(variants).toHaveLength(6);
    expectCanonicalInvariant(parseAll(variants));
  });

  it("keeps all 24 head/dose/schedule/PRN orders invariant", () => {
    const variants = permutationSurfaces([
      "take", "1 tab", "every 6 hours", "as needed for pain"
    ]);
    expect(variants).toHaveLength(24);
    expectCanonicalInvariant(parseAll(variants, { context: { dosageForm: "tablet" } }));
  });

  it("keeps all 24 code-switched ocular head/site/dose/qHS orders invariant", () => {
    const variants = permutationSurfaces(["หยอด", "OU", "1 drop", "qhs"]);
    expect(variants).toHaveLength(24);
    expectCanonicalInvariant(parseAll(variants, { locale: "th" }));
  });

  it("keeps every plain Thai prohibition/BEFORE order invariant", () => {
    const surfaces = permutationSurfaces(["ห้ามรับประทาน", "ก่อนว่ายน้ำ"]);
    expect(surfaces).toHaveLength(2);
    const variants = parseAll(surfaces, { locale: "th" });
    const postposed = warningFingerprint(variants[0], false);
    expect(warningFingerprint(variants[1], true)).toEqual(postposed);
    expect(postposed).toMatchObject({
      predicate: "take",
      polarity: "negate",
      relation: "before",
      activity: { role: "activity", coding: "http://snomed.info/sct|20461001" },
      opaque: 0,
      complete: true
    });
  });

  it("keeps every procedure-local WASH/AFTER-use order invariant", () => {
    const surfaces = permutationSurfaces(["wash hands", "after use"]);
    expect(surfaces).toHaveLength(2);
    const variants = parseAll(surfaces);
    expect(procedureFingerprint(variants[1])).toEqual(procedureFingerprint(variants[0]));
    expect(procedureFingerprint(variants[0])).toMatchObject({
      globalMethod: undefined,
      globalSite: undefined,
      predicate: "wash",
      relation: "after",
      activity: { role: "activity" }
    });
  });

  it("keeps all 24 clinician Thai modal/timing/PRN/dose orders invariant", () => {
    const surfaces = permutationSurfaces([
      "ควรกิน", "ก่อนอาหารเย็น", "เมื่อมีอาการ", "วันละ 1 เม็ด"
    ]);
    expect(surfaces).toHaveLength(24);
    const variants = parseAll(surfaces, { locale: "th" });
    expectCanonicalInvariant(variants);
    for (const result of variants) {
      const take = action(result, "take");
      expect(take).toMatchObject({ modality: "should" });
      expect(result.fhir.timing?.repeat?.when).toEqual(["ACV"]);
      expect(result.meta.canonical.clauses[0]?.instructionGraph?.coverage?.complete).toBe(true);
    }
    const original = parseSig(
      "ควรกินก่อนอาหารเย็นเมื่อมีอาการ วันละ 1 เม็ด",
      { locale: "th" }
    );
    const take = action(original, "take");
    expect(take).toMatchObject({ modality: "should", relation: "before" });
    expect(take?.args.find((arg) => arg.role === "time")?.normalized).toBe("CV");
    expect(original.longText).toBe(
      "ควรรับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนอาหารเย็น ใช้เมื่อมีอาการ."
    );
  });

  it("does not collapse genuinely sequence-changing permutations", () => {
    const forward = parseSig("wash hands then wait 5 minutes");
    const reverse = parseSig("wait 5 minutes then wash hands");
    const order = (result: Result) => result.meta.canonical.clauses
      .flatMap((clause) => clause.instructionGraph?.actions ?? [])
      .map((frame) => frame.predicate.lemma);
    expect(order(forward)).toEqual(["wash", "wait"]);
    expect(order(reverse)).toEqual(["wait", "wash"]);
    expect(order(forward)).not.toEqual(order(reverse));
  });
});


describe("HPSG structural ownership before boundary arbitration", () => {
  it.each([
    "Only if SBP > 100, take 2 tabs BID, otherwise hold",
    "Unless BP < 90, take 1 tab BID",
    "เฉพาะเมื่อ BP > 160, take 1 tab BID"
  ])("attaches a fronted condition to its administration without post-plan stitching: %s", text => {
    const plan = createBoundaryPlan(text);
    expect(plan.segments.map(segment => segment.text)).toEqual([text]);
    const selected = plan.selectedHpsgSign?.synsem;
    const guard = selected?.cont.clinicalAdjunct;
    expect(guard?.localRanges[0]?.start).toBe(0);
    expect(guard?.condition).toBeDefined();
    const parsed = parseSig(text);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeGreaterThan(0);
    expect(selected?.head.dose?.value).toBe(parsed.fhir.doseAndRate?.[0]?.doseQuantity?.value);
    expect(getDosageCondition(parsed.fhir)).toEqual(guard?.condition);
  });

  it.each([
    "take 1 tab BID except 1/11, 2/11 and 3/11",
    "take 1 tab BID except Sunday and Monday"
  ])("keeps an owned exclusion list inside one typed clause: %s", text => {
    const plan = createBoundaryPlan(text);
    expect(plan.segments.map(segment => segment.text)).toEqual([text]);
    const exclusion = plan.selectedHpsgSign?.synsem.cont.clinicalAdjunct;
    const range = { start: text.indexOf("except"), end: text.length };
    expect(exclusion?.localRanges).toEqual([range]);
    expect(exclusion?.evidence).toContainEqual({
      rule: "hpsg.lex.clinical.calendar-exclusion", kind: "calendar-exclusion", ranges: [range]
    });
    const parsed = parseSig(text);
    if (text.includes("1/11")) {
      const dates = exclusion?.excludedDates;
      expect(dates).toEqual([
        expect.stringMatching(/^\d{4}-11-01$/), expect.stringMatching(/^\d{4}-11-02$/),
        expect.stringMatching(/^\d{4}-11-03$/)
      ]);
      expect(new Set(dates!.map(date => date.slice(0, 4))).size).toBe(1);
      expect(getDosageExcludedDates(parsed.fhir)).toEqual(dates);
      expect(getDosageExcludedWeekdays(parsed.fhir)).toEqual([]);
    } else {
      expect(exclusion?.excludedWeekdays?.slice().sort()).toEqual(["mon", "sun"]);
      expect(getDosageExcludedWeekdays(parsed.fhir).slice().sort()).toEqual(["mon", "sun"]);
      expect(getDosageExcludedDates(parsed.fhir)).toEqual([]);
    }
    expect(parsed.items).toHaveLength(1);
    expect(parsed.fhir.timing?.repeat?.frequency).toBe(2);
  });

  it("keeps a distinct semicolon order independent of the fronted guard", () => {
    const text = "Only if SBP > 100, take 2 tabs BID; take 1 tab at bedtime";
    const plan = createBoundaryPlan(text);
    const utterance = plan.selectedHpsgSign?.synsem.cont.utterance;
    expect(utterance?.links).toMatchObject([{ kind: "independent", from: 0, to: 1 }]);
    expect(utterance?.members.map(member => member.synsem.head.dose?.value)).toEqual([2, 1]);
    const guard = utterance?.members[0].synsem.cont.clinicalAdjunct?.condition;
    expect(guard).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
    expect(utterance?.members[1].synsem.cont.clinicalAdjunct?.condition).toBeUndefined();
    const parsed = parseSig(text);
    expect(parsed.items).toHaveLength(2);
    expect(getDosageCondition(parsed.items[0].fhir)).toEqual(guard);
  });
});

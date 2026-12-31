import { describe, expect, it, vi } from "vitest";
import { parseSig as parsePublicSig, getDosageCondition, toFhirR5Dosages, evaluateMedicationCondition,
  importCanonicalCourse, calculateTotalUnits } from "../src/index";
import { RouteCode } from "../src/types";
import { parseSig } from "./helpers/r5-parser";
import {
  HPSG_TYPE_SYSTEM,
  HpsgTypeSystem,
  canonicalFeatureStructure,
  featureAtom,
  featureNode,
  unifyFeatureStructures,
  validateFeatureStructure
} from "../src/hpsg/type-system";
import { parseClauseState } from "../src/parser";

const publicGuard = (source: string) => ({
  condition: getDosageCondition(toFhirR5Dosages(parsePublicSig(source).fhirNext)[0])!
});

it("keeps a configured full route ahead of its shorter lexical alternative", () => {
  const central = RouteCode["Intravenous central route (qualifier value)"];
  const parsed = parsePublicSig("Take 1 tablet via intravenous central line daily",
    { routeMap: { "intravenous central line": central } });
  expect(parsed.fhir[0].route?.coding?.[0]?.code).toBe(central);
});

it.each([false, true])("keeps both doses and sites under a shared cadence (as needed: %s)", prn => {
  const source = "instill 1 drop in left eye and 2 drops in right eye twice daily" + (prn ? " as needed" : "");
  const rows = parsePublicSig(source).fhir;
  expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
  expect(rows.map(row => row.site?.text)).toEqual(["left eye", "right eye"]);
  expect(rows.map(row => row.timing?.repeat?.frequency)).toEqual([2, 2]);
  if (prn) expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
});


describe("formal HPSG typed feature structures", () => {

  it("supports multiple inheritance and computes a compatible subtype", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "left", parents: ["top"] },
      { name: "right", parents: ["top"] },
      { name: "both", parents: ["left", "right"] }
    ]);
    expect(types.isSubtype("both", "left")).toBe(true);
    expect(types.isSubtype("both", "right")).toBe(true);
    expect(types.mostSpecificCompatibleType("left", "right")).toBe("both");
  });

  it("enforces appropriateness constraints", () => {
    const malformed = featureNode("method-sign", {
      SYNSEM: featureNode("synsem", {
        HEAD: featureNode("head", { ILLEGAL: featureNode("method-feature") }),
        VALENCE: featureNode("valence"),
        CONT: featureNode("content")
      })
    });
    const issues = validateFeatureStructure(malformed, HPSG_TYPE_SYSTEM);
    expect(issues.some((issue) => issue.message.includes("not appropriate"))).toBe(true);
  });

  it("performs general feature unification and rejects atom conflicts", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "atom", parents: ["top"] },
      { name: "string", parents: ["atom"] },
      { name: "record", parents: ["top"], features: { NAME: { valueType: "string" } } }
    ]);
    const left = featureNode("record", { NAME: featureAtom("alpha") });
    const same = featureNode("record", { NAME: featureAtom("alpha") });
    const different = featureNode("record", { NAME: featureAtom("beta") });
    expect(unifyFeatureStructures(left, same, types).value).toBeDefined();
    expect(unifyFeatureStructures(left, different, types).value).toBeUndefined();
  });

  it("preserves reentrancy when a shared feature value is unified", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "thing", parents: ["top"] },
      {
        name: "pair",
        parents: ["top"],
        features: { LEFT: { valueType: "thing" }, RIGHT: { valueType: "thing" } }
      }
    ]);
    const shared = featureNode("thing");
    const left = featureNode("pair", { LEFT: shared, RIGHT: shared });
    const right = featureNode("pair");
    const unified = unifyFeatureStructures(left, right, types).value;
    expect(unified?.kind).toBe("node");
    if (!unified || unified.kind !== "node") return;
    expect(unified.features.LEFT).toBe(unified.features.RIGHT);
    expect(canonicalFeatureStructure(unified)).toMatchObject({ features: { RIGHT: { ref: 2 } } });
  });
});


describe("HPSG structural equality hygiene", () => {
  it("unifies equal structured atoms regardless of property order, without serialization", () => {
    const left = featureAtom({ code: "x", coding: { system: "urn:test", display: "Apply" } }, "json");
    const right = featureAtom({ coding: { display: "Apply", system: "urn:test" }, code: "x" }, "json");
    const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => { throw new Error("grammar must stay structured"); });
    let result: ReturnType<typeof unifyFeatureStructures>;
    try {
      result = unifyFeatureStructures(left, right, HPSG_TYPE_SYSTEM);
    } finally {
      stringify.mockRestore();
    }
    expect(result!.value).toBeDefined();
    expect(result!.issues).toEqual([]);
    expect(unifyFeatureStructures(left, featureAtom({ code: "different" }, "json"), HPSG_TYPE_SYSTEM).value)
      .toBeUndefined();
  });

  it("does not serialize ordinary typed clause parsing", () => {
    const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => { throw new Error("grammar must stay structured"); });
    let state: ReturnType<typeof parseClauseState>;
    try {
      state = parseClauseState("instill 1 drop OD QID");
    } finally {
      stringify.mockRestore();
    }
    expect(state!.primaryClause.dose?.value).toBe(1);
    expect(state!.primaryClause.schedule?.frequency).toBe(4);
  });
});


describe("bounded medication lexical complement ownership", () => {

  it.each([
    "Take 1 tablet at 07:00, 11:00 and 15:00; take an extra tablet at bedtime if symptoms worsen.",
    "Take 1 tablet at 07:00 and 11:00; take half a tablet at bedtime if needed."
  ])("does not crash on ordinary Parkinsonian rescue-dose complements: %s", input => {
    const parsed = parseSig(input);
    expect(parsed.input).toBe(input);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
    expect(parsed.items.length).toBeGreaterThan(0);
  });
});


describe("medication guard meaning", () => {
  it("composes Boolean predicates and omitted measurement heads as typed daughters", () => {
    const source = "Take 1 tablet only if systolic BP > 100 mmHg and < 140 or heart rate < 60 bpm.";
    const guard = publicGuard(source);
    expect(guard.condition).toMatchObject({ kind: "any", conditions: [
      { kind: "all", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 100, unit: "mmHg" },
        { kind: "measurement", name: "sbp", operation: "lt", value: 140, unit: "mmHg" }
      ] },
      { kind: "measurement", name: "heart rate", operation: "lt", value: 60, unit: "bpm" }
    ] });
  });

  it("shares only the nearest explicit head and keeps UNLESS scope over the complete predicate", () => {
    const guard = publicGuard("Use 1 tablet unless SBP < 90 or pulse > 100 and < 120.");
    expect(guard.condition).toMatchObject({ kind: "not", condition: { kind: "any", conditions: [
      { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
      { kind: "all", conditions: [
        { kind: "measurement", name: "pulse", operation: "gt", value: 100 },
        { kind: "measurement", name: "pulse", operation: "lt", value: 120 }
      ] }
    ] } });
    expect(publicGuard("Take 1 tablet if pain.").condition).toBeUndefined();
    expect(parsePublicSig("Take 1 tablet if pain.").fhir[0].asNeeded).toBe(true);
  });
});


describe("conditional predicate negation", () => {
  it.each([
    ["Take 1 tablet only if not fasting.", "fasting"],
    ["Take 1 tablet only if no fever.", "fever"],
    ["รับประทาน 1 เม็ด เฉพาะเมื่อไม่มีไข้", "ไข้"]
  ])("preserves the negated state instead of inventing a positive state label: %s", (source, name) => {
    const guard = publicGuard(source);
    expect(guard.condition).toMatchObject({ kind: "not", condition: { kind: "state", name, expected: true } });
    expect(evaluateMedicationCondition(guard.condition, { [name]: true })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { [name]: false })).toBe(true);
    const parsed = parsePublicSig(source);
    expect(getDosageCondition(toFhirR5Dosages(parsed.fhirNext)[0])).toEqual(guard.condition);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("scopes a negator over its own predicate rather than the coordinated comparison", () => {
    const source = "Take 1 tablet only if not fasting and systolic BP > 100 mmHg.";
    const guard = publicGuard(source);
    expect(guard.condition).toMatchObject({ kind: "all", conditions: [
      { kind: "not", condition: { kind: "state", name: "fasting" } },
      { kind: "measurement", name: "sbp", operation: "gt", value: 100 }
    ] });
    expect(evaluateMedicationCondition(guard.condition, { fasting: false, "systolic bp": 110 })).toBe(true);
    expect(evaluateMedicationCondition(guard.condition, { fasting: true, "systolic bp": 110 })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { fasting: false, "systolic bp": 90 })).toBe(false);
  });

  it("keeps lexical no-less-than comparisons intact", () => {
    const guard = publicGuard("Take 1 tablet only if SBP no less than 100 mmHg.");
    expect(guard.condition).toMatchObject({ kind: "measurement", name: "sbp", operation: "ge", value: 100 });
    expect(evaluateMedicationCondition(guard.condition, { sbp: 100 })).toBe(true);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 99 })).toBe(false);
  });
});

describe("review691 repeated exception guards and Thai weekday exclusions", () => {
  it.each([
    { join: "and", kind: "all", measurements: { sbp: 90, hr: 70 }, allowed: false },
    { join: "or", kind: "any", measurements: { sbp: 90, hr: 70 }, allowed: true }
  ] as const)("scopes each explicitly repeated UNLESS before $join coordination", ({ join, kind, measurements, allowed }) => {
    const source = "Unless SBP < 100 " + join + " unless HR < 60, take 1 tablet";
    const guard = publicGuard(source);
    expect(guard.condition).toMatchObject({ kind, conditions: [
      { kind: "not", condition: { kind: "measurement", name: "sbp", operation: "lt", value: 100 } },
      { kind: "not", condition: { kind: "measurement", name: "hr", operation: "lt", value: 60 } }
    ] });
    expect(evaluateMedicationCondition(guard.condition, measurements)).toBe(allowed);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 90, hr: 50 })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 110, hr: 70 })).toBe(true);
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].predicate).toEqual(guard.condition);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps ordinary predicate coordination inside its single exception head", () => {
    const single = publicGuard("Unless SBP < 100 and HR < 60, take 1 tablet");
    expect(single.condition).toMatchObject({ kind: "not", condition: { kind: "all", conditions: [
      { kind: "measurement", name: "sbp" }, { kind: "measurement", name: "hr" }
    ] } });
    expect(evaluateMedicationCondition(single.condition, { sbp: 90, hr: 70 })).toBe(true);
    const repeated = publicGuard("Unless SBP < 100 and HR < 60 and unless pulse > 120, take 1 tablet");
    expect(repeated.condition).toMatchObject({ kind: "all", conditions: [
      { kind: "not", condition: { kind: "all", conditions: [
        { kind: "measurement", name: "sbp" }, { kind: "measurement", name: "hr" }
      ] } },
      { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "gt", value: 120 } }
    ] });
    expect(evaluateMedicationCondition(repeated.condition, { sbp: 90, hr: 70, pulse: 130 })).toBe(false);
    expect(evaluateMedicationCondition(repeated.condition, { sbp: 90, hr: 70, pulse: 100 })).toBe(true);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันจ. และ พ.", days: ["mon", "wed"] },
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันจันทร์ และ วันพุธ", days: ["mon", "wed"] },
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันพฤหัสบดี", days: ["thu"] }
  ])("retains the complete declarative exclusion without confusing Thursday: $source", ({ source, days }) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.excludedWeekdays).toEqual(days);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-05T00:00:00Z",
        from: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 7 - days.length, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});

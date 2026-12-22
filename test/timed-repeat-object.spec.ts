import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const immediate = ["2027-01-01T00:00:00+00:00"];
function views(source: string, options?: ParseOptions) {
  const original = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(original);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet now, repeat 2 blood tests every 6 hours", "2 blood tests", "every 6 hours"],
  ["Take 1 tablet now and repeat 2 sessions every 6 hours", "2 sessions", "every 6 hours"],
  ["Take 1 tablet now. Repeat blood tests every 6 hours", "blood tests", "every 6 hours"],
  ["1 tablet now, repeat 2 blood tests every 6 hours", "2 blood tests", "every 6 hours"],
  ["1 tablet now then repeat 2 blood tests every 6 hours", "2 blood tests", "every 6 hours"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุก 6 ชั่วโมง", "2 รายการ", "ทุก 6 ชั่วโมง"]
])("retains the complete Object and its own recurrence in %s", (source, object, time) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: object }, { role: "time", text: time }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("keeps a bounded course with the procedure", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 blood tests daily for 3 days")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", text: "2 blood tests" }, { role: "time", text: "daily" },
      { role: "duration", quantity: { value: 3, unit: "d" } }
    ]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("repeat 2 blood tests once daily for 3 days");
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
  }
});

it("leaves the guard on the timed procedure", () => {
  for (const dosage of views("Take 1 tablet now, repeat 2 blood tests every 6 hours if needed")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).not.toBe(true);
    expect(row.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each([
  ["Take 1 tablet now, repeat 2 blood tests every 6 hours or wash hands", 1],
  ["1 tablet now, repeat 2 blood tests every 6 hours or wash hands", 1],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 รายการ ทุก 6 ชั่วโมง หรือล้างมือ", 1],
  ["Take 1 tablet daily, repeat 2 blood tests every 6 hours or wash hands", 4]
] as const)("keeps the medication outside a local choice in %s", (source, count) => {
  for (const dosage of views(source)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph?.actions[0].args[1]).toMatchObject({ role: "time", text: source.startsWith("กิน") ? "ทุก 6 ชั่วโมง" : "every 6 hours" });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(count);
  }
});

it.each([
  ["en", "Take 1 tablet at 08:00 daily, repeat 2 blood tests every 6 hours or wash hands",
    "2 blood tests", "every 6 hours", "disjunction", "08:00", 4],
  ["en", "Take 1 tablet daily, repeat 2 blood tests every 6 hours and wash hands",
    "2 blood tests", "every 6 hours", "conjunction", "09:00", 4],
  ["th", "กิน 1 เม็ด วันละครั้ง, กินซ้ำ 2 รายการ ทุก 6 ชั่วโมง หรือล้างมือ",
    "2 รายการ", "ทุก 6 ชั่วโมง", "disjunction", "09:00", 4],
  ["en", "Take 1 tablet daily for 3 days, repeat 2 blood tests every 6 hours or wash hands",
    "2 blood tests", "every 6 hours", "disjunction", "09:00", 3]
] as const)("retains actual procedure scope without changing the standing dose: %s %s",
  (locale, source, object, time, coordination, clock, count) => {
    const p = parseSig(source, { locale });
    const window = { ...query, limit: count };
    for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhirNext))]) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const graph = rows.find(row => row.syntax?.instructionGraph?.actions.some(action =>
        action.predicate.semanticClass === "repeat"))?.syntax?.instructionGraph;
      const repeat = graph?.actions.findIndex(action => action.predicate.semanticClass === "repeat");
      const wash = graph?.actions.findIndex(action => action.predicate.lemma === "wash");
      expect(graph?.actions[repeat!]?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "object", text: object }),
        expect.objectContaining({ role: "time", text: time })
      ]));
      expect(graph?.actions[wash!]?.args).toContainEqual(expect.objectContaining({
        role: "site", coding: expect.objectContaining({ code: "85562004" })
      }));
      expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
        coordination, actionEndpoints: { leftActionIndex: repeat, rightActionIndex: wash }
      }));
      expect(nextDueDoses(dosage, window)).toEqual(
        Array.from({ length: count }, (_, day) => "2027-01-0" + (day + 1) + "T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ ...window, dosage }).totalUnits).toBe(count);
    }
  });

it.each([
  "Take 1 tablet now or repeat 2 blood tests every 6 hours",
  "กิน 1 เม็ดทันที หรือ ทำซ้ำ 2 รายการ ทุก 6 ชั่วโมง"
])("retains a choice before a timed procedure in %s", source => {
  for (const dosage of views(source)) {
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});

it.each([
  "Take 1 tablet now, repeat 2 tablets of Koryl every 6 hours",
  "Take 1 tablet daily, repeat Koryl 2 tablets daily for 3 days",
  "กิน 1 เม็ดทันที, กินซ้ำ โคริล 2 เม็ดทุก 6 ชั่วโมง"
])("keeps supply open for a measured product in %s", source => {
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(row.syntax?.instructionGraph?.actions[0].args[0].role).toBe("object");
    if (row.schedule?.recurrence?.anchors?.[0] === "IMD") expect(nextDueDoses(dosage, query)).toEqual(immediate);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([true, false])("retains the provider's counted Object with acceptsAmount=%s", acceptsAmount => {
  const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const, acceptsAmount } },
    instructionConceptMap: { "2 blood tests": { role: AdviceArgumentRole.Object, code: "tests", display: "panels" } } };
  for (const dosage of views("Take 1 tablet now, retake 2 blood tests every 6 hours", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "retry" }, args: [{ role: "object", coding: { code: "tests" } }, { role: "time" }]
    });
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it.each(["every 6 hours after 4 hours", "after 4 hours every 6 hours"])("keeps both procedure times in %s", suffix => {
  for (const dosage of views("1 tablet now, repeat blood test " + suffix)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.delayMinutes).toBeUndefined();
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.find(arg => arg.role === "duration")).toMatchObject({ relation: "after", quantity: { value: 4, unit: "h" } });
    expect(args?.find(arg => arg.role === "time")).toMatchObject({ text: "every 6 hours" });
    expect(nextDueDoses(dosage, query)).toEqual(immediate);
  }
});

it("keeps the maximum with the guarded choice", () => {
  for (const dosage of views("1 tablet now or repeat blood test every 6 hours if needed up to 3 doses")) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
    expect(members[1].schedule?.recurrence?.countMax).toBe(3);
    expect(members[1].amounts ?? []).toEqual([]);
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

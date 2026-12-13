import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 5, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
const provider = { instructionActionMap: { retake } };
const times = ["00:00", "06:00", "12:00", "18:00", "00:00"];

function views(source: string, options: ParseOptions = provider) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  "Take 1 tablet now, retake 2 tablets every 6 hours",
  "1 tablet now and retake 2 tablets every 6 hours",
  "Take 1 tablet now. Retake 2 tablets every 6 hours"
])("orders the provider's own Amount in %s", source => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.map(m => m.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    const action = stages[1].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action).toMatchObject({ predicate: { lemma: "retry" },
      args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }] });
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(11, 16))).toEqual(times);
    expect(due.map(d => d.asNeeded)).toEqual([false, false, false, false, false]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
      totalUnits: 7, quantityKind: "scheduled"
    });
  }
});

it("retains an independently registered Object on its own stage", () => {
  const options = { instructionConceptMap: {
    "2 tablets": { role: AdviceArgumentRole.Object, code: "whole", display: "whole" }
  } };
  for (const dosage of views("Take 1 tablet now, repeat 2 tablets every 6 hours", options)) {
    const row = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ role: "object", coding: { code: "whole" } });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(7);
  }
});

it("keeps the provider's Object when a separate Dose selects the same complete nominal", () => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false, definesDose: false } } };
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours", options)) {
    const row = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(row.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "retry" }, args: [{ role: "object", text: "2 tablets" }]
    });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
  }
});

it("orders only the stated number of later opportunities", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours up to 3 doses")) {
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times.slice(0, 4));
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(7);
  }
});

it("does not sequence an explicit alternative", () => {
  for (const dosage of views("Take 1 tablet now or retake 2 tablets every 6 hours")) {
    expect(() => nextDueDosesDetailed(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("leaves a procedure choice with its original antecedent", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours or wash hands")) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(11, 16))).toEqual(["00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet now, retake 2 tablets twice daily for 3 days PRN", "BID", "PRN"],
  ["Take 1 tablet now then retake 2 tablets twice daily for 3 days for pain", "BID", "for pain"],
  ["Take 1 tablet now and retake 2 tablets every 6 hours for 3 days PRN", "Q6H", "PRN"],
  ["กิน 1 เม็ดทันที, retake 2 เม็ด วันละ 2 ครั้ง เป็นเวลา 3 วัน PRN", "BID", "PRN"],
  ["กิน 1 เม็ดทันที, retake 2 เม็ด ทุก 6 ชั่วโมง เป็นเวลา 3 วัน PRN", "Q6H", "PRN"]
])("keeps the complete indicated schedule on the provider's Object in %s", (source, code, reason) => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: false, definesDose: false } } };
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const initial = stages[0].administrations[0];
    expect(initial.asNeeded).toBeFalsy();
    expect(initial.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(initial.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: "object", text: source.startsWith("กิน") ? "2 เม็ด" : "2 tablets" },
      { role: "time", coding: { code } },
      { role: "duration", quantity: { value: 3, unit: "d" } },
      { role: "manner", text: reason }
    ]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual([false]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(1);
  }
});

it("preserves a separately dosed provider's own bounded indication", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets twice daily for 3 days PRN")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBeTruthy();
    expect(rows[1].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(13);
  }
});

it.each([
  ["every morning every week", "01-08", false],
  ["every morning weekly", "01-08", false],
  ["every morning every 2 weeks", "01-15", false],
  ["every morning every month", "02-01", false],
  ["every morning every week PRN", "01-08", true],
  ["ทุกเช้า ทุกสัปดาห์", "01-08", false],
  ["ทุกเช้า ทุก 2 สัปดาห์", "01-15", false],
  ["ทุกเช้า ทุกสัปดาห์ PRN", "01-08", true]
] as const)("keeps the measured retake's own position and recurrence in %s", (tail, next, indicated) => {
  const source = (tail.startsWith("ทุก") ? "กิน 1 เม็ดทันที, retake 2 เม็ด " : "Take 1 tablet now, retake 2 tablets ") + tail;
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 3 });
    expect(due.map(d => d.time.slice(5, 16))).toEqual(["01-01T00:00", "01-01T08:00", next + "T08:00"]);
    expect(due.map(d => d.asNeeded)).toEqual([false, indicated, indicated]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 4 }).totalUnits).toBe(3);
  }
});

it.each(["every week for 3 days", "for 3 days every week"])(
  "applies %s only to the later measured morning administration", tail => {
    for (const dosage of views("Take 1 tablet now, retake 2 tablets every morning " + tail)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(2);
      expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
      expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(5, 16))).toEqual(["01-01T00:00", "01-01T08:00"]);
    }
  }
);

function registeredObject(text: string) {
  return { ...provider, instructionConceptMap: {
    [text]: { code: "plan-x", display: "Plan X", role: AdviceArgumentRole.Object, system: "urn:clinic" }
  } };
}

it.each([
  ["2 tablets before exercise", " at most 3 times in 6 hours", "time"],
  ["2 tablets at 18:00", " at most 3 times in 6 hours, PRN", "time"],
  ["2 tablets before exercise", " every 6 hours", "time"],
  ["2 tablets before exercise", " after 2 hours, if needed", "duration"],
  ["2 tablets at most 3 times in 6 hours", "", ""],
  ["2 tablets at most 3 times in 6 hours", " for 2 days", "duration"],
  ["2 เม็ด ก่อนอาหาร", " ไม่เกิน 3 ครั้ง ใน 6 ชั่วโมง, PRN", "time"]
])("keeps quantities inside the provider Object in %s%s", (object, tail, role) => {
  const head = object.includes("เม็ด") ? "กิน 1 เม็ดทันที, retake " : "Take 1 tablet now, retake ";
  for (const dosage of views(head + object + tail, registeredObject(object))) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    const action = graph.actions[0];
    expect(action.predicate.lemma).toBe("retry");
    expect(action.args[0]).toMatchObject({ role: "object", coding: { code: "plan-x" }, text: object,
      span: { start: head.length, end: head.length + object.length } });
    expect(action.args.some(arg => arg.role === "amount")).toBe(false);
    if (!role) expect(action.args).toHaveLength(1);
    else expect(action.args[1].role).toBe(role);
    if (tail.includes("PRN")) expect(action.args[2].asNeeded).toBe(true);
    if (tail.includes("if needed")) expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
    if (tail.includes("for 2 days")) expect(action.args[1]).toMatchObject({ relation: "for", quantity: { value: 2, unit: "d" } });
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.asNeeded])).toEqual([["00:00", false]]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("preserves an independently scheduled measure spanning the complete coded Object", () => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours", registeredObject("2 tablets"))) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const repeat = stages[1].administrations[0];
    expect(repeat.amounts?.[0]?.quantity?.value).toBe(2);
    expect(repeat.syntax?.instructionGraph?.actions[0].args[0])
      .toMatchObject({ role: "object", coding: { code: "plan-x" } });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(7);
  }
});

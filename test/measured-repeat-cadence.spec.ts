import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

it.each([
  [lead + "repeat 2 tablets every 6 hours 30 minutes before breakfast", "CM"],
  [lead + "repeat 2 tablets 30 minutes before breakfast every 6 hours", "CM"],
  [lead + "repeat 2 tablets 30 minutes before meals", "C"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ก่อนอาหาร 30 นาที", "C"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง ก่อนอาหารเช้า 30 นาที", "CM"]
])("keeps the measured meal and its governor on one follow-up in %s", (source, event) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    expect(graph?.actions).toHaveLength(1);
    const args = graph!.actions[0].args;
    expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args[args.length - 1]).toMatchObject({
      role: "time", relation: "before", normalized: event, quantity: { value: 30, unit: "min" }
    });
    if (event === "CM") expect(args[1]).toMatchObject({ role: "time", normalized: "Q6H" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  lead + "repeat 2 tablets every 6 hours for 3 days at bedtime",
  lead + "repeat 2 tablets every 6 hours at bedtime for 3 days",
  lead + "repeat 2 tablets at bedtime for 3 days every 6 hours",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง เป็นเวลา 3 วัน ก่อนนอน"
])("retains both temporal constraints and the bound without authorizing a duplicate in %s", source => {
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args?.[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args?.filter(a => a.role === "time")).toMatchObject([
      { normalized: "Q6H" }, { normalized: expect.stringMatching(/^(HS|bedtime)$/) }
    ]);
    expect(args?.filter(a => a.role === "duration")).toMatchObject([{ quantity: { value: 3, unit: "d" } }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  lead + "repeat 2 tablets every 6 hours with food PRN",
  lead + "retake 2 tablets every 6 hours with food PRN",
  "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุก 6 ชั่วโมง พร้อมอาหาร PRN"
])("selects the meal and the PRN on the recurrent follow-up in %s", source => {
  for (const dosage of views(source, { instructionActionMap: { retake } })) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount", quantity: { value: 2 } }, { role: "time", normalized: "Q6H" },
      { role: "time", relation: "with", normalized: "C" }, { role: "manner" }
    ]);
    const english = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(english.split("with food")).toHaveLength(2);
    expect(english).toContain("as needed every 6 hours with food");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the alternative outside the bounded conditional Repeat", () => {
  for (const dosage of views(lead + "repeat 2 tablets every 6 hours if needed for 3 days or wash hands")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time" }, { role: "duration", quantity: { value: 3, unit: "d" } }
    ]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0, condition: { conceptId: "needed" } });
    expect(graph?.connectorSpans).toMatchObject([{ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("if needed or wash hands");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps the selected need and course on a caller's timed Repeat before a choice", () => {
  const source = lead + "retake 2 tablets every 8 hours if needed for 2 days or wash hands";
  for (const dosage of views(source, { instructionActionMap: { retake } })) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time" }, { role: "duration", quantity: { value: 2, unit: "d" } }
    ]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    expect(graph?.connectorSpans).toMatchObject([{ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("leaves a complete registered indication intact before a choice", () => {
  const text = "needed for 3 days";
  const source = lead + "repeat 2 tablets every 6 hours if " + text + " or wash hands";
  const options = { prnReasonMap: { [text]: { text, coding: { system: "urn:clinic", code: "custom" } } } };
  for (const dosage of views(source, options)) {
    const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions[0].args).toMatchObject([{ role: "amount" }, { role: "time" }]);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0, condition: { text } });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it.each(["daily at bedtime", "every 24 hours at bedtime"])("retains an independently scheduled repeat %s", tail => {
  for (const dosage of views(lead + "repeat 2 tablets " + tail)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["IMD"], ["HS"]]);
    expect(nextDueDoses(dosage, { ...query, limit: 5 }).map(t => t.slice(11, 16))).toEqual(["00:00", "22:00", "22:00", "22:00", "22:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(9);
  }
});

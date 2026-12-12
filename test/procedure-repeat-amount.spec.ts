import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true };
const provider = { instructionActionMap: { retake: { ...retake, definesDose: false } } };
function views(source: string, options: ParseOptions = provider) {
  const initial = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(initial);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet now, retake 2 tablets every 6 hours", "every 6 hours"],
  ["1 tablet now and retake 2 tablets every 6 hours", "every 6 hours"],
  ["Take 1 tablet now then retake 2 tablets every 6 hours", "every 6 hours"],
  ["กิน 1 เม็ดทันที, retake 2 เม็ดทุก 6 ชั่วโมง", "ทุก 6 ชั่วโมง"]
])("keeps the selected Amount and its own interval in %s", (source, time) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "retry" },
      args: [{ role: "amount", quantity: { value: 2, unit: "tab" } }, { role: "time", text: time }]
    });
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["daily for 3 days", "for", 3, "d"],
  ["every 6 hours after 4 hours", "after", 4, "h"]
] as const)("retains the local duration in %s", (tail, relation, value, unit) => {
  for (const dosage of views("Take 1 tablet now, retake 2 tablets " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time" }, { role: "duration", relation, quantity: { value, unit } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
  }
});

it.each(["", " if needed", " if vomiting more than 3 times a day"])("keeps a separate alternative with suffix %s", tail => {
  for (const dosage of views("Take 1 tablet now or retake 2 tablets every 6 hours" + tail)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, undefined]);
    expect(rows[1].syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "amount" }, { role: "time", text: "every 6 hours" }
    ]);
    const choice = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDoses(dosage, query)).toThrowError(choice);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(choice);
  }
});

it("keeps a standing daily prescription independent of the procedure", () => {
  for (const dosage of views("Take 1 tablet daily, retake 2 tablets every 6 hours", { instructionActionMap: { retake } })) {
    expect(nextDueDoses(dosage, query).map(t => t.slice(8, 16))).toEqual([
      "01T09:00", "02T09:00", "03T09:00", "04T09:00", "05T09:00", "06T09:00"
    ]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("can select an Amount with no medication administration", () => {
  for (const dosage of views("retake 2 tablets every 6 hours")) {
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("orders an independently licensed Dose on the same wording", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views("Take 1 tablet now, retake 2 tablets every 6 hours", options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.map(m => m.amounts?.[0].quantity?.value))).toEqual([[1], [2]]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(31);
  }
});

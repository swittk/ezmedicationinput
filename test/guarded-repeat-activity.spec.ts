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
  [lead + "repeat 2 tablets if needed 6 hours before exercise", "6 hours before exercise", "6 ชั่วโมงก่อนออกกำลังกาย"],
  [lead + "repeat the dose if needed 6 hours before exercise", "6 hours before exercise", "6 ชั่วโมงก่อนออกกำลังกาย"],
  [lead + "retake 2 tablets if needed 6 hours before exercise", "6 hours before exercise", "6 ชั่วโมงก่อนออกกำลังกาย"],
  [lead + "repeat 2 tablets if needed 2 hours after exercise", "2 hours after exercise", "2 ชั่วโมงหลังออกกำลังกาย"],
  [lead + "repeat 2 tablets if needed 15 minutes after exercise", "15 minutes after exercise", "15 นาทีหลังออกกำลังกาย"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ถ้าจำเป็น 30 นาที ก่อนออกกำลังกาย", "30 minutes before exercise", "30 นาทีก่อนออกกำลังกาย"]
])("retains the measured Activity as a single relative event in %s", (source, english, thai) => {
  for (const dosage of views(source, source.includes("retake") ? { instructionActionMap: { retake } } : undefined)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    expect(row.asNeeded).toBeFalsy();
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { conceptId: "needed" }
    });
    const relation = english.includes("before") ? "before" : "after";
    expect(graph?.actions[0].args).toMatchObject([
      {}, { role: "duration", relation }, { role: "activity", relation, conceptId: "exercise" }
    ]);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split(english)).toHaveLength(2);
    expect(th.split(thai)).toHaveLength(2);
    expect(en).toContain("if needed");
    expect(th).toContain("ถ้าจำเป็น");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["repeat 2 tablets", "repeat the dose", "repeat 2 blood tests"])
("keeps the indication with the selected Activity of %s", action => {
  for (const dosage of views(lead + action + " if needed before exercise")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.instructionGraph?.relations?.find(r => r.kind === "if")?.condition)
      .toMatchObject({ conceptId: "needed" });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
  }
});

it("does not transfer the Activity's offset to the medication supply", () => {
  for (const dosage of views(lead + "repeat 2 blood tests if needed 6 hours before exercise")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.unresolvedFollowUpDose).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args[0].role).toBe("object");
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("6 hours before exercise if needed");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
  }
});

it("preserves a provider-defined administration with a measured Activity", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets if needed 6 hours before exercise", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
  }
});

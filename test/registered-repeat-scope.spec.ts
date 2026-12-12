import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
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

function objectMap(phrase: string): ParseOptions {
  return { instructionConceptMap: { [phrase]: {
    code: "clinic-object", role: AdviceArgumentRole.Object, display: "mapped object", i18n: { th: "รายการ" }
  } } };
}

it.each([
  ["2 tablets at bedtime PRN", "", ""],
  ["2 tablets at 18:00 PRN", "", ""],
  ["2 tablets before meals PRN", "", ""],
  ["2 blood tests at bedtime PRN", "", ""],
  ["the dose after meals PRN for pain", "", ""],
  ["ยาหลังอาหาร PRN", "", ""],
  ["2 เม็ด ก่อนนอน PRN", "", ""],
  ["2 tablets at bedtime", " PRN for pain", "manner"],
  ["2 tablets at bedtime", " every 6 hours", "time"],
  ["2 tablets at bedtime", " at 18:00", "time"],
  ["ยาหลังอาหาร", " PRN", "manner"]
])("keeps the exact Object %s separate from its following adjunct %s", (phrase, tail, role) => {
  const prefix = /[ก-๙]/u.test(phrase) ? "กิน 1 เม็ดทันที, กินซ้ำ " : lead + "repeat ";
  for (const dosage of views(prefix + phrase + tail, objectMap(phrase))) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const args = row.syntax?.instructionGraph?.actions[0].args;
    expect(args).toHaveLength(role ? 2 : 1);
    expect(args?.[0]).toMatchObject({ role: "object", text: phrase, coding: { code: "clinic-object" } });
    if (role) expect(args?.[1]).toMatchObject({ role, text: tail.trim().replace(/^at /u, "") });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.match(/mapped object/gu)).toHaveLength(1);
    expect(th.match(/รายการ/gu)).toHaveLength(1);
    if (tail.includes("pain")) expect(th).toContain("เมื่อปวด");
  }
});

it.each(["PRN", "PRN for pain"])("keeps a complete measure under review with a local %s", tail => {
  for (const dosage of views(lead + "repeat 2 tablets " + tail, objectMap("2 tablets"))) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", coding: { code: "clinic-object" } }, { role: "manner", text: tail }
    ]);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
  }
});

import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-04T00:00:00Z";
const options = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
function forms(source: string, locale: ParseOptions["locale"]) {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(value => structuredClone(value));
}

it.each([
  ["ทาครีมบางๆ ที่ต้นขาที่ช้ำ วันละ 2 ครั้ง ห้ามทาบริเวณแผลเปิด", "th", "thigh", ""],
  ["ทาครีมบางๆ ที่ผื่น วันละ 2 ครั้ง. ห้ามทาบริเวณแผลเปิด", "th", "rash", ""],
  ["Apply cream thinly on the rash twice daily and do not apply to open wounds", "en", "rash", "and"],
] as const)("keeps the local qualitative application and the distinct signed site: %s", (source, locale, site, conjunction) => {
  for (const dosage of forms(source, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const owner = rows.find(row => row.syntax?.instructionGraph?.actions.some(action =>
      action.predicate.lemma === "apply" && !action.polarity));
    expect(owner?.target?.text).toBe(site);
    expect(owner?.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const authored = owner?.syntax?.instructionGraph;
    const positive = authored?.actions.find(action => !action.polarity), warning = authored?.actions.find(action => !!action.polarity);
    expect(positive?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "material", coding: expect.objectContaining({ code: "385099005" }) }),
      expect.objectContaining({ role: "manner", conceptId: "thin-application-manner" }),
    ]));
    expect(warning).toMatchObject({ predicate: { lemma: "apply" }, polarity: "negate",
      args: [expect.objectContaining({ role: "site", coding: expect.objectContaining({ code: "59091005" }) })] });
    if (conjunction) expect(authored?.connectorSpans).toContainEqual(expect.objectContaining({ text: conjunction,
      coordination: "conjunction" }));
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDosesDetailed(dosage, options).some(due => !!due.administration.amounts?.length)).toBe(false);
  }
});

it("does not schedule the dose written inside the prohibition", () => {
  for (const dosage of forms("ทาครีมบางๆ ที่ผื่น วันละ 2 ครั้ง ห้ามทาครีม 1 กรัมที่แผลเปิด", "th")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const negative = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(action => action.polarity === "negate");
    expect(negative?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "g" } }));
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDosesDetailed(dosage, options).some(due => !!due.administration.amounts?.length)).toBe(false);
  }
});

it("continues to schedule the independently written positive amount for its own site", () => {
  for (const dosage of forms("ทาครีม 1 กรัม ที่ต้นขาที่ช้ำ วันละ 2 ครั้ง. ห้ามทาบริเวณแผลเปิด", "th")) {
    const due = nextDueDosesDetailed(dosage, options);
    expect(due.map(event => [event.time.slice(11, 16), event.administration.amounts?.[0]?.quantity?.value,
      event.administration.target?.text])).toEqual([["08:00", 1, "thigh"], ["20:00", 1, "thigh"],
      ["08:00", 1, "thigh"], ["20:00", 1, "thigh"]]);
    expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ totalUnits: 4, unit: "g" });
  }
});

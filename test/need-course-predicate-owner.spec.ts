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

const prohibition = lead + "do not take more than 2 tablets daily if needed for 3 days";
it.each([" or wash hands", " then take 1 tablet daily"])("keeps a prohibition off the dose schedule before %s", tail => {
  for (const dosage of views(prohibition + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    const first = stages[0].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.asNeeded).toBeFalsy();
    for (const stage of stages) for (const row of stage.administrations)
      expect(row.amounts?.[0].quantity?.value).toBe(1);
    const action = first.syntax?.instructionGraph?.actions[0];
    expect(action?.polarity).toBe("negate");
    expect(action?.args[0].quantity).toMatchObject({ value: 2, comparator: ">", unit: "tab" });
    const due = nextDueDoses(dosage, query);
    expect(due[0]).toBe(immediate);
    if (tail.includes("wash")) expect(due).toEqual([immediate]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(tail.includes("wash") ? 1 : 5);
  }
});

it.each(["every 6 hours at bedtime", "daily"])("preserves the immediate dose before a prospective course %s", timing => {
  const source = lead + "repeat 2 tablets " + timing + " if needed for the next 3 days";
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("3 days");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["needed for 3 days", "needed 3 days"])("keeps the complete selected reason on Repeat for %s", text => {
  const resolution = { text, coding: { system: "urn:clinic", code: "exact" },
    i18n: { en: "Clinic condition", th: "อาการคลินิก" } };
  const source = lead + "repeat 2 tablets daily at bedtime if " + text;
  const providers: ParseOptions[] = [
    { prnReasonMap: { [text]: resolution } },
    { prnReasonSelections: { text, resolution } }
  ];
  for (const options of providers) for (const dosage of views(source, options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    const graph = row.syntax?.instructionGraph;
    expect(graph?.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ text });
    expect(graph?.actions[0].args.some(a => a.role === "duration")).toBe(false);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const lead = "Instill 2 drops in the left eye now, then ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const left = "1290031003", right = "1290032005", both = "40638003";
const end = "หยอดซ้ำ ที่ตาขวา ทุก 8 ชั่วโมง";
const again = "instill again in the right eye every 8 hours";

it.each([
  ["หยอดตาซ้าย 1 หยดทันที แล้ว" + end, left, 1, 3],
  ["หยอด 1 หยด ตาขวา ทันที แล้ว" + end, right, 1, 3],
  ["หยอด 1 หยด ที่ตาทั้งสองข้าง ทันที แล้ว" + end, both, 1, 4],
  [lead + again, left, 2, 6]
] as const)("keeps only the Amount with a new Site in %s", (source, first, amount, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    expect(stages.map(s => s.administrations[0].target?.coding?.[0]?.code)).toEqual([first, right]);
    expect(stages[1].administrations[0].amounts?.[0]?.quantity?.value).toBe(amount);
    const events = nextDueDosesDetailed(dosage, query);
    expect(events.map(e => e.time.slice(11, 16))).toEqual(["00:00", "08:00", "16:00"]);
    expect(events.map(e => e.administration.target?.coding?.[0]?.code)).toEqual([first, right, right]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("Instill again");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("หยอดซ้ำ");
  }
});

it.each([
  lead + "instill in the right eye every 8 hours",
  lead + "instill again dye in the right eye every 8 hours",
  lead + "instill again into the right ear every 8 hours",
  lead + "apply again in the right eye every 8 hours",
  "Instill 2 drops in the left eye every morning, then " + again,
  "Instill 2 drops in the left eye and 3 drops in the right eye now, then " + again
])("leaves an unresolved Amount open in %s", source => {
  for (const dosage of views(source))
    expect(importCanonicalCourse(dosage).stages[1].administrations[0].amounts?.[0]?.quantity?.value).toBeUndefined();
});

it("requires provider authority for an omitted dose", () => {
  const administrationMethod = { system: "http://snomed.info/sct", code: "738994005", display: "Instill" };
  for (const definesDose of [false, true]) {
    const options: ParseOptions = { instructionActionMap: { redrop: {
      code: "redrop", display: "Redrop", semanticClass: "administration", procedural: false,
      acceptsAmount: true, definesDose, primaryAdministrationHead: true, administrationMethod,
      semanticComponents: [
        { role: "operation", coding: { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C47886", display: "Repeat" } },
        { role: "technique", coding: administrationMethod }
      ]
    } } };
    for (const dosage of views(lead + "redrop in the right eye every 8 hours", options))
      expect(importCanonicalCourse(dosage).stages[1].administrations[0].amounts?.[0]?.quantity?.value).toBe(definesDose ? 2 : undefined);
  }
});

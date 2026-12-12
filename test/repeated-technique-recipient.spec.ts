import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const lead = "Instill 1 drop in the right eye now, then ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const left = "1290031003", right = "1290032005", both = "40638003";
const thai = "หยอดตาขวา 1 หยดทันที แล้ว";
it.each([
  [thai + "หยอดซ้ำ 2 หยดทุก 8 ชั่วโมง", right, 5],
  [thai + "หยอดซ้ำ 2 หยด ตาซ้าย ทุก 8 ชั่วโมง", left, 5],
  [thai + "หยอดซ้ำ 2 หยด ที่ตาทั้งสองข้าง ทุก 8 ชั่วโมง", both, 9],
  ["หยอด 1 หยด ที่ตาทั้งสองข้าง ทันที แล้วหยอดซ้ำ 2 หยด ทุก 8 ชั่วโมง", both, 10],
  [lead + "instill again 2 drops every 8 hours", right, 5],
  [lead + "instill again 2 drops in the left eye every 8 hours", left, 5]
] as const)("resolves the repeated technique and the actual recipient of %s", (source, end, total) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
    const second = stages[1].administrations[0];
    expect(second.target?.coding?.[0]?.code).toBe(end);
    expect(second.amounts?.[0].quantity?.value).toBe(2);
    const events = nextDueDosesDetailed(dosage, query);
    expect(events.map(e => e.time.slice(11, 16))).toEqual(["00:00", "08:00", "16:00"]);
    expect(events.slice(1).map(e => e.administration.target?.coding?.[0]?.code)).toEqual([end, end]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).not.toMatch(/[ก-๙]/u);
    expect(en).toMatch(/instill again/iu);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("หยอดซ้ำ");
  }
});

it.each([
  [thai + "หยอด 2 หยดทุก 8 ชั่วโมง", undefined],
  [lead + "instill 2 drops every 8 hours", undefined],
  ["Instill 1 drop into the right eye and 1 drop into the left eye now, then instill again 2 drops every 8 hours", undefined],
  ["Instill 1 drop into the right eye and 2 drops into the right eye now, then instill again 2 drops every 8 hours", right]
] as const)("requires a repeat operation and agreement across the phase in %s", (source, code) => {
  for (const dosage of views(source))
    expect(importCanonicalCourse(dosage).stages[1].administrations[0].target?.coding?.[0]?.code).toBe(code);
});

it("selects a registered technique through its declared operation", () => {
  const administrationMethod = { system: "http://snomed.info/sct", code: "738994005", display: "Instill" };
  for (const repeat of [false, true]) {
    const options: ParseOptions = { instructionActionMap: { redrop: {
      code: "redrop", display: "Redrop", semanticClass: "administration", procedural: false,
      acceptsAmount: true, definesDose: true, primaryAdministrationHead: true, administrationMethod,
      semanticComponents: repeat ? [
        { role: "operation", coding: { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C47886", display: "Repeat" } },
        { role: "technique", coding: administrationMethod }
      ] : undefined
    } } };
    for (const dosage of views(lead + "redrop 2 drops every 8 hours", options))
      expect(importCanonicalCourse(dosage).stages[1].administrations[0].target?.coding?.[0]?.code).toBe(repeat ? right : undefined);
  }
});

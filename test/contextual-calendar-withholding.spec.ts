import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, projectCanonicalCourse, toFhirR5Dosages, nextDueDoses, calculateTotalUnits } from "../src";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";

describe("contextual complete withholding calendars", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const thai = "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน ";
  const english = "Take 1 tablet morning and bedtime for 7 days, ";
  it.each([thai + "งดวันจันทร์และวันพุธ", thai + "งดยาวันจันทร์และวันพุธ", english + "hold on Monday and Wednesday"])
  ("retains the existing standing medication and complete calendar: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat?.when).toEqual(["MORN", "HS"]);
      expect(rows[0].timing?.repeat?.dayOfWeek).toEqual(["tue", "thu", "fri", "sat", "sun"]);
      const due = nextDueDoses(input, { ...query, limit: 20 });
      expect(due).toHaveLength(10);
      expect(due.every(time => time.slice(0, 10) !== "2027-01-04" && time.slice(0, 10) !== "2027-01-06")).toBe(true);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 10, unit: "tab", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it.each([
    ["need not", false], ["do not", true], ["must not", true]
  ] as const)("keeps the selected necessity distinct from a prohibition: %s", (directive, excluded) => {
    const parsed = parseSig("Take 1 tablet daily, " + directive + " take the dose on Mondays");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.dayOfWeek?.includes("mon")).toBe(excluded ? false : undefined);
      expect(nextDueDoses(input, { ...query, limit: 7 }).some(time => time.startsWith("2027-01-04"))).toBe(!excluded);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["avoid milk on Monday and Wednesday", "avoid a green jar on Monday and Wednesday", "avoid on Monday or Wednesday"])
  ("does not turn an independent or unresolved target into withholding: %s", tail => {
    const parsed = parseSig(english + tail);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
  it("keeps an isolated calendar as advice and respects a caller's action capability", () => {
    const isolated = parseSig("งดวันจันทร์และวันพุธ");
    for (const row of isolated.fhir) {
      expect(row.doseAndRate).toBeUndefined();
      expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
    }
    const definition = { ...getMedicationInstructionAction("avoid")!, argumentParserConfig: {} };
    const options = { instructionActionMap: { avoid: definition } }, before = JSON.stringify(options);
    const parsed = parseSig(thai + "งดวันจันทร์และวันพุธ", options);
    expect(calculateTotalUnits({ dosage: parsed.meta.canonical.course!, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "tab" });
    expect(JSON.stringify(options)).toBe(before);
  });
});

import { expect, it } from "vitest";
import { getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 16, eventClock: { MORN: "07:15", EVE: "19:30" } };

it.each([
  ["th", "ใช้ 2 มล. เช้าเย็น, เขย่าขวดก่อนใช้, ล้างมือ, ล้างหน้า ถ้ามีผื่น."],
  ["th", "ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ล้างมือ ล้างหน้าถ้ามีผื่น."],
  ["en", "Use 2 mL morning and evening, shake the bottle before use and rinse with water."],
  ["en", "Use 2 mL morning and evening. Shake before use."]
] as const)("keeps the original measured administration in %s with %s", (locale, source) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const original = getInstructionActionLocaleAdapter(locale);
  try {
    registerInstructionActionLocaleAdapter({ ...original, render(...args) { return original.render(...args); } });
    // A registered provider can license a different order of native
    // deductions. Check every public value except derivation evidence.
    const projection = (value: typeof p) => JSON.parse(JSON.stringify(value, (key, item) =>
      key === "evidence" ? undefined : item));
    expect(projection(parseSig(source))).toEqual(projection(p));
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows[0].target).toBeFalsy();
    for (const row of rows.slice(1)) expect(row.amounts?.length ?? 0).toBe(0);
    const due = nextDueDosesDetailed(input, week).filter(d => d.time < "2027-01-11");
    expect(due).toHaveLength(14);
    for (let i = 0; i < due.length; i++) {
      expect(due[i].time.slice(11, 16)).toBe(i % 2 ? "19:30" : "07:15");
      expect(due[i].administration.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    }
  }
}, 45000);

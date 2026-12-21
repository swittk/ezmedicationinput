import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  { source: "Take 1 tablet daily. After or with food. Take 2 tablets twice daily. รับประทานพร้อมหรือหลังอาหาร", frequencies: [1, 2], advice: [true, true], clocks: [[], []] },
  { source: "Take 1 tablet daily. With or after food. Take 2 tablets at 20:00 daily.", frequencies: [1, 1], advice: [true, false], clocks: [[], ["20:00:00"]] },
  { source: "Take 1 tablet at 08:00 daily. Take 2 tablets at 20:00 daily. With or after food", frequencies: [1, 1], advice: [false, true], clocks: [["08:00:00"], ["20:00:00"]] }
])("keeps the registered meal alternative on its authored dose: $source", ({ source, frequencies, advice, clocks }) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.timing?.repeat?.frequency)).toEqual(frequencies);
    expect(rows.map(row => row.timing?.repeat?.timeOfDay ?? [])).toEqual(clocks);
    expect(rows.map(row => row.timing?.repeat?.when ?? [])).toEqual([[], []]);
    expect(rows.map(row => (row.additionalInstruction ?? []).some(instruction =>
      instruction.coding?.some(coding => coding.code === "311504000")))).toEqual(advice);
  }
});

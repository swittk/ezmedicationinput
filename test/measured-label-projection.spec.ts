import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  ["1", "en", "Take 1 tablet daily.", "th", "รับประทานครั้งละ 1 เม็ด วันละครั้ง.", "Take with food."],
  ["1", "th", "รับประทาน 1 เม็ด วันละครั้ง", "en", "Take 1 tablet orally once daily.", "รับประทานพร้อมอาหาร"],
  ["2", "th", "หยอดตาข้างละ 2 หยด วันละครั้ง", "en", "Instill 2 drops once daily in each eye.", "หยอดตาข้างละ 2 หยด หลังอาหาร"],
  ["2", "en", "Instill 2 drops into each eye once daily.", "th", "หยอดตาข้างละ 2 หยด วันละครั้ง.", "Instill after breakfast."]
])("retains a dose of %s across projections from %s for %s", (amount, locale, source, target, expected, supplied) => {
  const p = parseSig(source, { locale });
  const c = p.meta.canonical.course!;
  const wire = projectCanonicalCourse(c);
  const options = { locale: target, realizationMode: "normalized" as const };
  expect(formatSig(c, "long", options)).toBe(expected);
  for (const view of [p.fhir, p.fhirNext, wire.fhir, wire.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const a = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(a.amounts?.[0]?.quantity?.value).toBe(Number(amount));
    expect(formatSig(dosage, "long", options)).toBe(expected);
  }
  const independent = { ...wire.fhirNext, renderedInstruction: supplied };
  const preview = formatSig(JSON.parse(JSON.stringify(independent)), "long", options);
  expect(preview).toContain(supplied);
  expect(preview).toContain(expected.slice(0, -1));
});

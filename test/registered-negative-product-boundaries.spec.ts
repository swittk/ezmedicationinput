import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", durationValue: 2, durationUnit: "d" as const, timeZone: "UTC", limit: 3 };
it.each([
  "งดยาหยอดตา 1 หยด เวลา 08:00",
  "งดให้ยาพ่นจมูก 2 ครั้ง เวลา 08:00",
  "ไม่ต้องให้ยาเม็ด 1 เม็ด เวลา 08:00",
  "ไม่ต้องให้ยาหยอดตา 1 หยด เวลา 08:00"
])("keeps the complete presentation under its own prohibition in %s", sign => {
  const tablet = "กิน 1 เม็ด ตอนเที่ยง";
  for (const text of [sign, sign + ". " + tablet, tablet + ". " + sign]) {
    const parsed = parseSig(text), expected = text === sign ? [] : ["12:00", "12:00", "12:00"];
    const forms = [parsed, ...(["en", "th"] as const).map(locale => parseSig(formatSig(
      structuredClone(parsed.fhirNext), "long", { locale, realizationMode: "roundtrip" })))];
    for (const form of forms) for (const wire of [form.meta.canonical.course!, form.fhir, form.fhirNext, toFhirR5Dosages(form.fhirNext)]) {
      const result = structuredClone(wire);
      const rows = importCanonicalCourse(result).stages.flatMap(s => s.administrations);
      expect(rows.some(a => a.syntax?.instructionGraph?.actions.some(v => v.polarity === "negate" ||
        v.predicate.semanticClass === "avoidance" || v.predicate.semanticClass === "withhold-administration"))).toBe(true);
      expect(rows.flatMap(r => r.amounts ?? []).map(a => [a.quantity.value, a.quantity.unit])).toEqual(expected.length ? [[1,"tab"]] : []);
      expect(nextDueDoses(result,query).map(d => d.slice(11,16))).toEqual(expected);
      if (expected.length) expect(calculateTotalUnits({...query, dosage:result}).totalUnits).toBe(2);
    }
  }
});
it.each([["ให้ยาหยอดตา 1 หยด เวลา 08:00", "drop"], ["ให้ยาทา 1 กรัม ที่ตา เวลา 08:00", "g"]])("leaves the positive measured presentation in %s executable", (text, unit) => {
 const result = parseSig(text);
 const rows = importCanonicalCourse(result.fhirNext).stages.flatMap(s=>s.administrations);
 expect(rows.flatMap(r => r.amounts ?? []).map(a => [a.quantity.value,a.quantity.unit])).toEqual([[1,unit]]);
 expect(calculateTotalUnits({...query, dosage:result.fhirNext}).totalUnits).toBe(2);
});

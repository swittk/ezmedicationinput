import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

for (const [source, locale, reason] of [
  ["Take 1 tablet at onset of pain. Take 2 tablets daily.", "en", "22253000"],
  ["กิน 1 เม็ด เมื่อเริ่มปวด. กิน 2 เม็ดวันละครั้ง.", "th", "22253000"],
  ["Take 1 tablet at onset of clinic flare. Take 2 tablets daily.", "en", "RX-FLARE"],
  ["Take 1 tablet at migraine onset. Take 2 tablets daily.", "en", "37796009"],
  ["Take 1 tablet at clinic flare onset. Take 2 tablets daily.", "en", "RX-FLARE"]
] as const) {
  it("keeps an onset indication on its own dose: " + source, () => {
    const p = parseSig(source, { locale, prnReasonMap: { "clinic flare": {
      text: "clinic flare", coding: { system: "urn:clinic", code: "RX-FLARE" }
    } } });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
      const { stages } = importCanonicalCourse(wire);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: reason } });
      expect(rows[1].asNeeded).toBeFalsy();
      expect(rows[1].syntax?.prn).toBeUndefined();
      expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });
}

it("does not classify an unrelated administration Location or a negated instruction as a symptom indication", () => {
  for (const text of ["Take 1 tablet at the clinic.", "Do not take 1 tablet at migraine onset."]) {
    const p = parseSig(text);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
      const rows = importCanonicalCourse(wire).stages[0].administrations;
      expect(rows.some(row => row.asNeeded || row.syntax?.prn?.reason)).toBe(false);
      if (text.startsWith("Take")) expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
      else expect(rows.some(row => row.amounts?.length)).toBe(false);
    }
  }
});

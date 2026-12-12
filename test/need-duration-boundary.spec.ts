import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "Take 1 tablet if needed 3 days", value: 3, wording: "3 days" },
  { source: "Take 1 tablet when needed 2 hours", value: 2, wording: "2 hours" },
  { source: "Take 1 tablet as needed 3 days", value: 3, wording: "3 days" },
  { source: "กิน 1 เม็ดถ้าจำเป็น 3 วัน", value: 3, wording: "3 days" },
  { source: "กิน 1 เม็ดเมื่อจำเป็น 1 สัปดาห์", value: 1, wording: "1 week" },
  { source: "Take 1 tablet now then repeat 2 tablets if needed 3 days", value: 3, wording: "3 days", repeat: true },
  { source: "กิน 1 เม็ดทันที แล้วกินซ้ำ 2 เม็ดถ้าจำเป็น 3 วัน", value: 3, wording: "3 days", repeat: true }
])("closes the need predicate before the measured course in $source", ({ source, value, wording, repeat }) => {
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    const row = stages[repeat ? 1 : 0].administrations[0];
    expect(row.amounts?.[0].quantity?.value).toBe(repeat ? 2 : 1);
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reason).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(value);
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(en).toContain("for " + wording + " as needed.");
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("จำเป็น")).toHaveLength(2);
    expect(nextDueDoses(dosage, query)).toEqual(repeat ? ["2027-01-01T00:00:00+00:00"] : []);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("leaves a trailing interval with its elapsed relation", () => {
  for (const dosage of views("Take 1 tablet if needed 2 hours later")) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reason).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("2 hours after treatment start");
  }
});

it.each([
  ["Take 1 tablet if ", "needed", " 3 days"],
  ["กิน 1 เม็ดถ้า", "จำเป็น", " 3 วัน"]
])("retains the registered indication span after %s", (lead, head, tail) => {
  for (const text of [head, head + tail]) {
    const definition = { text, coding: { system: "urn:clinic", code: "exact" },
      i18n: { en: "Clinic condition", th: "อาการคลินิก" } };
    const providers: ParseOptions[] = [
      { symptomMap: { [text]: definition } }, { prnReasonMap: { [text]: definition } },
      { prnReasonSelections: { text, resolution: definition } }
    ];
    for (const options of providers) for (const input of views(lead + head + tail, options)) {
      const m = importCanonicalCourse(input).stages[0].administrations[0];
      expect(m.syntax?.prn?.reason?.coding?.code).toBe("exact");
      expect(m.schedule?.recurrence?.courseLength?.value).toBe(text === head ? 3 : undefined);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Clinic condition");
    }
  }
});

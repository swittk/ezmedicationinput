import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, getInstructionActionLocaleAdapter, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig, parseSigAsync, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["If nausea persists take 1 tablet", "if nausea persists", "ยังคลื่นไส้"],
  ["Take 1 tablet if nausea worsens", "if nausea worsens", "คลื่นไส้มากขึ้น"],
  ["If fever develops take 1 tablet", "if fever develops", "มีไข้"],
  ["Take 1 tablet if you have a fever", "if you have a fever", "มีไข้"],
  ["Take 1 tablet if nausea persists or fever develops", "if nausea persists or fever develops", "ยังคลื่นไส้หรือมีไข้"],
  ["Take 1 tablet if nausea persists or fever", "if nausea persists or for fever", "ยังคลื่นไส้หรือมีไข้"],
  ["Take 1 tablet if fever or nausea persists", "if fever persists or nausea persists", "ยังมีไข้หรือยังคลื่นไส้"],
  ["ถ้ายังมีไข้กิน 1 เม็ด", "if fever persists", "ยังมีไข้"],
  ["กิน 1 เม็ด ถ้าปวดมากขึ้น", "if pain worsens", "ปวดมากขึ้น"],
  ["Take 1 tablet if fever", "for fever", "มีไข้"]
])("expresses the complete PRN reason once without adding a due time in %s", (source, english, thai) => {
  for (const v of views(parseSig(source))) {
    const before = JSON.stringify(v);
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.asNeeded).toBe(true);
    expect(m.predicate).toBeUndefined();
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Take 1 tablet orally as needed " + english + ".");
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อ" + thai + ".");
    for (const locale of ["en", "th", "th-TH"]) expect(hasUntranslatedText(v, locale)).toBe(false);
    expect(nextDueDoses(v, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: v }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(v)).toBe(before);
  }
});

it.each(["Zorbix develops", "nausea persists despite rest", "fever develops rapidly", "pain resolves"])(
  "does not turn an unresolved qualifier into a translated finding alone for %s", reason => {
    for (const v of views(parseSig("Take 1 tablet if " + reason))) {
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(reason);
      expect(hasUntranslatedText(v, "th")).toBe(true);
    }
  });

it("uses the selected locale's persistence form while retaining the ordered rate", () => {
  const th = getInstructionActionLocaleAdapter("th");
  try {
    registerInstructionActionLocaleAdapter({ ...th,
      renderConditionBody(base, form, persists) {
        return persists ? "ยังคง" + (form ?? base) : th.renderConditionBody(base, form, persists);
      } });
    const p = parseSig("If nausea persists infuse saline at 100 mL/hr over 2 hours");
    for (const v of views(p)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.asNeeded).toBe(true);
      expect(m.amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยังคงคลื่นไส้");
      expect(nextDueDoses(v, query)).toEqual([]);
    }
  } finally { registerInstructionActionLocaleAdapter(th); }
});

it("retains a clinic's complete registered translation in both resolution paths", async () => {
  const source = "Take 1 tablet if Zorbix persists";
  const options = { symptomMap: { "zorbix persists": { text: "Zorbix persists",
    coding: { system: "urn:clinic", code: "zp" }, i18n: { th: "อาการพิเศษยังอยู่" } } } };
  for (const parsed of [parseSig(source, options), await parseSigAsync(source, options)]) {
    for (const v of views(parsed)) {
      expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาการพิเศษยังอยู่");
      expect(importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reasons)
        .toMatchObject([{ coding: { system: "urn:clinic", code: "zp" } }]);
    }
  }
});

it("projects the selected shared aspect only on the reason that owns each span", async () => {
  const source = "Take 1 tablet if fever or nausea persists";
  for (const parsed of [parseSig(source), await parseSigAsync(source)]) {
    for (const v of views(parsed)) {
      const m = importCanonicalCourse(v).stages[0].administrations[0];
      expect(m.syntax?.prn?.reasons).toMatchObject([
        { text: "fever", predicate: { text: "fever", aspect: "persists", span: { start: 17, end: 22 } } },
        { text: "nausea persists", predicate: { text: "nausea persists", aspect: "persists", span: { start: 26, end: 41 } } }
      ]);
      expect(m.predicate).toBeUndefined();
    }
  }
});

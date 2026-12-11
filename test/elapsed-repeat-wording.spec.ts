import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

function checkRepeat(source: string, object: string, locale: "en" | "th", phrase: string, cap?: number) {
  const parsed = parseSig(source);
  const from = "2027-01-01T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
  const inputs = [
    parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)
  ];
  for (const input of inputs) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence?.countMax).toBe(cap);
    const actions = member.syntax?.instructionGraph?.actions;
    expect(actions).toMatchObject([{ predicate: { semanticClass: "repeat" }, args: [
      { role: "object", text: object }, { role: "duration", quantity: { value: 5, unit: "h" } }
    ] }]);
    expect(actions?.[0].args[0].quantity).toBeUndefined();
    expect(member.unresolvedFollowUpDose).toBe(true);
    const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
    expect(preview.split(phrase)).toHaveLength(2);
    expect(preview.split(object)).toHaveLength(2);
    if (cap) expect(preview.split("ไม่เกิน 3 ครั้ง")).toHaveLength(2);
    expect(hasUntranslatedText(input, locale)).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(input)).toBe(before);
  }
}

it("retains an unidentified product and translates the repeat and delay once in Thai", () => {
  checkRepeat("1 tablet now, repeat Orivex XR 2 tablets after 5 hours up to 3 times",
    "Orivex XR 2 tablets", "th", "ทำซ้ำ Orivex XR 2 tablets หลัง 5 ชั่วโมง", 3);
});

it("retains a Thai product description in English and reports the untranslated text", () => {
  checkRepeat("1 เม็ดทันที, กินซ้ำ ยาซอร์บิกซ์ 2 เม็ดหลัง 5 ชั่วโมง",
    "ยาซอร์บิกซ์ 2 เม็ด", "en", "repeat ยาซอร์บิกซ์ 2 เม็ด after 5 hours");
});

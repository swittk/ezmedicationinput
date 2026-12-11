import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter
} from "../src";

const spray = "พ่นยา 1 พัฟ ตอนเช้า หลังพ่นให้ล้างมือ";
const inject = "ฉีดยา 2 ยูนิต วันละ 2 ครั้ง หลังฉีดให้ล้างมือ";
const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2 };

function check(source: string, verb: string, form: string, thai: string, enLabel: string, thLabel: string,
  second: string, totalUnits: number, unit: string) {
  const result = parseSig(source, { locale: "th" });
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const saved = JSON.stringify(dosage);
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const actions = members[0].syntax?.instructionGraph?.actions;
    expect(actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", normalized: "hand" },
      { role: "activity", relation: "after", normalized: verb, text: thai, i18n: { en: form, th: thai } }
    ] }]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(enLabel);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toBe(thLabel);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", second]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ quantityKind: "scheduled", totalUnits, unit });
    expect(JSON.stringify(dosage)).toBe(saved);
  }
}

describe("Handwashing with a preceding activity", () => {
  it("retains after spraying in each English and Thai instruction", () => {
    check(spray, "spray", "spraying", "พ่น",
      "Spray 1 puff via inhalation in the morning. Wash the hand after spraying.",
      "พ่นครั้งละ 1 พัฟ ตอนเช้า. ล้างมือหลังพ่น.", "2027-01-05T08:00:00+00:00", 7, "puff");
  });

  it("retains after injecting without scheduling handwashing as a dose", () => {
    check(inject, "inject", "injecting", "ฉีด",
      "Inject 2 U twice daily. Wash the hand after injecting.",
      "ฉีดครั้งละ 2 ยูนิต วันละ 2 ครั้ง. ล้างมือหลังฉีด.", "2027-01-04T20:00:00+00:00", 28, "[iU]");
  });

  it("keeps the registered renderer's own complete wording", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const wording = "Wash hands after using the spray";
    try {
      registerInstructionActionLocaleAdapter({ ...stock, render(realizer, input) {
        if (input.frame.predicate.lemma === "wash") return wording;
        return stock.render(realizer, input);
      } });
      const parsed = parseSig(spray, { locale: "th" });
      for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
        const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        expect(label).toBe("Spray 1 puff via inhalation in the morning. Wash hands after using the spray.");
      }
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });
});

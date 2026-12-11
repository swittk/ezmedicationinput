import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, type ParseOptions } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function forms(source: string, options: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))];
}

describe("Measured pressure and separate procedure ownership", () => {
  it("keeps the minute on Press before a separate Wash", () => {
    for (const [source, locale] of [
      ["กด 1 นาที แล้วล้างมือ", "th"], ["Press 1 minute then wash hands.", "en"]
    ] as const) {
      for (const dosage of forms(source, { locale })) {
        const before = JSON.stringify(dosage);
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.syntax?.instructionGraph?.actions).toMatchObject([
          { predicate: { lemma: "press" }, args: [{ role: "duration", quantity: { value: 1, unit: "min" } }] },
          { predicate: { lemma: "wash" }, args: [{ role: "site" }] }
        ]);
        expect(member.schedule).toBeUndefined();
        const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(/^Press for 1 minute; then wash the hands?\.$/u);
        expect(th).toMatch(/^กด 1 นาที จากนั้นล้าง(?:บริเวณ)?มือ\.$/u);
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(JSON.stringify(dosage)).toBe(before);
      }
    }
  });

  it("preserves the negated patch and its duration", () => {
    for (const dosage of forms("ห้ามกดแผ่นแปะ 20 วินาที", { locale: "th" })) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "press" }, polarity: "negate",
        args: [{ role: "object", conceptId: "patch" }, { role: "duration", quantity: { value: 20, unit: "s" } }]
      }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Do not press (?:the )?patch for 20 seconds\.$/u);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามกดแผ่นแปะ 20 วินาที.");
      expect(nextDueDoses(dosage, query)).toEqual([]);
    }
  });

  it("keeps the explicit locative and a separately qualified pressure time", () => {
    for (const dosage of forms("Press the patch onto the skin for 10 seconds, then wash hands.", { locale: "en" })) {
      const actions = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions;
      expect(actions?.[0].args).toMatchObject([
        { role: "object", conceptId: "patch" }, { role: "site", conceptId: "skin" },
        { role: "duration", quantity: { value: 10, unit: "s" } }
      ]);
      expect(actions?.[1].predicate.lemma).toBe("wash");
    }
    for (const dosage of forms("Press the patch for at least 10 seconds.", { locale: "en" })) {
      const actions = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions;
      expect(actions?.[0].args[1]).toMatchObject({
        role: "duration", quantity: { value: 10, unit: "s", comparator: ">=" }
      });
    }
  });

  it("retains a registered whole device object containing a measure", () => {
    for (const dosage of forms("กด 10 วินาที", {
      locale: "th",
      instructionConceptMap: { "10 วินาที": {
        code: "device-ten", role: "object", display: "ten-second button", i18n: { th: "ปุ่มสิบวินาที" },
        coding: { system: "urn:clinic:control", code: "ten", display: "ten-second button" }
      } }
    })) {
      const actions = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.instructionGraph?.actions;
      expect(actions?.[0].args).toMatchObject([{ role: "object", conceptId: "device-ten" }]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Press ten-second button.");
    }
  });
});

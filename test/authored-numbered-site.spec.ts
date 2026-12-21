import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Avoid eyes and lips and apply 1 g to the cheek", "eyes and lips", "ตาและริมฝีปาก", true],
  ["Avoid the eyes and the lips", "the eyes and the lips", "ตาและริมฝีปาก", false],
  ["Avoid the eye and lips", "the eye and lips", "ตาและริมฝีปาก", false],
  ["Avoid feet and lips", "feet and lips", undefined, false],
  ["หลีกเลี่ยงตาและริมฝีปาก", "the eye and the lip", "ตาและริมฝีปาก", false],
] as const)("keeps the number of each selected anatomical argument: %s", (source, en, th, measured) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.longText).toContain(en);
  if (th) expect(formatSig(parsed.fhir, "long", { locale: "th" })).toContain(th);
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(original)));
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.syntax?.instructionGraph?.actions?.find(a => a.predicate.lemma === "avoid")?.args[0])
      .toMatchObject({ role: "site", i18n: th ? { en, th } : { en } });
    if (measured) {
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(row.target?.coding?.[0]?.code).toBe("60819002");
    } else {
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.target).toBeUndefined();
    }
  }
});

it("keeps an explicitly supplied anatomical label instead of inflecting the stock alias", () => {
  const parsed = parseSig("Avoid eyes and lips", { siteCodeMap: { eyes: {
    text: "clinic lens", coding: { system: "urn:clinic:site", code: "C-L" },
    i18n: { en: "clinic lens", th: "เลนส์คลินิก" }
  } } });
  expect(parsed.longText).toBe("Avoid clinic lens and lips.");
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args[0].i18n)
      .toMatchObject({ en: "clinic lens and lips", th: "เลนส์คลินิกและริมฝีปาก" });
  }
});

it("keeps a stock Site normalized alone but keeps its authored number inside a list", () => {
  for (const [source, expected] of [
    ["Avoid feet", "Avoid the foot."],
    ["Avoid feet and lips", "Avoid feet and lips."]
  ]) {
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(view));
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" })).toBe(expected);
    }
  }
});

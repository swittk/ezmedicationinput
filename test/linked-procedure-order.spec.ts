import { describe, expect, it } from "vitest";
import {
  AdviceForce, AdvicePolarity, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

function publicForms(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(dosage => structuredClone(dosage));
}

function verifyIndependentDriveWarning(dosage: ReturnType<typeof publicForms>[number]) {
  const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  const amounts = members.flatMap(m => m.amounts?.map(a =>
    [a.quantity?.value, a.quantity?.unit, m.schedule?.recurrence?.anchors, m.predicate, m.asNeeded]) ?? []);
  expect(amounts).toEqual([[1, "tab", ["MORN"], undefined, undefined], [2, "tab", ["EVE"], undefined, undefined]]);
  const warningMembers = members.flatMap(m => (m.syntax?.instructionGraph?.actions ?? []).map(action => ({
    owner: m.amounts?.[0].quantity?.value, lemma: action.predicate.lemma, polarity: action.polarity,
    force: action.force, modality: action.modality, args: action.args,
  })));
  expect(warningMembers).toEqual([{
    owner: 1, lemma: "drive", polarity: AdvicePolarity.Negate, force: AdviceForce.Warning, modality: undefined, args: [],
  }]);
  expect(members.flatMap(m => m.syntax?.instructionGraph?.relations ?? [])).toEqual([]);
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  expect(nextDueDosesDetailed(dosage, query).map(v =>
    [v.time.slice(11, 16), v.administration.amounts?.[0].quantity?.value, v.asNeeded]))
    .toEqual([["08:00", 1, false], ["19:00", 2, false], ["08:00", 1, false], ["19:00", 2, false]]);
  expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
    .toMatchObject({ totalUnits: 6, unit: "tab" });
}

describe("procedure order across concurrent administrations", () => {
  it.each([
    ["Wash hands; rinse with clean water; use in the morning.",
      "Wash the hands. Rinse with clean water; Use the medication in the morning.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; ใช้ยา ตอนเช้า."],
    ["ล้างมือ; ล้างด้วยน้ำสะอาด; รับประทาน 1 เม็ดตอนเช้า",
      "Wash the hand. Rinse with clean water; Take 1 tablet orally in the morning.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; รับประทานครั้งละ 1 เม็ด ตอนเช้า."],
    ["Wash hands; rinse with warm water; instill 1 drop in each eye twice daily",
      "Wash the hands. Rinse with warm water; Instill 1 drop twice daily in each eye.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำอุ่น; หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง."],
    ["Wash hands; rinse with clean water; use at bedtime. May cause drowsiness.",
      "Wash the hands. Rinse with clean water; Use the medication at bedtime. May cause drowsiness.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; ใช้ยา ก่อนนอน. อาจทำให้ง่วงซึม."],
    ["Take 1 tablet in the morning. Do not drive. Take 2 tablets in the evening.", null, null]
  ])("keeps linked actions together and independent warnings separate in %s", (source, en, th) => {
    const locale = source.startsWith("ล้าง") ? "th" : "en";
    const parsed = parseSig(source, { locale });
    if (en === null || th === null) {
      // The warning is its own authored sentence. Moving it after both
      // doses can change its recipient when the label is parsed again.
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const dosage of publicForms(parsed)) {
        verifyIndependentDriveWarning(dosage);
        for (const language of ["en", "th"] as const) {
          const text = formatSig(dosage, "long", { locale: language, realizationMode: "normalized" });
          const reparsed = parseSig(text, { locale: language });
          expect(reparsed.meta.leftoverText).toBeUndefined();
          for (const wire of publicForms(reparsed)) verifyIndependentDriveWarning(wire);
        }
      }
      return;
    }
    expect(parsed.longText).toBe(locale === "th" ? th : en);
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });
});

import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", EVE: "18:00" }, limit: 14 };

it("keeps the measured command, treatment site and prohibition together when the caller includes a record id", () => {
  const source = "ใช้ 1-2 มล. เช้าเย็น. เขย่าขวดก่อนใช้. เทลงฝ่ามือ. ผสมน้ำเล็กน้อยแล้วถูให้เกิดฟอง. ใช้ล้างเฉพาะอวัยวะเพศภายนอก. แล้วล้างออกด้วยน้ำสะอาด. ห้ามสวนล้างช่องคลอด";
  const options = Object.freeze({ locale: "th", recordId: 42 });
  const result = parseSig(source, options);
  for (const input of [result.meta.canonical.course!, result.fhir, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const dosage = structuredClone(input);
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "mix", "rub", "wash", "rinse", "douche"]);
    expect(actions[4].args).toMatchObject([{ role: "site", text: "เฉพาะอวัยวะเพศภายนอก" }]);
    expect(actions[6].polarity).toBe("negate");
    expect(nextDueDosesDetailed(dosage, query)).toHaveLength(14);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
  }
});

it("retains the caller's vocabulary and authored amount with additional scalar options", () => {
  const source = "Take 2 scoops every morning for 7 days";
  const options = { locale: "en", unitMap: { scoops: "mL" } };
  const metadata = Object.freeze({ ...options, sourceId: "rx", printed: false, revision: 4, comment: null });
  const parsed = parseSig(source, metadata);
  expect(parsed).toEqual(parseSig(source, options));
  expect(calculateTotalUnits({ ...query, dosage: parsed.meta.canonical.course! })).toMatchObject({ totalUnits: 14, unit: "mL" });
});

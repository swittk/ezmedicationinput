import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" } };

it.each([
  ["sequence", "ใช้ 1-2 มล. เช้าเย็น เทลงฝ่ามือ ผสมน้ำเล็กน้อยแล้วถูให้เกิดฟอง ใช้ล้างเฉพาะอวัยวะเพศภายนอก แล้วล้างออกด้วยน้ำสะอาด ห้ามสวนล้างช่องคลอด"],
  ["conjunction", "ใช้ 1-2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ ผสมน้ำเล็กน้อยและถูให้เกิดฟอง ใช้ล้างเฉพาะอวัยวะเพศภายนอก แล้วล้างออกด้วยน้ำสะอาด ห้ามสวนล้างช่องคลอด"]
])("keeps the cleansing site on its action within a measured %s", (_, source) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(member.amounts[0].range).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.filter(action => action.predicate.lemma === "pour")).toMatchObject([
      { args: [{ role: "destination", text: "ฝ่ามือ" }] }
    ]);
    expect(actions.filter(action => action.predicate.lemma === "wash")).toMatchObject([
      { args: [{ role: "site", text: "เฉพาะอวัยวะเพศภายนอก" }] }
    ]);
    expect(actions.filter(action => action.predicate.lemma === "douche")).toMatchObject([{ polarity: "negate" }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not douche the vagina");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามสวนล้างช่องคลอด");
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

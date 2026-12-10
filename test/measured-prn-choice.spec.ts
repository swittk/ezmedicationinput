import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function freshViews(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhirNext), parsed.fhirNext]
    .map(input => JSON.parse(JSON.stringify(input)));
}

describe("measured alternatives after an indication", () => {
  it.each([
    ["Take 1 tablet as needed for pain or 2 tablets as needed for fever", "pain", "fever", 1, 2],
    ["Take 2 tablets PRN fever or take 1 tablet PRN pain", "fever", "pain", 2, 1],
    ["Take 1 tablet PRN pain or half a tablet PRN fever", "pain", "fever", 1, 0.5],
    ["กินครั้งละ 1 เม็ด เมื่อปวด หรือ 2 เม็ด เมื่อมีไข้", "ปวด", "มีไข้", 1, 2],
    ["รับประทาน 1 เม็ด เมื่อปวด หรือ รับประทาน 2 เม็ด เมื่อมีไข้", "ปวด", "มีไข้", 1, 2]
  ] as const)("keeps each dose and its own indication: %s", (source, first, second, a, b) => {
    const query = { timeZone: "UTC", orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", limit: 2 };
    for (const input of freshViews(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members.map(x => x.amounts?.[0].quantity?.value)).toEqual([a, b]);
      expect(members.map(x => x.asNeeded)).toEqual([true, true]);
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual([first, second]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/u);
      for (const member of members) {
        const choice = member.choice!;
        expect(nextDueDoses(input, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } })).toEqual([]);
      }
    }
  });

  it("retains a measured range without treating it as a symptom", () => {
    for (const input of freshViews("Take 1 tablet PRN pain or 2-3 tablets PRN fever")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[1].amounts?.[0].range).toMatchObject({ low: { value: 2 }, high: { value: 3 } });
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual(["pain", "fever"]);
    }
  });

  it.each([
    ["Take 1 tablet PRN pain or 2 tablets at night", 0],
    ["Take 1 tablet at night or 2 tablets PRN fever", 1]
  ] as const)("keeps independently qualified branches local: %s", (source, index) => {
    for (const input of freshViews(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members[index].asNeeded).toBe(true);
      expect(members[index].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[1 - index].asNeeded).not.toBe(true);
      expect(members[1 - index].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
    }
  });

  it("keeps a list of symptoms inside the same indication", () => {
    for (const input of freshViews("Take 1 tablet PRN pain or fever")) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("pain or fever");
    }
  });
  it("separates conditional need from both authored indications", () => {
    const source = "Take 1 tablet if needed for pain or 2 tablets if needed for fever";
    for (const input of freshViews(source)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.map(x => x.syntax?.prn?.reason?.text)).toEqual(["pain", "fever"]);
      expect(members.map(x => x.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(x => x.asNeeded)).toEqual([true, true]);
      expect(members[0].choice?.groupId).toBeTruthy();
      expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    }
  });

  it("keeps a bounded need without inventing a reason", () => {
    for (const input of freshViews("Take 1 tablet if needed for 3 days")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toBeUndefined();
      const duration = member.schedule?.recurrence?.courseLength;
      expect(duration?.value).toBe(3);
      expect(duration?.code ?? duration?.unit).toBe("d");
    }
  });
});

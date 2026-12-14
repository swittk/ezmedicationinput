import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("retains each phase's interposed PRN, exact clock, and course", () => {
  const source = "Take 1 tablet once daily as needed at 08:00 for 1 day, then " +
    "take 2 tablets twice daily as needed at 09:00 for 2 days, then " +
    "take 3 tablets once daily as needed at 10:00 for 3 days";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  const normalized = "1 tab PO QD 08:00 x1d PRN then 2 tab PO BID 09:00 x2d PRN then 3 tab PO QD 10:00 x3d PRN";
  for (const view of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext])
    expect(formatSig(JSON.parse(JSON.stringify(view)), "short", { locale: "en", realizationMode: "normalized" })).toBe(normalized);
});

it("keeps independent measured phases and both shared-nominal meal alternatives", () => {
  const source = "Take 1 tablet once daily as needed at 08:00 and 30 minutes before or 1 hour after dinner for 1 day, then " +
    "take 2 tablets twice daily as needed at 09:00 and 45 minutes before or 2 hours after dinner for 2 days";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const phases = importCanonicalCourse(form).stages;
    expect(phases).toHaveLength(2);
    for (let i = 0; i < phases.length; i++) {
      const members = phases[i].administrations;
      expect(members).toHaveLength(3);
      const shared = members[0].schedule?.recurrence?.sharedCount;
      expect(shared?.sameAdministration).toBe(true);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.clocks).toEqual([i ? "09:00:00" : "08:00:00"]);
      expect(members[1].choice?.groupId).toBe(members[2].choice?.groupId);
      expect(members[1].choice?.branchId).not.toBe(members[2].choice?.branchId);
      for (const member of members) {
        expect(member.asNeeded).toBe(true);
        expect(member.amounts?.[0].quantity?.value).toBe(i + 1);
        expect(member.schedule?.recurrence?.frequency).toBe(i + 1);
        expect(member.schedule?.recurrence?.sharedCount?.groupId).toBe(shared?.groupId);
      }
      const text = formatSig(form, "short", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain(i ? "45 minutes before dinner" : "30 minutes before dinner");
      expect(text).toContain(i ? "2 hours after dinner" : "1 hour after dinner");
    }
  }
});

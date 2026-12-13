import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Counted dose after a timed patch application", () => {
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2 };

  it("keeps the evening patch on the wound without assigning its count to the morning", () => {
    const parsed = parseSig("Apply patch to the wound in the morning and 1 patch in the evening", { locale: "en" });
    expect(parsed.count).toBe(2);
    for (const input of [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ]) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      for (const member of members) {
        expect(member.method?.text).toBe("Apply patch");
        expect(member.route?.text).toBe("transdermal");
        expect(member.target?.text).toBe("wound");
      }
      expect(members[0].amounts ?? []).toHaveLength(0);
      expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(members[1].amounts).toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      expect(members[1].schedule?.recurrence?.anchors).toEqual(["EVE"]);
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/morning.*wound.*Apply 1 patch.*evening.*wound/);
      expect(formatSig(input, "long", { locale: "th" })).toMatch(/ตอนเช้า.*แผล.*1 แผ่นแปะ.*ตอนเย็น.*แผล/);
      expect(nextDueDoses(input, query).map(t => t.slice(11, 16))).toEqual(["08:00", "19:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
    }
  });

  it.each([["", "arm"], [" to the leg", "leg"]])("keeps the selected site for 1 patch%s at 8 pm", (site, expected) => {
    const parsed = parseSig("Apply patch to the arm at 8 am and 1 patch" + site + " at 8 pm", { locale: "en" });
    const course = parsed.meta.canonical.course!;
    const [morning, evening] = course.stages[0].administrations;
    expect(morning.target?.text).toBe("arm");
    expect(evening.target?.text).toBe(expected);
    expect(evening.route?.text).toBe("transdermal");
    expect(nextDueDoses(course, query).map(t => t.slice(11, 16))).toEqual(["08:00", "20:00"]);
  });

  it("keeps a tablet independent when the patch has no named site", () => {
    const parsed = parseSig("Apply patch in the morning and 1 tablet in the evening", { locale: "en" });
    const [morning, evening] = parsed.meta.canonical.course!.stages[0].administrations;
    expect(morning.route?.text).toBe("transdermal");
    expect(morning.amounts ?? []).toHaveLength(0);
    expect(evening.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(evening.method).toBeUndefined();
    expect(evening.route).toBeUndefined();
    expect(evening.target).toBeUndefined();
  });
});
